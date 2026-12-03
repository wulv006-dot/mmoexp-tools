'use strict';
const assert=require('node:assert/strict');
const {execFileSync,fork}=require('node:child_process');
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

test('match-center requests pass the PR #5 gateway with a loopback upstream', {timeout:15000},async t=>{
 const ref=process.env.MC_TEST_GATEWAY_REF||'origin/codex/tools-hmac-gate';
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-gateway-contract-'));
 let child;
 const calls=[];
 const upstream=http.createServer(async(req,res)=>{
  for await(const chunk of req) void chunk;
  calls.push(req.url);
  res.end(JSON.stringify({code:1,data:{rows:[],total:0}}));
 });
 t.after(async()=>{
  if(child?.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit');}
  if(upstream.listening){upstream.closeAllConnections();await new Promise(resolve=>upstream.close(resolve));}
  fs.rmSync(temp,{recursive:true,force:true});
 });
 for(const name of ['gate.mjs','policy.mjs']){
  fs.writeFileSync(path.join(temp,name),execFileSync('git',['show',ref+':infra/tools-hmac-gate/'+name]));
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
});
