'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {once}=require('node:events');
const {chromium}=require('playwright-core');
async function freePort(){
 const server=net.createServer().listen(0,'127.0.0.1');
 await once(server,'listening');
 const {port}=server.address();
 await new Promise(resolve=>server.close(resolve));
 return port;
}
(async()=>{
 const [port,adminPort]=await Promise.all([freePort(),freePort()]);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mc-browser-'));
 process.env.P2_DATA_DIR=temp;process.env.APP_ORIGIN='http://127.0.0.1:'+port;
 process.env.MC_ADMIN_ORIGIN='http://127.0.0.1:'+adminPort;
 process.env.P2_HOST_HEADER='external';
 process.env.MC_BOOTSTRAP_ADMIN_USERNAME='test-owner';
 process.env.MC_BOOTSTRAP_ADMIN_PASSWORD_HASH=await require('../local/admin-session').passwordHash('test password only');
 const app=require('../serve').createApp({gateway:null,mainProvider:{verify:async()=>({uid:'101',email:'a@example.test'})}});
 app.publicServer.listen(port,'127.0.0.1');app.adminServer.listen(adminPort,'127.0.0.1');
 await Promise.all([once(app.publicServer,'listening'),once(app.adminServer,'listening')]);
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.MC_BROWSER_EXECUTABLE});
  const context=await browser.newContext(),page=await context.newPage(),errors=[],rootRequests=[];
  await page.exposeFunction('recordCspViolation',value=>errors.push(value));
  await page.addInitScript(()=>document.addEventListener('securitypolicyviolation',event=>{
   void window.recordCspViolation(event.effectiveDirective+' '+event.blockedURI);
  }));
  let socialReturn,uploadedPath;
  const base='/tools/fc27/match-center';
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400&&r.url().includes('/assets/'))errors.push('asset '+r.status()+' '+r.url());});
  page.on('console',m=>{if(/violates.*Content Security Policy/i.test(m.text()))errors.push(m.text());});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==process.env.APP_ORIGIN&&url.origin!==process.env.MC_ADMIN_ORIGIN)return route.abort();
   if(url.pathname==='/user/login.html'){
    if(url.searchParams.get('act')==='loginapp'){
     socialReturn=url.searchParams.get('selfurl');
     return route.fulfill({json:{code:1,data:{redirect_url:'https://accounts.google.com/'}}});
    }
    await context.addCookies([{name:'ba-user-token',value:'test-main-token',url:url.origin}]);
    return route.fulfill({json:{code:1}});
   }
   if(url.pathname==='/ajax/html')return route.fulfill({body:''});
   if(/^\/(?:api|assets|health)(?:\/|$)/.test(url.pathname))rootRequests.push(url.pathname);
   if(url.pathname.startsWith(base+'/assets/uploads/')&&url.pathname!==uploadedPath)return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXKkAAAAASUVORK5CYII=','base64')});
   if(url.pathname.endsWith('/api/board'))return route.fulfill({status:200,body:'',contentType:'application/x-ndjson'});
   if(url.pathname.endsWith('/api/espn'))return route.fulfill({json:{events:[],leagues:[],sports:[]}});
   return route.continue();
  });
  await page.goto(process.env.APP_ORIGIN+base+'/?ba-user-token=fixture-callback&member_welcome=1',{waitUntil:'load'});
  assert.equal(new URL(page.url()).searchParams.has('ba-user-token'),false);
  assert.equal(await page.locator('html').getAttribute('data-main-site-header'),'external');
  for(const name of ['sports.html','match.html'])await page.goto(process.env.APP_ORIGIN+base+'/'+name,{waitUntil:'load'});
  await page.goto(process.env.APP_ORIGIN+base+'/rewards.html',{waitUntil:'load'});
  await page.locator('.header-account').click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Email').fill('a@example.test');
  await dialog.getByLabel('Password').fill('fixture only');
  await dialog.getByRole('button',{name:'Log in and continue'}).click();
  await dialog.waitFor({state:'hidden'});
  await page.goto(process.env.APP_ORIGIN+base+'/account.html',{waitUntil:'load'});
  await page.waitForFunction(()=>window.ArenaAuth?.account?.id);
  await page.locator('#account-center').getByRole('button',{name:'Sign out',exact:true}).click();
  await page.locator('#arena-confirm-signout').click();
  await page.locator('.account-gate').waitFor();
  await page.reload({waitUntil:'load'});
  await page.evaluate(()=>window.ArenaAuth.ready);
  assert.equal(await page.evaluate(async()=>(await window.ArenaAuth.api('me')).account),null);
  await page.locator('.account-gate').getByRole('button',{name:'Sign in'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Continue with MMOEXP',exact:true}).click();
  await page.waitForFunction(()=>window.ArenaAuth?.account?.id);
  await page.evaluate(async()=>{
   history.replaceState(null,'','?fixture=1#return');
   await window.MatchMainSite.login({social:'google'});
  });
  assert.equal(socialReturn,process.env.APP_ORIGIN+base+'/account.html?fixture=1#return');
  await page.goto(process.env.MC_ADMIN_ORIGIN+'/mc-admin/',{waitUntil:'load'});
  await page.locator('#username-input').fill('test-owner');
  await page.locator('#password-input').fill('test password only');
  await page.locator('#login-btn').click();
  await page.locator('#shell').waitFor({state:'visible'});
  const S=require('../local/store');
  S.q.run('INSERT INTO arena_coupon_dispatch(order_id,batch,state,job_id,reason,job_receipt_issue) VALUES(?,?,?,?,?,?)',
   'fixture-job','MC_fixture-job','uncertain','original_job','job_receipt_unbound','{"binding":"conflict"}');
  await page.locator('a[href="#/monitor"]').first().click();
  const jobRow=page.getByRole('row').filter({hasText:'fixture-job'});
  const jobAlert=jobRow.getByRole('alert').filter({hasText:'请站长核对原任务'});
  await jobAlert.waitFor({state:'visible'});
  assert.match(await jobAlert.getAttribute('class'),/is-danger/);
  assert.equal(await jobRow.getByRole('button',{name:'核对',exact:true}).isEnabled(),true);
  assert.equal(await jobRow.getByRole('button',{name:'核对后退款'}).isDisabled(),true);
  const banner='<img id="fixture-injected" src="missing" onerror="window.fixtureExecuted=true"> Test ad';
  const saved=await page.evaluate(async({banner})=>{
   const endpoint=location.pathname+'api/rpc/';
   const headers={'Content-Type':'application/json','X-Admin-CSRF':window.Api.session.csrf};
   const post=(name,body)=>fetch(endpoint+name,{method:'POST',headers,body:JSON.stringify(body)});
   const upload=await post('admin_upload_ad',{p_mime:'image/png',p_data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXKkAAAAASUVORK5CYII='});
   if(!upload.ok)throw Error('fixture_upload_'+upload.status);
   const {url}=await upload.json();
   const ads=Object.fromEntries(['fc','nba','ncaaf','nfl'].map(id=>[id,{title:banner,imageUrl:url,href:'https://example.test/'}]));
   const response=await post('admin_save_ads',{p_ads:ads});
   return {url,status:response.status};
  },{banner});
  assert.equal(saved.status,200);
  uploadedPath=base+'/'+saved.url;
  const frontend=await page.goto(process.env.APP_ORIGIN+base+'/rewards.html',{waitUntil:'load'});
  assert.match(frontend.headers()['content-security-policy'],/style-src 'self';/);
  const ad=page.locator('#shop-products .ad-fc');
  await ad.locator('img').waitFor();
  assert.equal(await ad.getAttribute('aria-label'),banner);
  assert.equal(await ad.locator('img').getAttribute('src'),process.env.APP_ORIGIN+base+'/'+saved.url);
  await ad.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#shop-products .ad-fc img').naturalWidth===1);
  assert.equal(await page.locator('#fixture-injected').count(),0);
  assert.equal(await page.evaluate(()=>window.fixtureExecuted),undefined);
  await page.evaluate(()=>{
   const fixture=document.createElement('div');
   fixture.id='fixture-layout';
   fixture.innerHTML=window.mcMarkup('<span class="fixture-bar" data-ui-width="42%"></span>');
   document.body.append(fixture);
  });
  assert.equal(await page.locator('.fixture-bar').evaluate(el=>el.style.width),'42%');
  assert.deepEqual(rootRequests,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: browser login, public account, admin login, CSP and subpath');
 }finally{
  await browser?.close();
  for(const server of [app.publicServer,app.adminServer]){server.closeAllConnections();server.close();}
  require('../local/store').open().close();
  fs.rmSync(temp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
