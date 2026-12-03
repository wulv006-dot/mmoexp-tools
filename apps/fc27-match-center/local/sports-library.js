'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const {Readable}=require('node:stream');
const {Transform}=require('node:stream');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const diskRoot=process.env.P2_SPORTS_LIBRARY_DIR||(process.env.P2_PRODUCTION==='1'?'/srv/mmoexp-sports-library':'');
const scoreboard=/^\/apis\/site\/v2\/sports\/([a-z0-9-]+)\/([a-z0-9_.-]+)\/scoreboard$/;
const badgeHost=new Set(['a.espncdn.com','cdn.espn.com','a1.espncdn.com','a2.espncdn.com','a3.espncdn.com','a4.espncdn.com']);

function atomic(file,bytes,mode=0o600){
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o2750});
 const tmp=file+'.'+crypto.randomUUID()+'.tmp';
 try{
  fs.writeFileSync(tmp,bytes,{mode,flag:'wx',flush:true});
  fs.renameSync(tmp,file);
  if(process.platform!=='win32'){
   const dir=fs.openSync(path.dirname(file),'r');
   try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
  }
 }finally{fs.rmSync(tmp,{force:true});}
}
function read(file){
 try{const record=JSON.parse(fs.readFileSync(file,'utf8'));return record.schemaVersion===1?record:null;}
 catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return null;throw error;}
}
function identity(raw){
 const url=new URL(raw), match=scoreboard.exec(url.pathname),day=url.searchParams.get('dates');
 if(!match||!['site.web.api.espn.com','site.api.espn.com'].includes(url.hostname)||!/^\d{8}$/.test(day||''))return null;
 const canonical=[...url.searchParams.keys()].every(key=>['dates','_nc'].includes(key));
 return {sport:match[1],league:match[2],day,canonical};
}
function sportsLibrary(root=diskRoot){
 const file=(...parts)=>path.join(root,...parts);
 const snapshot=(key,season)=>file('seasons',key.sport,key.league,String(season),key.day+'.json');
 function write(name,data){atomic(name,JSON.stringify({schemaVersion:1,...data})+'\n',0o640);}
 function lookup(url){
  const key=identity(url);
  if(!root||!key?.canonical)return null;
  const pointer=read(file('days',key.sport,key.league,key.day+'.json'));
  if(!pointer||!Number.isSafeInteger(pointer.season))return null;
  const record=read(snapshot(key,pointer.season));
  if(!record||!Array.isArray(record.payload?.events)||!Number.isFinite(Date.parse(record.fetchedAt)))return null;
  return {t:Date.parse(record.fetchedAt),body:JSON.stringify(record.payload),type:'application/json'};
 }
 function record(url,body,at=Date.now()){
  const key=identity(url);
  if(!root||!key?.canonical)return;
  const payload=JSON.parse(body);
  if(!Array.isArray(payload?.events)||payload.events.some(event=>!event?.id||
   !Array.isArray(event.competitions)||!event.competitions.length||
   !Number.isFinite(Date.parse(event.date||event.competitions[0]?.date))||
   event.competitions.some(competition=>!Array.isArray(competition?.competitors)||
    competition.competitors.some(entry=>!entry||typeof entry!=='object'))))throw Error('invalid_scoreboard_archive');
  if(!payload.events.length){
   const prior=lookup(url);
   if(prior&&JSON.parse(prior.body).events.length){
    console.warn('Sports library kept nonempty scoreboard',key.sport,key.league,key.day);
    return;
   }
  }
  const league=payload.leagues?.[0],season=Number(league?.season?.year||payload.season?.year||payload.events[0]?.season?.year||key.day.slice(0,4));
  if(!Number.isSafeInteger(season)||season<1900||season>2200)throw Error('invalid_archive_season');
  const fetchedAt=new Date(at).toISOString();
  write(snapshot(key,season),{source:'espn',fetchedAt,season,payload});
  write(file('days',key.sport,key.league,key.day+'.json'),{season});
  if(league)write(file('leagues',key.sport,key.league+'.json'),{source:'espn',sourceId:String(league.id??key.league),
   name:league.name||key.league,shortName:league.abbreviation||league.shortName||'',sport:key.sport,slug:key.league});
  for(const event of payload.events)for(const competition of event.competitions||[])for(const entry of competition.competitors||[]){
   const team=entry.team,id=String(team?.id??'');
   if(!/^\d+$/.test(id))continue;
   const target=file('clubs','teams',key.sport,id+'.json'),prior=read(target);
   const aliases=[...new Set([...(prior?.aliases||[]),team.name,team.location,team.displayName,team.shortDisplayName,team.abbreviation].filter(Boolean))];
   const data={source:'espn',sourceId:id,sport:key.sport,name:team.displayName||team.name||prior?.name||id,
    shortName:team.abbreviation||team.shortDisplayName||prior?.shortName||'',
    country:team.country?.name||team.country?.abbreviation||(typeof team.country==='string'?team.country:null)||prior?.country||null,
    colors:[team.color,team.alternateColor].filter(Boolean),aliases,logoUrl:team.logo||team.logos?.[0]?.href||prior?.logoUrl||null};
   if(JSON.stringify({schemaVersion:1,...data})!==JSON.stringify(prior))write(target,data);
  }
 }
 async function badges(fetcher=fetch){
  if(!root)return 0;
  const teams=file('clubs','teams');
  if(!fs.existsSync(teams))return 0;
  let count=0;
  for(const dir of fs.readdirSync(teams,{withFileTypes:true}).filter(x=>x.isDirectory())){
   for(const name of fs.readdirSync(path.join(teams,dir.name)).filter(x=>/^\d+\.json$/.test(x))){
    const team=read(path.join(teams,dir.name,name));
    if(!team?.logoUrl)continue;
    let url;
    try{url=new URL(team.logoUrl);}catch{continue;}
    if(url.protocol!=='https:'||url.port||url.username||url.password||!badgeHost.has(url.hostname))continue;
    const id=path.basename(name,'.json'),manifest=file('badges',dir.name,id+'.json'),existing=read(manifest);
    if(existing?.url===url.href&&/^[a-f0-9]{64}$/.test(existing.sha256)){
     const image=file('badges','objects',existing.sha256+'.'+existing.extension);
     if(fs.existsSync(image)&&sha(fs.readFileSync(image))===existing.sha256)continue;
    }
    try{
     const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
     const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}[response.headers.get('content-type')?.split(';')[0]];
     if(!response.ok||!ext||!response.body)throw Error('invalid_badge_response');
     let size=0;const chunks=[];
     await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,encoding,done){
      size+=chunk.length;if(size>2*1024*1024)return done(Error('badge_too_large'));
      chunks.push(chunk);done();
     }}));
     if(!size)throw Error('empty_badge');
     const bytes=Buffer.concat(chunks),hash=sha(bytes);
     atomic(file('badges','objects',hash+'.'+ext),bytes,0o640);
     write(manifest,{url:url.href,sourceId:id,sha256:hash,extension:ext,bytes:size});
     count++;
    }catch(error){console.error('Sports badge archive failed',dir.name,id,error.message);}
   }
  }
  return count;
 }
 return {lookup,record,badges};
}
module.exports={sportsLibrary,atomic};
