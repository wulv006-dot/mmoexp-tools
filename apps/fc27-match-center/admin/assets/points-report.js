(function(global){
 'use strict';
 var Store=global.ArenaStore;
 var options={'Home win':'主胜',Draw:'平局','Away win':'客胜'};
 function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function summarize(state){
  var groups=new Map();
  (state&&state.picks||[]).forEach(function(p){
   var row=groups.get(p.id);if(!row){row={id:p.id,label:p.label||'比赛 '+p.id,picks:[],home:0,draw:0,away:0,total:0,pending:0,returned:0,net:0,last:0,kickoff:p.lockAt?Number(p.lockAt)+1800000:null};groups.set(p.id,row);}
   var amount=Number(p.stake)||0;row.picks.push(p);row.total+=amount;
   if(p.option==='Home win')row.home+=amount;else if(p.option==='Draw')row.draw+=amount;else if(p.option==='Away win')row.away+=amount;
   if(!p.settled)row.pending+=amount;else{row.returned+=p.won?amount*2:0;row.net+=p.won?amount:-amount;}
   row.last=Math.max(row.last,Date.parse(p.updatedAt||p.at)||0);
  });
  return Array.from(groups.values()).sort(function(a,b){return b.last-a.last;});
 }
 function date(v){return v?new Date(v).toLocaleString('zh-CN',{hour12:false}):'—';}
 function distribution(row){var parts=[['主胜',row.home,'#3995ff'],['平局',row.draw,'#7e8797'],['客胜',row.away,'#bc7f07']];return '<div data-layout="display-flex-height-7px-overflow-hidden-border-radius-8px-background-var-line">'+parts.map(function(p){return '<i data-layout="display-block" data-ui-color="'+esc(p[2])+'" data-ui-width="'+(row.total?p[1]/row.total*100:0)+'%"></i>';}).join('')+'</div><div class="sub" data-layout="display-flex-gap-12px-margin-top-7px-flex-wrap-wrap">'+parts.map(function(p){return '<span>'+p[0]+' '+p[1]+' 积分</span>';}).join('')+'</div>';}
 function render(box){
  box.onclick=null;
  var state=Store.read(),rows=summarize(state),total=rows.reduce(function(n,r){return n+r.total;},0),pending=rows.reduce(function(n,r){return n+r.pending;},0),returned=rows.reduce(function(n,r){return n+r.returned;},0);
  box.innerHTML=window.mcMarkup('<div class="notice blue">积分预测统计：按当前本地体验账户的实际投入积分汇总，主 / 平 / 客比例表示积分占比。旧投票没有投入金额，不计入积分统计；原有记录保留。</div><div class="grid" data-layout="grid-template-columns-repeat-auto-fit-minmax-160px-1fr-margin-bottom-20px">'+[['预测场次',rows.length],['当前投入总积分',total],['待结算积分',pending],['已结算返还积分',returned]].map(function(x){return '<div class="card" data-layout="padding-20px"><div class="hint">'+x[0]+'</div><h2>'+x[1]+'</h2></div>';}).join('')+'</div><section class="card"><header><h3>场次积分汇总</h3><span class="pill">全部本地记录</span><div class="grow"></div><a class="btn sm" href="#/points">前往积分结算</a></header><div data-layout="padding-16px"><label>搜索比赛 <input id="points-report-search" class="inp" type="search" placeholder="比赛名称 / 赛事 ID" data-layout="max-width-300px"></label></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>比赛 / 赛事 ID</th><th>开赛（本机时区）</th><th>主 / 平 / 客投入积分</th><th>总投入积分</th><th>选项数</th><th>状态</th><th>返还积分</th><th>已结算净积分</th><th></th></tr></thead><tbody id="points-report-rows"></tbody></table></div><p class="hint" data-layout="padding-0-16px-16px">总投入按当前有效选项计算，修改差额不重复累计。返还包含猜中选项的本金；净积分仅统计已结算的盈亏，不含签到、验证和兑换。</p></section>');
  var body=box.querySelector('#points-report-rows');
  function draw(query){var list=rows.filter(function(r){return (r.label+' '+r.id).toLowerCase().includes(query.toLowerCase());});body.innerHTML=window.mcMarkup(list.length?list.map(function(r){return '<tr><td><b>'+esc(r.label)+'</b><div class="sub mono">ID: '+esc(r.id)+'</div></td><td data-layout="white-space-nowrap">'+esc(date(r.kickoff))+'</td><td data-layout="min-width-240px">'+distribution(r)+'</td><td>'+r.total+'</td><td>'+r.picks.length+'</td><td>'+(r.picks.every(function(p){return p.settled;})?'已结算':r.picks.some(function(p){return p.settled;})?'部分结算':'待结算')+'</td><td>'+r.returned+'</td><td>'+(r.net>0?'+':'')+r.net+'</td><td><button class="btn sm" data-points-detail="'+esc(r.id)+'">积分明细</button></td></tr>';}).join(''):'<tr><td colspan="9" class="hint" data-layout="text-align-center-padding-30px">'+(rows.length?'没有匹配的比赛。':'暂无积分预测，请先到前端投入积分参与预测。')+'</td></tr>');}
  box.querySelector('#points-report-search').oninput=function(){draw(this.value.trim());};
  body.onclick=function(e){var b=e.target.closest('[data-points-detail]');if(!b)return;var row=rows.find(function(r){return r.id===b.dataset.pointsDetail;});if(!row)return;var dialog=document.createElement('dialog');dialog.dataset.layout='width-min-900px-94vw-border-1px-solid-var-line-border-radi-41';dialog.innerHTML=window.mcMarkup('<h2>'+esc(row.label)+'</h2><p class="hint">账户：'+esc(state.email||'本地游客')+' · 赛事 ID: '+esc(row.id)+'</p><div class="tbl-wrap"><table class="tbl"><thead><tr><th>选项</th><th>投入积分</th><th>状态</th><th>最终赛果</th><th>返还积分</th><th>净积分</th><th>最近提交</th></tr></thead><tbody>'+row.picks.map(function(p){var stake=Number(p.stake)||0;return '<tr><td>'+esc(options[p.option]||p.option)+'</td><td>'+stake+'</td><td>'+(p.settled?(p.won?'猜中':'未猜中'):'待结算')+'</td><td>'+esc(p.settled?options[p.result]||p.result:'—')+'</td><td>'+(p.settled?(p.won?stake*2:0):'—')+'</td><td>'+(p.settled?(p.won?'+'+stake:-stake):'—')+'</td><td>'+esc(date(p.updatedAt||p.at))+'</td></tr>';}).join('')+'</tbody></table></div><button class="btn primary" data-layout="margin-top-20px" data-close-report>关闭</button>');dialog.querySelector('[data-close-report]').onclick=function(){dialog.close();};dialog.addEventListener('close',function(){dialog.remove();});document.body.append(dialog);dialog.showModal();};
  draw('');
 }
 global.PointsReport={render:render,summarize:summarize};
 global.addEventListener('storage',function(e){if(e.key===Store.key&&location.hash==='#/votes'){var box=document.querySelector('#view');if(box)render(box);}});
})(window);
