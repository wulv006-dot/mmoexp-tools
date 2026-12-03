/* Browser cache is presentation-only. Every balance-changing action is server-authorized. */
(function(g){'use strict';var S=g.ArenaStore;if(!S||g.__STATIC_FRONTEND)return;var originalWrite=S.write,originalSaveRules=S.saveRules;var busyRefresh=null,generation=0,sessionGeneration=0;
 const snapshotVersions=new Map();
 function acceptSnapshot(d){
  if(!d.owner||!Number.isSafeInteger(d.revision)||!d.snapshotEpoch)return true;
  const key='mmoexp_wallet_snapshot_v1:'+encodeURIComponent(d.owner),incoming={epoch:d.snapshotEpoch,epochAt:Number(d.snapshotEpochAt)||0,revision:d.revision};let known=snapshotVersions.get(d.owner);
  try{const stored=JSON.parse(localStorage.getItem(key)||'null');if(stored&&(!known||stored.epochAt>known.epochAt||stored.epoch===known.epoch&&stored.revision>known.revision))known=stored;}catch{}
  if(known&&(incoming.epochAt<known.epochAt||incoming.epoch===known.epoch&&incoming.revision<known.revision))return false;
  snapshotVersions.set(d.owner,incoming);try{localStorage.setItem(key,JSON.stringify(incoming));}catch{}return true;
 }
 async function api(action,body){var r;try{r=await MatchMainSite.appFetch('api/arena/'+action,{method:body?'POST':'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(25000)});}catch(e){throw Error('server_unavailable');}var d;try{d=await r.json();}catch(e){throw Error('server_unavailable');}if(!r.ok)throw Error(d.error||'server_unavailable');return d;}
 function publish(d){if(!d.state){if(d.rules)originalSaveRules(d.rules);return;}if(!acceptSnapshot(d))return;try{var old=S.read();if(old&&!old.serverManaged){if(!localStorage.getItem('mmoexp_legacy_preview_backup_v1'))localStorage.setItem('mmoexp_legacy_preview_backup_v1',JSON.stringify(old));if(!localStorage.getItem('mmoexp_legacy_rules_backup_v1')&&localStorage.getItem(S.rulesKey))localStorage.setItem('mmoexp_legacy_rules_backup_v1',localStorage.getItem(S.rulesKey));}if(d.rules)localStorage.setItem(S.rulesKey,JSON.stringify(d.rules));}catch(e){}originalWrite(d.state);if(d.state.accountId===null&&g.ArenaAuth?.account)g.ArenaAuth.expire().catch(()=>{});g.dispatchEvent(new Event('arena:rules'));}
 let lastSyncAt=0;
 function syncStatus(ok){if(ok)lastSyncAt=Date.now();g.ExperienceSync?.set('account',{ok:ok,pending:false,at:lastSyncAt});if(g.navigator?.onLine===false)ok=false;var el=document.getElementById("account-sync-status");if(!el){el=document.createElement("div");el.id="account-sync-status";el.setAttribute("role","status");el.className="account-sync-banner";document.body.append(el);}el.hidden=ok;el.textContent=ok?"":"Unable to sync your account. Please check your connection and retry.";if(!ok){var retry=document.createElement('button');retry.type='button';retry.className='account-sync-retry';retry.textContent='Retry';retry.onclick=async function(){retry.disabled=true;retry.textContent='Retrying…';try{await refresh({force:true});}catch(e){}finally{retry.disabled=false;retry.textContent='Retry';}};el.append(retry);}g.dispatchEvent(new CustomEvent("arena:sync",{detail:{ok:ok}}));}
 let stateVersion=0;
 // Refreshes may overlap an action; crossing a login boundary invalidates its UI result,
 // even when the same account signs in again before the response arrives.
 function resetAccount(account){lastSyncAt=0;g.ExperienceSync?.set('account',{ok:null,at:0,pending:true});generation++;sessionGeneration++;stateVersion++;busyRefresh=null;originalWrite({serverManaged:true,verified:false,accountId:account?.id??null,email:'',balance:0,tickets:0,picks:[],redemptions:[],ledger:[],ticketLedger:[],checkinClaims:[]});document.querySelectorAll?.('dialog.arena-dialog,dialog.reward-detail-dialog').forEach(d=>{d.close();d.remove();});}
 async function refresh(options){g.ExperienceSync?.set('account',{pending:true});if(options&&options.force){generation++;busyRefresh=null;}if(busyRefresh)return busyRefresh;var epoch=generation,version=stateVersion,request=api(g.ArenaAuth?.account?'state':'catalog').then(d=>{if(epoch===generation&&version===stateVersion){publish(d);syncStatus(true);}return d;}).catch(e=>{if(epoch===generation&&version===stateVersion&&document.body){if(['login_required','account_changed','main_token_mismatch'].includes(e.message))g.ArenaAuth?.expire();else syncStatus(false);}throw e;}).finally(()=>{if(busyRefresh===request)busyRefresh=null;});busyRefresh=request;var result=await request;while(busyRefresh&&busyRefresh!==request){request=busyRefresh;result=await request;}return result;}
 const redemptionRequests=new Map();
 function accountScope(){return g.ArenaAuth?(g.ArenaAuth.account?.id??null):(S.read()?.accountId??null);}
 function coordinateRedemption(storageKey,fn){
  return g.navigator?.locks?.request?g.navigator.locks.request('mmoexp-redemption:'+storageKey,fn):fn();
 }
 function claimRedemption(key,storageKey){
  return coordinateRedemption(storageKey,()=>{
   let pending=null,stored=true;try{pending=localStorage.getItem(storageKey);}catch{stored=false;}
   // A different tab may already have recovered and cleared a failed request.
   // Only use the in-memory fallback when browser storage itself is unavailable.
   if(!stored)pending=redemptionRequests.get(key)||null;
   const requestId=pending||crypto.randomUUID();redemptionRequests.set(key,requestId);
   try{localStorage.setItem(storageKey,requestId);}catch{}
   return requestId;
  });
 }
 async function action(name,body){
  const actingAccount=accountScope(),session=sessionGeneration;
  if(g.ArenaAuth&&!g.ArenaAuth.account)throw Error('verify_required');
  if(body.accountId!==undefined&&body.accountId!==actingAccount)throw Error('account_changed');
  const current=()=>session===sessionGeneration&&actingAccount===accountScope();
  const key=name==='redeem'?JSON.stringify([actingAccount,body.rewardId,body.delivery||{}]):null,storageKey=key?'mmoexp_pending_redemption_v1:'+key:null;
  if(key){const pending=claimRedemption(key,storageKey);body.requestId=typeof pending==='string'?pending:await pending;}
  if(!current())throw Error('account_changed');
  stateVersion++;busyRefresh=null;const epoch=generation;let d;
  try{d=await api(name,body);}catch(e){
   if((['verify_required','login_required','main_token_mismatch','account_changed'].includes(e.message))&&g.ArenaAuth&&current()){
    await g.ArenaAuth.expire?.();await g.ArenaAuth.refresh({force:true});
    if(g.P2?.toast)g.P2.toast('Your session changed or expired. Please sign in again before continuing.');
   }
   refresh({force:true}).catch(()=>{});throw e;
  }
  if(!current())throw Error('account_changed');
  if(key){
   const cleared=coordinateRedemption(storageKey,()=>{
    if(!current())return;
    redemptionRequests.delete(key);
    try{if(localStorage.getItem(storageKey)===body.requestId)localStorage.removeItem(storageKey);}catch{}
   });
   if(cleared&&typeof cleared.then==='function')await cleared;
  }
  if(!current())throw Error('account_changed');
  if(epoch===generation||actingAccount!==null&&d.state?.accountId===actingAccount){stateVersion++;busyRefresh=null;publish(d);syncStatus(true);}
  if(!current())throw Error('account_changed');
  return d.result;
 }
 S.write=function(){/* Never accept a browser-calculated balance as server funds. */};
 S.commitPick=async function(s,p,stake){return action('pick',{accountId:s?.accountId??accountScope(),id:p.id,league:p.league,option:p.option,stake:stake});};
 S.claimDaily=async function(s){return action('daily',{accountId:s?.accountId??accountScope()});};
 S.redeemReward=async function(s,r,at,delivery){return action('redeem',{accountId:s?.accountId??accountScope(),rewardId:r.id,rewardQuote:S.rewardQuote(r),delivery:delivery||{}});};
 g.ArenaRemote={active:true,api:api,refresh:refresh,action:action,publish:publish,resetAccount:resetAccount};
 g.ArenaRemote.ready=refresh().catch(()=>{g.dispatchEvent(new Event('arena:offline'));});
 let resumeTimer=null;
 function resume(){if(document.hidden)return;clearTimeout(resumeTimer);resumeTimer=setTimeout(()=>{resumeTimer=null;if(!document.hidden)refresh({force:true}).catch(()=>{});},120);}
 g.addEventListener('focus',resume);g.addEventListener('pageshow',resume);g.addEventListener('online',resume);
 g.addEventListener('offline',()=>{clearTimeout(resumeTimer);resumeTimer=null;if(!document.hidden&&document.body)syncStatus(false);});
 document.addEventListener?.('visibilitychange',()=>{if(document.hidden){clearTimeout(resumeTimer);resumeTimer=null;}else resume();});
 setInterval(()=>{if(!document.hidden&&g.navigator?.onLine!==false)refresh().catch(()=>{});},30000);
})(window);
