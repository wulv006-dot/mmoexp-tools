'use strict';
const {DatabaseSync}=require('node:sqlite'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{createWallet}=require('../local/wallet');
const M=require('../web/assets/account-model');
function setup(){
 const db=new DatabaseSync(':memory:'),audits=[];
 const S={q:{exec:s=>db.exec(s),get:(s,...p)=>db.prepare(s).get(...p),all:(s,...p)=>db.prepare(s).all(...p),run:(s,...p)=>db.prepare(s).run(...p)},tx(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},audit:(type,data)=>audits.push({type,data}),hashKey:s=>crypto.createHash('sha256').update(s).digest('hex')};
 let now=Date.now(),match={state:'pre',lockAt:now+60000,hasDraw:true,completed:false,label:'Correction fixture',homeScore:'0',awayScore:'0'},handler=async()=>({...match});
 const options={now:()=>now,getMatch:()=>handler()},wallet=createWallet(S,{},options),id={owner:'account:test',account:{id:'test',email:'test@example.invalid'},A:wallet.engine()};
 const read=()=>wallet.stateFor(id).state;
 return {db,S,audits,options,wallet,id,read,set:values=>Object.assign(match,values),time:ms=>{now+=ms;},handler:fn=>{handler=fn;},async seed(){await wallet.act(id,'pick',{league:'eng-1',id:'101',option:'Home win'});now+=60001;Object.assign(match,{state:'post',completed:true,result:'Home win',homeScore:'2',awayScore:'1'});await Promise.all([wallet.settle(id),wallet.settle(id)]);assert.equal(read().balance,20);assert.equal(read().ledger.filter(x=>x.type==='settle').length,1);},async change(values){Object.assign(match,values);now+=300001;await wallet.settle(id);now+=30001;await wallet.settle(id);},async poll(){await wallet.settle(id);}};
}
(async()=>{
 let t=setup();try{
  await t.seed();
  await t.change({homeScore:'3'});assert.equal(t.read().balance,20);assert.equal(t.read().picks[0].finalScore.home,'3');assert.equal(t.read().ledger.length,1,'same winner score correction cannot pay twice');
  t.set({result:'Away win',homeScore:'1',awayScore:'3'});t.time(300001);await t.poll();assert.equal(t.read().balance,20,'one changed observation cannot debit');assert(t.read().picks[0].resultCandidate);t.time(30001);await Promise.all([t.poll(),t.poll()]);assert.equal(t.read().balance,0);assert.equal(t.read().score,0);assert.equal(t.read().picks[0].status,'lost');
  const lost=t.read();await t.change({result:'Home win',homeScore:'3',awayScore:'1'});assert.equal(t.read().balance,20);assert.equal(t.read().score,1);assert.equal(M.newCredits(lost,t.read()).length,1);assert.equal(M.newCredits(t.read(),t.read()).length,0);
  await t.change({voided:true,completed:false});assert.equal(t.read().balance,0);assert.equal(t.read().tickets,1);assert.equal(t.read().picks[0].status,'void');
  const revision=t.read().picks[0].settlementRevision;for(let i=0;i<4;i++){t.time(300001);await t.poll();}assert.equal(t.read().tickets,1);assert.equal(t.read().picks[0].settlementRevision,revision);
  await t.change({voided:false,state:'in',completed:false});assert.equal(t.read().tickets,0);assert.equal(t.read().picks[0].settled,false);
  await t.change({state:'post',completed:true,result:'Home win'});assert.equal(t.read().balance,20);assert.equal(t.read().tickets,0);assert.equal(t.read().picks[0].status,'won');
  const total=t.read().ledger.reduce((n,l)=>n+l.amount,0);assert.equal(total,t.read().balance);assert.equal(t.read().ticketLedger.reduce((n,l)=>n+l.amount,0),t.read().tickets);
  console.log('PASS: score-only correction, win/loss reversal, cancellation refund, cancellation revoked, restored final, duplicates and balanced ledgers');
 }finally{t.db.close();}
 t=setup();try{
  await t.seed();let state=t.read();state.balance=0;t.wallet.save(t.id.owner,state);
  await t.change({result:'Away win'});state=t.read();assert.equal(state.balance,0);assert(state.picks[0].settlementReview);assert.equal(M.detail(state.picks[0]).kind,'pending');assert.equal(t.wallet.settlementStatus().total,1);
  await assert.rejects(()=>t.wallet.act(t.id,'redeem',{rewardId:'unused',requestId:'correction-review-test'}),/settlement_review_required/);
  const logCount=state.ledger.length;t.time(300001);await t.poll();assert.equal(t.read().ledger.length,logCount);
  state=t.read();state.balance=20;t.wallet.save(t.id.owner,state);t.time(300001);await t.poll();assert.equal(t.read().balance,0);assert(!t.read().picks[0].settlementReview);assert.equal(t.read().picks[0].status,'lost');
  console.log('PASS: spent reward enters visible review with no negative balance, no repeated debit, and atomic recovery');
 }finally{t.db.close();}
 t=setup();try{
  await t.seed();await t.change({voided:true});let state=t.read();state.tickets=0;t.wallet.save(t.id.owner,state);
  await t.change({voided:false,state:'post',completed:true,result:'Home win'});assert.equal(t.read().balance,0);assert.equal(t.read().tickets,0);assert(t.read().picks[0].settlementReview);
  state=t.read();state.tickets=1;t.wallet.save(t.id.owner,state);t.time(300001);await t.poll();assert.equal(t.read().balance,20);assert.equal(t.read().tickets,0);assert.equal(t.read().picks[0].status,'won');
  console.log('PASS: spent refunded ticket cannot create a negative ticket balance or duplicate reward');
 }finally{t.db.close();}
 t=setup();try{
  await t.seed();t.set({state:'in',completed:false});t.time(300001);await t.poll();assert.equal(t.read().balance,20);t.set({state:'post',completed:true});t.time(30001);await t.poll();assert.equal(t.read().balance,20);assert(!t.read().picks[0].resultCandidate);
  t.set({state:'post',completed:false});t.time(300001);await t.poll();assert.equal(t.read().balance,20,'unconfirmed/missing result cannot undo a verified settlement');
  t.set({completed:true,result:'Away win'});t.time(300001);await t.poll();const restarted=createWallet(t.S,{},t.options);t.time(30001);await Promise.all([restarted.settle({...t.id,A:restarted.engine()}),restarted.sweep()]);assert.equal(t.read().balance,0);assert.equal(t.read().picks[0].settlementRevision,1);
  console.log('PASS: transient retraction ignored, unknown results retained, persisted confirmation and idempotency survive restart');
 }finally{t.db.close();}
 t=setup();try{
  await t.seed();t.time(300001);let release,calls=0;
  t.handler(()=>++calls===1?new Promise(r=>{release=r;}):Promise.resolve({state:'post',completed:true,result:'Away win',hasDraw:true}));
  const old=t.poll();await Promise.resolve();await t.poll();release({state:'post',completed:true,result:'Home win',hasDraw:true});await old;
  assert(t.read().picks[0].resultCandidate,'older response must not overwrite the newer correction candidate');t.time(30001);await t.poll();assert.equal(t.read().balance,0);assert.equal(t.read().picks[0].settlementRevision,1);
  console.log('PASS: out-of-order source replies cannot erase a newer result or duplicate a correction');
 }finally{t.db.close();}
 t=setup();try{
  await t.seed();await t.change({completed:true,revoked:true,disruption:'revoked'});assert.equal(t.read().balance,0);assert.equal(t.read().picks[0].settled,false);assert.equal(M.detail(t.read().picks[0]).title,'Result withdrawn');
  await t.change({revoked:false,disruption:'',state:'post',completed:true});assert.equal(t.read().balance,20);assert.equal(t.read().tickets,0);
  console.log('PASS: explicit revoked result cannot award coins even with an inconsistent completion flag; confirmed restoration reconciles once');
 }finally{t.db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
