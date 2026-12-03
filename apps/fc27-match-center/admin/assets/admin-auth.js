'use strict';
(() => {
 const A=window.Api;
 function lost(){
  if(!A.session)return;
  A.session=null;
  window.dispatchEvent(new Event('admin:auth-lost'));
 }
 async function request(path,body){
  const actor=A.session;
  const headers=body?{'Content-Type':'application/json'}:{};
  if(body&&actor)headers['X-Admin-CSRF']=actor.csrf;
  const r=await fetch(window.__MC_BASE+'/api/'+path,{credentials:'same-origin',redirect:'error',cache:'no-store',
   method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
  const result=await r.json();
  if(r.status===401&&actor===A.session)lost();
  if(path!=='auth/login'&&actor&&actor!==A.session) throw Error('admin_session_changed');
  if(!r.ok||result?.error)throw Error(result?.error?.message||result?.error||'request_failed');
  return result;
 }
 function accept(value){
  if(A.session?.admin.authVersion!==value.admin.authVersion||A.session?.csrf!==value.csrf)A.session=value;
  return value.admin;
 }
 window.AdminAuth={
  request,capture:()=>A.session,current:session=>!!session&&session===A.session,
  verify:()=>request('auth/session').then(accept),
  login:(username,password)=>request('auth/login',{username,password}).then(accept),
  logout:()=>request('auth/logout',{}).then(lost)
 };
})();
