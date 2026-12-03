(function(g){'use strict';
 const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const time=v=>v?new Date(v).toLocaleString('zh-CN',{hour12:false}):'尚无记录';
 function cards(d){return '<div class="ops-stats">'+[['待审核',d.orders.pending,'pending',''],['待发放',d.orders.approved,'approved',''],['超时未处理',d.orders.overdue,'','overdue']].map(([n,count,status,attention])=>'<a class="ops-stat '+(count&&(attention)?'is-alert':'')+'" href="#/orders" data-order-filter data-status="'+status+'" data-attention="'+attention+'">'+n+'<strong>'+count+'</strong><span class="ops-muted">查看订单 →</span></a>').join('')+'</div>';}
 function bindLinks(box){box.querySelectorAll('[data-order-filter]').forEach(a=>a.onclick=()=>sessionStorage.setItem('mmoexp_order_filter',JSON.stringify({status:a.dataset.status,attention:a.dataset.attention,search:a.dataset.search})));}
 function queue(d){return '<div class="ops-action-queue">'+(d.queue||[]).map(o=>'<a class="ops-action-row" href="#/orders" data-order-filter data-search="'+esc(o.orderId)+'"><span>'+esc(o.name||'兑换订单')+' · '+esc(o.orderId)+'<small>'+esc(o.email||'')+' · '+esc(time(o.createdAt))+'</small></span><strong>'+ (o.overdue?'超时 · ':'')+({delivery:'待发放',review:'待审核'})[o.reason]+' →</strong></a>').join('')+'</div><p class="ops-checked">更新于 '+esc(time(d.checkedAt))+' · 优先展示超时与待发放订单，最多 8 条。</p>';}
 async function summary(box){const section=document.createElement('section');section.className='card ops-card ops-priority';section.innerHTML=window.mcMarkup('<h3>运营待办</h3><p role="status">正在读取…</p>');box.prepend(section);try{const d=await g.ServerArenaAdmin.api('operations');if(!section.isConnected)return;const rewards=(g.ArenaStore.rules().rewards||[]).filter(r=>r.enabled!==false),low=rewards.filter(r=>Number(r.availableStock??r.stock)<=Math.max(5,Math.ceil(Number(r.stock||0)*.1)));section.innerHTML=window.mcMarkup('<div class="ops-heading"><div><h3>运营待办</h3><p class="ops-muted">先处理异常，再处理发放；点击卡片进入对应列表。</p></div><a class="btn" href="#/monitor">异常监控</a></div>'+cards(d)+'<div class="ops-stats ops-stats-secondary"><a class="ops-stat '+(d.settlement.total?'is-alert':'')+'" href="#/monitor">结算异常<strong>'+d.settlement.total+'</strong><span class="ops-muted">核对赛果与重试状态</span></a><a class="ops-stat '+(low.length?'is-alert':'')+'" href="#/products" data-low-stock>库存不足商品<strong>'+low.length+'</strong><span class="ops-muted">已上架，剩余 ≤ 总库存10%或5件</span></a><a class="ops-stat '+(d.automation.reviewCount?'is-alert':'')+'" href="#/monitor">发放需人工核对<strong>'+d.automation.reviewCount+'</strong><span class="ops-muted">核对已有结果，避免重复发奖</span></a><a class="ops-stat" href="#/monitor">自动备份<strong class="ops-backup-word">'+(d.backup.lastError?'失败':d.backup.stale?'需检查':d.backup.enabled?'正常':'未启用')+'</strong><span class="ops-muted">查看备份状态</span></a></div>');
const statusCards = Array.from(section.querySelectorAll('.ops-stat'));
const normalCards = [];
statusCards.forEach(card => {
  const value = card.querySelector('strong').textContent.trim();
  const needsAttention = value !== '0' && value !== '正常';
  card.classList.toggle('is-alert', needsAttention);
  if (!needsAttention) normalCards.push(card);
});
const pendingGrid = document.createElement('div');
pendingGrid.className = 'ops-stats';
statusCards.filter(card => !normalCards.includes(card)).forEach(card => pendingGrid.append(card));
section.querySelectorAll('.ops-stats').forEach(grid => grid.remove());
if (pendingGrid.children.length) section.append(pendingGrid);
else {
  const empty = document.createElement('p');
  empty.className = 'ops-normal-summary';
  empty.textContent = '暂无待处理事项';
  section.append(empty);
}
if (normalCards.length) {
  const details = document.createElement('details');
  details.className = 'ops-normal-details';
  const summary = document.createElement('summary');
  summary.textContent = '查看全部状态';
  const grid = document.createElement('div');
  grid.className = 'ops-stats';
  normalCards.forEach(card => grid.append(card));
  details.append(summary, grid);
  section.append(details);
}
section.insertAdjacentHTML('beforeend',window.mcMarkup(queue(d)));bindLinks(section);section.querySelector('[data-low-stock]').onclick=()=>sessionStorage.setItem('mmoexp_product_filter','low');}catch(e){section.innerHTML=window.mcMarkup('<p role="alert">待办暂时读取失败，不会影响订单记录。</p><button type="button" class="btn ops-summary-retry">重新读取待办</button>');section.querySelector('button').onclick=()=>{section.remove();summary(box);};}}
 async function render(box){let loading=false;box.innerHTML=window.mcMarkup('<section class="card ops-card"><div class="ops-heading"><h3>异常监控</h3><button class="btn" data-monitor-refresh>刷新监控</button></div><p class="ops-muted">每 30 秒更新。赛果更正待核对可查看流水并处理；豁免已使用差额仅限站长，必须明确确认并填写原因。不会自动重发奖品。</p><p role="status" data-monitor-message></p><div data-monitor-body></div></section>');const host=box.querySelector('[data-monitor-body]'),message=box.querySelector('[data-monitor-message]');if(g.DesktopCoupons)g.DesktopCoupons.mount(box);
  async function load(){if(loading||!host.isConnected)return;loading=true;try{const d=await g.ServerArenaAdmin.api('operations');if(!host.isConnected)return;const b=d.backup,w=d.settlement.worker;
   host.innerHTML=window.mcMarkup(cards(d)+queue(d)+'<h3>服务与备份</h3><p><span class="ops-badge '+(b.lastError||b.stale?'is-danger':b.enabled?'is-ok':'is-warning')+'">'+(b.lastError?'备份失败':b.stale?'备份未按期完成':b.enabled?'备份正常':'自动备份未启用')+'</span> '+(b.running?'正在备份 · ':'')+'最近成功：'+esc(time(b.lastSuccess))+'</p><p class="ops-muted">备份周期 '+esc(b.intervalHours||'—')+' 小时。失败时检查磁盘空间、目录权限和服务日志；此处不会覆盖或恢复数据。</p><h3>赛事结算</h3><p>最近完成：'+esc(time(w.lastFinishedAt))+' · '+(w.running?'正在检查':'等待下一轮')+'</p>'+(w.lastError?'<p class="ops-badge is-danger">'+esc(w.lastError)+'</p>':'')+'<p>异常 '+d.settlement.total+' 条（最多展示 200 条）；延期或赛果不可用时继续等待，不自动猜定结果。</p>'+table(['账户','比赛','原因','失败次数','最后核对','操作'],d.settlement.anomalies.map(p=>[p.email,p.label||p.id,p.reason,p.failures,time(p.checkedAt),{html:p.review?'<button class="btn sm" data-review-owner="'+esc(p.owner)+'" data-review-match="'+esc(p.id)+'">核对处理</button>':'—'}]))+'<h3>最近核对处理</h3>'+table(['账户','比赛 / 版本','实际调整','豁免差额','处理人','原因','处理时间'],(d.settlement.recentReviews||[]).map(r=>[r.email,(r.label||r.id)+' / #'+r.revision,r.appliedCoins+' 币 / '+r.appliedTickets+' 券',r.waivedCoins+' 币 / '+r.waivedTickets+' 券',r.actorName||r.actor||'—',r.reason,time(r.at)]))+'<h3>优惠券发放</h3><p>'+ (d.automation.enabled?'发券已启用':'发券已暂停') +'</p>'+
   (g.Api.session?.admin.role==='owner'?'<button class="btn" data-control="'+(!d.automation.enabled)+'">'+(d.automation.enabled?'暂停发券':'启用发券')+'</button>':'')+
   table(['订单','状态','原因','操作'],d.automation.jobs.map(j=>[j.order_id,j.state,['job_unqueryable','job_read_unconfirmed'].includes(j.reason)?'任务不可查询 · 请站长人工处理':j.reason||'—',{html:
    (j.job_receipt_issue?'<span class="ops-badge is-danger" role="alert">无法确认发券任务回执 · 请站长核对'+(j.job_id?'原任务':'原批次')+'</span> ':'')+
    (j.late_coupon_id?'<span class="ops-badge is-danger" role="alert">退款后到账 · 请站长处理</span> ':'')+
    (j.watch_alert&&j.watch_alert!=='issued_after_refund'?'<span class="ops-badge is-danger" role="alert">'+esc(({refund_watch_duplicate_batch:'退款后同批次出现多条记录',refund_watch_expired:'7 天复查期满未完成',refund_watch_incomplete:'7 天复查最终核查未确认'})[j.watch_alert]||'退款后到账')+' · 请站长处理</span> ':'')+
    (j.state==='uncertain'&&j.reason!=='job_unqueryable'&&(!['job_read_unconfirmed','job_receipt_unbound'].includes(j.reason)||g.Api.session?.admin.role==='owner')?'<button class="btn sm" data-reconcile="'+esc(j.order_id)+'">核对</button> ':'')+
    (j.state==='hold_pending_register'?'<span class="ops-badge is-warning">主站等待注册，系统继续复查。此状态不可退款。</span> '+
     (g.Api.session?.admin.role==='owner'?'<button class="btn sm" data-note="'+esc(j.order_id)+'">追加备注</button> ':''):'')+
    (g.Api.session?.admin.role==='owner'&&(['precheck_paused','failed_refundable'].includes(j.state)||j.state==='uncertain'&&j.refundEligible)?'<button class="btn sm" data-refund="'+esc(j.order_id)+'">'+(j.state==='uncertain'?'核对后退款':'退回积分')+'</button>':j.state==='uncertain'?'<button class="btn sm" disabled>核对后退款</button>':'')
   }])));bindLinks(host);message.textContent='更新于 '+time(d.checkedAt)+' · 订单超时提醒阈值 '+d.orders.overdueHours+' 小时';
  }catch(e){message.textContent='监控读取失败：'+e.message+'。以上为上次成功读取的数据，请稍后刷新。';}finally{loading=false;}}
  box.querySelector('[data-monitor-refresh]').onclick=load;host.onclick=async e=>{const review=e.target.closest('[data-review-owner]');if(review){await g.ResultReview.open(review.dataset.reviewOwner,review.dataset.reviewMatch,{onResolved:load});return;}const b=e.target.closest('[data-control],[data-reconcile],[data-refund],[data-note]');if(!b)return;
   const operation=b.dataset.control!==undefined?'control':b.dataset.refund?'refund':b.dataset.note?'note':'reconcile';
   const note=operation==='refund'?prompt('请填写退款核查说明'):operation==='note'?prompt('请填写审计备注'):'';
   if(note===null)return;
   b.disabled=true;
   try{const result=await g.ServerArenaAdmin.api('automation',{operation,enabled:b.dataset.control==='true',orderId:b.dataset.refund||b.dataset.reconcile||b.dataset.note,note});await load();if(result.state)message.textContent=result.state;else if(operation==='note')message.textContent='备注已记录。';}
   catch(error){message.textContent=error.message;b.disabled=false;}
  };
  await load();const timer=setInterval(()=>{if(!host.isConnected){clearInterval(timer);return;}if(!document.hidden)load();},30000);
 }
 function table(head,rows){return rows.length?'<div class="tbl-wrap"><table class="tbl"><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+(x&&typeof x==='object'&&x.html!==undefined?x.html:esc(x))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="ops-empty">当前没有相关异常或待处理任务。</p>';}
 g.OperationsMonitor={render,summary};
})(window);
