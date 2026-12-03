(function(g){
 'use strict';var S=g.ArenaStore,esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function open(reward){
  var modal=document.createElement('dialog');modal.className='arena-dialog';var physical=reward.kind==='physical';
  var fields=physical?[['recipientName','Recipient name'],['country','Country / region'],['address','Street address'],['city','City / state'],['postalCode','Postal code']]:[['playerId','Player / account ID'],['platform','Platform'],['server','Server / region']];
  modal.innerHTML=window.mcMarkup('<form><div class="arena-eyebrow">'+(physical?'PHYSICAL REWARD':'IN-GAME REWARD')+'</div><h2>'+esc(reward.name)+'</h2><p>'+reward.cost+' reward coins · Manual review and delivery</p>'+CouponView.summary(reward,S.read()||{})+(physical?'<p>Ships to: '+esc(reward.shippingRegions||'Contact support')+'<br>'+esc(reward.shippingNotes)+'</p>':'<p>'+esc(reward.gameName||reward.game)+' · '+esc(reward.gameQuantity)+'<br>'+esc(reward.gamePlatform)+'</p>')+fields.map(f=>'<label>'+f[1]+'<input name="'+f[0]+'" maxlength="300" required autocomplete="off"></label>').join('')+'<label>Notes (optional)<input name="notes" maxlength="300"></label><p>Use your player ID only. Never provide a password. Delivery details are stored securely with your redemption request.</p><p role="alert" id="delivery-error"></p><button type="submit">Confirm redemption · '+reward.cost+' reward coins</button><button type="button" data-cancel class="arena-cancel">Cancel</button></form>');
  document.body.append(modal);modal.showModal();modal.querySelector('[data-cancel]').onclick=()=>{modal.close();modal.remove();};modal.addEventListener('close',()=>modal.remove(),{once:true});
  const refreshSummary=CouponView.watchSummary(modal,reward,'[type=submit]');let submitting=false;
  modal.querySelector('form').onsubmit=async e=>{
   e.preventDefault();if(submitting||!modal.open||!e.target.reportValidity())return;
   const error=modal.querySelector('#delivery-error');error.textContent='';
   const state=S.read(),latest=S.rules().rewards.find(r=>r.id===reward.id&&r.enabled!==false);
   if(!state||!latest){error.textContent='This reward is no longer available. Close this window and refresh the catalogue.';return;}
   if(S.rewardQuote&&S.rewardQuote(latest)!==S.rewardQuote(reward)){error.textContent='This reward has changed. Close this window and review the updated details before redeeming.';return;}
   const delivery=Object.fromEntries(new FormData(e.target));
   if(fields.some(f=>!String(delivery[f[0]]||'').trim())){error.textContent='Complete all required fields.';return;}
   const button=e.target.querySelector('[type=submit]');submitting=true;modal.dataset.submitting='true';button.disabled=true;
   try{const order=await S.redeemReward(state,latest,Date.now(),delivery);S.write(state);if(modal.open){modal.close();CouponView.open(order);}}
   catch(err){if(modal.open)error.textContent=({settlement_review_required:'A result correction needs review before more reward coins can be redeemed.',delivery_required:'Complete all required fields.',shipping_unavailable:'This country is outside the configured delivery area. Enter one of the listed country names.',insufficient_points:'Not enough points.',sold_out:'This reward is sold out.',verify_required:'Please verify your email first.',reward_changed:'This reward has changed. Close this window and review the updated details before redeeming.',account_changed:'Your account changed. Close this window and review your current account.',server_unavailable:'Unable to confirm the result. Check My rewards before retrying; retrying these same details will not create a duplicate order.'})[err.message]||'This reward is unavailable.';}
   finally{submitting=false;delete modal.dataset.submitting;button.disabled=false;refreshSummary();}
  };
 }
 g.RewardDelivery={open:open};
})(window);
