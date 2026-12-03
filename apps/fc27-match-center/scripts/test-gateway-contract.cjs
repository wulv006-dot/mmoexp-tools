'use strict';
const assert=require('node:assert/strict');
const {fork}=require('node:child_process');
const {createHash,randomBytes}=require('node:crypto');
const {once}=require('node:events');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const test=require('node:test');
const {createGateway}=require('../local/gateway-client');
const {validGrantEmail,validJobId}=require('../local/gateway-policy');

test('match-center uses the main gateway and binds job outcomes to the original task', {timeout:15000},async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-gateway-contract-'));
 let child,db;
 const calls=[];
 let jobReceipt;
 const upstream=http.createServer(async(req,res)=>{
  for await(const chunk of req) void chunk;
  calls.push(req.url);
  res.end(JSON.stringify(req.url.startsWith(jobPath)&&jobReceipt||{code:1,data:{rows:[],total:0}}));
 });
 t.after(async()=>{
  if(child?.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}
  if(upstream.listening){upstream.closeAllConnections();await new Promise(resolve=>upstream.close(resolve));}
  db?.close();
  fs.rmSync(temp,{recursive:true,force:true});
 });
 for(const name of ['gate.mjs','policy.mjs']){
  fs.copyFileSync(path.resolve(__dirname,'../../../infra/tools-hmac-gate',name),path.join(temp,name));
 }
 const {targetFor,validateGrant}=await import(pathToFileURL(path.join(temp,'policy.mjs')));
 const secret=randomBytes(32).toString('hex');
 const secretFile=path.join(temp,'caller-key');
 fs.writeFileSync(secretFile,secret,{mode:0o600});
 const routes=['GET /admin/market.Coupon/edit','GET /admin/market.Coupon/index',
  'GET /admin/market.CouponGrant/jobStatus','GET /admin/user.MemberCoupon/index',
  'GET /admin/user.Member/index','POST /admin/market.CouponGrant/import'];
 const caller={id:'match-center',keySha256:createHash('sha256').update(Buffer.from(secret,'hex')).digest('hex'),couponIds:[7],routes};
 const batch='MC_fixture-1234',email='fixture@example.test';
 const grant={site_id:266,coupon_id:7,grant_batch_no:batch};
 for(const emails of [email,'A+1/z@a-b.example','a@bad_domain.invalid','a..b@example.test','a@-bad.example',
  'a@example.test ','a@b','a@b.example\n','a@a@b.example','x'.repeat(64)+'@a.test',
  'x'.repeat(65)+'@a.test','a@'+'x'.repeat(64)+'.test',null,1]){
  assert.equal(validGrantEmail(emails),validateGrant({...grant,emails},{couponIds:new Set([7])}),JSON.stringify(emails));
 }
 const jobPath='/admin/market.CouponGrant/jobStatus';
 for(const job of ['job_1-x','x'.repeat(64),'x'.repeat(65),'','bad/value','a\n','é']){
  const query=jobPath+'?'+new URLSearchParams({job_id:job});
  let allowed;
  try{allowed=Boolean(targetFor('GET',query,{routes:new Set(routes)}));}catch{allowed=false;}
  assert.equal(validJobId(job),allowed,JSON.stringify(job));
 }
 upstream.listen(0,'127.0.0.1');
 await once(upstream,'listening');
 const launcher=path.join(temp,'start.mjs');
 fs.writeFileSync(launcher,`
import {createGate} from './gate.mjs';
process.on('message',options=>{
 const server=createGate({...options,testMode:true});
 server.listen(0,'127.0.0.1',()=>process.send(server.address().port));
});`);
 child=fork(launcher,[],{stdio:['ignore','ignore','inherit','ipc']});
 const listening=once(child,'message');
 child.send({config:{callers:[caller]},auditDir:path.join(temp,'audit'),
  upstream:'http://127.0.0.1:'+upstream.address().port});
 const [port]=await Promise.race([listening,once(child,'exit').then(([code])=>{throw Error('Gateway exited: '+code);})]);
 const gateway=createGateway({secretFile,origin:'http://127.0.0.1:'+port,timeout:3000});
 await gateway.template(7);
 await gateway.catalog();
 await gateway.job('x'.repeat(64));
 await gateway.byMember('101');
 await gateway.byBatch(batch);
 await gateway.member('101');
 assert.equal((await gateway.grant({templateId:7,batch,email})).submission,'submitted');
 assert.equal(calls.length,7);
 process.env.P2_DATA_DIR=temp;
 const S=require('../local/store');
 db=S.open();
 S.q.exec('CREATE TABLE arena_orders(id TEXT PRIMARY KEY, owner TEXT, reward_id TEXT, status TEXT, data TEXT, created_at INTEGER)');
 const {createAutomation}=require('../local/automation');
 const {createMmoexpIssuer}=require('../local/mmoexp-issuer');
 const issuer=createMmoexpIssuer(gateway);
 let time=Date.now();
 const automation=createAutomation(S,{syncCoupon(){},refundCoupon(){assert.fail('unexpected refund');}},
  {issuer,now:()=>time,uidLimit:100,templateLimit:100});
 automation.setEnabled(true);
 for(const via of ['worker','owner']){
  for(const ids of [{outer:'foreign_job'},{},{outer:'job_1',inner:'foreign_job'},
   {outer:'job_1',batch:'foreign_batch'},{outer:'job_1'},{inner:'job_1'}]){
   const orderId='fixture-'+calls.length;
   const originalBatch='MC_'+orderId;
   const order={orderId,status:'pending',recipientEmail:email,recipient_uid:'101',templateId:7,couponAutoIssue:true,couponScene:'targeted'};
   automation.reserve(order);
   S.q.run('INSERT INTO arena_orders VALUES(?,?,?,?,?,?)',orderId,'fixture','discount','pending',JSON.stringify(order),time);
   S.q.run('INSERT INTO arena_coupon_dispatch(order_id,batch,state,job_id) VALUES(?,?,?,?)',
    orderId,originalBatch,via==='worker'?'pending':'uncertain','job_1');
   jobReceipt={code:1,job_id:ids.outer,batch_no:ids.batch,
    data:{job_id:ids.inner,status:'failed',success:0,failed:1,rows:[{email}]}};
   if(via==='worker') await automation.run();
   else await automation.reconcile(orderId,()=>{});
   const row=S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',orderId);
   const bound=(ids.outer==='job_1'||ids.inner==='job_1')&&!ids.batch&&ids.inner!=='foreign_job';
   assert.equal(row.state,bound?'failed_refundable':'uncertain',JSON.stringify({via,ids}));
   assert.equal(row.job_id,'job_1');
   assert.equal(calls.at(-1),jobPath+'?job_id=job_1');
   if(!bound){
    assert.ok(row.job_receipt_issue);
    assert.doesNotMatch(row.job_receipt_issue,/foreign_job|foreign_batch|example/);
    const audit=S.q.get("SELECT detail FROM admin_audit WHERE action='coupon.uncertain' ORDER BY id DESC LIMIT 1");
    assert.equal(JSON.parse(audit.detail).orderId,orderId);
    assert.deepEqual(JSON.parse(audit.detail).jobReceiptIssue,JSON.parse(row.job_receipt_issue));
    await assert.rejects(automation.refund(orderId,'Fixture note',()=>{},'Fixture cancellation'),/refund_not_permitted/);
    jobReceipt={code:1,job_id:'job_1',data:{status:'running'}};
    await automation.reconcile(orderId,()=>{});
    assert.equal(S.q.get('SELECT state FROM arena_coupon_dispatch WHERE order_id=?',orderId).state,'uncertain');
    jobReceipt={code:1,job_id:'job_1',data:{status:'failed',success:0,failed:1,rows:[{email}]}};
    if(via==='worker'){time+=30000;await automation.run();}
    else await automation.reconcile(orderId,()=>{});
    assert.equal(S.q.get('SELECT state FROM arena_coupon_dispatch WHERE order_id=?',orderId).state,'failed_refundable');
   }
  }
 }
});
