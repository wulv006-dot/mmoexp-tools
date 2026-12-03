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
   await assert.rejects(worker.refund(orderId,'Fixture note',()=>{}),/refund_not_permitted/);
   S.q.run('UPDATE arena_coupon_dispatch SET submitted_at=?,first_empty_at=?,last_empty_at=? WHERE order_id=?',
    time-25*3600000,time-2*3600000,time-3600000,orderId);
   await assert.rejects(worker.refund(orderId,'Fixture note',()=>{}),/refund_not_permitted/);
  }
 }
 assert.equal(count,720);
});

test('initial grant rejects an outer batch conflict for success, failure and queue receipts',async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-grant-binding-'));
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const secretFile=path.join(temp,'caller-key');
 fs.writeFileSync(secretFile,'x'.repeat(64),{mode:0o600});
 const order={recipientEmail:'fixture@example.test',recipient_uid:'101',templateId:7};
 const batch='MC_fixture';
 let envelope;
 const gateway=createGateway({secretFile,fetcher:async(_,init)=>init.method==='POST'
  ?Response.json(envelope,{headers:{'x-gate-submission':'submitted'}})
  :Response.json({code:1,data:{rows:[{id:42,member_id:101,coupon_id:7,grant_batch_no:batch}],total:1}})});
 const issuer=createMmoexpIssuer(gateway);
 const row={email:order.recipientEmail};
 for(const [outcome,expected] of [
  [{success:1,rows:[{...row,member_coupon_id:42}]},'issued'],
  [{success:0,failed:1,rows:[row]},'failed_refundable'],
  [{mode:'async',job_id:'fixture_job'},'pending']
 ]){
  envelope={code:1,batch_no:batch,data:outcome};
  assert.equal((await issuer.issue(order,batch)).state,expected);
  envelope.batch_no='MC_other';
  const conflict=await issuer.issue(order,batch);
  assert.equal(conflict.state,'uncertain',expected);
  assert.equal(conflict.jobReceiptIssue.binding,'conflict');
  envelope={code:1,batch_no:batch,data:{...outcome,batch_no:'MC_other'}};
  assert.equal((await issuer.issue(order,batch)).state,'uncertain',expected);
 }
 envelope={code:1,job_id:'other_job',data:{mode:'async',job_id:'fixture_job'}};
 assert.deepEqual(await issuer.issue(order,batch),{state:'uncertain',reason:'job_unqueryable',job:'!unqueryable'});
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

test('2916 jobStatus combinations require a bound envelope and a definite outcome',async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-job-receipts-'));
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const secretFile=path.join(temp,'caller-key');
 fs.writeFileSync(secretFile,'x'.repeat(64),{mode:0o600});
 const order={recipientEmail:'fixture@example.test',recipient_uid:'101',templateId:7};
 const batch='MC_fixture-job',job='original_job';
 const coupon={id:42,member_id:101,coupon_id:7,grant_batch_no:batch};
 let receipt;
 const gateway=createGateway({secretFile,fetcher:async(url,init)=>{
  if(url.pathname.endsWith('/jobStatus')){
   assert.equal(init.method,'GET');
   assert.equal(url.searchParams.toString(),'job_id='+job);
   return Response.json(receipt);
  }
  assert.ok(url.pathname.endsWith('MemberCoupon/index'));
  return Response.json({code:1,data:{rows:[coupon],total:1}});
 }});
 const issuer=createMmoexpIssuer(gateway);
 const row={email:order.recipientEmail};
 const shapes=[
  {},
  {success:0,failed:1,rows:[row]},
  {success:0,pending_register:1,rows:[row]},
  {success:1,rows:[{...row,member_coupon_id:42}]},
  {success:0,failed:1,skipped_limit:1,rows:[row]},
  {success:0,failed:1,rows:[{email:'other@example.test'}]}
 ];
 const statuses=[undefined,'running','pending','completed','failed','unexpected'];
 const ids=[undefined,job,'other_job'],batches=[undefined,batch,'MC_other'];
 let count=0;
 for(const outerJob of ids) for(const innerJob of ids)
 for(const outerBatch of batches) for(const innerBatch of batches)
 for(const status of statuses) for(const [shape,outcome] of shapes.entries()){
  receipt={code:1,job_id:outerJob,batch_no:outerBatch,
   data:{job_id:innerJob,batch_no:innerBatch,status,...outcome}};
  const result=await issuer.poll(order,batch,job);
  const conflict=outerJob==='other_job'||innerJob==='other_job'||outerBatch==='MC_other'||innerBatch==='MC_other';
  const unbound=conflict||outerJob===undefined&&innerJob===undefined;
  const expected=unbound?'uncertain':
   shape===0&&['running','pending'].includes(status)?'pending':
   shape===1&&['completed','failed'].includes(status)?'failed_refundable':
   shape===2&&['completed','failed'].includes(status)?'hold_pending_register':
   shape===3&&[undefined,'completed'].includes(status)?'issued':'uncertain';
  assert.equal(result.state,expected,JSON.stringify(receipt));
  assert.equal(result.job,job);
  assert.equal(result.jobReceiptIssue?.binding,unbound?(conflict?'conflict':'job_id_missing'):undefined);
  count++;
 }
 assert.equal(count,2916);
});

test('historical unqueryable dispatch migration syncs orders and wallet and is idempotent across restarts',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-migration-'));
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const {execFileSync}=require('node:child_process');
 const run=source=>execFileSync(process.execPath,['-e',source],{
  cwd:path.join(__dirname,'..'),env:{...process.env,P2_DATA_DIR:temp}
 });
 const setup=`
  const assert=require('node:assert/strict');
  const S=require('./local/store'),{createWallet}=require('./local/wallet');
  const db=S.open(),owner='account:fixture',ids=['legacy-pending','legacy-partial','legacy-missing'];
 `;
 run(setup+`
  const wallet=createWallet(S,{});
  const redemptions=ids.map(orderId=>({orderId,status:'pending',couponStatus:'pending',kind:'coupon',cost:10}));
  wallet.save(owner,{balance:20,redemptions,ticketVersion:1,ticketLedger:[]});
  for(const [index,order] of redemptions.entries()){
   const id=order.orderId;
   S.q.run('INSERT INTO arena_orders VALUES(?,?,?,?,?,?)',id,owner,'fixture','pending',JSON.stringify(order),0);
   S.q.run('INSERT INTO arena_coupon_dispatch(order_id,batch,state,job_id,reason) VALUES(?,?,?,?,?)',
    id,'MC_'+id,index===1?'uncertain':'pending',index===2?null:'x'.repeat(65),index===1?'job_unqueryable':null);
  }
  db.close();
 `);
 const check=setup+`
  createWallet(S,{});
  const wallet=S.q.get('SELECT state,version FROM arena_wallets WHERE owner=?',owner);
  assert.equal(wallet.version,4);
  assert.equal(JSON.parse(wallet.state).balance,20);
  for(const id of ids){
   const row=S.q.get('SELECT status,data FROM arena_orders WHERE id=?',id);
   assert.equal(row.status,'pending');
   assert.equal(JSON.parse(row.data).couponStatus,'uncertain');
   assert.equal(JSON.parse(wallet.state).redemptions.find(order=>order.orderId===id).couponStatus,'uncertain');
   const dispatch=S.q.get('SELECT state,reason,next_at FROM arena_coupon_dispatch WHERE order_id=?',id);
   assert.deepEqual({...dispatch},{state:'uncertain',reason:'job_unqueryable',next_at:0});
  }
  assert.equal(S.q.get("SELECT count(*) n FROM admin_audit WHERE action='coupon.job_unqueryable_migrated'").n,3);
  db.close();
 `;
 run(check);
 run(check);
});

test('precheck treats limit_qty 0 as unlimited and only exhausts positive limits',async()=>{
 const base={id:7,status:1,type:1,fetch_scene:4,site_id:266,mode_type:1,attain:10,reduce:2,time_effect:2,days:7,
  repeat_qty:100,game_id:1327,product_type:0,scope_bindings:'',is_open:0,param_code:'',jump_url:'',goods_id:0};
 const order=limit=>({templateId:7,couponType:'fixed',couponValue:2,minOrder:10,userClaimLimit:100,claimLimit:limit,
  validDays:7,gameId:1327});
 const check=(limit,fetched,orderLimit=limit)=>createMmoexpIssuer({template:async()=>({row:{...base,limit_qty:limit,fetch_qty:fetched}})})
  .precheck(order(orderLimit));
 assert.equal(await check(0,0),true);
 assert.equal(await check(0,999999),true);
 assert.equal(await check(5,4),true);
 assert.equal(await check(5,5),false);
 assert.equal(await check(-1,0,-1),false);
 assert.equal(await check('x',0,0),false);
});
