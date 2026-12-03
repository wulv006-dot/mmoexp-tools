'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const test=require('node:test');
const {createGateway}=require('../local/gateway-client');
const {createMmoexpIssuer}=require('../local/mmoexp-issuer');
const {gatewayRows}=require('../local/gateway-rows');

test('720 receipt combinations preserve possible grants and never resubmit',async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-receipts-'));
 process.env.P2_DATA_DIR=temp;
 const S=require('../local/store');
 const db=S.open();
 S.q.exec('CREATE TABLE arena_orders(id TEXT PRIMARY KEY, owner TEXT, reward_id TEXT, status TEXT, data TEXT, created_at INTEGER)');
 t.after(()=>{db.close();fs.rmSync(temp,{recursive:true,force:true});});
 const secretFile=path.join(temp,'test-secret');
 fs.writeFileSync(secretFile,'x'.repeat(64),{mode:0o600});
 const email='fixture@example.test';
 const outcomes=[
  null,{failed:1},{pending_register:1},{success:1},
  {failed:1,skipped_limit:1},{mode:'async'}
 ];
 const jobs=[undefined,'job_1','x'.repeat(64),'x'.repeat(65),''];
 const headers=[null,'submitted','not_submitted','unknown','other','submitted, submitted'];
 const statuses=[200,201,400,502];
 let response, posts=0;
 const time=Date.UTC(2026,11,3);
 const gateway=createGateway({secretFile,fetcher:async(_,init)=>{
  assert.equal(init.method,'POST');
  posts++;
  return response;
 }});
 const issuer=createMmoexpIssuer(gateway);
 const worker=require('../local/automation').createAutomation(S,{
  syncCoupon(){},
  refundCoupon(id){S.q.run("UPDATE arena_orders SET status='cancelled' WHERE id=?",id);}
 },{issuer:{...issuer,precheck:async()=>true,lookup:async()=>({state:'absent'})},
  now:()=>time,uidLimit:1000,templateLimit:1000});
 worker.setEnabled(true);
 let count=0;
 for(const header of headers) for(const status of statuses) for(const outcome of outcomes) for(const job_id of jobs){
  const orderId='fixture-'+String(++count).padStart(4,'0');
  const batch='MC_'+orderId;
  const row={email,member_coupon_id:outcome?.success?42:0};
  const data=outcome?{success:0,rows:outcome.mode?[]:[row],batch_no:batch,...outcome}:undefined;
  const receipt=data?{code:1,data:{...data,job_id}}:{code:0,job_id};
  const httpHeaders=header?{'x-gate-submission':header}:{};
  response=new Response(JSON.stringify(receipt),{status,headers:httpHeaders});
  const order={orderId,recipientEmail:email,recipient_uid:'1',templateId:7,couponAutoIssue:true,couponScene:'targeted'};
  worker.reserve(order);
  S.q.run('INSERT INTO arena_orders VALUES(?,?,?,?,?,?)',orderId,'fixture','discount','pending',JSON.stringify(order),time);
  const previous=posts;
  await worker.run();
  await worker.run();
  assert.equal(posts,previous+1,orderId);
  const dispatch=S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',orderId);
  if(job_id!==undefined) assert.ok(dispatch.job_id,orderId);
  if(job_id!==undefined||outcome?.success||outcome?.pending_register||outcome?.mode==='async'){
   // The immediate path and the matured no-job path must both refuse.
   await assert.rejects(worker.refund(orderId,'Fixture note',()=>{}),/refund_not_permitted|cancellation_evidence_required/);
   S.q.run('UPDATE arena_coupon_dispatch SET submitted_at=?,first_empty_at=?,last_empty_at=? WHERE order_id=?',
    time-25*3600000,time-2*3600000,time-3600000,orderId);
   await assert.rejects(worker.refund(orderId,'Fixture note',()=>{}),/refund_not_permitted|cancellation_evidence_required/);
  }
 }
 assert.equal(count,720);
});

test('total accepts only integers or omission',()=>{
 for(const total of [[0],'0',-1,0.5,null,{},false]){
  assert.throws(()=>gatewayRows({rows:[],total},'grant_batch_no','MC_fixture',20),/gateway_lookup_count_unconfirmed/);
 }
 for(const total of [0,undefined]) assert.deepEqual(gatewayRows({rows:[],total},'grant_batch_no','MC_fixture',20),[]);
});

test('post-refund lookup keeps positive matches and duplicate batch records',async()=>{
 const batch='MC_fixture',order={recipient_uid:'1',templateId:7};
 let rows=[{id:42,member_id:1,coupon_id:7,grant_batch_no:batch}];
 const issuer=createMmoexpIssuer({byBatch:async()=>({rows})});
 assert.deepEqual(await issuer.lookup(order,batch,{watch:true}),{state:'issued',id:'42',duplicate:false});
 rows.push({id:43,member_id:2,coupon_id:7,grant_batch_no:batch});
 assert.deepEqual(await issuer.lookup(order,batch,{watch:true}),{state:'issued',id:'42',duplicate:true});
 rows=[{id:43,member_id:2,coupon_id:7,grant_batch_no:batch},{id:44,member_id:3,coupon_id:7,grant_batch_no:batch}];
 assert.equal((await issuer.lookup(order,batch,{watch:true})).state,'duplicate_batch');
});
