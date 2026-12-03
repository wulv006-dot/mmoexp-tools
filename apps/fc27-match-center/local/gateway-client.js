'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');

function createGateway({secretFile=process.env.MC_GATEWAY_SECRET_FILE,caller=process.env.MC_GATEWAY_CALLER||'match-center',
 origin='http://127.0.0.1:18912',fetcher=fetch,timeout=100000}={}){
 if(!secretFile) return null;
 const fd=fs.openSync(secretFile,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 let secret;
 try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile()||stat.size>256||(process.platform!=='win32'&&(stat.mode&0o777)!==0o600)) throw Error('invalid_gateway_secret_file');
  secret=fs.readFileSync(fd,'utf8').trim();
 }finally{fs.closeSync(fd);}
 if(!/^[\x21-\x7e]{43,128}$/.test(secret)||!/^[a-z0-9_-]{1,48}$/.test(caller)) throw Error('invalid_gateway_credentials');
 async function call(path,query,body,requestId=crypto.randomUUID(),deadline=timeout){
  const url=new URL(path,origin);
  for(const [k,v] of Object.entries(query||{})) url.searchParams.set(k,String(v));
  const headers={'X-Tools-Caller':caller,'X-Tools-Auth':secret,'X-Request-Id':requestId};
  if(body) headers['Content-Type']='application/json';
  const response=await fetcher(url,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(deadline)});
  if(body){
   const submission=response.headers.get('x-gate-submission');
   if(submission==='not_submitted') return {submission};
   if(submission!=='submitted'||!response.ok) return {submission:'unknown'};
  }
  if(!response.ok) throw Error('gateway_http_'+response.status);
  const result=await response.json();
  if(result?.code!==1||!result.data||typeof result.data!=='object') throw Error('gateway_unconfirmed');
  return body?{submission:'submitted',data:result.data}:result.data;
 }
 function search(field,value,limit){
  return {limit,'search[0][field]':field,'search[0][val]':value,'search[0][operator]':'='};
 }
 return {
  template:id=>call('/admin/market.Coupon/edit',{id}),
  catalog:({page=1,limit=20}={})=>call('/admin/market.Coupon/index',{page,limit}),
  grant:({templateId,batch,email})=>call('/admin/market.CouponGrant/import',null,{site_id:266,coupon_id:templateId,grant_batch_no:batch,emails:email},batch),
  job:job_id=>call('/admin/market.CouponGrant/jobStatus',{job_id}),
  byMember:uid=>call('/admin/user.MemberCoupon/index',search('member_id',uid,20)),
  byBatch:batch=>call('/admin/user.MemberCoupon/index',search('grant_batch_no',batch,20)),
  member:uid=>call('/admin/user.Member/index',search('id',uid,1),undefined,undefined,Math.min(timeout,5000))
 };
}
module.exports={createGateway};
