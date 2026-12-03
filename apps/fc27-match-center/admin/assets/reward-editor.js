(function(global){
 'use strict';
 var S=global.ArenaStore,esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
 function mount(box){var card=Array.from(box.querySelectorAll('section')).find(function(s){var h=s.querySelector('h3');return h&&h.textContent==='奖励商品管理';});if(!card)return;
 card.innerHTML=window.mcMarkup('<h3>兑换商城 · 商品管理</h3><p class="hint">商品统一在独立管理页维护，支持图片上传、积分和库存设置、批量上下架及排序。</p><a class="btn primary" href="#/products">进入兑换商品管理 →</a>');
 var orders=document.createElement('section');orders.className='card';orders.style='padding:22px;margin-top:20px';card.after(orders);
 function drawOrders(){var state=S.read();orders.innerHTML=window.mcMarkup('<h3>奖励发放记录（本地演示）</h3><p class="hint">这里仅演示人工发放状态，不会实际发送商品。</p><div class="tbl-wrap"><table class="tbl"><thead><tr><th>订单</th><th>商品</th><th>来源 / 接收邮箱</th><th>扣除积分</th><th>状态</th><th>操作</th></tr></thead><tbody>'+(state?state.redemptions:[]).map(function(o,i){return '<tr><td>'+esc(o.orderId||'早期演示记录')+'</td><td>'+esc(o.name)+(o.kind==='coupon'?'<div class="sub mono">'+esc(o.couponCode)+'</div><div class="sub">'+esc(S.couponLabel(o))+' · '+esc(S.couponTerms(o))+' · '+esc(o.expiresAt&&Number.isFinite(Date.parse(o.expiresAt))?'到期 '+new Date(o.expiresAt).toLocaleDateString():'永久有效')+'</div>':'')+'</td><td>'+(o.source==='checkin'?'第 '+o.checkinDay+' 天签到赠券':'积分兑换')+(o.recipientEmail?'<div class="sub">'+esc(o.recipientEmail)+'</div>':'')+'</td><td>'+o.cost+'</td><td>'+(o.status==='completed'?'演示已发放':'待演示发放')+'</td><td>'+(o.status==='completed'?'—':'<button class="btn sm" data-complete-order="'+i+'">标记演示已发放</button>')+'</td></tr>';}).join('')+'</tbody></table></div>'+(!state||!state.redemptions.length?'<p class="hint">尚无兑换记录。</p>':''));}
 orders.onclick=function(e){var b=e.target.closest('[data-complete-order]');if(!b||!confirm('将此本地演示订单标记为已发放？'))return;var state=S.read(),o=state&&state.redemptions[Number(b.dataset.completeOrder)];if(!o||o.status==='completed')return;o.status='completed';o.completedAt=new Date().toISOString();S.write(state);drawOrders();};drawOrders();
 }
 global.RewardEditor={mount:mount};
})(window);
