'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const test=require('node:test');

test('public and admin listeners with simulated MMOEXP and gateway',async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-test-'));
 const servers=[];
 let database;
 t.after(()=>{for(const server of servers){server.closeAllConnections();server.close();} database?.close();fs.rmSync(temp,{recursive:true,force:true});});
 Object.assign(process.env,{P2_DATA_DIR:temp,APP_ORIGIN:'https://shop.example.test',MC_ADMIN_ORIGIN:'https://ops.example.test',
  MC_BOOTSTRAP_ADMIN_USERNAME:'test-owner',P2_TRUST_PROXY:'1',P2_LOGIN_MODE:'mmoexp'});
 const H=require('../local/http-security'), {passwordHash}=require('../local/admin-session');
 const password='test password only';
 process.env.MC_BOOTSTRAP_ADMIN_PASSWORD_HASH=await passwordHash(password);
 const secretFile=path.join(temp,'gateway.secret'), secret='x'.repeat(64);
 fs.writeFileSync(secretFile,secret,{mode:0o600});
 let time=Date.UTC(2026,11,3), valid=true, reads=0, posts=0, scenario='confirmed', currentBatch, lastOrder;
 let visibility='absent';
 const failures=[];
 const mock=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const reply=data=>H.json(res,200,{code:1,data});
  try{
   if(url.pathname==='/ajax/carnival/user'){
    reads++;
    const token=req.headers.cookie?.slice('ba-user-token='.length);
    const uid=token==='token-b'?202:101;
    return reply({logged_in:valid,uid,account:uid===101?'a@example.test':'b@example.test'});
   }
   assert.equal(req.headers['x-tools-caller'],'match-center');
   assert.equal(req.headers['x-tools-auth'],secret);
   assert.ok(req.headers['x-request-id']);
   assert.equal(req.headers.batoken,undefined);
   assert.equal(req.headers.cookie,undefined);
   assert.equal(req.headers.authorization,undefined);
   if(url.pathname.endsWith('Coupon/edit'))return reply({row:{id:7,status:scenario==='drift'?0:1,fetch_scene:4,site_id:266,
    mode_type:1,attain:10,reduce:2,time_effect:2,days:7,fetch_qty:1,limit_qty:500,repeat_qty:100,game_id:1327,type:1}});
   const receipt=()=>{
    const row={email:'a@example.test',member_coupon_id:0};
    const counters={success:0,total:1,processed:1,rows:[row],batch_no:currentBatch};
    if(['confirmed','foreign','pending'].includes(scenario)){
     counters.success=1;row.member_coupon_id=41;visibility=scenario==='foreign'?'foreign':'issued';
    }else if(scenario==='limit')counters.skipped_limit=1;
    else if(scenario==='pending_register')counters.pending_register=1;
    else if(scenario==='rejected')counters.failed=1;
    return counters;
   };
   if(url.pathname.endsWith('CouponGrant/import')){
    posts++;
    const body=await H.jsonBody(req);
    assert.equal(body.emails,'a@example.test');
    assert.equal(body.site_id,266);
    assert.equal(body.coupon_id,7);
    assert.match(body.grant_batch_no,/^MC_[A-Za-z0-9_-]{8,48}$/);
    currentBatch=body.grant_batch_no;
    if(scenario==='timeout'){return;}
    if(scenario==='pending')return reply({mode:'async',job_id:'job_1',batch_no:currentBatch});
    return reply(receipt());
   }
   if(url.pathname.endsWith('CouponGrant/jobStatus')){
    assert.equal(url.searchParams.get('job_id'),'job_1');
    return reply({...receipt(),job_id:'job_1'});
   }
   if(url.pathname.endsWith('MemberCoupon/index')){
    const field=url.searchParams.get('search[0][field]'), value=url.searchParams.get('search[0][val]');
    assert.equal(url.searchParams.get('search[0][operator]'),'=');
    if(field==='member_id')assert.equal(value,'101');
    const list=visibility==='absent'||field==='grant_batch_no'&&value!==currentBatch?[]:
      [{id:41,member_id:visibility==='foreign'?202:101,coupon_id:7,grant_batch_no:currentBatch}];
    return reply({list,total:list.length});
   }
   H.json(res,404,{error:'mock_route'});
  }catch(error){failures.push(error);H.json(res,500,{error:'mock_error'});}
 });
 async function bind(server){
  server.listen(0,'127.0.0.1');await once(server,'listening');
  servers.push(server);
  return 'http://127.0.0.1:'+server.address().port;
 }
 const origin=await bind(mock);
 const gateway=require('../local/gateway-client').createGateway({secretFile,origin,timeout:400});
 const provider=require('../local/mmoexp-provider').createProvider({url:origin+'/ajax/carnival/user',gateway});
 process.env.MC_UID_DAILY_LIMIT='30';
 const app=require('../serve').createApp({gateway,mainProvider:provider,now:()=>time,fetchUpstream:async()=>({body:'{"events":[]}'})});
 database=require('../local/store').open();
 const base=await bind(app.publicServer), adminBase=(await bind(app.adminServer))+'/mc-admin';
 const publicBase=base+H.base;
 const getCookie=r=>r.headers.get('set-cookie')?.split(';')[0];
 let adminCookie='',csrf='',publicCookie='';
 async function request(url,{body,cookie,headers={},...options}={}){
  const response=await fetch(url,{redirect:'manual',...options,method:body?'POST':'GET',
   headers:{...headers,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined});
  const type=response.headers.get('content-type')||'';
  return {status:response.status,headers:response.headers,data:type.startsWith('application/json')?await response.json():await response.text()};
 }
 function publicApi(route,body,overrides={}){
  return request(publicBase+'/api/'+route,{body,cookie:publicCookie,headers:{Origin:H.appOrigin,'X-MC-Main-Token':'token-a'},...overrides});
 }
 function adminApi(route,body,headers={}){
  return request(adminBase+'/api/'+route,{body,cookie:adminCookie,headers:{Origin:H.adminOrigin,'X-Admin-CSRF':csrf,...headers}});
 }
 for(const route of ['/admin/','/mc-admin/','/api/arena/admin/state','/api/rpc/admin_overview','/api/mail/send','/%61dmin/']){
  assert.equal((await request(publicBase+route)).status,404,route);
 }
 assert.equal((await request(base+'/mc-admin/')).status,404);
 assert.equal((await request(base+'/health')).status,404);
 const home=await request(publicBase+'/');
 assert.equal(home.status,200);
 assert.match(home.headers.get('content-security-policy'),/script-src 'self'/);
 assert.equal(home.headers.get('access-control-allow-origin'),null);
 assert.equal((await request(publicBase+'/assets/purify.js')).status,200);
 const board=await request(publicBase+'/api/board?p=soccer%2Feng.1&d=20261203,20261204');
 assert.equal(board.headers.get('x-accel-buffering'),'no');
 assert.equal(board.data.trim().split('\n').length,2);

 assert.equal((await request(adminBase+'/')).status,200);
 assert.equal((await adminApi('auth/session')).status,401);
 for(let i=0;i<5;i++)assert.equal((await adminApi('auth/login',{username:'test-owner',password:'incorrect'})).status,401);
 assert.equal((await adminApi('auth/login',{username:'test-owner',password})).status,401);
 assert.equal((await adminApi('auth/login',{username:'test-owner',password},{'CF-Connecting-IP':'192.0.2.1'})).status,401);
 time+=900001;
 async function login(){
  const r=await adminApi('auth/login',{username:'test-owner',password});
  assert.equal(r.status,200);
  assert.match(r.headers.get('set-cookie'),/Path=\/mc-admin; HttpOnly; Secure; SameSite=Strict/);
  adminCookie=getCookie(r);csrf=r.data.csrf;return r.data.admin;
 }
 let owner=await login();
 assert.equal((await adminApi('arena/admin/automation',{operation:'control',enabled:true},{'X-Admin-CSRF':''})).status,403);
 assert.equal((await adminApi('arena/admin/automation',{operation:'control',enabled:true},{Origin:'https://evil.example.test'})).status,403);
 assert.equal((await adminApi('arena/admin/automation',{operation:'control',enabled:true})).status,200);
 assert.equal((await adminApi('rpc/admin_clear_audit',{})).status,404);
 assert.equal((await adminApi('arena/admin/accounts-admin',{operation:'save',id:owner.id,expectedVersion:owner.authVersion,username:owner.username,
  password,role:'owner',active:true})).status,200);
 assert.equal((await adminApi('auth/session')).status,401);
 owner=await login();
 assert.equal((await publicApi('arena/state',undefined,{headers:{}})).status,401);
 assert.equal((await publicApi('arena/catalog',undefined,{headers:{}})).status,200);
 assert.equal((await publicApi('auth/request-code',{email:'a@example.test'})).status,403);
 const cookieOnly=await publicApi('auth/me',undefined,{cookie:'ba-user-token=token-a',headers:{}});
 const account=cookieOnly.data.account;
 publicCookie=getCookie(cookieOnly);
 assert.match(cookieOnly.headers.get('set-cookie'),new RegExp('Path='+H.base+'; HttpOnly; Secure; SameSite=Lax; Max-Age=900'));
 assert.equal((await publicApi('auth/me')).data.account.id,account.id);
 assert.equal((await publicApi('auth/me',undefined,{cookie:publicCookie+'; ba-user-token=token-b'})).data.error,'main_token_mismatch');
 assert.equal((await publicApi('auth/me',undefined,{headers:{'X-MC-Main-Token':'token-b'}})).data.error,'account_changed');
 let me=await publicApi('auth/me');publicCookie=getCookie(me);
 assert.equal(me.data.account.id,account.id);
 assert.equal((await publicApi('arena/state',undefined,{headers:{}})).status,401);
 me=await publicApi('auth/me');publicCookie=getCookie(me);
 valid=false;
 const beforeReads=reads;
 assert.equal((await publicApi('arena/daily',{})).status,401);
 assert.equal(reads,beforeReads+1);
 valid=true;
 me=await publicApi('auth/me');publicCookie=getCookie(me);
 const S=require('../local/store');
 await publicApi('arena/state');
 const wallet=S.q.get('SELECT state FROM arena_wallets WHERE owner=?','account:'+account.id);
 const balance=JSON.parse(wallet.state);balance.balance=1000;
 S.q.run('UPDATE arena_wallets SET state=? WHERE owner=?',JSON.stringify(balance),'account:'+account.id);
 const existing=(await adminApi('arena/admin/state',{})).data.rules;
 const reward={id:'discount',name:'Test coupon',kind:'coupon',enabled:true,stock:500,cost:10,couponType:'fixed',couponValue:2,minOrder:10,
  couponPolicyVersion:3,templateId:7,couponScene:'targeted',couponAutoIssue:true,couponSite:'mmoexp',
  claimLimit:500,userClaimLimit:100,validDays:7,couponScopes:[{gameName:'FC 27',gameId:1327,productTypes:[],categoryIds:[],serverIds:[]}]};
 const rules={...existing,couponEveryDays:0,couponMonthlyLimit:100,rewards:[reward]};
 assert.equal((await adminApi('arena/admin/rules',{rules})).status,200);
 const vm=require('node:vm'),context={};context.window=context;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/assets/arena-store.js'),'utf8'),context);
 const displayed=(await publicApi('arena/catalog')).data.rules.rewards[0];
 const quote=context.ArenaStore.rewardQuote(displayed);
 const orderBody=requestId=>({rewardId:'discount',requestId,rewardQuote:quote,accountId:account.id,uid:202,email:'b@example.test'});
 assert.equal((await publicApi('arena/redeem',{...orderBody('stale-quote'),rewardQuote:'obsolete'})).status,409);
 async function settled(id,state){
  for(let i=0;i<120;i++){
   const row=S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',id);
   if(row?.state===state)return row;
   await new Promise(r=>setTimeout(r,10));
  }
  assert.fail('expected '+state+' for '+id+' got '+JSON.stringify(S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',id)));
 }
 const [first,retry]=await Promise.all([publicApi('arena/redeem',orderBody('same-request')),publicApi('arena/redeem',orderBody('same-request'))]);
 assert.equal(first.status,200,JSON.stringify(first.data));
 assert.equal(retry.data.result.orderId,first.data.result.orderId);
 await settled(first.data.result.orderId,'issued');
 assert.equal(posts,1);
 assert.equal((await publicApi('arena/state')).data.state.balance,990);
 assert.equal((await publicApi('arena/state')).data.state.redemptions[0].memberCouponId,'41');
 for(const [mode,state] of [['pending','pending'],['foreign','uncertain'],['timeout','uncertain'],['drift','precheck_paused'],
   ['limit','failed_refundable'],['pending_register','failed_refundable'],['rejected','failed_refundable'],['unknown','uncertain']]){
  scenario=mode;visibility='absent';
  const prior=posts;
  const response=await publicApi('arena/redeem',orderBody('scenario-'+mode));
  assert.equal(response.status,200,JSON.stringify(response.data));
  lastOrder=response.data.result.orderId;
  await settled(lastOrder,state);
  assert.equal(posts,prior+(mode==='drift'?0:1));
  if(mode==='pending'){time+=30001;await app.wallet.automation.run();await settled(lastOrder,'issued');}
  if(mode==='unknown'){
   visibility='issued';
   assert.equal((await adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder})).data.state,'issued');
   await settled(lastOrder,'issued');
  }
  if(mode==='foreign')assert.equal((await adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder})).data.state,'uncertain');
  if(mode==='timeout'){
   await app.wallet.automation.run();assert.equal(posts,prior+1);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,409);
   const reconcile=await adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder});
   assert.equal(reconcile.data.refundEligible,true);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,409);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,note:'Verified absent in original batch'})).status,200);
  }
  if(mode==='drift'){
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,200);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,409);
  }
 }
 assert.equal((await publicApi('arena/state')).data.state.balance,930);
 assert.deepEqual(failures,[]);

});
