'use strict';
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const H=require('./http-security');
const scrypt=promisify(crypto.scrypt);
const derive=(password,salt)=>scrypt(password,salt,64,{N:16384,r:8,p:1});
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const format=/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
const lock=900000, idle=1800000, lifetime=28800000;
const random=()=>crypto.randomBytes(32).toString('base64url');
const username=v=>typeof v==='string'&&/^[a-zA-Z0-9_.-]{3,64}$/.test(v)?v.toLowerCase():'';
async function passwordHash(password){
 if(typeof password!=='string'||password.length<12||password.length>256) throw H.fail('invalid_password');
 const salt=crypto.randomBytes(16).toString('hex');
 return 'scrypt$'+salt+'$'+(await derive(password,salt)).toString('hex');
}
function createAdminSessions(S,{now=Date.now,bootstrapUser=process.env.MC_BOOTSTRAP_ADMIN_USERNAME??(process.env.MC_BOOTSTRAP_ADMIN_PASSWORD_HASH?'example-owner':undefined),bootstrapHash=process.env.MC_BOOTSTRAP_ADMIN_PASSWORD_HASH}={}){
 for(const [column,type] of Object.entries({username:'TEXT',password_hash:'TEXT',failed_attempts:'INTEGER NOT NULL DEFAULT 0',locked_until:'INTEGER NOT NULL DEFAULT 0'})){
  if(!S.q.get("SELECT 1 FROM pragma_table_info('admin_users') WHERE name=?",column)) S.q.exec('ALTER TABLE admin_users ADD COLUMN '+column+' '+type);
 }
 S.q.exec(`CREATE UNIQUE INDEX IF NOT EXISTS admin_username ON admin_users(username);
 CREATE TABLE IF NOT EXISTS mc_admin_sessions(token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, admin_id INTEGER NOT NULL, version INTEGER NOT NULL, expires_at INTEGER NOT NULL, absolute_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS mc_admin_ip_failures(ip TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_at INTEGER NOT NULL);`);
 if((bootstrapUser||bootstrapHash)&&!S.q.get('SELECT 1 FROM admin_users')){
  if(!username(bootstrapUser)||!format.test(bootstrapHash||'')) throw Error('invalid_admin_bootstrap');
  S.q.run('INSERT INTO admin_users(name,key_hash,role,created_at,username,password_hash) VALUES(?,?,?,?,?,?)',
   bootstrapUser,random(),'owner',S.nowISO(),username(bootstrapUser),bootstrapHash);
 }
 function profile(row){return {id:row.id,name:row.name,username:row.username,role:row.role,authVersion:require('./admin-version').version(row)};}
 const cookie=(value,age)=>`mc_admin_session=${value}; Path=/mc-admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
 function audit(row,action,ip,detail={}){
  S.withAuditActor(row,()=>S.audit(action,{ip,...detail}));
 }
 async function login(req,res,body){
  const name=username(body.username), peer=H.ip(req);
  const deny=()=>H.fail('invalid_credentials',401);
  const previous=S.q.get('SELECT * FROM admin_users WHERE username=?',name);
  if(S.q.get('SELECT 1 FROM mc_admin_ip_failures WHERE ip=? AND attempts>=5 AND until_at>?',peer,now())||previous?.locked_until>now()){
   audit(previous,'admin.login.denied',peer);
   throw deny();
  }
  const parts=format.exec(previous?.password_hash||'')||[null,'0'.repeat(32),'0'.repeat(128)];
  const valid=crypto.timingSafeEqual(await derive(typeof body.password==='string'&&body.password.length<=256?body.password:'',parts[1]),Buffer.from(parts[2],'hex'));
  const result=S.tx(()=>{
   const time=now(), row=S.q.get('SELECT * FROM admin_users WHERE username=?',name);
   const bucket=S.q.get('SELECT * FROM mc_admin_ip_failures WHERE ip=? AND until_at>?',peer,time);
   if(bucket?.attempts>=5||row?.locked_until>time) return null;
   if(!valid||!row?.active||row.password_hash!==previous?.password_hash||!row.password_hash){
    S.q.run('INSERT INTO mc_admin_ip_failures VALUES(?,?,?) ON CONFLICT(ip) DO UPDATE SET attempts=excluded.attempts,until_at=excluded.until_at',peer,(bucket?.attempts||0)+1,time+lock);
    if(row){
     const tries=row.locked_until>0?1:row.failed_attempts+1;
     S.q.run('UPDATE admin_users SET failed_attempts=?,locked_until=? WHERE id=?',tries,tries>=5?time+lock:0,row.id);
    }
    audit(row,'admin.login.failed',peer);
    return null;
   }
   S.q.run('DELETE FROM mc_admin_ip_failures WHERE ip=? OR until_at<=?',peer,time);
   S.q.run('UPDATE admin_users SET failed_attempts=0,locked_until=0,last_seen_at=? WHERE id=?',S.nowISO(),row.id);
   S.q.run('DELETE FROM mc_admin_sessions WHERE token_hash=? OR expires_at<=?',hash(H.cookie(req,'mc_admin_session')),time);
   const token=random(), csrf=random();
   S.q.run('INSERT INTO mc_admin_sessions VALUES(?,?,?,?,?,?)',hash(token),csrf,row.id,row.auth_version,time+idle,time+lifetime);
   audit(row,'admin.login.succeeded',peer);
   return {token,csrf,admin:profile(row)};
  });
  if(!result) throw deny();
  res.setHeader('Set-Cookie',cookie(result.token,idle/1000));
  return {csrf:result.csrf,admin:result.admin};
 }
 function authenticate(req,res){
  const token=H.cookie(req,'mc_admin_session'), key=hash(token), time=now();
  const row=token&&S.q.get(`SELECT a.*,s.csrf,s.absolute_at FROM mc_admin_sessions s JOIN admin_users a ON a.id=s.admin_id
   WHERE s.token_hash=? AND s.expires_at>? AND s.absolute_at>? AND a.active=1 AND a.auth_version=s.version`,key,time,time);
  if(!row) throw H.fail('unauthorized',401);
  if(req.method!=='GET'&&req.method!=='HEAD'){
   H.requireOrigin(req,H.adminOrigin);
   if(!crypto.timingSafeEqual(Buffer.from(hash(row.csrf)),Buffer.from(hash(req.headers['x-admin-csrf']||'')))) throw H.fail('invalid_csrf',403);
  }
  const expiry=Math.min(time+idle,row.absolute_at);
  S.q.run('UPDATE mc_admin_sessions SET expires_at=? WHERE token_hash=?',expiry,key);
  res.setHeader('Set-Cookie',cookie(token,Math.ceil((expiry-time)/1000)));
  return row;
 }
 async function saveAccount(actor,body){
  if(actor.role!=='owner') throw H.fail('owner_required',403);
  const name=username(body.username), role=body.role;
  if(!name||!['owner','operator'].includes(role)||typeof body.active!=='boolean') throw H.fail('invalid_admin');
  const password=body.password===undefined?null:await passwordHash(body.password);
  return S.tx(()=>{
   const sessionActor=S.q.get('SELECT * FROM admin_users WHERE id=? AND active=1 AND auth_version=? AND role=?',actor.id,actor.auth_version,'owner');
   if(!sessionActor) throw H.fail('unauthorized',401);
   const row=body.id?S.q.get('SELECT * FROM admin_users WHERE id=?',body.id):null;
   if(row&&body.expectedVersion!==profile(row).authVersion) throw H.fail('admin_target_changed',409);
   if(body.id&&!row) throw H.fail('admin_not_found',404);
   if(S.q.get('SELECT 1 FROM admin_users WHERE username=? AND id<>?',name,row?.id||0)) throw H.fail('username_taken',409);
   if(row?.active&&row.role==='owner'&&(!body.active||role!=='owner')&&S.q.get("SELECT count(*) n FROM admin_users WHERE active=1 AND role='owner' AND password_hash IS NOT NULL").n<=1) throw H.fail('last_owner',409);
   if(row){
    S.q.run('UPDATE admin_users SET name=?,username=?,role=?,active=?,password_hash=?,auth_version=auth_version+1 WHERE id=?',name,name,role,+body.active,password||row.password_hash,row.id);
    S.q.run('DELETE FROM mc_admin_sessions WHERE admin_id=?',row.id);
   }else{
    if(!password) throw H.fail('password_required');
    S.q.run('INSERT INTO admin_users(name,username,password_hash,key_hash,active,role,created_at) VALUES(?,?,?,?,?,?,?)',name,name,password,random(),+body.active,role,S.nowISO());
   }
   S.audit('admin.account.saved',{username:name,role,active:body.active});
   return {ok:true};
  });
 }
 function logout(req,res){
  S.q.run('DELETE FROM mc_admin_sessions WHERE token_hash=?',hash(H.cookie(req,'mc_admin_session')));
  res.setHeader('Set-Cookie',cookie('',0));
  return {ok:true};
 }
 return {login,authenticate,saveAccount,profile,logout,list:()=>S.q.all('SELECT * FROM admin_users WHERE username IS NOT NULL ORDER BY id').map(r=>({...profile(r),active:!!r.active}))};
}
module.exports={createAdminSessions,passwordHash,username};
