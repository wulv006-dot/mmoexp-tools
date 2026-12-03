/* Shared local preview storage. Production accounts require server persistence. */
(function(global){
 'use strict';
 function validPercentageCoupon(r){
  if(r.couponType!=='percent'&&r.couponType!=='percent_fixed')return true;
  const ratio=r.discountRatio??100-r.percentOff;
  return Number.isFinite(ratio)&&ratio>=88&&ratio<100&&
   Number.isFinite(r.percentOff)&&r.percentOff>0&&r.percentOff<=12&&
   Math.abs(ratio+r.percentOff-100)<=.001&&
   Number.isFinite(r.maxDiscount)&&r.maxDiscount>0;
 }
 if(typeof module==='object'&&module.exports){
  module.exports={validPercentageCoupon};
  return;
 }
 var KEY='mmoexp_local_arena_v1',RULES='mmoexp_local_arena_rules_v1';
 function percentReward(id,percent,cost,minOrder,maxDiscount,monthlyStock){
  return {id,name:percent+'% Off Orders $'+minOrder+'+',kind:'coupon',categoryId:'all',cost,
   couponType:'percent',couponValue:0,percentOff:percent,discountRatio:100-percent,minOrder,maxDiscount,
   currency:'USD',validDays:14,validityMode:'relative',stackable:false,couponPolicyVersion:3,
   couponSite:'mmoexp',couponScene:'targeted',couponScopes:[],couponAutoIssue:false,claimLimit:0,
   userClaimLimit:0,stock:monthlyStock??0,monthlyStock,enabled:true,fulfillment:'MMOEXP account delivery'};
 }
 var couponDefaults=[[3,300,20,3,null],[5,700,40,8,300],[8,1400,60,15,150],[10,2400,100,25,50],[12,4000,150,40,20]]
  .map((tier,i)=>({...percentReward('coupon-l'+(i+1),...tier),sort:i}));
 var checkinReward={...percentReward('checkin-monthly',3,0,20,3,null),monthlyCheckin:true};
 var defaults={loginTickets:1,dailyTickets:10,correctCoins:20,guest:0,verify:0,daily:20,minStake:10,matchStakeLimit:100,couponEveryDays:7,couponMonthlyLimit:3,couponSchemeVersion:1,rewards:couponDefaults,
  checkin:{timeZone:'Asia/Shanghai',resetTime:'00:00',bonuses:Array(20).fill(0),rewards:Array.from({length:20},(_,i)=>i===19?{type:'coupon',coupon:checkinReward}:{type:'points',configured:false})}};
 function rules(){try{var r=JSON.parse(localStorage.getItem(RULES)),out=Object.assign({},JSON.parse(JSON.stringify(defaults)),r||{});var list=Array.isArray(out.rewards)?out.rewards:[];if(r&&!r.couponSchemeVersion){var samples={'fc-starter':'FC Coins Starter Reward','nba-starter':'NBA 2K VC Starter Reward','ncaa-starter':'College Football Reward','nfl-starter':'NFL Game Currency Reward','starter':'Game currency starter pack','credit':'MMOEXP order credit','premium':'Premium game reward'};list=list.filter(function(p){return samples[p.id]!==p.name;});couponDefaults.forEach(function(c){if(!list.some(function(p){return p.id===c.id;}))list.push(JSON.parse(JSON.stringify(c)));});out.couponSchemeVersion=1;}out.rewards=list.map(function(x,i){return Object.assign({id:'reward-'+i,categoryId:'all',game:'Other',kind:'product',image:'',description:'',stock:10,enabled:true,fulfillment:'Manual delivery'},x);});return out;}catch(e){return JSON.parse(JSON.stringify(defaults));}}
 function categoryList(r){
  var items=[{id:'all',name:'ALL',parentId:null,sort:0}].concat((Array.isArray(r.categories)?r.categories:[]).filter(function(c){return c&&c.id&&c.id!=='all'&&c.name;}));
  var unique=new Map();items.forEach(function(c){if(!unique.has(c.id))unique.set(c.id,Object.assign({},c));});items=Array.from(unique.values());
  items.forEach(function(c){if(c.id==='all')return;var parent=c.parentId||'all',seen=new Set([c.id]),at=parent;while(at!=='all'){if(seen.has(at)||!unique.has(at)){parent='all';break;}seen.add(at);at=unique.get(at).parentId||'all';}c.parentId=parent;});
  var out=[];function visit(id,path,depth){items.filter(function(c){return c.parentId===id;}).sort(function(a,b){return (a.sort||0)-(b.sort||0)||a.name.localeCompare(b.name);}).forEach(function(c){var full=path.concat(c.name);out.push(Object.assign({},c,{path:full.join(' / '),depth:depth}));visit(c.id,full,depth+1);});}
  out.push(Object.assign({},items[0],{path:'ALL',depth:0}));visit('all',[],1);return out;
 }
 function inCategory(r,id,target){if(target==='all')return true;var cats=categoryList(r),map=new Map(cats.map(function(c){return [c.id,c];})),at=id||'all',seen=new Set();while(at&&map.has(at)&&!seen.has(at)){if(at===target)return true;seen.add(at);at=map.get(at).parentId;}return false;}
 function setCategory(r,c){var list=categoryList(r);if(!c.id||c.id==='all'||!String(c.name||'').trim())throw Error('invalid_category');var parent=c.parentId||'all';if(!list.some(function(x){return x.id===parent;})||inCategory(r,parent,c.id))throw Error('invalid_parent');if(list.some(function(x){return x.id!==c.id&&x.parentId===parent&&x.name.toLowerCase()===c.name.trim().toLowerCase();}))throw Error('duplicate_category');r.categories=list.filter(function(x){return x.id!==c.id;}).concat([{id:c.id,name:c.name.trim(),parentId:parent,sort:c.sort||0}]).map(function(x){return {id:x.id,name:x.name,parentId:x.parentId,sort:x.sort||0};});return r;}
 function deleteCategory(r,id){if(id==='all')throw Error('reserved_category');var list=categoryList(r);if(list.some(function(c){return c.parentId===id;}))throw Error('category_has_children');r.categories=list.filter(function(c){return c.id!==id;}).map(function(c){return {id:c.id,name:c.name,parentId:c.parentId,sort:c.sort||0};});r.rewards=r.rewards.map(function(p){return p.categoryId===id?Object.assign({},p,{categoryId:'all'}):p;});return r;}
 function read(){try{return JSON.parse(localStorage.getItem(KEY))||null;}catch(e){return null;}}
 function write(s){localStorage.setItem(KEY,JSON.stringify(s));global.dispatchEvent(new Event('arena:changed'));}
 function log(s,type,amount,note){s.ledger=s.ledger||[];s.ledger.push({id:global.crypto.randomUUID(),type:type,amount:amount,balance:s.balance,note:note||'',at:new Date().toISOString()});}
 function commitPick(s,p,unused,now){
 if(!s.verified)throw Error('verify_required');if(!p.id||!['Home win','Draw','Away win'].includes(p.option))throw Error('invalid_pick');
 var old=s.picks.find(x=>x.id===p.id);if(old&&old.settled||(p.lockAt||old&&old.lockAt)<=now)throw Error('prediction_locked');
 if(old&&old.mode!=='ticket')throw Error('legacy_pick_locked');if(!old&&!(s.tickets>0))throw Error('no_prediction_tickets');
 if(old){var changed=old.option!==p.option;Object.assign(old,p,{updatedAt:new Date(now).toISOString()});return {edited:true,changed:changed};}
 s.tickets--;ticketLog(s,'prediction',-1,p.label||p.id,now);s.picks.push(Object.assign({},p,{mode:'ticket',stake:0,rewardCoins:rules().correctCoins??20,settled:false,at:new Date(now).toISOString()}));return {changed:true,edited:false};
 }
 function stakeAllowance(s,id){return {min:1,max:s.picks.some(x=>x.id===id)?1:Math.min(1,s.tickets||0),current:s.picks.some(x=>x.id===id)?1:0,balance:s.tickets||0};}
 function ticketLog(s,type,amount,note,now){s.ticketLedger=s.ticketLedger||[];s.ticketLedger.push({type:type,amount:amount,balance:s.tickets||0,note:note||'',at:new Date(now).toISOString()});}
 function settleMatch(s,id,result,now){if(!['Home win','Draw','Away win'].includes(result))throw Error('invalid_result');var picks=s.picks.filter(p=>p.id===id);if(!picks.length)throw Error('match_not_found');if(picks.some(p=>p.settled))throw Error('already_settled');picks.forEach(p=>{p.settled=true;p.result=result;p.won=p.option===result;p.settledAt=new Date(now).toISOString();var payout=p.mode==='ticket'?(p.won?p.rewardCoins:0):(p.won?p.stake*2:0);p.payout=payout;p.status=p.won?'won':'lost';s.balance+=payout;s.score=(s.score||0)+(p.won?1:0);log(s,'settle',payout,p.label+' · '+p.option+' · Result: '+result);});}
 function voidMatch(s,id,reason,now){var picks=s.picks.filter(p=>p.id===id);if(!picks.length)throw Error('match_not_found');if(picks.some(p=>p.settled))throw Error('already_settled');picks.forEach(p=>{p.settled=true;p.status='void';p.voidReason=reason;p.won=false;p.payout=0;p.settledAt=new Date(now).toISOString();if(p.mode==='ticket'){s.tickets=(s.tickets||0)+1;ticketLog(s,'match_refund',1,p.label+' · '+reason,now);}else{s.balance+=p.stake;log(s,'refund',p.stake,p.label+' · '+reason);}});}
 function couponValid(r){
  if(!Number.isFinite(r.minOrder)||r.minOrder<0)return false;
  var type=r.couponType||'fixed';if(!['fixed','percent','percent_fixed'].includes(type))return false;
  if(type==='fixed'){if(!Number.isFinite(r.couponValue)||r.couponValue<=0)return false;}
  else if(!validPercentageCoupon(r))return false;
  if(r.validityMode==='absolute'){if(!Number.isFinite(Date.parse(r.validFrom))||(r.validUntil&&(!Number.isFinite(Date.parse(r.validUntil))||Date.parse(r.validUntil)<=Date.parse(r.validFrom))))return false;}
  else if(!Number.isSafeInteger(r.validDays)||r.validDays<0||r.validDays>3650)return false;
  if(r.couponPolicyVersion>=2){
   if(!['all','mmoexp'].includes(r.couponSite)||!['targeted','registration','gift','activity'].includes(r.couponScene))return false;
   if(!Number.isSafeInteger(r.claimLimit)||r.claimLimit<0||!Number.isSafeInteger(r.userClaimLimit)||r.userClaimLimit<0)return false;
   var types=['','currency','items','account','powerleveling','package','cdk','gift_cards','top_up','coach'];
   if(!Array.isArray(r.couponScopes)||r.couponScopes.length>50||r.couponScopes.some(s=>!s||typeof s.gameName!=='string'||!s.gameName.trim()||s.gameName.length>100||!types.includes(s.productType||'')&&!(r.couponPolicyVersion>=3&&/^[1-9]\d*$/.test(s.productType))))return false;
  }
  if(r.couponPolicyVersion>=3){
   var id=v=>typeof v==='number'?Number.isSafeInteger(v)&&v>0:/^[1-9]\d*$/.test(String(v))&&Number.isSafeInteger(Number(v));
   if(typeof r.couponAutoIssue!=='boolean'||r.couponAutoIssue&&(r.couponScene!=='targeted'||type==='percent_fixed'))return false;
   if(type==='percent_fixed'&&r.couponScene!=='activity')return false;
   if(r.templateId&&!id(r.templateId)||r.couponGoodsId&&!id(r.couponGoodsId))return false;
   for(var field of ['couponTitle','couponBrief','sceneCode','couponUrl'])if(r[field]!==undefined&&typeof r[field]!=='string')return false;
   if((r.couponTitle||'').length>100||(r.couponBrief||'').length>1000||(r.sceneCode||'').length>50||(r.couponUrl||'').length>2048)return false;
   if(r.couponUrl){try{var url=new URL(r.couponUrl,'https://www.mmoexp.com');if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return false;}catch{return false;}}
   var seen=new Set();for(var scope of r.couponScopes){var key=scope.gameId||scope.gameName.trim().toLowerCase();if(seen.has(String(key))||scope.gameId&&!id(scope.gameId)||scope.includeChildren===false)return false;seen.add(String(key));
    if(scope.productTypes!==undefined&&(!Array.isArray(scope.productTypes)||scope.productTypes.length>20||scope.productTypes.some(t=>!types.includes(t)&&!id(t))||new Set(scope.productTypes).size!==scope.productTypes.length||scope.productTypes.includes('')&&scope.productTypes.length>1))return false;
    for(var name of ['categoryIds','serverIds'])if(scope[name]!==undefined&&(!Array.isArray(scope[name])||scope[name].length>500||scope[name].some(v=>!id(v))))return false;
   }
   if(r.couponGoodsId){var s=r.couponScopes[0],ts=s?.productTypes||[s?.productType].filter(Boolean);if(r.couponSite==='all'||r.couponScopes.length!==1||ts.length!==1||s.category||s.server||s.categoryIds?.length||s.serverIds?.length)return false;}
  }
  return true;
 }
 function couponScopeLabel(r){if(!(r.couponPolicyVersion>=2))return r.scope||'Eligible MMOEXP products';var types={currency:'Currency',items:'Items',account:'Accounts',powerleveling:'Powerleveling',package:'Packages',cdk:'CDK',gift_cards:'Gift cards',top_up:'Top up',coach:'Coaching'};return (r.couponSite==='all'?'All sites':'MMOEXP')+' · '+(r.couponScopes.length?r.couponScopes.map(s=>{var ts=s.productTypes?.length?s.productTypes:s.productType?[s.productType]:[],category=s.categoryNames?.length?s.categoryNames.join(', '):s.category|| (s.categoryIds?.length?'Selected subcategories':''),server=s.serverNames?.length?s.serverNames.join(', '):s.server||(s.serverIds?.length?'Selected server regions':'');return s.gameName+(ts.length?' / '+ts.map(t=>types[t]||'Selected product type').join(', '):' / All product types')+(category?' / '+category+' (including subcategories)':'')+(server?' / '+server:'');}).join('; ')+' · All order items must match':'All games');}
 function couponValidityLabel(r){return r.validityMode==='absolute'?'Valid '+new Date(r.validFrom).toLocaleDateString('en-GB')+(r.validUntil?' – '+new Date(r.validUntil).toLocaleDateString('en-GB'):' onward'):(r.validDays===0?'No expiry':(r.validDays??30)+' days after issue');}
 function rewardQuote(r){const fields=['monthlyStock','id','kind','name','cost','description','fulfillment','gameName','game','gameQuantity','gamePlatform','physicalModel','shippingRegions','shippingNotes','couponType','couponValue','minOrder','currency','percentOff','maxDiscount','validDays','scope','couponPolicyVersion','couponAutoIssue','couponTitle','couponBrief','couponGoodsId','templateId','couponScene','sceneCode','discountRatio','claimLimit','userClaimLimit','validityMode','validFrom','validUntil','couponSite','couponScopes','couponUrl','stackable'];const value={};for(const k of fields)if(r[k]!==undefined)value[k]=r[k];return JSON.stringify(value,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);}
 function couponLabel(r){return r.couponType==='percent_fixed'?'Main-site calculated reward':r.couponType==='percent'?r.percentOff+'% OFF':'$'+r.couponValue+' OFF';}
 function couponTerms(r){return (r.minOrder>0?'Orders $'+r.minOrder+'+':'No minimum spend')+(r.couponType==='percent'&&r.maxDiscount>0?' · Up to $'+r.maxDiscount+' off':'');}
 function couponDiscount(r,amount){if(r.couponType==='percent_fixed'||!couponValid(r)||!Number.isFinite(amount)||amount<r.minOrder)return 0;var discount=r.couponType==='percent'?amount*r.percentOff/100:r.couponValue;if(r.couponType==='percent'&&r.maxDiscount>0)discount=Math.min(discount,r.maxDiscount);return Math.round(Math.min(amount,discount)*100)/100;}
 function couponSnapshot(r){var out={couponType:r.couponType||'fixed',percentOff:r.percentOff||0,maxDiscount:r.maxDiscount||0};['couponPolicyVersion','validDays','couponAutoIssue','couponTitle','couponBrief','couponGoodsId','templateId','couponScene','sceneCode','discountRatio','claimLimit','userClaimLimit','validityMode','validFrom','validUntil','couponSite','couponScopes','couponUrl','stackable'].forEach(k=>{if(r[k]!==undefined)out[k]=JSON.parse(JSON.stringify(r[k]));});out.scope=couponScopeLabel(r);if(r.validityMode==='absolute')out.expiresAt=r.validUntil||null;return out;}
 function couponEligibility(s,now){var config=rules(),orders=(s.redemptions||[]).filter(function(o){return o.kind==='coupon'&&o.source!=='checkin'&&o.status!=='cancelled'&&o.at;}),month=new Date(now).toISOString().slice(0,7);var count=orders.filter(function(o){return o.at.slice(0,7)===month;}).length;var last=orders.reduce(function(n,o){return Math.max(n,Date.parse(o.at)||0);},0);if(count>=config.couponMonthlyLimit)return {ok:false,reason:'monthly_limit'};var next=last+config.couponEveryDays*86400000;if(last&&now<next)return {ok:false,reason:'cooldown',nextAt:new Date(next).toISOString()};return {ok:true};}
 function redeemReward(s,r,now,delivery){if(!s.verified)throw Error('verify_required');if(r.enabled===false)throw Error('unavailable');if(!Number.isSafeInteger(r.cost)||r.cost<1||s.balance<r.cost)throw Error('insufficient_points');var used=(s.redemptions||[]).filter(function(o){return o.rewardId===r.id&&o.status!=='cancelled';}).length;if(r.monthlyStock===undefined&&used>=r.stock)throw Error('sold_out');var order={rewardId:r.id,name:r.name,cost:r.cost,orderId:'DEMO-'+global.crypto.randomUUID().slice(0,8).toUpperCase(),at:new Date(now).toISOString(),status:'pending'};if(r.kind!=='coupon'){delivery=delivery||{};var required=r.kind==='physical'?['recipientName','country','address','city','postalCode']:['playerId','platform','server'];if(required.some(function(k){return !String(delivery[k]||'').trim();}))throw Error('delivery_required');if(r.kind==='physical'&&r.shippingRegions&&r.shippingRegions!=='*'){var regions=r.shippingRegions.split(/[,，;；]/).map(function(x){return x.trim().toLowerCase();});if(!regions.includes(String(delivery.country).trim().toLowerCase()))throw Error('shipping_unavailable');}order.delivery={};required.concat(['phone','notes']).forEach(function(k){order.delivery[k]=String(delivery[k]||'').trim().slice(0,300);});}Object.assign(order,{kind:r.kind||'product',recipientEmail:s.email,fulfillment:r.fulfillment||'Manual delivery',gameName:r.gameName||r.game||'',gameQuantity:r.gameQuantity||'',physicalModel:r.physicalModel||'',shippingRegions:r.shippingRegions||'',shippingNotes:r.shippingNotes||''});if(r.kind==='coupon'){var allowed=couponEligibility(s,now);if(!allowed.ok)throw Error(allowed.reason);if(!couponValid(r))throw Error('invalid_coupon');if(r.validityMode==='absolute'&&(now<Date.parse(r.validFrom)||(r.validUntil&&now>=Date.parse(r.validUntil))))throw Error('coupon_outside_window');if(r.userClaimLimit>0&&used>=r.userClaimLimit)throw Error('coupon_user_limit');if(r.couponType==='percent_fixed'&&!r.templateId)throw Error('main_template_required');Object.assign(order,{kind:'coupon',couponCode:'DEMO-'+global.crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase(),couponValue:r.couponValue,minOrder:r.minOrder,currency:r.currency||'USD',scope:r.scope||'Eligible MMOEXP products',stackable:false,validDays:r.validDays??30,expiresAt:r.validDays===0?null:new Date(now+(r.validDays??30)*86400000).toISOString(),status:'completed',couponStatus:'unused'},couponSnapshot(r));}s.balance-=r.cost;s.redemptions.push(order);log(s,'redeem',-r.cost,r.name);return order;}

 function validCheckinZone(zone){try{new Intl.DateTimeFormat('en-GB',{timeZone:zone}).format(0);return typeof zone==='string'&&zone.length<=80;}catch(e){return false;}}
 var checkinBoundaryCache=new Map();
 function checkinParts(at,zone){var values={};new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)).forEach(function(p){values[p.type]=p.value;});return {day:values.year+'-'+values.month+'-'+values.day,hour:Number(values.hour),minute:Number(values.minute)};}
 function shiftCheckinDate(day,amount){var d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+amount);return d.toISOString().slice(0,10);}
 function checkinBoundary(day,c){
  var key=c.timeZone+'|'+c.resetTime+'|'+day;if(checkinBoundaryCache.has(key))return checkinBoundaryCache.get(key);
  var target=Date.parse(day+'T'+c.resetTime+':00Z'),wanted=day+' '+c.resetTime,offsets=new Set(),exact=[],after=[];
  [-129600000,0,129600000].forEach(function(delta){var at=target+delta,p=checkinParts(at,c.timeZone);offsets.add(Date.parse(p.day+'T'+String(p.hour).padStart(2,'0')+':'+String(p.minute).padStart(2,'0')+':00Z')-at);});
  offsets.forEach(function(offset){var at=target-offset,p=checkinParts(at,c.timeZone),local=p.day+' '+String(p.hour).padStart(2,'0')+':'+String(p.minute).padStart(2,'0');if(local===wanted)exact.push(at);else if(local>wanted)after.push(at);});
  var result=Math.min.apply(null,exact.length?exact:after.length?after:[target]);checkinBoundaryCache.set(key,result);if(checkinBoundaryCache.size>512)checkinBoundaryCache.delete(checkinBoundaryCache.keys().next().value);return result;
 }
 function checkinWindow(now,c){c=c||checkinConfig(rules());var today=checkinParts(now,c.timeZone).day,day=now<checkinBoundary(today,c)?shiftCheckinDate(today,-1):today;return {day:day,yesterday:shiftCheckinDate(day,-1),nextResetAt:new Date(checkinBoundary(shiftCheckinDate(day,1),c)).toISOString()};}
 function checkinResetLabel(c){var names={'Europe/London':'London time','Europe/Berlin':'Berlin time','Europe/Paris':'Paris time','America/New_York':'US Eastern time','America/Chicago':'US Central time','America/Denver':'US Mountain time','America/Los_Angeles':'US Pacific time','UTC':'UTC','Asia/Shanghai':'China time'};return 'Resets '+c.resetTime+' '+(names[c.timeZone]||c.timeZone);}
 function checkinConfig(r){
  var raw=r.checkin||{},fallback=[0,0,10,0,0,0,30];
  var bonuses=Array.isArray(raw.bonuses)&&raw.bonuses.length>=1&&raw.bonuses.length<=90&&raw.bonuses.every(function(n){return Number.isSafeInteger(n)&&n>=0&&n<=100000;})?raw.bonuses.slice():fallback;
  bonuses=bonuses.slice(0,31);while(bonuses.length<31)bonuses.push(0);
  var rewards=bonuses.map(function(_,i){var entry=(raw.rewards||[])[i]||{};return {configured:entry.configured!==false&&i<((raw.bonuses||fallback).length),milestone:typeof entry.milestone==='boolean'?entry.milestone:(i>=((raw.bonuses||fallback).length)?false:null),type:['points','coupon','both'].includes(entry.type)?entry.type:'points',couponId:typeof entry.couponId==='string'?entry.couponId:'',coupon:entry.coupon&&typeof entry.coupon==='object'?Object.assign({},entry.coupon):null};});
  var zone=validCheckinZone(raw.timeZone)?raw.timeZone:'America/New_York',reset=/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.resetTime||'')?raw.resetTime:'00:00';
  var milestones=(Array.isArray(raw.ticketMilestones)?raw.ticketMilestones:[]).filter(function(m){return m&&m.enabled!==false&&Number.isSafeInteger(m.day)&&m.day>=1&&m.day<=31&&Number.isSafeInteger(m.tickets)&&m.tickets>0&&m.tickets<=100000;}).filter(function(m,i,list){return list.findIndex(x=>x.day===m.day)===i;}).map(m=>({day:m.day,tickets:m.tickets})).sort((a,b)=>a.day-b.day);
  return {timeZone:zone,resetTime:reset,enabled:raw.enabled!==false,title:typeof raw.title==='string'&&raw.title!=='{days}-day check-in'?raw.title.slice(0,80):'Monthly check-in',description:'Miss a day? Your monthly count stays.',bonuses:bonuses,rewards:rewards,ticketMilestones:milestones};
 }
 function checkinRewardCoupon(r,entry,index){
  if(!entry||entry.type==='points')return null;
  if(entry.coupon&&typeof entry.coupon==='object')return Object.assign({},entry.coupon,{id:entry.coupon.monthlyCheckin?'checkin-monthly':'checkin-custom-day-'+(index+1),kind:'coupon',enabled:true,currency:'USD'});
  return (r.rewards||[]).find(function(x){return x.id===entry.couponId&&x.kind==='coupon';})||null;
 }
 function dailyStatus(s,now){
  var r=rules(),config=checkinConfig(r),window=checkinWindow(now,config),day=window.day,yesterday=window.yesterday;
  var lastAt=Date.parse(s.dailyClaimedAt||'');
  if(!Number.isFinite(lastAt)){lastAt=(s.ledger||[]).filter(function(l){return l.type==='daily'&&String(l.at||'').slice(0,10)===s.daily;}).reduce(function(at,l){var value=Date.parse(l.at);return Number.isFinite(value)?Math.max(at,value):at;},-Infinity);}
  var lastDay=Number.isFinite(lastAt)?checkinWindow(lastAt,config).day:s.daily;
  var dates=new Set();
  (s.checkinClaims||[]).forEach(function(c){if(/^\d{4}-\d{2}-\d{2}$/.test(c.day||''))dates.add(c.day);});
  (s.ledger||[]).filter(function(l){return l.type==='daily'&&Number.isFinite(Date.parse(l.at));}).forEach(function(l){dates.add(checkinWindow(Date.parse(l.at),config).day);});
  if(lastDay&&/^\d{4}-\d{2}-\d{2}$/.test(lastDay))dates.add(lastDay);
  var month=day.slice(0,7),monthCount=Array.from(dates).filter(function(d){return d.slice(0,7)===month&&d<=day;}).length;
  var claimed=dates.has(day)||!!lastDay&&lastDay>=day,streak=monthCount;
  var days=new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7)),0)).getUTCDate(),cycleDay=Math.max(1,Math.min(31,claimed?monthCount:monthCount+1));
  var reward=config.enabled?config.rewards[cycleDay-1]:{type:'points',couponId:''};
  var bonus=config.enabled&&reward.type!=='coupon'?config.bonuses[cycleDay-1]:0;
  var coupon=checkinRewardCoupon(r,reward,cycleDay-1);
  var milestone=config.ticketMilestones.find(m=>m.day===cycleDay),milestoneClaimed=(s.checkinMilestoneClaims||[]).some(m=>m.month===month&&m.day===cycleDay),extra=!claimed&&!milestoneClaimed&&milestone?milestone.tickets:0;
  return {claimed:claimed,streak:streak,monthCount:monthCount,monthDays:days,cycleDay:cycleDay,bonus:0,tickets:(r.dailyTickets??10)+extra,baseTickets:r.dailyTickets??10,bonusTickets:extra,total:0,day:day,month:month,nextResetAt:window.nextResetAt,rewardType:reward.type,coupon:coupon,couponId:reward.couponId};
 }
 function checkinCoupon(s,r,status,now){
  if(!r||r.kind!=='coupon'||r.enabled===false)throw Error('checkin_coupon_unavailable');
  if(!s.email||!s.email.includes('@'))throw Error('verify_required');
  var used=(s.redemptions||[]).filter(function(o){return o.rewardId===r.id&&o.status!=='cancelled';}).length;
  if(!Number.isSafeInteger(r.stock)||r.stock<0)throw Error('invalid_coupon');
  if(r.monthlyStock===undefined&&used>=r.stock)throw Error('checkin_coupon_sold_out');
  if(!couponValid(r))throw Error('invalid_coupon');
  return Object.assign({rewardId:r.id,name:r.name,cost:0,source:'checkin',checkinDay:status.cycleDay,checkinDate:status.day,recipientEmail:s.email,orderId:'DEMO-'+global.crypto.randomUUID().slice(0,8).toUpperCase(),at:new Date(now).toISOString(),kind:'coupon',couponCode:'DEMO-'+global.crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase(),couponValue:r.couponValue,minOrder:r.minOrder,currency:r.currency||'USD',scope:r.scope||'Eligible MMOEXP products',stackable:false,validDays:r.validDays??30,expiresAt:r.validDays===0?null:new Date(now+(r.validDays??30)*86400000).toISOString(),status:'completed',couponStatus:'unused',deliveryMode:'local_preview'},couponSnapshot(r));
 }
 function claimDaily(s,now){if(!checkinConfig(rules()).enabled)throw Error('checkin_disabled');if(!s.verified)throw Error('verify_required');var status=dailyStatus(s,now);if(status.claimed)throw Error('daily_claimed');var base=rules().dailyTickets??10,extra=status.bonusTickets||0,count=base+extra;s.tickets=(s.tickets||0)+base;ticketLog(s,'daily',base,'Daily check-in · '+status.day,now);if(extra){s.tickets+=extra;s.checkinMilestoneClaims=s.checkinMilestoneClaims||[];s.checkinMilestoneClaims.push({month:status.month,day:status.cycleDay,tickets:extra,at:new Date(now).toISOString()});ticketLog(s,'monthly_milestone',extra,'Monthly check-in · '+status.cycleDay+' check-ins · '+status.month,now);}s.daily=status.day;s.dailyClaimedAt=new Date(now).toISOString();s.checkinClaims=s.checkinClaims||[];s.checkinClaims.push({day:status.day,at:new Date(now).toISOString(),tickets:count,baseTickets:base,bonusTickets:extra,points:0});log(s,'daily_ticket',0,'Daily check-in · +'+count+' prediction tickets');status.total=0;status.bonus=0;status.tickets=count;status.couponOrder=null;return status;}
 global.ArenaStore={key:KEY,rulesKey:RULES,couponValid:couponValid,rewardQuote:rewardQuote,couponLabel:couponLabel,couponTerms:couponTerms,couponScopeLabel:couponScopeLabel,couponValidityLabel:couponValidityLabel,couponDiscount:couponDiscount,checkinConfig:checkinConfig,validCheckinZone:validCheckinZone,checkinWindow:checkinWindow,checkinResetLabel:checkinResetLabel,checkinRewardCoupon:checkinRewardCoupon,dailyStatus:dailyStatus,checkinCoupon:checkinCoupon,claimDaily:claimDaily,rules:rules,read:read,write:write,log:log,commitPick:commitPick,stakeAllowance:stakeAllowance,settleMatch:settleMatch,voidMatch:voidMatch,ticketLog:ticketLog,redeemReward:redeemReward,couponEligibility:couponEligibility,categoryList:categoryList,inCategory:inCategory,setCategory:setCategory,deleteCategory:deleteCategory,saveRules:function(r){var cats=categoryList(r);r.categories=cats.map(function(c){return {id:c.id,name:c.name,parentId:c.parentId,sort:c.sort||0};});r.rewards=r.rewards.map(function(p){return Object.assign({},p,{categoryId:cats.some(function(c){return c.id===p.categoryId;})?p.categoryId:'all'});});localStorage.setItem(RULES,JSON.stringify(r));global.dispatchEvent(new Event('arena:rules'));}};
})(typeof window==='undefined'?undefined:window);
