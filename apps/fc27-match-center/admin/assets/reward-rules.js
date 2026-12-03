(function(g){'use strict';
 g.RewardRules={render:async function(box,initial){
  box.innerHTML=window.mcMarkup('<div role="tablist" aria-label="奖励规则分类" data-layout="display-flex-gap-8px-margin-bottom-20px-flex-wrap-wrap"><button type="button" class="btn" role="tab" data-rule-tab="points">预测券与奖励币</button><button type="button" class="btn" role="tab" data-rule-tab="checkin">签到规则</button></div><div id="reward-rule-content"></div>');
  const content=box.querySelector('#reward-rule-content');
  async function select(name){box.querySelectorAll('[data-rule-tab]').forEach(b=>{const active=b.dataset.ruleTab===name;b.classList.toggle('primary',active);b.setAttribute('aria-selected',String(active));});const current=document.createElement('div');current.className='rule-workspace';content.replaceChildren(current);current.textContent='正在读取…';if(name==='checkin')await g.TicketCheckin.render(current);else await g.PointsAdmin.render(current);}
  box.querySelectorAll('[data-rule-tab]').forEach(b=>b.onclick=()=>select(b.dataset.ruleTab));await select(initial==='checkin'?'checkin':'points');
 }};
})(window);
