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
 process.env.MC_BOOTSTRAP_ADMIN_USERNAME='test-owner';
 process.env.MC_BOOTSTRAP_ADMIN_PASSWORD_HASH=await require('../local/admin-session').passwordHash('test password only');
 const app=require('../serve').createApp({gateway:null,mainProvider:{verify:async()=>({uid:'101',email:'a@example.test'})}});
 app.publicServer.listen(port,'127.0.0.1');app.adminServer.listen(adminPort,'127.0.0.1');
 await Promise.all([once(app.publicServer,'listening'),once(app.adminServer,'listening')]);
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.MC_BROWSER_EXECUTABLE});
  const context=await browser.newContext(),page=await context.newPage(),errors=[],rootRequests=[];
  const base='/tools/fc27/match-center';
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400&&r.url().includes('/assets/'))errors.push('asset '+r.status()+' '+r.url());});
  page.on('console',m=>{if(/violates.*Content Security Policy/i.test(m.text()))errors.push(m.text());});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==process.env.APP_ORIGIN&&url.origin!==process.env.MC_ADMIN_ORIGIN)return route.abort();
   if(url.pathname==='/user/login.html'){
    await context.addCookies([{name:'ba-user-token',value:'test-main-token',url:url.origin}]);
    return route.fulfill({json:{code:1}});
   }
   if(url.pathname==='/ajax/html')return route.fulfill({body:''});
   if(/^\/(?:api|assets|health)(?:\/|$)/.test(url.pathname))rootRequests.push(url.pathname);
   if(url.pathname.startsWith(base+'/assets/uploads/'))return route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXKkAAAAASUVORK5CYII=','base64')});
   if(url.pathname.endsWith('/api/board'))return route.fulfill({status:200,body:'',contentType:'application/x-ndjson'});
   if(url.pathname.endsWith('/api/espn'))return route.fulfill({json:{events:[],leagues:[],sports:[]}});
   return route.continue();
  });
  await page.goto(process.env.APP_ORIGIN+base+'/?ba-user-token=fixture-callback&member_welcome=1',{waitUntil:'load'});
  assert.equal(new URL(page.url()).searchParams.has('ba-user-token'),false);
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
  await page.goto(process.env.MC_ADMIN_ORIGIN+'/mc-admin/',{waitUntil:'load'});
  await page.locator('#username-input').fill('test-owner');
  await page.locator('#password-input').fill('test password only');
  await page.locator('#login-btn').click();
  await page.locator('#shell').waitFor({state:'visible'});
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
