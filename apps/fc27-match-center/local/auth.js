'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
// OTPs and session tokens are never returned or persisted in plaintext.
function createAuth(S, options = {}) {
 const now = options.now || Date.now;
 const send = options.send || sendEmail;
 const mode=options.mode||process.env.P2_LOGIN_MODE||'email';
 if(!['email','mmoexp'].includes(mode))throw Error('invalid_login_mode');
 S.q.exec(`CREATE TABLE IF NOT EXISTS auth_accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,verified_at INTEGER NOT NULL,bonus_points INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS auth_challenges(id TEXT PRIMARY KEY,email TEXT NOT NULL,code_hash TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,ip_hash TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS auth_challenge_email ON auth_challenges(email,created_at);
 CREATE INDEX IF NOT EXISTS auth_challenge_ip ON auth_challenges(ip_hash,created_at);
 CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,account_id TEXT NOT NULL,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS auth_registration_events(account_id TEXT PRIMARY KEY,ip_hash TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS auth_registration_ip ON auth_registration_events(ip_hash,created_at);
 CREATE TABLE IF NOT EXISTS auth_rewards(account_id TEXT NOT NULL,kind TEXT NOT NULL,points INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(account_id,kind));`);
 if(!S.q.get("SELECT 1 ok FROM pragma_table_info('auth_accounts') WHERE name='banned'"))S.q.exec('ALTER TABLE auth_accounts ADD COLUMN banned INTEGER NOT NULL DEFAULT 0');
 if(!S.q.get("SELECT 1 ok FROM pragma_table_info('auth_sessions') WHERE name='provider'"))S.q.exec("ALTER TABLE auth_sessions ADD COLUMN provider TEXT NOT NULL DEFAULT 'email'");
 S.q.exec(`CREATE TABLE IF NOT EXISTS auth_external_links(provider TEXT NOT NULL,subject TEXT NOT NULL,account_id TEXT NOT NULL,linked_at INTEGER NOT NULL,PRIMARY KEY(provider,subject),UNIQUE(provider,account_id));`);
 const hash = v => crypto.createHash('sha256').update(v).digest('hex');
 const error = (name,status=400,retryAfter) => Object.assign(new Error(name),{status,retryAfter});
 const normalize = email => { const v=String(email||'').trim().toLowerCase(); if(v.length>254||! /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(v)||v.includes('..')) throw error('invalid_email'); return v; };
 function account(sessionToken) { if(!sessionToken)return null;const row=S.q.get("SELECT a.*,s.provider AS session_provider,l.subject AS mmoexp_id FROM auth_sessions s JOIN auth_accounts a ON a.id=s.account_id LEFT JOIN auth_external_links l ON l.account_id=a.id AND l.provider='mmoexp' WHERE s.token_hash=? AND s.expires_at>? AND a.banned=0",hash(sessionToken),now());return row&&(mode!=='mmoexp'||row.mmoexp_id&&row.session_provider==='mmoexp')?{id:row.id,email:row.email,verified:true,verificationBonus:row.bonus_points,provider:row.session_provider,mmoexpUserId:row.mmoexp_id||null}:null; }
 async function request(email,ip) {
  email=normalize(email);const t=now(),ipHash=hash(String(ip||'unknown'));
  S.q.run('DELETE FROM auth_challenges WHERE created_at<?',t-7*86400000);
  S.q.run('DELETE FROM auth_sessions WHERE expires_at<=?',t);
  const id=crypto.randomUUID(),code=String(crypto.randomInt(0,1000000)).padStart(6,'0');
  S.tx(()=>{
   const latest=S.q.get('SELECT created_at FROM auth_challenges WHERE email=? ORDER BY created_at DESC LIMIT 1',email);
   if(latest&&t-latest.created_at<60000)throw error('resend_wait',429,Math.ceil((60000-t+latest.created_at)/1000));
   const count=S.q.get('SELECT count(*) AS n FROM auth_challenges WHERE email=? AND created_at>?',email,t-3600000).n;
   const ipCount=S.q.get('SELECT count(*) AS n FROM auth_challenges WHERE ip_hash=? AND created_at>?',ipHash,t-3600000).n;
   if(count>=5||ipCount>=20)throw error('send_limit',429,3600);
   S.q.run('UPDATE auth_challenges SET status=? WHERE email=? AND status IN (?,?)','superseded',email,'active','pending');
   S.q.run('INSERT INTO auth_challenges(id,email,code_hash,created_at,expires_at,status,ip_hash) VALUES(?,?,?,?,?,?,?)',id,email,hash(id+':'+code),t,t+600000,'pending',ipHash);
  });
  try { await send(email,code); } catch(e) {S.q.run('UPDATE auth_challenges SET status=? WHERE id=?','failed',id);throw error(e.message==='mail_not_configured'?'mail_not_configured':'mail_delivery_failed',503);}
  S.q.run('UPDATE auth_challenges SET status=? WHERE id=? AND status=?','active',id,'pending');
  return {challengeId:id,expiresIn:600,resendAfter:60};
 }
 function verify(id,code,previousToken) {
  const t=now();let result;
  // Failed-attempt increments must commit too, so return errors from the transaction.
  const failure=S.tx(()=>{
   const c=S.q.get('SELECT * FROM auth_challenges WHERE id=?',String(id||''));
   if(!c||c.status!=='active')return error('invalid_or_used_code');
   if(c.expires_at<=t){S.q.run('UPDATE auth_challenges SET status=? WHERE id=?','expired',c.id);return error('code_expired');}
   if(c.attempts>=5)return error('too_many_attempts',429);
   const candidate=hash(c.id+':'+String(code||''));
   if(!/^\d{6}$/.test(String(code||''))||!crypto.timingSafeEqual(Buffer.from(candidate,'hex'),Buffer.from(c.code_hash,'hex'))){S.q.run('UPDATE auth_challenges SET attempts=attempts+1,status=CASE WHEN attempts+1>=5 THEN ? ELSE status END WHERE id=?','locked',c.id);return error('invalid_code');}
   let a=S.q.get('SELECT * FROM auth_accounts WHERE email=?',c.email);
   if(a&&a.banned)return error('account_disabled',403);
   if(!a){
    const configuredLimit=Number(process.env.P2_REGISTRATION_IP_DAILY_LIMIT||10);
    const limit=Number.isSafeInteger(configuredLimit)&&configuredLimit>0?configuredLimit:10;
    const registered=S.q.get('SELECT count(*) n FROM auth_registration_events WHERE ip_hash=? AND created_at>?',c.ip_hash,t-86400000).n;
    if(registered>=limit)return error('registration_limit',429,86400);
    a={id:crypto.randomUUID(),email:c.email,bonus_points:0};S.q.run('INSERT INTO auth_accounts(id,email,verified_at) VALUES(?,?,?)',a.id,a.email,t);S.q.run('INSERT INTO auth_registration_events VALUES(?,?,?)',a.id,c.ip_hash,t);}
   const points=0;
   const grant=S.q.run('INSERT OR IGNORE INTO auth_rewards(account_id,kind,points,at) VALUES(?,?,?,?)',a.id,'email_verification',points,t);
   if(grant.changes)S.q.run('UPDATE auth_accounts SET bonus_points=bonus_points+? WHERE id=?',points,a.id);
   S.q.run('UPDATE auth_challenges SET status=? WHERE id=?','used',c.id);
   if(previousToken)S.q.run('DELETE FROM auth_sessions WHERE token_hash=?',hash(previousToken));
   const token=crypto.randomBytes(32).toString('base64url');S.q.run('INSERT INTO auth_sessions(token_hash,account_id,expires_at,provider) VALUES(?,?,?,?)',hash(token),a.id,t+30*86400000,'email');
   S.q.run('DELETE FROM auth_sessions WHERE expires_at<=?',t);
   result={token,account:account(token),bonusGranted:grant.changes?points:0};return null;
  });
  if(failure)throw failure;return result;
 }
 function logout(token){if(token)S.q.run('DELETE FROM auth_sessions WHERE token_hash=?',hash(token));}
 const H=require('./http-security');
 const main=mode==='mmoexp'?require('./main-identity').createIdentity(S,{now,provider:options.mainProvider}):null;
 function resolve(req,res,opts){return main?main.resolve(req,res,opts):account(H.cookie(req,'mc_session'));}
 async function handle(req,res,url) {
  if(!url.pathname.startsWith('/api/auth/'))return false;
  const json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
  const token=H.cookie(req,'mc_session');
  const secure=!!req.socket.encrypted||(require('./http-security').trustedProxy(req)&&req.headers['x-forwarded-proto']==='https');
  const cookie=(value,maxAge)=>'mc_session='+value+'; Path='+(H.base||'/')+'; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(secure?'; Secure':'');
  try {
   if(req.method==='GET'&&url.pathname==='/api/auth/providers'){json(200,{mode,configured:true,mainLoginEnabled:!!main,emailEnabled:!main});return true;}
   if(mode==='mmoexp'&&['/api/auth/request-code','/api/auth/verify'].includes(url.pathname))throw error('main_login_required',403);
   if(req.method==='GET'&&url.pathname==='/api/auth/me'){json(200,{account:await resolve(req,res,{optional:true})});return true;}
   if(req.method!=='POST')throw error('method_not_allowed',405);
   H.requireOrigin(req,options.appOrigin||H.appOrigin);
   if(!String(req.headers['content-type']||'').startsWith('application/json'))throw error('json_required',415);
   let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>8192)throw error('body_too_large',413);}
   let body;try{body=JSON.parse(raw||'{}');}catch{throw error('invalid_json');}
   if(url.pathname==='/api/auth/request-code'){json(200,await request(body.email,H.ip(req)));}
   else if(url.pathname==='/api/auth/verify'){const result=verify(body.challengeId,body.code,token);res.setHeader('Set-Cookie',cookie(result.token,30*86400));json(200,{account:result.account,bonusGranted:result.bonusGranted});}
   else if(main&&url.pathname==='/api/auth/sync'){json(200,{account:await main.resolve(req,res,{explicit:true})});}
   else if(url.pathname==='/api/auth/logout'){if(main)main.logout(req,res);else{logout(token);res.setHeader('Set-Cookie',cookie('',0));}json(200,{ok:true});}
   else throw error('not_found',404);
  }catch(e){if(e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));json(e.status||500,{error:e.status?e.message:'auth_unavailable',retryAfter:e.retryAfter});}
  return true;
 }
 return {request,verify,account,logout,handle,resolve};
}
async function sendEmail(email,code){
 return require('./mailer').sendMessage(email,'Your MMOEXP Match Center verification code','Your verification code is: '+code+'\n\nThis code expires in 10 minutes and can only be used once. Never share it with anyone.\nIf you did not request this email, you can ignore it.\n\nMMOEXP Match Center','<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:28px"><h2>Verify your email</h2><p>Use this code to sign in to MMOEXP Match Center:</p><p style="font-size:32px;font-weight:bold;letter-spacing:8px">'+code+'</p><p>This code expires in 10 minutes and can only be used once. Never share it with anyone.</p><p>If you did not request this email, you can ignore it.</p></div>');
}
module.exports={createAuth};
