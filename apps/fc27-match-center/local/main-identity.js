'use strict';
const crypto=require('node:crypto');
const H=require('./http-security');
const {createProvider}=require('./mmoexp-provider');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const idle=900000, absolute=3600000;
function createIdentity(S,{now=Date.now,provider=createProvider(),pepper=process.env.MC_SESSION_PEPPER}={}){
 S.q.exec(`CREATE TABLE IF NOT EXISTS mc_sessions(token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, main_fp TEXT NOT NULL, expires_at INTEGER NOT NULL, absolute_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS mc_sessions_expiry ON mc_sessions(expires_at);
 CREATE TABLE IF NOT EXISTS auth_external_links(provider TEXT NOT NULL,subject TEXT NOT NULL,account_id TEXT NOT NULL,linked_at INTEGER NOT NULL,PRIMARY KEY(provider,subject),UNIQUE(provider,account_id));
 CREATE TABLE IF NOT EXISTS mc_logged_out(main_fp TEXT PRIMARY KEY, marker TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mc_identity_key(id INTEGER PRIMARY KEY CHECK(id=1), pepper TEXT NOT NULL);`);
 if(!pepper){
  S.q.run('INSERT OR IGNORE INTO mc_identity_key VALUES(1,?)',crypto.randomBytes(32).toString('hex'));
  pepper=S.q.get('SELECT pepper FROM mc_identity_key WHERE id=1').pepper;
 }
 function setCookie(res,token,age){
  res.setHeader('Set-Cookie',`mc_session=${token}; Path=${H.base||'/'}; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`);
 }
 function clear(res,key){
  if(key) S.q.run('DELETE FROM mc_sessions WHERE token_hash=?',key);
  setCookie(res,'',0);
 }
 function mainToken(req){
  const cookie=H.cookie(req,'ba-user-token'), header=req.headers['x-mc-main-token'];
  if(req.headersDistinct?.['x-mc-main-token']?.length>1) throw H.fail('ambiguous_main_token',400);
  if(header!==undefined&&!header) throw H.fail('invalid_main_token',400);
  if(cookie&&header&&cookie!==header) throw H.fail('main_token_mismatch',400);
  const token=cookie||header;
  if(token&&(typeof token!=='string'||!/^[!-~]{1,4096}$/.test(token)||/[;,]/.test(token))) throw H.fail('invalid_main_token');
  return token;
 }
 const fingerprint=token=>hash(pepper+token);
 const logoutMarker=fp=>S.q.get('SELECT marker FROM mc_logged_out WHERE main_fp=?',fp)?.marker;
 function logout(req,res){
  const session=H.cookie(req,'mc_session'), key=session&&hash(session);
  const token=mainToken(req);
  S.tx(()=>{
   const fps=new Set([token?fingerprint(token):null,key?S.q.get('SELECT main_fp FROM mc_sessions WHERE token_hash=?',key)?.main_fp:null]);
   for(const fp of fps){
    if(!fp) continue;
    S.q.run('INSERT INTO mc_logged_out VALUES(?,?) ON CONFLICT(main_fp) DO UPDATE SET marker=excluded.marker',fp,crypto.randomUUID());
    S.q.run('DELETE FROM mc_sessions WHERE main_fp=?',fp);
   }
  });
  clear(res,key);
 }
 async function resolve(req,res,{fresh=false,optional=false,explicit=false}={}){
  const session=H.cookie(req,'mc_session'), key=session&&hash(session);
  const row=key&&S.q.get(`SELECT s.*,a.email,a.banned,l.subject FROM mc_sessions s
   JOIN auth_accounts a ON a.id=s.account_id JOIN auth_external_links l ON l.account_id=a.id AND l.provider='mmoexp'
   WHERE s.token_hash=? AND s.expires_at>?`,key,now());
  const token=mainToken(req);
  if(!token){
   if(key) clear(res,key);
   if(optional) return null;
   throw H.fail('login_required',401);
  }
  const fp=fingerprint(token), marker=logoutMarker(fp);
  if(marker&&!explicit){
   if(key) clear(res,key);
   if(optional) return null;
   throw H.fail('login_required',401);
  }
  if(key&&!row&&fresh){
   clear(res,key);
   throw H.fail('account_changed',409);
  }
  let account;
  if(row&&!row.banned&&!fresh&&!explicit&&row.main_fp===fp){
   account={id:row.account_id,email:row.email?.includes('@')?row.email:null,mmoexpUserId:row.subject};
  }else{
   const profile=await provider.verify(token);
   if(logoutMarker(fp)!==marker) throw H.fail('account_changed',409);
   if(row&&!S.q.get('SELECT 1 FROM mc_sessions WHERE token_hash=?',key)) throw H.fail('account_changed',409);
   if(!profile){
    if(key) clear(res,key);
    if(optional) return null;
    throw H.fail('login_required',401);
   }
   if(row&&row.subject!==profile.uid){
    clear(res,key);
    throw H.fail('account_changed',409);
   }
   account=S.tx(()=>{
    const link=S.q.get('SELECT account_id FROM auth_external_links WHERE provider=? AND subject=?','mmoexp',profile.uid);
    const id=link?.account_id||crypto.randomUUID();
    if(profile.email&&S.q.get('SELECT 1 FROM auth_accounts WHERE email=? AND id<>?',profile.email,id)) throw H.fail('account_link_conflict',409);
    if(link){
     if(S.q.get('SELECT banned FROM auth_accounts WHERE id=?',id)?.banned) throw H.fail('account_disabled',403);
     S.q.run('UPDATE auth_accounts SET email=? WHERE id=?',profile.email||('unavailable:'+id),id);
    }else{
     S.q.run('INSERT INTO auth_accounts(id,email,verified_at) VALUES(?,?,?)',id,profile.email||('unavailable:'+id),now());
     S.q.run('INSERT INTO auth_external_links VALUES(?,?,?,?)','mmoexp',profile.uid,id,now());
    }
    return {id,email:profile.email||null,mmoexpUserId:profile.uid};
   });
  }
  const t=now(), tokenOut=row&&row.main_fp===fp?session:crypto.randomBytes(32).toString('base64url');
  const until=row?.absolute_at??t+absolute;
  if(until<=t) throw H.fail('login_required',401);
  const expiry=Math.min(t+idle,until);
  S.tx(()=>{
   if(explicit&&marker) S.q.run('DELETE FROM mc_logged_out WHERE main_fp=?',fp);
   S.q.run('DELETE FROM mc_sessions WHERE expires_at<=?',t);
   if(tokenOut!==session&&key) S.q.run('DELETE FROM mc_sessions WHERE token_hash=?',key);
   S.q.run(`INSERT INTO mc_sessions VALUES(?,?,?,?,?)
    ON CONFLICT(token_hash) DO UPDATE SET expires_at=excluded.expires_at`,hash(tokenOut),account.id,fp,expiry,until);
  });
  setCookie(res,tokenOut,Math.ceil((expiry-t)/1000));
  return {...account,verified:true,provider:'mmoexp'};
 }
 return {resolve,logout};
}
module.exports={createIdentity};
