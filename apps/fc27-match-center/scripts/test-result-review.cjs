'use strict';
const assert=require('node:assert/strict'),{fixture}=require('./helpers/result-review-fixture.cjs'),{createWallet}=require('../local/wallet');
(async()=>{
 const f=fixture(),ownerKey='owner-test-key',adminKey='admin-test-key';const call=body=>f.as(body.key||ownerKey,()=>f.wallet.resultReviews.handle(body));
 try{
  const coins=await f.seed('coins');let p=await call({...coins,operation:'preview'});assert.equal(p.balance,5);assert.equal(p.expectedCoins,-20);assert.equal(p.waivedCoins,15);assert.equal(p.orders.length,1);assert(p.sourceVerified);assert(!p.canApply);
  await assert.rejects(()=>call({...coins,key:'invalid',operation:'preview'}),/unauthorized/);
  const admin=await call({...coins,key:adminKey,operation:'preview'});assert.equal(admin.canWaive,false);
  const body={...coins,operation:'resolve',mode:'waive',note:'核对订单确认已使用，站长登记豁免',confirm:true,token:p.token,requestId:'resolve-coins-0001'};
  await assert.rejects(()=>call({...body,key:adminKey}),/owner_required/);
  await assert.rejects(()=>call({...body,confirm:false}),/review_confirmation_required/);
  await assert.rejects(()=>call({...body,note:'短'}),/review_confirmation_required/);
  await assert.rejects(()=>call({...body,mode:'apply'}),/insufficient_for_correction/);
  f.down(true);await assert.rejects(()=>call(body),/review_source_unavailable/);assert.equal(f.state(coins.owner).balance,5);f.down(false);
  const current=f.matches.get(coins.matchId);current.result='Draw';await assert.rejects(()=>call(body),/review_result_changed/);current.result='Away win';
  let state=f.state(coins.owner);state.balance++;f.wallet.save(coins.owner,state);await assert.rejects(()=>call(body),/review_changed_refresh/);state.balance--;f.wallet.save(coins.owner,state);
  p=await call({...coins,operation:'preview'});body.token=p.token;
  const [a,b]=await Promise.all([call(body),call(body)]);assert.deepEqual(a,b);assert.equal(a.balance,0);assert.equal(a.adjustment.appliedCoins,-5);assert.equal(a.adjustment.waivedCoins,15);
  state=f.state(coins.owner);assert(!state.picks[0].settlementReview);assert.equal(state.picks[0].status,'lost');assert.equal(state.settlementReview,undefined);assert.equal(state.ledger.filter(x=>x.type==='settlement_correction').length,1);
  assert.equal(f.S.q.get('SELECT status FROM arena_orders').status,'pending','manual reconciliation cannot cancel/reissue an existing order');
  const restarted=createWallet(f.S,{},f.options);assert.deepEqual(await f.as(ownerKey,()=>restarted.resultReviews.handle(body)),a);
  await assert.rejects(()=>call({...body,note:'不同处理说明'}),/request_conflict/);await assert.rejects(()=>call({...body,requestId:'resolve-coins-0002'}),/review_closed/);
  f.time(300001);await restarted.settle({...coins.identity,A:restarted.engine()});assert.equal(f.state(coins.owner).balance,0,'automatic checks must not re-debit the waived shortfall');
  const tickets=await f.seed('tickets','tickets');p=await call({...tickets,operation:'preview'});assert.equal(p.expectedTickets,-1);assert.equal(p.waivedTickets,1);assert.equal(p.expectedCoins,20);
  const t=await call({...tickets,operation:'resolve',mode:'waive',note:'确认退回的预测券已用于另一场，登记豁免',confirm:true,token:p.token,requestId:'resolve-tickets-0001'});assert.equal(t.balance,20);assert.equal(t.tickets,0);assert.equal(t.adjustment.waivedTickets,1);assert.equal(f.state(tickets.owner).ticketLedger.filter(x=>x.type==='match_refund_correction').length,1);
  const retry=await f.seed('retry');const pendingOrder=f.state(retry.owner).redemptions[0];await f.refund(pendingOrder.orderId);assert.equal(f.state(retry.owner).balance,20,'cancelling an unissued order restores the actual spent coins');
  const rechecked=await call({...retry,key:adminKey,operation:'recheck'});assert.equal(rechecked.status,'resolved');assert.equal(f.state(retry.owner).balance,0);assert(!f.state(retry.owner).picks[0].settlementReview);
  const direct=await f.seed('direct-apply');state=f.state(direct.owner);state.balance=20;f.wallet.save(direct.owner,state);p=await call({...direct,key:adminKey,operation:'preview'});
  const applied=await call({...direct,key:adminKey,operation:'resolve',mode:'apply',note:'余额已恢复，按核验赛果正常冲正',confirm:true,token:p.token,requestId:'resolve-normal-0001'});assert.equal(applied.balance,0);assert.equal(applied.adjustment.mode,'apply');assert.equal(applied.adjustment.waivedCoins,0);
  assert.equal(f.audits.filter(x=>x.type==='arena.review.resolved').length,3);
  console.log('PASS: preview with real order/coin/ticket evidence; owner-only waiver, required confirmation/reason, stale balance/result rejection, source outage, concurrent/restarted idempotency, partial coin recovery, spent ticket waiver, retry recovery and audit. No production data or delivery modified.');
 }finally{f.db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
