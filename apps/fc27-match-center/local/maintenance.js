'use strict';
const fs=require('node:fs');
const path=require('node:path');
const day=86400000;
const expiry=[
 ['auth_sessions','expires_at',0],['mc_sessions','expires_at',0],['mc_admin_sessions','expires_at',0],
 ['auth_challenges','expires_at',day],['mc_admin_ip_failures','until_at',0],['auth_registration_events','created_at',day],
];

function clean(store,{now=Date.now(),uploads,cache,dryRun=false}){
 const {q}=store;
 const exists=table=>!!q.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",table);
 const counts=store.tx(()=>{
  const counts={};
  for(const [table,column,retention] of expiry){
   if(!exists(table))continue;
   const cutoff=now-retention;
   counts[table]=dryRun?q.get('SELECT count(*) n FROM '+table+' WHERE '+column+'<=?',cutoff).n
    :q.run('DELETE FROM '+table+' WHERE '+column+'<=?',cutoff).changes;
  }
  return counts;
 });
 function oldFile(file){
  if(!file)return null;
  try{
   const stat=fs.lstatSync(file);
   return stat.isFile()&&stat.mtimeMs<now-30*day?stat:null;
  }catch(error){if(error.code==='ENOENT')return null;throw error;}
 }
 counts.uploads=0;
 for(const name of uploads&&fs.existsSync(uploads)?fs.readdirSync(uploads):[]){
  if(!/^[a-z0-9_.-]+\.(?:png|jpe?g|gif|webp)$/i.test(name))continue;
  const file=path.join(uploads,name),original=oldFile(file);
  if(!original)continue;
  const referenced=()=>[['site_config','data'],['arena_rules','data'],['arena_wallets','state'],['arena_orders','data']]
   .some(([table,column])=>exists(table)&&q.get('SELECT 1 FROM '+table+' WHERE instr(lower('+column+'),lower(?))>0 LIMIT 1',name));
  if(referenced())continue;
  store.tx(()=>{
   const current=oldFile(file);
   if(!current||current.ino!==original.ino||current.mtimeMs!==original.mtimeMs||referenced())return;
   if(!dryRun)fs.unlinkSync(file);
   counts.uploads++;
  });
 }
 counts.espnCache=oldFile(cache)?1:0;
 if(counts.espnCache&&!dryRun&&oldFile(cache))fs.rmSync(cache,{force:true});
 if(!dryRun)store.audit('maintenance.cleanup',counts);
 return counts;
}
module.exports={clean};
