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
  MC_BOOTSTRAP_ADMIN_USERNAME:'test-owner',P2_TRUSTED_PROXIES:'127.0.0.1,::1',P2_CLIENT_IP_HEADER:'x-real-ip',P2_LOGIN_MODE:'mmoexp'});
 const H=require('../local/http-security'), {passwordHash}=require('../local/admin-session');
 const password='test password only';
 process.env.MC_BOOTSTRAP_ADMIN_PASSWORD_HASH=await passwordHash(password);
 const secretFile=path.join(temp,'gateway.secret'), secret='x'.repeat(64);
 fs.writeFileSync(secretFile,secret,{mode:0o600});
 let time=Date.UTC(2026,11,3), valid=true, reads=0, posts=0, scenario='confirmed', currentBatch, lastOrder;
 let visibility='absent',batchReads=0,jobReads=0,lookupShape='list',accountEmail='a@example.test';
 const failures=[];
 const mock=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const reply=data=>H.json(res,200,{code:1,data});
  try{
   if(url.pathname==='/ajax/carnival/user'){
    reads++;
    const token=req.headers.cookie?.slice('ba-user-token='.length);
    const uid=token==='token-b'?202:101;
    return reply({logged_in:valid,uid,account:uid===101?accountEmail:'b@example.test'});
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
    if(['confirmed','foreign','pending','rows'].includes(scenario)){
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
    if(scenario==='timeout'||scenario==='refund-watch'){return;}
    if(scenario==='disconnect'){req.socket.destroy();return;}
    if(scenario==='not-submitted') {
     res.setHeader('X-Gate-Submission','not_submitted');
     return H.json(res,500,{code:0});
    }
    if(scenario==='missing-header')return reply({...receipt(),failed:1});
    if(['unknown-header','invalid-header','duplicate-header'].includes(scenario)){
     res.setHeader('X-Gate-Submission',{'unknown-header':'unknown','invalid-header':'other','duplicate-header':['submitted','submitted']}[scenario]);
     return reply({...receipt(),failed:1});
    }
    res.setHeader('X-Gate-Submission','submitted');
    if(scenario==='submitted-500')return H.json(res,500,{code:1,data:{...receipt(),failed:1}});
    if(scenario==='bad-json'){res.writeHead(200);return res.end('{');}
    if(scenario==='conflict')return reply({...receipt(),skipped_limit:1,failed:1});
    if(scenario==='job-conflict')return reply({...receipt(),skipped_limit:1,failed:1,job_id:'job_1'});
    if(scenario==='job-too-long')return reply({mode:'async',job_id:'a'.repeat(65)});
    if(scenario==='pending'||scenario==='pending-failed')return reply({mode:'async',job_id:'job_1',batch_no:currentBatch});
    return reply(receipt());
   }
   if(url.pathname.endsWith('CouponGrant/jobStatus')){
    assert.equal(url.searchParams.get('job_id'),'job_1');
    jobReads++;
    if(scenario==='pending-failed'){
     return reply({...receipt(),failed:1,job_id:'job_1',status:jobReads===2?'unexpected':'completed'});
    }
    return reply({...receipt(),job_id:'job_1'});
   }
   if(url.pathname.endsWith('MemberCoupon/index')){
    const field=url.searchParams.get('search[0][field]'), value=url.searchParams.get('search[0][val]');
    assert.equal(url.searchParams.get('search[0][operator]'),'=');
    if(field==='grant_batch_no')batchReads++;
    if(field==='member_id')assert.equal(value,'101');
    const list=visibility==='duplicates'?[202,203].map(uid=>({id:uid,member_id:uid,coupon_id:7,grant_batch_no:value})):visibility==='absent'||field==='grant_batch_no'&&value!==currentBatch?[]:
      [{id:41,member_id:visibility==='foreign'?202:101,coupon_id:7,grant_batch_no:currentBatch}];
    const shape=lookupShape==='rows'?{rows:list}:lookupShape==='both'?{list,rows:list}:lookupShape==='conflict'?{list,rows:[{}]}:{list};
    if(lookupShape==='bad-total')return reply({rows:[],total:[0]});
    if(lookupShape==='no-total')return reply({rows:list});
    return reply({...shape,total:list.length});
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
 process.env.MC_TEMPLATE_DAILY_LIMIT='50';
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
 assert.equal((await publicApi('auth/me',undefined,{headers:{'X-MC-Main-Token':''}})).status,400);
 assert.equal((await publicApi('auth/me',undefined,{headers:{'X-MC-Main-Token':['token-a','token-a']}})).status,400);
 assert.equal((await publicApi('auth/me',undefined,{cookie:publicCookie+'; ba-user-token='})).status,400);
 assert.equal((await publicApi('auth/me',undefined,{cookie:publicCookie+'; ba-user-token=token-a; ba-user-token=token-a'})).status,400);
 assert.equal((await publicApi('auth/me',undefined,{cookie:publicCookie+'; ba-user-token=token-b'})).data.error,'main_token_mismatch');
 assert.equal((await publicApi('auth/me',undefined,{headers:{'X-MC-Main-Token':'token-b'}})).data.error,'account_changed');
 assert.equal((await publicApi('arena/daily',{accountId:account.id})).status,409);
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
 time+=900001;
 valid=false;
 assert.equal((await publicApi('auth/me')).data.account,null);
 valid=true;
 me=await publicApi('auth/me');publicCookie=getCookie(me);
 owner=await login();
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
 const fixtureImage=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXKkAAAAASUVORK5CYII=','base64');
 const upload=await adminApi('rpc/admin_upload_ad',{p_mime:'image/png',p_data:fixtureImage.toString('base64')});
 assert.equal(upload.status,200);
 const ads=Object.fromEntries(['fc','nba','ncaaf','nfl'].map(id=>[id,{title:id,href:'https://example.test/'}]));
 ads.fc.imageUrl=upload.data.url;
 ads.nfl.imageUrl='/assets/ad-nfl.png';
 ads.nba.imageUrl='https://example.test/banner.png';
 assert.equal((await adminApi('rpc/admin_save_ads',{p_ads:ads})).status,200);
 const publicAds=(await publicApi('rpc/site_config_public',{})).data.data.ads;
 assert.equal(publicAds.fc.imageUrl,upload.data.url);
 assert.equal(publicAds.nfl.imageUrl,'assets/ad-nfl.png');
 assert.equal(publicAds.nba.imageUrl,ads.nba.imageUrl);
 const image=await fetch(publicBase+'/'+publicAds.fc.imageUrl);
 assert.equal(image.status,200);
 assert.deepEqual(Buffer.from(await image.arrayBuffer()),fixtureImage);
 const vm=require('node:vm'),context={};context.window=context;vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/assets/arena-store.js'),'utf8'),context);
 const displayed=(await publicApi('arena/catalog')).data.rules.rewards[0];
 const quote=context.ArenaStore.rewardQuote(displayed);
 const orderBody=requestId=>({rewardId:'discount',requestId,rewardQuote:quote,accountId:account.id,uid:202,email:'b@example.test'});
 const beforeInvalidEmail=(await publicApi('arena/state')).data.state;
 accountEmail='a@bad_domain.invalid';
 assert.equal((await publicApi('arena/redeem',orderBody('invalid-email'))).data.error,'coupon_email_unsupported');
 accountEmail='a@example.test';
 const afterInvalidEmail=(await publicApi('arena/state')).data.state;
 assert.equal(afterInvalidEmail.balance,beforeInvalidEmail.balance);
 assert.deepEqual(afterInvalidEmail.redemptions,beforeInvalidEmail.redemptions);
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
 const cases=[['pending','pending'],['pending-failed','pending'],['foreign','uncertain'],['timeout','uncertain'],['drift','precheck_paused'],
   ['limit','failed_refundable'],['pending_register','hold_pending_register'],['rejected','failed_refundable'],['unknown','uncertain'],
   ['missing-header','uncertain'],['not-submitted','precheck_paused'],['unknown-header','uncertain'],['invalid-header','uncertain'],
   ['duplicate-header','uncertain'],['submitted-500','uncertain'],['bad-json','uncertain'],['conflict','uncertain'],
   ['disconnect','uncertain'],['rows','issued'],['job-conflict','uncertain'],['job-too-long','uncertain'],['refund-watch','uncertain']];
 let immediateCheckOrder, heldOrder;
 for(const [mode,state] of cases){
  scenario=mode;visibility='absent';
  lookupShape=mode==='rows'?'rows':'list';
  const prior=posts;
  const response=await publicApi('arena/redeem',orderBody('scenario-'+mode));
  assert.equal(response.status,200,JSON.stringify(response.data));
  lastOrder=response.data.result.orderId;
  if(mode==='missing-header')immediateCheckOrder=lastOrder;
  await settled(lastOrder,state);
  assert.equal(posts,prior+(mode==='drift'?0:1));
  if(mode==='pending_register'){
   heldOrder=lastOrder;
   const heldBalance=(await publicApi('arena/state')).data.state.balance;
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,note:'Generic refund note'})).status,409);
   assert.equal((await adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder})).status,409);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,cancellationEvidence:'Fixture main-site queue cancellation #1'})).status,409);
   assert.equal((await adminApi('arena/admin/automation',{operation:'note',orderId:lastOrder,note:'Waiting for registration'})).status,200);
   assert.equal(S.q.get("SELECT count(*) n FROM admin_audit WHERE action='coupon.pending_register_note'").n,1);
   assert.equal((await publicApi('arena/state')).data.state.balance,heldBalance);
   await settled(lastOrder,'hold_pending_register');
   assert.ok(S.q.get('SELECT next_at FROM arena_coupon_dispatch WHERE order_id=?',lastOrder).next_at>time);
  }
  if(mode==='job-conflict'||mode==='job-too-long'){
   const saved=S.q.get('SELECT job_id,reason FROM arena_coupon_dispatch WHERE order_id=?',lastOrder);
   assert.equal(saved.job_id,mode==='job-conflict'?'job_1':'!unqueryable');
   assert.equal(saved.reason,mode==='job-too-long'?'job_unqueryable':null);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,note:'No coupon seen'})).status,409);
  }
  if(mode==='pending'){time+=30001;await app.wallet.automation.run();await settled(lastOrder,'issued');}
  if(mode==='pending-failed'){
   time+=30001;await app.wallet.automation.run();await settled(lastOrder,'uncertain');
   const prev=batchReads;
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,note:'Checked job status'})).status,409);
   assert.equal((await adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder})).data.state,'failed_refundable');
   assert.equal(batchReads,prev);
  }
  if(mode==='not-submitted'){
   assert.equal(S.q.get('SELECT * FROM mc_coupon_submissions WHERE order_id=?',lastOrder),undefined);
   assert.equal(S.q.get('SELECT submitted_at FROM arena_coupon_dispatch WHERE order_id=?',lastOrder).submitted_at,null);
  }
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
   assert.equal(reconcile.data.refundEligible,false);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,409);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,note:'Verified absent in original batch'})).status,409);
   const {spawn}=require('node:child_process');
   // Persist the state left when a worker stops after placing the HTTP call.
   S.q.run("UPDATE arena_coupon_dispatch SET state='submitting',next_at=? WHERE order_id=?",time+105000,lastOrder);
   const restart=spawn(process.execPath,['-e',`
    const S=require('./local/store');
    const app=require('./serve').createApp({
     gateway:require('./local/gateway-client').createGateway({secretFile:process.env.MC_TEST_GATEWAY_FILE,timeout:400,origin:process.env.MC_TEST_GATEWAY_ORIGIN}),
     now:()=>Number(process.env.MC_TEST_NOW)
    });
    app.wallet.automation.run().then(()=>{
     const row=S.q.get('SELECT state,batch,reason FROM arena_coupon_dispatch WHERE order_id=?',process.env.MC_TEST_ORDER);
     if(row.state!=='uncertain'||row.reason!=='submission_interrupted'||row.batch!=='MC_'+process.env.MC_TEST_ORDER)process.exitCode=1;
     S.open().close();
    }).catch(error=>{console.error(error);process.exitCode=1;});
   `],{cwd:path.join(__dirname,'..'),env:{...process.env,MC_TEST_GATEWAY_FILE:secretFile,MC_TEST_GATEWAY_ORIGIN:origin,
    MC_TEST_ORDER:lastOrder,MC_TEST_NOW:String(time+106000)},timeout:5000});
   let stderr='';
   restart.stderr.on('data',chunk=>{stderr+=chunk;});
   const [exitCode]=await once(restart,'close');
   assert.equal(exitCode,0,stderr);
   assert.equal(posts,prior+1);
   visibility='issued';
   assert.equal((await adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder})).data.state,'issued');
  }
  if(mode==='drift'){
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,200);
   assert.equal((await adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder})).status,409);
  }
 }
 const hour=3600000, started=time;
 const refund=note=>adminApi('arena/admin/automation',{operation:'refund',orderId:lastOrder,note});
 const reconcile=()=>adminApi('arena/admin/automation',{operation:'reconcile',orderId:lastOrder});
 lookupShape='bad-total';
 assert.equal((await reconcile()).status,503);
 assert.equal(S.q.get('SELECT first_empty_at FROM arena_coupon_dispatch WHERE order_id=?',lastOrder).first_empty_at,null);
 lookupShape='list';
 assert.equal((await reconcile()).data.refundEligible,false);
 time=started+hour-1;await login();
 assert.equal((await reconcile()).data.refundEligible,false);
 const emptyObservation=()=>S.q.get('SELECT first_empty_at,last_empty_at FROM arena_coupon_dispatch WHERE order_id=?',lastOrder);
 assert.equal(emptyObservation().last_empty_at-emptyObservation().first_empty_at,hour-1);
 time=started+hour;
 assert.equal((await reconcile()).data.refundEligible,false);
 assert.equal(emptyObservation().last_empty_at-emptyObservation().first_empty_at,hour);
 time=started+24*hour-1;await login();
 assert.equal((await refund('Two empty batch reads')).status,409);
 time++;
 assert.equal((await refund(' ')).status,409);
 assert.equal((await reconcile()).data.refundEligible,true);
 lookupShape='conflict';
 assert.equal((await refund('Two empty batch reads')).status,503);
 lookupShape='both';
 const beforeRefundReads=batchReads;
 assert.equal((await refund('Two empty batch reads')).status,200);
 assert.equal(batchReads,beforeRefundReads+1);
 assert.equal((await refund('Two empty batch reads')).status,409);
 time+=6*hour-1;
 visibility='duplicates';
 lookupShape='no-total';
 await app.wallet.automation.run();
 assert.equal(S.q.get('SELECT late_coupon_id FROM arena_coupon_dispatch WHERE order_id=?',lastOrder).late_coupon_id,null);
 time++;
 await app.wallet.automation.run();
 const duplicateWatch=S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',lastOrder);
 assert.equal(duplicateWatch.watch_alert,'refund_watch_duplicate_batch');
 assert.equal(duplicateWatch.next_at,time+6*hour);
 assert.equal(duplicateWatch.late_coupon_id,null);
 visibility='issued';
 time+=6*hour;
 await app.wallet.automation.run();
 assert.equal(S.q.get('SELECT late_coupon_id FROM arena_coupon_dispatch WHERE order_id=?',lastOrder).late_coupon_id,'41');
 assert.equal(S.q.get("SELECT count(*) n FROM admin_audit WHERE action='coupon.issued_after_refund'").n,1);
 const refundedOrder=lastOrder;
 const finalBalance=1000-(cases.length+1-2)*reward.cost;
 assert.equal((await publicApi('arena/state')).data.state.balance,finalBalance);
 lastOrder=immediateCheckOrder;
 lookupShape='list';
 currentBatch='MC_'+lastOrder;visibility='absent';
 await login();
 assert.equal((await reconcile()).data.refundEligible,false);
 time+=hour-1;await login();
 assert.equal((await reconcile()).data.refundEligible,false);
 assert.equal((await refund('Empty batch reads less than an hour apart')).status,409);
 time++;
 assert.equal((await reconcile()).data.refundEligible,true);
 assert.equal((await adminApi('arena/admin/accounts-admin',{operation:'save',username:'fixture-operator',role:'operator',
  active:true,password})).status,200);
 const operator=await request(adminBase+'/api/auth/login',{body:{username:'fixture-operator',password},headers:{Origin:H.adminOrigin}});
 assert.equal(operator.status,200);
 const forbidden=await request(adminBase+'/api/arena/admin/automation',{
  body:{operation:'refund',orderId:lastOrder,note:'Operator attempted refund'},cookie:getCookie(operator),
  headers:{Origin:H.adminOrigin,'X-Admin-CSRF':operator.data.csrf}
 });
 assert.equal(forbidden.status,403);
 const forbiddenNote=await request(adminBase+'/api/arena/admin/automation',{
  body:{operation:'note',orderId:heldOrder,note:'Operator attempted note'},cookie:getCookie(operator),
  headers:{Origin:H.adminOrigin,'X-Admin-CSRF':operator.data.csrf}
 });
 assert.equal(forbiddenNote.status,403);
 visibility='issued';
 assert.equal((await refund('The original batch was empty twice')).status,409);
 await settled(lastOrder,'issued');

 time=Date.UTC(2026,11,6,23,59,59);await login();
 me=await publicApi('auth/me');publicCookie=getCookie(me);
 rules.checkin={...existing.checkin,timeZone:'UTC',resetTime:'00:00',bonuses:[0,0,0],rewards:[
  {type:'coupon',coupon:{...reward,templateId:null}},
  {type:'coupon',couponId:reward.id},
  {type:'coupon',couponId:reward.id}
 ]};
 assert.equal((await adminApi('arena/admin/rules',{rules})).status,200);
 const unbound=await publicApi('arena/daily',{accountId:account.id});
 assert.equal(unbound.status,200);
 assert.equal(unbound.data.result.couponUnavailable,true);
 assert.ok(unbound.data.result.tickets>0);
 assert.equal(unbound.data.result.couponOrder,null);
 time+=1000;scenario='confirmed';visibility='absent';lookupShape='rows';
 const daily=()=>publicApi('arena/daily',{accountId:account.id});
 const claimsBefore=S.q.get('SELECT count(*) n FROM mc_checkin_days').n;
 accountEmail='a@bad_domain.invalid';
 assert.equal((await daily()).data.error,'coupon_email_unsupported');
 assert.equal(S.q.get('SELECT count(*) n FROM mc_checkin_days').n,claimsBefore);
 accountEmail='a@example.test';
 const concurrent=await Promise.all([daily(),daily()]);
 assert.equal(concurrent.filter(r=>r.status===200).length,1);
 const checkinOrder=concurrent.find(r=>r.status===200).data.result.couponOrder;
 assert.equal(checkinOrder.cost,0);
 assert.equal(checkinOrder.checkinDate,'2026-12-07');
 await settled(checkinOrder.orderId,'issued');
 time+=24*hour;visibility='absent';
 me=await publicApi('auth/me');publicCookie=getCookie(me);
 const nextDay=(await daily()).data.result.couponOrder;
 assert.equal(nextDay.checkinDate,'2026-12-08');
 await settled(nextDay.orderId,'issued');
 assert.equal(S.q.get("SELECT count(*) n FROM mc_checkin_days WHERE uid='101'").n,3);
 assert.equal((await publicApi('arena/state')).data.state.balance,finalBalance);
 const {refunded_at}=S.q.get('SELECT refunded_at FROM arena_coupon_dispatch WHERE order_id=?',refundedOrder);
 const watchEnd=refunded_at+7*24*hour;
 // Exercise the final scheduled check when no late coupon was found earlier.
 S.q.run('UPDATE arena_coupon_dispatch SET next_at=?,late_coupon_id=NULL,watch_alert=NULL WHERE order_id=?',watchEnd,refundedOrder);
 time=watchEnd;lookupShape='bad-total';
 await app.wallet.automation.run();
 assert.equal(S.q.get('SELECT watch_alert FROM arena_coupon_dispatch WHERE order_id=?',refundedOrder).watch_alert,'refund_watch_incomplete');
 assert.equal(S.q.get("SELECT count(*) n FROM admin_audit WHERE action='coupon.refund_watch_incomplete'").n,1);
 const held=S.q.get('SELECT state,next_at FROM arena_coupon_dispatch WHERE order_id=?',heldOrder);
 assert.equal(held.state,'hold_pending_register');
 assert.equal(held.next_at,time+6*hour);
 lookupShape='list';
 currentBatch='MC_'+heldOrder;visibility='issued';
 time=held.next_at-1;
 await app.wallet.automation.run();
 await settled(heldOrder,'hold_pending_register');
 time++;
 await app.wallet.automation.run();
 await settled(heldOrder,'issued');
 const signedOut=await publicApi('auth/logout',{});
 assert.equal(signedOut.status,200);
 const afterLogout=await publicApi('auth/me',undefined,{cookie:''});
 assert.equal(afterLogout.data.account,null);
 assert.equal((await publicApi('auth/sync',{},{
  headers:{Origin:'https://other.example.test','X-MC-Main-Token':'token-a'},cookie:''
 })).status,403);
 const changed=await publicApi('auth/me',undefined,{cookie:'',headers:{'X-MC-Main-Token':'token-b'}});
 assert.equal(changed.data.account.mmoexpUserId,'202');
 const resumed=await publicApi('auth/sync',{},{cookie:''});
 assert.equal(resumed.data.account.id,account.id);
 assert.deepEqual(failures,[]);

});
