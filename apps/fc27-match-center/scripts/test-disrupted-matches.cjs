'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{createWallet}=require('../local/wallet');
const source=fs.readFileSync(require.resolve('../local/wallet'),'utf8'),core=fs.readFileSync(require.resolve('../web/assets/core.js'),'utf8');
const leagues={'eng-1':['soccer','eng.1'],'por-1':['soccer','por.1'],'ned-1':['soccer','ned.1'],nba:['basketball','nba'],nfl:['football','nfl'],'college-football':['football','college-football'],mlb:['baseball','mlb']};
const ui=vm.runInNewContext(core.slice(core.indexOf('  function matchDisruption('),core.indexOf('  /** live phase line:'))+';({matchDisruption,awaitingFinal,needsScoreRefresh,stateText})');
async function scenario(league,status,cancel){
 const db=new DatabaseSync(':memory:'),S={q:{exec:s=>db.exec(s),get:(s,...p)=>db.prepare(s).get(...p),all:(s,...p)=>db.prepare(s).all(...p),run:(s,...p)=>db.prepare(s).run(...p)},tx(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},audit(){},hashKey:s=>crypto.createHash('sha256').update(s).digest('hex')};
 let now=Date.now(),date=new Date(now+7200000).toISOString(),name='STATUS_SCHEDULED',completed=false,state='pre';
 const cache=new Map(),fetchMatch=vm.runInNewContext(source.slice(source.indexOf('async function fetchMatch('))+';fetchMatch',{module:{exports:{}},createWallet(){},LEAGUES:leagues,matchCache:cache,Date,AbortSignal,fetch:async()=>({ok:true,json:async()=>({header:{id:'101',competitions:[{date,status:{type:{name,state,completed}},competitors:[{homeAway:'home',score:'2',team:{displayName:'Home'}},{homeAway:'away',score:'1',team:{displayName:'Away'}}]}]}})})});
 const getMatch=async(l,id)=>{cache.clear();return fetchMatch(l,id);},wallet=createWallet(S,{}, {now:()=>now,getMatch}),identity={owner:'account:test',account:{id:'test',email:'test@example.invalid'},A:wallet.engine()},read=()=>wallet.stateFor(identity).state;
 const sweep=async()=>{await wallet.sweep();await wallet.sweep();};
 try{
  await wallet.act(identity,'pick',{league,id:'101',option:'Home win'});assert.equal(read().tickets,0);
  name=status;state='post';completed=true;
  const parsed=await getMatch(league,'101'),m={state,statusName:name,completed:true,home:{score:'2'},away:{score:'1'}};
  assert.equal(parsed.completed,false,'disruption cannot be a confirmed win');assert(ui.matchDisruption(m));assert.equal(ui.awaitingFinal(m),false);
  assert.equal(ui.needsScoreRefresh(m),true,'ended/cancelled matches must still detect official corrections');
  await assert.rejects(()=>wallet.act(identity,'pick',{league,id:'101',option:'Away win'}),/prediction_locked/);
  await sweep();assert.equal(read().balance,0);
  if(cancel||parsed.voided){name='STATUS_CANCELED';await Promise.all([wallet.settle(identity),wallet.settle(identity)]);await sweep();let s=read();assert.equal(s.picks[0].status,'void');assert.equal(s.tickets,1);assert.equal(s.ticketLedger.filter(x=>x.type==='match_refund').length,1);assert.equal(s.balance,0);}
  else{
   assert.equal(read().picks[0].settled,false);assert.equal(read().tickets,0);
   name='STATUS_SCHEDULED';state='pre';completed=false;date=new Date(now+10800000).toISOString();await sweep();assert.equal(read().picks[0].lockAt,Date.parse(date)-1800000);
   await wallet.act(identity,'pick',{league,id:'101',option:'Home win'});assert.equal(read().tickets,0,'rearranged prediction edit must not charge twice');
   now=Date.parse(date)+7200000;name='STATUS_IN_PROGRESS';state='in';await sweep();assert.equal(read().picks[0].settled,false);
   name='STATUS_FINAL';state='post';completed=true;await sweep();await wallet.settle(identity);let s=read();assert.equal(s.picks[0].status,'won');assert.equal(s.balance,20);assert.equal(s.ledger.filter(x=>x.type==='settle').length,1);assert.equal(s.tickets,0);
  }
 }finally{db.close();}
}
(async()=>{let count=0;for(const league of Object.keys(leagues))for(const status of ['STATUS_POSTPONED','STATUS_DELAYED','STATUS_SUSPENDED','STATUS_INTERRUPTED','STATUS_ABANDONED','STATUS_CANCELED','STATUS_CANCELLED'])for(const cancel of [false,true]){await scenario(league,status,cancel);count++;}console.log('PASS: '+count+' isolated source/UI/automatic-settlement cases: pre-kickoff cancellation, exactly-once refund, delayed/interrupted holds, rescheduling and resumed final reward.');})().catch(e=>{console.error(e);process.exitCode=1;});
