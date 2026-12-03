(() => {
 'use strict';
 const KEY='mmoexp_local_arena_v1',rules=()=>ArenaStore.rules(),initial=()=>({balance:0,email:'',verified:false,picks:[],daily:'',score:0,redemptions:[],ledger:[]});
 let state=ArenaStore.read();if(!state){state=initial();ArenaStore.log(state,'guest',state.balance,'Welcome');ArenaStore.write(state);}
 const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const save=()=>ArenaStore.write(state);
 const main=$('main');if(!main)return;
 document.querySelectorAll('a[href="points.html"]').forEach(a=>a.remove());
 const lead=$('.hero-lead');if(lead)lead.textContent='Sign in for 1 free prediction. Check in for daily tickets. Correct picks earn reward coins.';
 const tags=$('.hero-tags');if(tags)tags.innerHTML=window.mcMarkup('<span class="htag">Verified email required</span><span class="htag">Sign in · Get a free ticket</span><span class="htag">Free predictions · Game rewards</span>');
 const panel=document.createElement('section');panel.className='arena-panel';panel.id='arena-panel';
 const hero=$('.site-hero')||$('.rewards-hero');if(hero)hero.append(panel);else if($('.sports-layout'))$('.sports-layout').after(panel);else if($('.mc-head'))$('.mc-head').after(panel);else main.prepend(panel);
 let bottomPanel=null;
 if(main.classList.contains('home-match-first')){main.prepend(panel);bottomPanel=document.createElement('section');bottomPanel.className='arena-panel arena-bottom';bottomPanel.id='arena-bottom';main.append(bottomPanel);if(hero)hero.remove();}
 const checkinViewport=window.matchMedia('(min-width:761px)');
 checkinViewport.addEventListener('change',event=>{const detail=document.querySelector('.arena-checkin-wrap');if(detail)detail.open=event.matches;});
 const dialog=document.createElement('dialog');dialog.className='arena-dialog';document.body.append(dialog);
 function openDialog(){if(!dialog.isConnected)document.body.append(dialog);dialog.showModal();}
 let active=null,codeSent=false,predictionBusy=false;
 dialog.addEventListener('cancel',e=>{if(predictionBusy)e.preventDefault();});
 dialog.addEventListener('close',()=>{if(dialog.open)return;const password=dialog.querySelector('input[type="password"]');if(password)password.value='';dialog.classList.remove('login-drawer');dialog.removeAttribute('aria-labelledby');});
 function close(){if(predictionBusy)return;dialog.close();dialog.classList.remove("prediction-dialog","login-drawer");dialog.removeAttribute("aria-labelledby");active=null;}
 let calendarMonth=null;
 function checkinMarkup(status){
  const r=rules(),config=ArenaStore.checkinConfig(r);if(!config.enabled)return '';
  const month=calendarMonth||status.day.slice(0,7);
  const year=Number(month.slice(0,4)),monthIndex=Number(month.slice(5,7))-1,first=new Date(Date.UTC(year,monthIndex,1));
  const monthTitle=first.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
  const recorded=new Map(),claims=state.checkinClaims||[];
  claims.forEach(c=>{if(/^\d{4}-\d{2}-\d{2}$/.test(c.day||''))recorded.set(c.day,c);});
  const legacyDays=new Map();
  (state.ledger||[]).filter(l=>(l.type==='daily'||l.type==='streak')&&Number.isFinite(Date.parse(l.at))).forEach(l=>{
   const day=ArenaStore.checkinWindow(Date.parse(l.at),config).day,entry=legacyDays.get(day)||{points:0,hasDaily:false};
   if(l.type==='daily')entry.hasDaily=true;
   if(Number.isFinite(l.amount))entry.points+=l.amount;
   legacyDays.set(day,entry);
  });
  legacyDays.forEach((entry,day)=>{if(entry.hasDaily&&!recorded.has(day))recorded.set(day,{points:entry.points});});
  if(status.claimed&&!recorded.has(status.day))recorded.set(status.day,{});
  const leading=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(year,monthIndex+1,0)).getUTCDate(),cells=Math.ceil((leading+days)/7)*7;
  const week=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  let body='';
  for(let cell=0;cell<cells;cell++){
   if(cell%7===0)body+='<tr>';
   const date=new Date(Date.UTC(year,monthIndex,1-leading+cell)),key=date.toISOString().slice(0,10),outside=key.slice(0,7)!==month,today=key===status.day,claim=recorded.get(key),checked=recorded.has(key);
   let detail=checked?'Checked in':key===status.day?'Available to check in':key<status.day?'No check-in recorded':'Upcoming';
   const tooltip=(checked||key>=status.day)?'+'+(r.dailyTickets??10)+' prediction tickets':'No check-in';
   detail+=' · '+tooltip;
   const label=key+' · '+detail+(today?' · Today':'');
   body+='<td aria-label="'+esc(label)+'"><span class="arena-calendar-cell '+(outside?'is-outside ':'')+(checked?'is-recorded ':'')+(today?'is-today ':'')+(!checked&&key<status.day?'is-past':'')+'" tabindex="0" aria-label="'+esc(label)+'"><span>'+date.getUTCDate()+'</span>'+(checked?'<i aria-hidden="true">✓</i>':'')+'<span class="arena-date-tooltip" role="tooltip">'+esc(tooltip)+'</span></span></td>';
   if(cell%7===6)body+='</tr>';
  }
  const done=Array.from(recorded.keys()).filter(k=>k.slice(0,7)===month).length;
  const milestones=config.ticketMilestones.map(m=>{const awarded=(state.checkinMilestoneClaims||[]).some(x=>x.month===month&&x.day===m.day),passed=done>=m.day;return '<span class="arena-cycle-marker '+(awarded?'is-complete':'')+'"><b>'+m.day+' check-ins</b><small>+'+m.tickets+' tickets</small><span class="arena-milestone-status">'+(awarded?'Claimed ✓':passed?'Threshold reached · No retroactive award':(m.day-done)+' more check-ins')+'</span></span>';}).join('');
  const monthCount=Array.from(recorded.keys()).filter(k=>k.slice(0,7)===month).length;
  return '<section class="arena-checkin arena-monthly-checkin" aria-label="Check-in calendar"><div class="arena-calendar-top"><div><b>'+esc(monthTitle)+'</b><span>'+esc(config.title.replace(/\{days\}/g,config.bonuses.length))+'</span></div><div class="arena-calendar-controls"><button type="button" data-checkin-month="-1" aria-label="Previous check-in month">‹</button><button type="button" data-checkin-month="today" title="Return to the current month">'+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][monthIndex]+'</button><button type="button" data-checkin-month="1" aria-label="Next check-in month">›</button></div></div><div class="arena-cycle-heading"><strong>'+status.monthCount+' check-in'+(status.monthCount===1?'':'s')+' this month</strong><span>Monthly cumulative · '+(status.claimed?'Today claimed':'Check-in '+status.cycleDay+' available')+'</span></div><div class="arena-cycle-rail">Daily check-in: +'+(r.dailyTickets??10)+' prediction tickets.'+(milestones?'<div class="arena-ticket-milestones">'+milestones+'</div>':'')+'</div><p class="arena-monthly-rule">Check in once a day. Missed days won’t reset your count. Your check-in count resets on the 1st; tickets and coins stay. Reset time is shown below.</p><table class="arena-calendar-table" aria-label="'+esc(monthTitle)+' check-in activity"><thead><tr>'+week.map(d=>'<th scope="col">'+d+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table><div class="arena-calendar-legend"><span><i class="legend-checked"></i>Checked in</span><span><i class="legend-empty"></i>No record</span><span>'+monthCount+' day'+(monthCount===1?'':'s')+' this month</span></div><div class="arena-checkin-foot"><span>'+esc(ArenaStore.checkinResetLabel(config))+'</span><span>'+esc(config.description)+'</span></div></section>';
 }
 function featuredRewardHead(reward){
  const coupon=reward.kind==='coupon';
  let image='';try{const value=String(reward.image||''),u=new URL(value.replace(/^\/assets\/uploads\//,'assets/uploads/'),location.href);if(['http:','https:'].includes(u.protocol)||/^data:image\/(png|jpeg|webp);base64,/.test(value))image=value;}catch(e){}
  const name=coupon?ArenaStore.couponLabel(reward):reward.name;
  const terms=coupon?ArenaStore.couponTerms(reward):reward.kind==='physical'?'Physical reward':reward.gameQuantity||'In-game reward';
  return `<div class="arena-reward-main">${!coupon?`<span class="arena-reward-thumb"><span aria-hidden="true">${reward.kind==='physical'?'▣':'✦'}</span>${image?`<img src="${esc(image)}" alt="" loading="lazy">`:''}</span>`:''}<div class="arena-reward-copy"><strong><span class="arena-reward-name">${esc(name)}</span><span class="arena-reward-arrow" aria-hidden="true">↗</span></strong><span class="arena-goal-terms">${esc(terms)}</span></div></div>`;
 }
 function homeRewardCards(rewards){
 return rewards.length?'<div class="arena-featured-rewards">'+rewards.map((reward,index)=>`<button class="arena-goal ${reward.kind==='coupon'?'is-coupon':'is-product'}" data-arena="rewards" aria-label="View reward: ${esc(reward.name)}" title="${esc(reward.name)}"><span class="arena-goal-kicker">${esc(reward.displayTitle||(index===0?'Starter reward':'Top reward'))}</span>${featuredRewardHead(reward)}<div class="arena-reward-progress" role="progressbar" aria-label="Reward coins progress" aria-valuemin="0" aria-valuemax="${reward.cost}" aria-valuenow="${Math.min(state.balance,reward.cost)}"><i data-ui-width="${Math.max(0,Math.min(100,state.balance/reward.cost*100))}%"></i></div><span class="arena-goal-cost">${Number(reward.cost).toLocaleString('en-US')} coins</span><span class="arena-goal-footer"><span class="arena-goal-distance">${state.balance<reward.cost?Number(reward.cost-state.balance).toLocaleString('en-US')+' more coins':'Goal reached ✓'}</span><span class="arena-goal-stock">${(Number.isFinite(reward.availableStock)?reward.availableStock:Math.max(0,Number(reward.stock||0)-(state.redemptions||[]).filter(order=>order.rewardId===reward.id&&order.status!=='cancelled').length)).toLocaleString('en-US')}/${Math.max(0,reward.claimLimit>0?Math.min(Number(reward.stock||0),reward.claimLimit):Number(reward.stock||0))} left</span></span></button>`).join('')+'</div>':'';
}
function pointsActivity(){
 if(!state.verified)return '<section class="arena-points-activity" aria-label="Coin history"><h3>Coin history</h3><p>Sign in to view your coin history.</p></section>';
 const labels={daily_ticket:'Daily prediction tickets',daily:'Daily check-in',streak:'Check-in milestone',verify:'Email bonus',welcome:'Welcome',guest:'Welcome',stake:'Prediction committed',stake_adjust:'Prediction adjusted',settle:'Prediction settled',settlement_correction:'Result correction',match_refund_correction:'Ticket refund correction',settlement:'Prediction reward',win:'Prediction reward',refund:'Coins refunded',redeem:'Reward redemption',redeem_refund:'Redemption refunded',checkin_coupon:'Check-in coupon'};
 const entries=(state.ledger||[]).filter(entry=>Number(entry.amount)!==0).slice(-30).reverse();
 const rows=entries.map(entry=>{
  const amount=Number(entry.amount)||0,date=new Date(entry.at),dateLabel=Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(date):'';
  const label=entry.type==='settle'?(amount>0?'Correct prediction · Reward received':'Prediction settled · No reward'):(labels[entry.type]||'Coin adjustment');
  const detail=['stake','stake_adjust','settle','redeem','refund','redeem_refund'].includes(entry.type)?entry.note||'':'';
  return '<div class="arena-activity-row"><span>'+esc(label)+(detail?'<small class="arena-activity-detail">'+esc(detail)+'</small>':'')+'<small>'+esc(dateLabel)+(Number.isFinite(Number(entry.balance))?' · Balance '+Number(entry.balance).toLocaleString('en-US'):'')+'</small></span><b class="'+(amount>0?'is-credit':amount<0?'is-debit':'is-neutral')+'">'+(amount>0?'+':'')+amount.toLocaleString('en-US')+' coins</b></div>';
 });
 return '<section class="arena-points-activity" aria-label="Coin history"><h3>Coin history <span>Latest '+entries.length+'</span></h3><div class="arena-activity-list" tabindex="0" aria-label="Recent coin changes">'+(rows.length?rows.join(''):'<p>Your coin changes will appear here.</p>')+'</div></section>';
}
function render(){
 const account=document.querySelector('.header-account');if(account){account.textContent=state.verified?'My account':'Sign in';account.dataset.arena=state.verified?'account':'verify';account.title=state.verified?'View your tickets, coins and predictions':'Sign in to get your first prediction ticket';}
 if(main.classList.contains('account-page')||document.querySelector('.sports-layout,.match-layout')){panel.remove();patchNotes();return;}
 const guideOpen=!!(bottomPanel||panel).querySelector('.arena-earn-guide[open]');
 const previousCheckin=(bottomPanel||panel).querySelector('.arena-checkin-wrap');
 const checkinOpen=previousCheckin?previousCheckin.open:window.matchMedia('(min-width:761px)').matches;
 const checkin=ArenaStore.dailyStatus(state,Date.now());
 const coupons=rules().rewards.filter(r=>r.enabled!==false&&r.kind==='coupon').sort((a,b)=>a.cost-b.cost);const nextCoupon=coupons.filter(r=>r.cost<=state.balance).slice(-1)[0]||coupons[0];
 const featuredSlots=Array.isArray(rules().featuredRewards)?rules().featuredRewards:null;
 const featuredRewards=featuredSlots?featuredSlots.filter(slot=>slot.enabled!==false).map(slot=>{const reward=rules().rewards.find(r=>r.id===slot.rewardId&&r.enabled!==false);return reward?Object.assign({},reward,{displayTitle:slot.title}):null;}).filter(Boolean):(coupons.length>1?[coupons[0],coupons[coupons.length-1]]:coupons);
 const pending=state.picks.filter(p=>!p.settled).reduce((n,p)=>n+p.stake,0);
 const nextAction=!state.verified?'verify':!state.tickets&&!checkin.claimed?'daily':'matches';
 const actionLabel=!state.verified?'Sign in · Get '+(rules().loginTickets??1)+' ticket':nextAction==='daily'?'Collect daily tickets':'Make your next pick';
 panel.innerHTML=window.mcMarkup(`<div class="arena-account arena-member"><div class="arena-member-head"><div class="arena-eyebrow">${bottomPanel?'Available prediction tickets':'Reward coins'}<span class="arena-email-bonus">${state.verified?'Signed in ✓':'Sign in · Get 1 prediction ticket'}</span></div><button class="arena-account-status ${state.verified?'is-verified':''}" data-arena="verify">${state.verified?'Email verified ✓':'Sign in to predict'}</button></div><div class="arena-reward-overview"><div class="arena-score"><div class="arena-balance"><span class="arena-balance-value">${Number(bottomPanel?(state.verified?state.tickets||0:0):state.balance).toLocaleString('en-US')}</span><small>${bottomPanel?'TICKETS':'COINS'}</small></div><p>${bottomPanel?'Predict '+(state.verified?state.tickets||0:0)+' more matches · 1 ticket per match':'<strong>'+(state.tickets||0)+'</strong> prediction tickets available'}</p>${bottomPanel?'<p class="arena-secondary-balance">Reward coins: <strong>'+Number(state.balance).toLocaleString('en-US')+'</strong> <button type="button" data-arena="rewards">View rewards ↗</button></p>':''}${state.verified?'':'<p>Sign in to receive your first prediction ticket.</p>'}</div>${bottomPanel?homeRewardCards(featuredRewards):''}</div>${bottomPanel?'':pointsActivity(checkin)}<div class="arena-actions"><button data-arena="${nextAction}">${actionLabel}</button><button class="arena-secondary" data-arena="${nextAction==='daily'?'rewards':'daily'}" ${checkin.claimed?'disabled':''}>${nextAction==='daily'?'View rewards':checkin.claimed?'Checked in today ✓':'Check in +'+(rules().dailyTickets??10)+' tickets'}</button></div></div>${checkinMarkup(checkin)?`<details class="arena-checkin-wrap" ${checkinOpen?'open':''}><summary>Daily check-in <span>View your rewards <b aria-hidden="true">＋</b></span></summary>${checkinMarkup(checkin)}</details>`:''}<details class="arena-earn-guide" ${guideOpen?'open':''}><summary>How it works <span>Check in. Predict. Get rewarded.</span></summary><div class="arena-earn-grid"><div><b>Sign in to start</b><p>Receive 1 prediction ticket once after your first sign-in.</p></div><div><b>Daily prediction tickets</b><p>${state.verified?'Keep building towards your next reward.':'Check in to collect free prediction tickets.'}</p></div><div><b>Build your monthly check-in count</b><p>${esc(ArenaStore.checkinResetLabel(ArenaStore.checkinConfig(rules())))}. Missed days keep your monthly count. Check in to collect prediction tickets.</p></div><div><b>Make a correct prediction</b><p>Use 1 free ticket per match. Correct picks earn reward coins; incorrect picks do not deduct coins.</p></div></div></details>`);
 if(main.classList.contains('home-match-first')&&window.HomeBanner)HomeBanner.mount(panel);
 if(bottomPanel){
  bottomPanel.replaceChildren();panel.querySelectorAll('.arena-checkin-wrap,.arena-earn-guide').forEach(node=>bottomPanel.append(node));
  const member=panel.querySelector('.arena-member'),calendar=bottomPanel.querySelector('.arena-checkin-wrap');
  if(member&&calendar){
   member.insertAdjacentHTML('beforeend',window.mcMarkup('<a class="arena-checkin-link" href="#arena-bottom">View check-in calendar <span aria-hidden="true">↓</span></a>'));
   member.querySelector('.arena-checkin-link').onclick=event=>{event.preventDefault();calendar.open=true;bottomPanel.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});};
  }
 }
 panel.querySelectorAll('.arena-reward-thumb img').forEach(img=>{img.onerror=()=>{img.hidden=true;};});
 if(state.verified){const head=panel.querySelector('.arena-member-head');if(head)head.insertAdjacentHTML('beforeend',window.mcMarkup('<button class="arena-signout" data-arena="signout" type="button">Sign out</button>'));}
 patchNotes();
 }
 async function verify(){
 if(window.ArenaAuth&&ArenaAuth.account)return P2.toast('You are signed in to MMOEXP.');
 if(!dialog.isConnected)document.body.append(dialog);
 dialog.classList.add('login-drawer');dialog.setAttribute('aria-labelledby','login-title');
 dialog.innerHTML=window.mcMarkup("<div class=\"login-template-head\"><span>MMOEXP · LOG IN</span><button type=\"button\" class=\"login-close\" data-close aria-label=\"Close sign-in\">×</button></div><div class=\"login-content\"><h2 id=\"login-title\">Log in to Match Center</h2><p class=\"login-lead\">Use your MMOEXP account. Your predictions and rewards stay with your account.</p><div class=\"login-socials\"><button type=\"button\" data-main-social=\"google\"><span class=\"login-social-icon login-google\" aria-hidden=\"true\">G</span><span>Continue with Google</span></button><button type=\"button\" data-main-social=\"facebook\"><span class=\"login-social-icon login-facebook\" aria-hidden=\"true\">f</span><span>Continue with Facebook</span></button></div><div class=\"login-divider\" aria-hidden=\"true\">or continue with email</div><form id=\"arena-main-form\"><label for=\"arena-email\">Email</label><div class=\"login-field\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"3\"/><path d=\"m4 7 8 6 8-6\"/></svg><input placeholder=\"you@example.com\" id=\"arena-email\" name=\"email\" type=\"email\" required autocomplete=\"username\" maxlength=\"254\"></div><label for=\"arena-password\">Password</label><div class=\"login-field\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"5\" y=\"10\" width=\"14\" height=\"11\" rx=\"3\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3m-4 5v2\"/></svg><input placeholder=\"Enter your password\" id=\"arena-password\" name=\"password\" type=\"password\" required autocomplete=\"current-password\" maxlength=\"256\"></div><p id=\"arena-error\" role=\"alert\"></p><button class=\"login-submit\" type=\"submit\">Log in and continue</button></form><p class=\"login-signup\">No account yet? <a href=\"https://www.mmoexp.com/#login\" target=\"_blank\" rel=\"noopener\">Create one on MMOEXP</a></p></div>");
 const form=$('#arena-main-form'),error=$('#arena-error'),password=$('#arena-password');
 const continueButton=document.createElement('button');
 continueButton.type='button';continueButton.className='login-submit';
 continueButton.textContent='Continue with MMOEXP';
 if(MatchMainSite.hasToken()) form.before(continueButton);
 let loginBusy=false;const loginButtons=[continueButton,form.querySelector('[type="submit"]'),...dialog.querySelectorAll('[data-main-social]')];
 const current=()=>dialog.open&&dialog.querySelector('#arena-main-form')===form;
 async function attempt(social,resume=false){
  if(loginBusy||!current())return;
  loginBusy=true;loginButtons.forEach(b=>b.disabled=true);error.textContent='';
  try{
   if(resume||await MatchMainSite.login({email:$('#arena-email').value,password:password.value,social})){
    const signedIn=await ArenaAuth.continueSession();
    if(!signedIn)throw Error('Unable to confirm your MMOEXP session.');
    if(dialog.open)close();
   }
  }catch(e){if(current())error.textContent=e.message;}
  finally{password.value='';loginBusy=false;loginButtons.forEach(b=>b.disabled=false);}
 }
 continueButton.onclick=()=>attempt(undefined,true);
 form.onsubmit=e=>{e.preventDefault();if(form.reportValidity())attempt();};
 dialog.querySelectorAll('[data-main-social]').forEach(button=>button.onclick=()=>attempt(button.dataset.mainSocial));
 if(!dialog.open)openDialog();$('#arena-email').focus({preventScroll:true});dialog.scrollTop=0;
 }
 function patchNotes(){
 const latest=ArenaStore.read();if(latest)state=latest;
 let settled=false;
 (window.ArenaRemote?[]:document.querySelectorAll('.match[data-final-result],#hero[data-final-result]')).forEach(card=>{
  const result=card.dataset.finalResult,id=card.dataset.id,picks=state.picks.filter(p=>p.id===id);
  if(!result||!picks.length||picks.some(p=>p.settled))return;
  try{ArenaStore.settleMatch(state,id,result,Date.now());settled=true;}catch(error){console.warn('Points settlement skipped:',error.message);}
 });
 if(settled){save();return;}
 document.querySelectorAll('.vote-note').forEach(n=>{const text=state.verified?'1 ticket per match · Correct pick: +'+(rules().correctCoins??20)+' coins · Changes are free':'Sign in to receive 1 free prediction ticket. Check in daily for more.';if(n.textContent!==text)n.textContent=text;});
 document.querySelectorAll('.vote[data-vote], #vote-big').forEach(group=>{
 const id=group.dataset.vote||new URLSearchParams(location.search).get('id');
 group.querySelectorAll('.vbtn[data-pick]').forEach(b=>{const option=({h:'Home win',d:'Draw',a:'Away win'})[b.dataset.pick],p=state.picks.find(x=>x.id===id&&x.option===option),selected=!!p;if(b.classList.contains('on')!==selected)b.classList.toggle('on',selected);let amount=b.querySelector('[data-arena-points]');if(!amount){amount=document.createElement('span');amount.dataset.arenaPoints='';amount.className='arena-choice-points';b.append(amount);}const text=p?' ✓':'';if(amount.textContent!==text)amount.textContent=text;});
 const card=group.closest('.match');if(card){const head=card.querySelector('[data-vtotal]');if(head&&head.textContent!=='Your prediction')head.textContent='Your prediction';}
 });
 }
 document.addEventListener('click',async e=>{
 if(e.target.closest('[data-close]')){close();return;}
 const monthButton=e.target.closest('[data-checkin-month]');if(monthButton){const delta=monthButton.dataset.checkinMonth;if(delta==='today')calendarMonth=null;else{const current=calendarMonth||ArenaStore.dailyStatus(state,Date.now()).day.slice(0,7),date=new Date(Date.UTC(Number(current.slice(0,4)),Number(current.slice(5,7))-1+Number(delta),1));if(date.getUTCFullYear()>=1900&&date.getUTCFullYear()<=2200)calendarMonth=date.toISOString().slice(0,7);}render();return;}
 const action=e.target.closest('[data-arena]');if(action){const a=action.dataset.arena;if(a==='account'){location.href='account.html';return;}
 if(a==='verify')verify();
 if(a==='signout'){
  dialog.innerHTML=window.mcMarkup('<h2>Sign out of Match Center?</h2><p>'+esc(state.email)+'</p><button type="button" id="arena-confirm-signout">Sign out</button><button class="arena-cancel" type="button" data-close>Cancel</button>');
  openDialog();$('#arena-confirm-signout').onclick=async()=>{try{await ArenaAuth.logout();state=ArenaStore.read()||initial();close();render();P2.toast('Signed out. Your local preview history is kept.');}catch(e){P2.toast('Unable to sign out. Please try again.');}};
 }
 if(a==='matches'){const target=document.querySelector('#hot')||document.querySelector('.feed');if(target)target.scrollIntoView({behavior:'smooth',block:'start'});else location.href='sports.html';}
 if(a==='daily'){state=ArenaStore.read()||initial();if(!state.verified){verify();return;}try{const claim=await ArenaStore.claimDaily(state,Date.now());save();render();P2.toast('Check-in claimed: +'+claim.tickets+' prediction tickets.'+(claim.couponUnavailable?' The check-in coupon is temporarily unavailable.':''));if(claim.couponOrder&&window.CouponView)CouponView.open(claim.couponOrder);}catch(error){P2.toast(({coupon_email_unsupported:'Your account email is not supported for automatic coupon delivery. Please contact customer support.',daily_claimed:'Daily reward already claimed.',checkin_coupon_unavailable:'The check-in coupon is unavailable. Please contact support.',checkin_coupon_sold_out:'The check-in coupon is out of stock. No reward was claimed.',invalid_coupon:'The coupon settings need to be checked.',verify_required:'Please verify your email first.'})[error.message]||'Unable to claim daily rewards.');render();}}
 if(a==='rewards'){const shop=document.querySelector('#reward-shop');if(shop)shop.scrollIntoView({behavior:'smooth',block:'start'});else location.href='rewards.html';}
 if(a==='reset'&&confirm('Reset this local points preview?')){state=initial();ArenaStore.log(state,'guest',state.balance,'Preview reset welcome points');save();render();}return;}
 const reward=e.target.closest('[data-legacy-reward]');if(reward){if(!state.verified)return verify();const cost=Number(reward.dataset.reward);if(state.balance<cost)return P2.toast('Keep predicting to reach this reward.');state.balance-=cost;state.redemptions.push({name:reward.dataset.name,cost});ArenaStore.log(state,'redeem',-cost,reward.dataset.name);save();render();P2.toast('Demo redemption recorded. No real reward was issued.');return;}
 const b=e.target.closest('.vbtn[data-pick]');if(!b||b.disabled)return;
 const group=b.closest('[data-vote]'),card=b.closest('.match');const id=group?group.dataset.vote:new URLSearchParams(location.search).get('id');if(!id)return;
 e.preventDefault();e.stopImmediatePropagation();
 state=ArenaStore.read()||initial();
 const option=({h:'Home win',d:'Draw',a:'Away win'})[b.dataset.pick];
 const previous=state.picks.find(p=>p.id===id);
 const matchNode=card||document.querySelector('#hero');
 const kickoff=matchNode?Date.parse(matchNode.dataset.kickoff):NaN;
 const lockAt=Number.isFinite(kickoff)?kickoff-30*60000:previous&&previous.lockAt;
 if(state.picks.some(p=>p.id===id&&p.settled)||(lockAt&&Date.now()>=lockAt))return P2.toast('Predictions are closed. This pick can no longer be changed.');
 const names=Array.from((card||document.querySelector('#hero')||document).querySelectorAll(card?'.team .nm':'.mh-team .nm')).map(n=>n.textContent);
 if(!state.verified){verify();return;}
 active={id,league:card?card.dataset.league:(new URLSearchParams(location.search).get('league')||(previous&&previous.league)),option,hasDraw:!!((group||document.querySelector('#vote-big')).querySelector('[data-pick="d"]')),label:names.length===2?names.join(' vs '):previous?previous.label:'Match '+id,lockAt:lockAt||null};
 const existing=state.picks.find(p=>p.id===id);const available=state.tickets||0;
 dialog.classList.add('prediction-dialog');
 const rewardCoins=existing?Number(existing.rewardCoins??rules().correctCoins??20):Number(rules().correctCoins??20);
 const choiceClass=value=>value==='Home win'?'choice-home':value==='Away win'?'choice-away':'choice-draw';
 dialog.innerHTML=window.mcMarkup('<form id="arena-ticket-form"><div class="arena-eyebrow">MATCH PREDICTION</div><h2>'+(existing?'Change your prediction':'Confirm your prediction')+'</h2><p class="prediction-match-name">'+esc(active.label)+'</p><div class="prediction-confirm-summary">'+(existing?'<div><span>Previous pick</span><strong>'+esc(existing.option)+'</strong></div>':'')+'<div><span>'+(existing?'New pick':'Your pick')+'</span><strong class="'+choiceClass(active.option)+'">'+esc(active.option)+'</strong></div><div><span>Ticket cost</span><strong>'+(existing?'0 · Free change':'1 prediction ticket')+'</strong></div><div><span>Available tickets</span><strong>'+available+'</strong></div><div><span>If correct</span><strong>+'+rewardCoins+' reward coins</strong></div></div><p class="prediction-explainer">Changes are free until 30 minutes before kick-off. An incorrect pick does not deduct reward coins.'+(active.league&&P2.leagueById(active.league)&&P2.leagueById(active.league).sport==='soccer'?' Win/draw/loss includes extra time; penalty shootouts are excluded.':'')+'</p><p id="arena-ticket-error" role="alert"></p><button type="submit" '+(!existing&&!available?'disabled':'')+'>'+(existing?'Save changes':'Confirm · Use 1 ticket')+'</button><button type="button" class="arena-cancel" data-close>Cancel</button>'+(!existing&&!available?'<p class="prediction-explainer">No tickets available. Check in on the home page to collect more.</p>':'')+'</form>');
 const predictionForm=dialog.querySelector('#arena-ticket-form'),predictionAccount=state.accountId??null;
 const currentPrediction=()=>dialog.isConnected&&dialog.open&&dialog.querySelector('#arena-ticket-form')===predictionForm&&(ArenaStore.read()?.accountId??null)===predictionAccount;
 predictionForm.onsubmit=async ev=>{
  ev.preventDefault();if(predictionBusy||!currentPrediction())return;
  const btn=ev.target.querySelector('[type=submit]'),draft={...active};predictionBusy=true;btn.disabled=true;btn.setAttribute('aria-busy','true');btn.textContent='Saving prediction…';
  dialog.querySelector('[data-close]').disabled=true;$('#arena-ticket-error').textContent='';
  try{
   state=ArenaStore.read()||state;
   const result=await ArenaStore.commitPick(state,draft,1,Date.now());if(!currentPrediction())return;if(result.changed)save();
   state=ArenaStore.read()||state;render();
   const receipt=PredictionStatus.receipt(result,draft,state.tickets);
   dialog.innerHTML=window.mcMarkup('<div class="prediction-receipt-mark" aria-hidden="true">✓</div><h2>'+esc(receipt.title)+'</h2><p class="prediction-receipt-copy" role="status">'+esc(receipt.text)+'</p><p class="prediction-match-name">'+esc(draft.label)+'</p><div class="prediction-confirm-summary"><div><span>Saved pick</span><strong class="'+choiceClass(receipt.option)+'">'+esc(receipt.option)+'</strong></div><div><span>Tickets used this time</span><strong>'+receipt.ticketCost+'</strong></div><div><span>Tickets remaining</span><strong>'+receipt.tickets+'</strong></div></div><p class="prediction-explainer">If this pick is correct, +'+rewardCoins+' reward coins will be added after the final result is confirmed.</p><button type="button" class="prediction-done" data-close>Done</button><a class="prediction-receipt-link" href="account.html?tab=predictions">View my predictions</a>');
   dialog.querySelector('[data-close]').focus();
  }catch(err){
   if(!currentPrediction())return;
   const messages={settlement_review_required:'A result correction needs review before another ticket can be used.',voting_disabled:'Predictions are currently paused. Your previous pick, if any, stays saved.',no_prediction_tickets:'No tickets available. Check in to collect more.',prediction_locked:'The deadline has passed. Your previous pick, if any, stays saved.',legacy_pick_locked:'This previous-version prediction cannot be changed.',verify_required:'Your session has expired. Close this window and sign in again.',match_unavailable:'Match information is unavailable. Please try again shortly.',server_unavailable:'We could not confirm the save. Check your connection, then retry. The same match will not use a second ticket.'};
   $('#arena-ticket-error').textContent=messages[err.message]||'Unable to confirm your prediction. Please try again.';
   btn.disabled=false;btn.removeAttribute('aria-busy');btn.textContent=existing?'Retry changes':'Retry prediction';dialog.querySelector('[data-close]').disabled=false;
  }finally{predictionBusy=false;}
 };

 dialog.classList.remove('login-drawer');dialog.removeAttribute('aria-labelledby');
 openDialog();
 },true);
 setInterval(()=>{if(!document.hidden)render();},15000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){state=ArenaStore.read()||initial();render();}});
 window.addEventListener('arena:rules',render);
 window.addEventListener('arena:changed',()=>{state=ArenaStore.read()||initial();render();});
 window.addEventListener('storage',e=>{if(e.key===KEY){state=ArenaStore.read()||initial();render();}else if(e.key===ArenaStore.rulesKey){render();}});
 new MutationObserver(patchNotes).observe(main,{childList:true,subtree:true});
 render();
})();
