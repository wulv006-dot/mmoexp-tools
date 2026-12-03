'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite'),{createWallet}=require('../local/wallet');
const source=fs.readFileSync(require.resolve('../local/wallet'),'utf8'),core=fs.readFileSync(require.resolve('../web/assets/core.js'),'utf8');
const fixtures=require('./fixtures/extra-time-shootout-headers.json');
const leagues=Object.fromEntries(fixtures.map(f=>[f.league,['soccer',f.path]]));Object.assign(leagues,{nba:['basketball','nba'],nfl:['football','nfl'],'college-football':['football','college-football'],mlb:['baseball','mlb']});
for(const league of ['nba','nfl','college-football','mlb'])for(const tie of [false,true])fixtures.push({league,id:'101',header:{id:'101',competitions:[{date:'2026-11-28T01:00:00Z',status:{period:5,type:{state:'post',completed:true,name:'STATUS_FINAL_OT'}},competitors:[{homeAway:'home',score:tie?'100':'101',team:{displayName:'Home'}},{homeAway:'away',score:'100',team:{displayName:'Away'}}]}]}});
const normalizer=core.slice(core.indexOf('  function normalizeEvent('),core.indexOf('  /* ---------------- prediction models'));
const display=vm.runInNewContext(core.slice(core.indexOf('  function parseGameClock('),core.indexOf('  function visibleScoreTargets('))+';({phaseLabel,scoreContext})',{Date});
assert.equal(display.phaseLabel({sport:'basketball',state:'in',period:5,clock:'5:00'}),'OT · 5:00');
assert.equal(display.phaseLabel({sport:'basketball',state:'in',period:6,clock:'4:59'}),'2OT · 4:59');
assert.equal(display.phaseLabel({sport:'soccer',state:'in',period:3,clock:"105'"}),"ET · 105'");
assert.equal(display.phaseLabel({sport:'soccer',state:'in',period:4,clock:"120'+7'",statusText:"120'+7'"}),"ET · 120'+7'");
assert.equal(display.scoreContext({sport:'soccer',period:5,home:{shootoutScore:0},away:{shootoutScore:0}}),'Penalties 0–0');
(async()=>{let count=0;for(const f of fixtures){
 const c=f.header.competitions[0],home=c.competitors.find(x=>x.homeAway==='home'),away=c.competitors.find(x=>x.homeAway==='away'),result=Number(home.score)>Number(away.score)?'Home win':Number(home.score)<Number(away.score)?'Away win':'Draw';
 const cache=new Map();let live=false;
 const fetchMatch=vm.runInNewContext(source.slice(source.indexOf('async function fetchMatch('))+';fetchMatch',{module:{exports:{}},createWallet(){},LEAGUES:leagues,matchCache:cache,Date,AbortSignal,fetch:async()=>({ok:true,json:async()=>{const h=JSON.parse(JSON.stringify(f.header));if(live)h.competitions[0].status.type={state:'in',completed:true,name:'STATUS_PENALTIES'};return {header:h};}})});
 const parsed=await fetchMatch(f.league,f.id);assert.equal(parsed.result,result);assert.equal(parsed.completed,true);assert.equal(parsed.homeScore,home.score);
 live=true;cache.clear();assert.equal((await fetchMatch(f.league,f.id)).completed,false,'live extra time/shootout must not settle even if completion flag is inconsistent');live=false;cache.clear();
 const normalized=vm.runInNewContext(normalizer+';normalizeEvent',{global:{}})({...f.header,date:c.date},{id:f.league,sport:leagues[f.league][0],versus:true});
 assert.equal(normalized.home.shootoutScore,home.shootoutScore==null?null:String(home.shootoutScore));
 const db=new DatabaseSync(':memory:'),S={q:{exec:s=>db.exec(s),get:(s,...p)=>db.prepare(s).get(...p),all:(s,...p)=>db.prepare(s).all(...p),run:(s,...p)=>db.prepare(s).run(...p)},tx(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},audit(){},hashKey:s=>crypto.createHash('sha256').update(s).digest('hex')};
 let now=Date.now(),phase='pre';const wallet=createWallet(S,{}, {now:()=>now,getMatch:async()=>({...parsed,completed:phase==='final',lockAt:phase==='pre'?now+60000:now-1})});
 try{for(const option of parsed.hasDraw?['Home win','Draw','Away win']:['Home win','Away win']){
  phase='pre';const identity={owner:'account:'+option,account:{id:option,email:'test@example.invalid'},A:wallet.engine()};
  await wallet.act(identity,'pick',{league:f.league,id:f.id,option});phase='live';await wallet.settle(identity);assert.equal(wallet.stateFor(identity).state.picks[0].settled,false);
  phase='final';await wallet.settle(identity);await wallet.settle(identity);await wallet.sweep();const s=wallet.stateFor(identity).state,p=s.picks[0];
  const voided=!parsed.hasDraw&&result==='Draw',won=!voided&&option===result;
  assert.equal(p.status,voided?'void':won?'won':'lost');assert.equal(s.balance,won?20:0);assert.equal(s.tickets,voided?1:0);assert.equal(s.ledger.filter(x=>x.type==='settle').length,voided?0:1);assert.equal(s.ticketLedger.filter(x=>x.type==='match_refund').length,voided?1:0);
  assert.equal(p.finalScore.home,String(home.score));assert.equal(p.finalScore.away,String(away.score));if(home.shootoutScore!=null)assert.equal(p.finalScore.penalties.home,String(home.shootoutScore));count++;
 }}finally{db.close();}
 }console.log('PASS: '+count+' extra-time/shootout/draw source and wallet cases, captured real headers, no early settlement, penalty-excluded draw awards, OT wins and unsupported-tie refunds.');})().catch(e=>{console.error(e);process.exitCode=1;});
