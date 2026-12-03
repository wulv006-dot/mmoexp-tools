/* Real email authentication. No demo code or credential is stored in the browser. */
(function(global){
 'use strict';
 var current=null,ready,inflight=null,authEpoch=0;
 var authSignal='mmoexp_auth_changed_v1';
 function announce(account){try{var accountId=account?.id??null,prior=null;try{prior=JSON.parse(localStorage.getItem(authSignal)||'null');}catch{}if(prior&&prior.accountId===accountId)return;localStorage.setItem(authSignal,JSON.stringify({accountId:accountId,nonce:Date.now()+':'+Math.random()}));}catch{}}
 async function providers(){return api('providers');}
 async function api(path,body){
  var r;try{r=await MatchMainSite.appFetch('api/auth/'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(20000)});}catch(e){throw Error('auth_unavailable');}
  var d;try{d=await r.json();}catch(e){throw Error('auth_unavailable');}if(!r.ok)throw Object.assign(Error(d.error||'auth_unavailable'),{retryAfter:d.retryAfter});return d;
 }
 async function apply(account,bonus){
  var previous=current;current=account||null;var s=ArenaStore.read();if(!s)return;
  announce(account);
  if(global.ArenaRemote&&(s.accountId!==(account?.id??null)||(previous?.id??null)!==(account?.id??null)))global.ArenaRemote.resetAccount(account);
  if(global.ArenaRemote){await global.ArenaRemote.refresh({force:true});global.dispatchEvent(new Event('arena:auth'));return;}
  s.verified=!!account;s.email=account?account.email:'';s.accountId=account?account.id:null;
  if(account){
   var credited=s.authBonusAccounts||[];
   if(!credited.includes(account.id)){
    // The database is authoritative for reward eligibility. Preserve existing demo balance.
    var credit=Number(account.verificationBonus)||0;
    if(credit>0&&!s.emailBonusClaimed){s.balance+=credit;ArenaStore.log(s,'verify',credit,'Verified email bonus');}
    credited.push(account.id);s.authBonusAccounts=credited;
   }
   s.emailBonusClaimed=true;
  }
  ArenaStore.write(s);global.dispatchEvent(new Event('arena:auth'));
 }
 async function refresh(options){if(options&&options.force){authEpoch++;inflight=null;}if(inflight)return inflight;var epoch=authEpoch,request=(async()=>{try{var d=await api('me');if(epoch===authEpoch)await apply(d.account);return current;}catch(e){if(epoch===authEpoch&&['account_changed','login_required','main_token_mismatch','account_disabled'].includes(e.message)){await apply(null);return null;}global.dispatchEvent(new Event('arena:offline'));return current;}finally{if(inflight===request)inflight=null;}})();inflight=request;return request;}
 global.ArenaAuth={get account(){return current;},providers,api,continueSession:async function(){
  const {account}=await api('sync',{});
  authEpoch++;inflight=null;await apply(account);
  return account;
 },logout:async function(){
  await api('logout',{});authEpoch++;inflight=null;await apply(null);
 },expire:async function(){authEpoch++;inflight=null;await apply(null).catch(()=>{});},refresh,get ready(){return ready;}};
 global.ArenaRemote?.resetAccount(null);
 ready=refresh();
 ready.then(function(){try{var u=new URL(location.href);if(u.searchParams.get('auth_error')){if(global.P2&&P2.toast)P2.toast('MMOEXP sign-in could not be completed. Please try again.');u.searchParams.delete('auth_error');history.replaceState(null,'',u.pathname+u.search+u.hash);}}catch{}});
 global.addEventListener('pageshow',refresh);
 global.addEventListener('focus',refresh);
 global.addEventListener('storage',function(e){if(e.key!==authSignal)return;try{if(localStorage.getItem(authSignal)!==e.newValue)return;}catch{}authEpoch++;inflight=null;var target;try{target=JSON.parse(e.newValue).accountId;}catch{}if(target!==undefined&&(current?.id??null)===target&&ArenaStore.read()?.accountId===target){refresh({force:true});return;}current=null;global.ArenaRemote?.resetAccount(null);global.dispatchEvent(new Event('arena:auth'));refresh({force:true});});
})(window);
