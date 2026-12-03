'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'mc-ops-'));
process.env.P2_DATA_DIR=path.join(root,'data');
const S=require('../local/store');
const {sportsLibrary}=require('../local/sports-library');
const {clean}=require('../local/maintenance');
const {createWallet}=require('../local/wallet');
const {createMmoexpIssuer}=require('../local/mmoexp-issuer');
const day=86400000;
test.after(()=>{S.open().close();fs.rmSync(root,{recursive:true,force:true});});

test('trusted proxy CIDR accepts just the configured single-IP header',()=>{
 const script="const h=require('./local/http-security'); for(const [peer,header] of [['127.0.0.1','192.0.2.1'],['198.51.100.1','192.0.2.1'],['127.0.0.1','192.0.2.1, 192.0.2.2']]) console.log(h.ip({socket:{remoteAddress:peer},headers:{'x-mc-client-ip':header,'cf-connecting-ip':'203.0.113.1'}}));";
 const run=env=>spawnSync(process.execPath,['-e',script],{cwd:path.join(__dirname,'..'),env:{...process.env,...env},encoding:'utf8'}).stdout.trim().split(/\r?\n/);
 assert.deepEqual(run({P2_TRUSTED_PROXIES:'',P2_CLIENT_IP_HEADER:''}),['127.0.0.1','198.51.100.1','127.0.0.1']);
 assert.deepEqual(run({P2_TRUSTED_PROXIES:'127.0.0.0/24',P2_CLIENT_IP_HEADER:'X-MC-Client-IP'}),['192.0.2.1','198.51.100.1','127.0.0.1']);
});

test('archive roundtrip preserves scoreboard and verifies downloaded badge bytes',async()=>{
 const dir=path.join(root,'sports'),lib=sportsLibrary(dir);
 const url='https://site.web.api.espn.com/apis/site/v2/sports/soccer/test.1/scoreboard?dates=20261203';
 const body=JSON.stringify({leagues:[{id:'9',name:'Fixture League',season:{year:2026}}],events:[{
  id:'123',date:'2026-12-03T15:00Z',
  competitions:[{competitors:[{team:{id:'17',name:'Fixture Club',abbreviation:'FC',color:'333333',logo:'https://a.espncdn.com/test.png'},score:'2'}]}]}]});
 assert.equal(lib.lookup(url),null);
 lib.record(url,body,12345);
 assert.deepEqual(lib.lookup(url),{t:12345,body,type:'application/json'});
 const empty='{"events":[]}';
 lib.record(url,empty,12346);
 assert.deepEqual(lib.lookup(url),{t:12345,body,type:'application/json'});
 const otherDay=url.replace('20261203','20261204');
 lib.record(otherDay,empty,12346);
 assert.deepEqual(lib.lookup(otherDay),{t:12346,body:empty,type:'application/json'});
 const malformed=JSON.parse(body);
 malformed.events.push({id:'456'});
 assert.throws(()=>lib.record(url,JSON.stringify(malformed),12347),/invalid_scoreboard_archive/);
 assert.deepEqual(lib.lookup(url),{t:12345,body,type:'application/json'});
 assert.equal(lib.lookup(url+'&limit=1'),null);
 const badge=Buffer.from('fixture image');
 assert.equal(await lib.badges(async()=>new Response(badge,{headers:{'content-type':'image/png'}})),1);
 assert.equal(await lib.badges(async()=>assert.fail('verified badge was downloaded again')),0);
 const read=(...parts)=>JSON.parse(fs.readFileSync(path.join(dir,...parts),'utf8'));
 assert.equal(read('clubs','teams','soccer','17.json').shortName,'FC');
 const manifest=read('badges','soccer','17.json');
 assert.equal(manifest.sha256,createHash('sha256').update(badge).digest('hex'));
 assert.deepEqual(fs.readFileSync(path.join(dir,'badges','objects',manifest.sha256+'.png')),badge);
});

test('cleanup expires sessions and cache while keeping referenced uploads and audit rows',()=>{
 const uploads=path.join(root,'uploads'),cache=path.join(root,'cache.gz');
 fs.mkdirSync(uploads);
 const now=Date.now(),age=new Date(now-31*day);
 for(const file of [path.join(uploads,'kept.png'),path.join(uploads,'orphan.png'),cache]){
  fs.writeFileSync(file,'fixture');
  fs.utimesSync(file,age,age);
 }
 S.q.run("UPDATE site_config SET data=? WHERE id=1",JSON.stringify({image:'/assets/uploads/kept.png'}));
 S.q.exec("CREATE TABLE auth_sessions (expires_at INTEGER)");
 S.q.run('INSERT INTO auth_sessions VALUES (?),(?)',now-1,now+1);
 S.q.run('INSERT INTO admin_audit(action,detail,at) VALUES (?,?,?)','old.fixture','{}',new Date(now-366*day).toISOString());
 const opts={uploads,cache,now};
 assert.deepEqual(clean(S,{...opts,dryRun:true}),{auth_sessions:1,uploads:1,espnCache:1});
 assert.equal(S.q.get('SELECT count(*) n FROM auth_sessions').n,2);
 assert.deepEqual(clean(S,opts),{auth_sessions:1,uploads:1,espnCache:1});
 assert.equal(fs.existsSync(path.join(uploads,'kept.png')),true);
 assert.equal(fs.existsSync(path.join(uploads,'orphan.png')),false);
 assert.equal(S.q.get("SELECT count(*) n FROM admin_audit WHERE action='old.fixture'").n,1);
 assert.equal(S.q.get("SELECT count(*) n FROM admin_audit WHERE action='maintenance.cleanup'").n,1);
});

test('five default discounts, server cap validation and UTC+8 monthly stock',async()=>{
 let now=Date.parse('2026-12-31T15:59:59Z');
 const wallet=createWallet(S,{}, {now:()=>now});
 const identity={owner:'account:fixture',account:{id:'fixture',email:'fixture@example.test'},A:wallet.engine()};
 const snapshot=()=>wallet.stateFor(identity).rules;
 const rules=snapshot();
 assert.deepEqual(Array.from(rules.rewards,r=>[r.percentOff,r.cost,r.minOrder,r.maxDiscount,r.monthlyStock]),
  [[3,300,20,3,null],[5,700,40,8,300],[8,1400,60,15,150],[10,2400,100,25,50],[12,4000,150,40,20]]);
 assert.equal(rules.checkin.rewards[19].coupon.cost,0);
 assert.equal(rules.checkin.rewards[19].coupon.monthlyCheckin,true);
 S.q.run('INSERT INTO arena_orders VALUES(?,?,?,?,?,?)','fixture','fixture','coupon-l5','pending','{}',now);
 assert.equal(snapshot().rewards[4].availableStock,19);
 now+=1000;
 assert.equal(snapshot().rewards[4].availableStock,20);
 const admin=S.q.get("INSERT INTO admin_users(name,key_hash,role,created_at) VALUES ('Fixture','test','owner',?) RETURNING id,auth_version",new Date(now).toISOString());
 const invalid=structuredClone(rules);
 invalid.rewards[4].percentOff=13;
 invalid.rewards[4].discountRatio=87;
 assert.throws(()=>S.withAuditActor({...admin,role:'owner'},()=>wallet.adminRules({rules:invalid})),/invalid_coupon/);
 invalid.rewards[4].percentOff=12;
 invalid.rewards[4].discountRatio=88;
 invalid.rewards[4].maxDiscount=0;
 assert.throws(()=>S.withAuditActor({...admin,role:'owner'},()=>wallet.adminRules({rules:invalid})),/invalid_coupon/);
 S.q.run('INSERT INTO arena_rules(id,data) VALUES(1,?)',JSON.stringify(invalid));
 const A=wallet.engine(),r=A.rules().rewards[4],state=wallet.read(identity.owner,A);
 state.balance=5000;wallet.save(identity.owner,state);
 await assert.rejects(wallet.act({...identity,A},'redeem',{rewardId:r.id,rewardQuote:A.rewardQuote(r),requestId:'invalid-cap'}),/invalid_coupon/);
 assert.equal(wallet.read(identity.owner,A).balance,5000);

 const legacy=invalid.rewards[4];
 delete legacy.couponPolicyVersion;
 legacy.maxDiscount=40;
 legacy.discountRatio=80;
 assert.throws(()=>S.withAuditActor({...admin,role:'owner'},()=>wallet.adminRules({rules:invalid})),/invalid_coupon/);
 S.q.run('UPDATE arena_rules SET data=? WHERE id=1',JSON.stringify(invalid));
 const restored=wallet.engine(),reward=restored.rules().rewards[4];
 await assert.rejects(wallet.act({...identity,A:restored},'redeem',{
  rewardId:reward.id,rewardQuote:restored.rewardQuote(reward),requestId:'invalid-ratio'
 }),/invalid_coupon/);
 assert.equal(wallet.read(identity.owner,restored).balance,5000);
 const issuer=createMmoexpIssuer({
  template:async()=>assert.fail('invalid discount reached template lookup'),
  grant:async()=>assert.fail('invalid discount reached grant')
 });
 for(const order of [legacy,{...legacy,discountRatio:88,maxDiscount:0}]){
  assert.equal(await issuer.precheck(order),false);
  assert.deepEqual(await issuer.issue(order,'fixture'),{state:'precheck_paused',reason:'gateway_not_submitted'});
 }
});

test('password hash CLI accepts piped input and never prints it',async()=>{
 const input='test fixture password only';
 const result=spawnSync(process.execPath,[path.join(__dirname,'admin-password.cjs'),'hash'],{input,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stdout.trim(),/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
 assert.ok(!result.stdout.includes(input));
});
