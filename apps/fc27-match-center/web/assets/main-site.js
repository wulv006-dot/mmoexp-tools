'use strict';
(() => {
 const url=new URL(location.href);
 const callback=url.searchParams.get('ba-user-token');
 let exchanged=Promise.resolve();
 if(url.searchParams.has('ba-user-token')){
  url.searchParams.delete('ba-user-token');
  url.searchParams.delete('member_welcome');
  history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  if(callback){
   const query=new URLSearchParams({'ba-user-token':callback,member_welcome:'1'});
   exchanged=fetch('/ajax/html?'+query,{credentials:'same-origin',cache:'no-store',redirect:'error'})
    .then(response=>{if(!response.ok) throw Error('social_login_unavailable');})
    .catch(()=>{window.addEventListener('DOMContentLoaded',()=>window.P2?.toast('Unable to complete sign-in. Please try again.'),{once:true});});
  }
 }
 function safeReturn(){
  const home=window.__MC_BASE+'/';
  const target=new URL(location.href);
  try{
   const path=decodeURIComponent(target.pathname);
   if(target.origin!==location.origin||!path.startsWith(home)||
      !/^\/(?:[a-z0-9-]+\.html)?$/i.test(path.slice(window.__MC_BASE.length))) return location.origin+home;
   target.searchParams.delete('ba-user-token');
   target.searchParams.delete('member_welcome');
   return target.href;
  }catch{return location.origin+home;}
 }
 function token(){
  return document.cookie.split(';').map(part=>part.trim()).find(part=>part.startsWith('ba-user-token='))?.slice('ba-user-token='.length)||'';
 }
 async function appFetch(route,init={}){
  await exchanged;
  if(!/^api\/(?:arena\/(?:state|pick|daily|redeem|catalog|membership)|auth\/(?:me|providers|logout|sync))$/.test(route)) throw Error('invalid_identity_route');
  const headers=new Headers(init.headers);
  const value=token();
  if(value&&route!=='api/arena/catalog')headers.set('X-MC-Main-Token',value);
  return fetch(window.__MC_BASE+'/'+route,{...init,headers,credentials:'same-origin',redirect:'error'});
 }
 async function login({email,password,social}){
  const query=social?'?'+new URLSearchParams({act:'loginapp',selfurl:safeReturn(),site_id:'266',type:social}):'';
  const body=social?undefined:new URLSearchParams({usname:email,passwd:password,remPwd:'0',site_id:'266'});
  const response=await fetch('/user/login.html'+query,{method:'POST',body,credentials:'same-origin',redirect:'error',cache:'no-store',
   headers:{'X-Requested-With':'XMLHttpRequest',Accept:'application/json, text/javascript, */*; q=0.01'},signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  if(!response.ok||Number(data.code)!==1) throw Error(String(data.msg||'Unable to sign in.').slice(0,400));
  if(social){
   const target=new URL(data.data?.redirect_url||data.redirect_url,location.origin);
   if(target.protocol!=='https:'||target.username||target.password||![location.origin,'https://accounts.google.com','https://www.facebook.com'].includes(target.origin)) throw Error('Invalid sign-in redirect.');
   location.assign(target.href);
   return false;
  }
  return true;
 }
 window.MatchMainSite={appFetch,login,hasToken:()=>Boolean(token())};
})();
