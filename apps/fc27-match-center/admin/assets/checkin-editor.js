(function(global){
 'use strict';
 var S=global.ArenaStore;
 function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function validCoupon(c){return !!c&&!!String(c.name||'').trim()&&S.couponValid(c)&&Number.isSafeInteger(c.stock)&&c.stock>=0&&c.stock<=1000000;}
 function defaultCoupon(day){return {name:'Day '+day+' check-in coupon',kind:'coupon',couponType:'fixed',couponValue:1,percentOff:10,maxDiscount:0,minOrder:15,validDays:30,currency:'USD',scope:'Eligible MMOEXP products',stock:100,enabled:true};}
 function mount(box){
  var rules=S.rules(),config=S.checkinConfig(rules),card=document.createElement('section');
  var bonuses=config.bonuses.map(function(n){return rules.daily+n;}),rewards=config.rewards.map(function(r){return Object.assign({},r);});
  var targetDayDraft=[];var coupons=rewards.map(function(r,i){var c=S.checkinRewardCoupon(rules,Object.assign({},r,{type:'coupon'}),i);return c?Object.assign({},c):null;});
  function compactDraft(){var indexes=rewards.map(function(d,i){return d.configured===false?-1:i;}).filter(function(i){return i>=0;});targetDayDraft=indexes.map(function(i){return i+1;});bonuses=indexes.map(function(i){return bonuses[i];});coupons=indexes.map(function(i){return coupons[i];});rewards=indexes.map(function(i){return rewards[i];});}compactDraft();
  var zones=[['Europe/London','伦敦（自动夏令时）'],['Europe/Berlin','柏林（欧洲中部）'],['Europe/Paris','巴黎（欧洲中部）'],['America/New_York','美国东部（纽约）'],['America/Los_Angeles','美国西部（洛杉矶）'],['UTC','UTC'],['Asia/Shanghai','北京时间']];if(!zones.some(function(z){return z[0]===config.timeZone;}))zones.push([config.timeZone,config.timeZone]);
  card.className='card checkin-settings-card';card.id='checkin-settings';
  card.innerHTML=window.mcMarkup('<h3>每月累计签到设置</h3><p class="hint">奖励按本月累计签到次数设置，例如第3、7、14、28次；次数不可重复，每月重新累计。未单独配置的日期发放最低日积分，不显示奖励节点。勾选“进度条节点”即可在前端进度条展示当天奖励。每一天可直接填写奖励总积分，例如第1天20、第3天30、第7天50；无需计算基础积分与额外积分。签到优惠券由这里独立配置，不必先添加商城商品。先选择“仅优惠券”或“积分+优惠券”，再点击当天的“配置优惠券”。现有模板内容已带入，保存后成为签到专用配置，不改动商城商品。真实 MMOEXP 发券接口尚未接入，目前仅生成本地演示券。</p><form id="checkin-settings-form"><div class="field"><label><input type="checkbox" name="enabled" '+(config.enabled?'checked':'')+'> 启用每月累计签到奖励</label></div><div class="checkin-reset-fields"><label for="checkin-zone">签到重置时区<select class="inp" id="checkin-zone" name="timeZone">'+zones.map(function(z){return '<option value="'+esc(z[0])+'" '+(z[0]===config.timeZone?'selected':'')+'>'+esc(z[1])+'</option>';}).join('')+'</select></label><label for="checkin-reset">每日刷新时间<input class="inp" id="checkin-reset" name="resetTime" type="time" step="60" required value="'+esc(config.resetTime)+'"></label><p class="hint">按所选时区的当地时间刷新，自动适应夏令时。漏签保留本月累计次数，每月1日重新累计；不随前端比赛时区改变。夏令时跳过的时刻顺延，重复的时刻仅刷新一次。</p><p class="hint" id="checkin-reset-preview" role="status"></p></div><div class="field"><label class="lbl" for="checkin-title">前端标题</label><input id="checkin-title" class="inp" name="title" maxlength="80" required value="'+esc(config.title)+'"><div class="hint">使用 {days} 自动显示周期天数。</div></div><div class="field"><label class="lbl" for="checkin-description">前端说明文字</label><input id="checkin-description" class="inp" name="description" maxlength="180" value="'+esc(config.description)+'"></div><input id="checkin-days" name="days" type="hidden" value="31"><div class="notice blue">按自然月累计签到：每天最多1次，漏签保留本月次数；每月1日按上方时区和刷新时间重新累计。奖励按累计次数发放，2月没有第30、31次奖励。</div><div class="checkin-list-toolbar"><input class="inp" id="checkin-search" placeholder="搜索签到天数或优惠券名称" aria-label="搜索签到奖励"><button class="btn primary" type="button" data-reward-action="add">+ 添加奖励</button><button class="btn" type="button" data-reward-action="show">批量显示节点</button><button class="btn" type="button" data-reward-action="hide">批量隐藏节点</button><button class="btn" type="button" data-reward-action="delete">删除选中</button><button class="btn" type="button" data-reward-action="undo">撤销删除</button><button class="btn" type="button" data-reward-action="sort">按天数排序</button><span id="checkin-selected" class="hint"></span></div><div class="tbl-wrap"><table class="tbl checkin-reward-table"><thead><tr><th><input type="checkbox" id="checkin-select-all" aria-label="选择全部可见奖励"></th><th>累计次数</th><th>奖励类型</th><th>当日总积分</th><th>进度条节点</th><th>优惠券配置</th><th>当日奖励</th><th>操作</th></tr></thead><tbody id="checkin-bonus-rows"></tbody></table></div><p class="hint" id="checkin-total"></p><p class="hint">仅优惠券：当天不发积分；积分+优惠券：发放当天填写的总积分。签到券不扣积分，不占商城兑券冷却及月限额，独立于商城商品和库存。预览库存按本浏览器的领券记录计算。保存不补发、不改动已领取优惠券；当天已领不能再次领取。</p><button class="btn primary" type="submit">保存签到设置</button><span id="checkin-message" role="status" class="hint checkin-message"></span></form>');
  var anchor=box.querySelector('.grid.two');if(anchor)anchor.after(card);else box.append(card);
  var form=card.querySelector('form'),rows=card.querySelector('#checkin-bonus-rows'),message=card.querySelector('#checkin-message');
  function schedulePreview(){var zone=form.elements.timeZone.value,time=form.elements.resetTime.value,node=card.querySelector('#checkin-reset-preview');if(!S.validCheckinZone(zone)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)){node.textContent='请选择有效的时区和刷新时间。';return;}var next=S.checkinWindow(Date.now(),{timeZone:zone,resetTime:time}).nextResetAt;node.textContent='下次刷新（所选时区）：'+new Intl.DateTimeFormat('zh-CN',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'}).format(new Date(next));}
  function dirty(){message.textContent='有未保存的修改';}
  function collect(){rows.querySelectorAll('[data-checkin-day]').forEach(function(input){var i=Number(input.dataset.checkinDay);bonuses[i]=Number(input.value);targetDayDraft[i]=Number(rows.querySelector('[data-checkin-target="'+i+'"]').value);rewards[i]={configured:true,milestone:rows.querySelector('[data-checkin-milestone="'+i+'"]').checked,type:rows.querySelector('[data-checkin-type="'+i+'"]').value,couponId:'',coupon:coupons[i]?Object.assign({},coupons[i]):null};});}
  function totals(){
   var total=0,count=0;
   rows.querySelectorAll('[data-checkin-day]').forEach(function(input){
    var i=Number(input.dataset.checkinDay),type=rows.querySelector('[data-checkin-type="'+i+'"]').value,amount=type==='coupon'?0:Number(input.value),c=coupons[i];
    input.disabled=type==='coupon';
    var cell=input.closest('tr'),edit=cell.querySelector('[data-checkin-edit]'),summary=cell.querySelector('[data-coupon-summary]');
    edit.disabled=type==='points';edit.textContent=c?'编辑优惠券':'配置优惠券';
    summary.innerHTML=window.mcMarkup(type==='points'?'<span class="hint">当天不发优惠券</span>':c?'<strong>'+esc(c.name)+'</strong><span>'+esc(S.couponLabel(c))+' · '+esc(S.couponTerms(c))+' · '+c.validDays+'天</span>':'<span class="checkin-unconfigured">尚未配置，请点击下方按钮</span>');
    cell.querySelector('[data-day-total]').textContent=(type==='coupon'?'':amount+' 积分')+(type!=='points'?(type==='both'?' + ':'')+(c?S.couponLabel(c):'待配置优惠券'):'');
    total+=amount;if(type!=='points')count++;
   });
   card.querySelector('#checkin-total').textContent='已配置奖励合计 '+total+' 积分'+(count?' + '+count+' 张优惠券':'')+'。每一天的券面、门槛和有效期均可独立设置。';
  }
  function draw(count){
   rows.innerHTML=window.mcMarkup(Array.from({length:count},function(_,i){
    var reward=rewards[i]||{type:'points'};
    return '<tr><td><input type="checkbox" data-checkin-select="'+i+'" aria-label="选择奖励行 '+(i+1)+'"></td><td><label>第 <input class="inp checkin-bonus-input" aria-label="奖励行 '+(i+1)+' 对应签到天数" data-checkin-target="'+i+'" type="number" min="1" max="31" step="1" required value="'+(targetDayDraft[i]||i+1)+'"> 次</label></td><td><select class="inp" aria-label="第 '+(i+1)+' 天奖励类型" data-checkin-type="'+i+'">'+[['points','积分'],['coupon','仅优惠券'],['both','积分+优惠券']].map(function(x){return '<option value="'+x[0]+'" '+(reward.type===x[0]?'selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></td><td><input class="inp checkin-bonus-input" aria-label="第 '+(i+1)+' 天奖励积分" data-checkin-day="'+i+'" type="number" min="0" max="100000" step="1" required value="'+(bonuses[i]==null?rules.daily:bonuses[i])+'"></td><td><label><input type="checkbox" aria-label="第 '+(i+1)+' 天显示奖励节点" data-checkin-milestone="'+i+'" '+((typeof reward.milestone==='boolean'?reward.milestone:((bonuses[i]||0)>rules.daily||reward.type!=='points'||i===count-1))?'checked':'')+'> 显示</label></td><td><div class="checkin-coupon-summary" data-coupon-summary></div><button class="btn checkin-configure" type="button" data-checkin-edit="'+i+'">配置优惠券</button></td><td data-day-total></td><td><button class="btn" type="button" data-row-edit="'+i+'">编辑</button> <button class="btn" type="button" data-row-delete="'+i+'">删除</button></td></tr>';
   }).join(''));totals();filterRows();
  }
  function editCoupon(index){
   var old=document.querySelector('#checkin-coupon-dialog');if(old){old.close();old.remove();}
   var day=Number(rows.querySelector('[data-checkin-target="'+index+'"]').value)||index+1,c=Object.assign(defaultCoupon(day),coupons[index]||{}),dialog=document.createElement('dialog');
   dialog.id='checkin-coupon-dialog';dialog.className='checkin-coupon-dialog';document.body.append(dialog);
   function field(name,label,type,value,attrs){return '<label for="checkin-coupon-'+name+'">'+label+'<input class="inp" id="checkin-coupon-'+name+'" name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(attrs||'')+'></label>';}
   dialog.innerHTML=window.mcMarkup('<form id="checkin-coupon-form"><div class="checkin-dialog-head"><div><span class="hint">签到专用优惠券 · 第 '+day+' 天</span><h2>配置优惠券</h2></div><button class="btn" type="button" data-checkin-close aria-label="关闭优惠券配置">×</button></div><p class="hint">金额以美元（USD）计。应用后仍需点击外层“保存签到设置”生效。</p><div class="checkin-coupon-fields">'+field('name','优惠券名称','text',c.name,'required maxlength="80"')+'<label for="checkin-coupon-type">优惠方式<select class="inp" id="checkin-coupon-type" name="couponType"><option value="fixed" '+(c.couponType!=='percent'?'selected':'')+'>固定金额减免</option><option value="percent" '+(c.couponType==='percent'?'selected':'')+'>百分比折扣</option></select></label><div data-fixed-field>'+field('couponValue','减免金额（USD）','number',c.couponValue,'min="0.01" step="0.01" required')+'</div><div data-percent-field>'+field('percentOff','优惠比例（% OFF）','number',c.percentOff,'min="0.01" max="99.99" step="0.01" required')+'<small class="hint">填 10 表示减免 10%，即 9 折。</small></div>'+field('minOrder','最低订单金额（USD）','number',c.minOrder,'min="0" step="0.01" required')+'<div data-percent-field>'+field('maxDiscount','最高减免金额（USD）','number',c.maxDiscount,'min="0" step="0.01" required')+'<small class="hint">填 0 表示不封顶。</small></div>'+field('validDays','领券后有效天数','number',c.validDays,'min="1" max="3650" step="1" required')+field('stock','签到券预览库存','number',c.stock,'min="0" max="1000000" step="1" required')+field('scope','适用范围说明','text',c.scope,'required maxlength="180"')+'</div><div class="checkin-coupon-preview" id="checkin-coupon-preview" aria-live="polite"></div><p id="checkin-coupon-error" class="checkin-unconfigured" role="alert"></p><div class="checkin-modal-actions"><button class="btn" type="button" data-checkin-close>取消</button><button class="btn primary" type="submit">应用到第 '+day+' 天</button></div></form>');
   var editor=dialog.querySelector('form');
   function read(){var e=editor.elements;return {name:e.name.value.trim(),kind:'coupon',couponType:e.couponType.value,couponValue:Number(e.couponValue.value),percentOff:Number(e.percentOff.value),maxDiscount:Number(e.maxDiscount.value),minOrder:Number(e.minOrder.value),validDays:Number(e.validDays.value),stock:Number(e.stock.value),scope:e.scope.value.trim(),currency:'USD',enabled:true};}
   function preview(){
    var percent=editor.elements.couponType.value==='percent';
    dialog.querySelectorAll('[data-fixed-field]').forEach(function(n){n.hidden=percent;n.querySelector('input').disabled=percent;});
    dialog.querySelectorAll('[data-percent-field]').forEach(function(n){n.hidden=!percent;n.querySelector('input').disabled=!percent;});
    var value=read(),minimum=editor.elements.minOrder;
    minimum.setCustomValidity(!percent&&value.minOrder<value.couponValue?'订单门槛不能低于减免金额。':'');
    dialog.querySelector('#checkin-coupon-preview').textContent=validCoupon(value)?value.name+' · '+S.couponLabel(value)+' · '+S.couponTerms(value)+' · 领券后 '+value.validDays+' 天有效':'填写完整后显示券面预览。';
    dialog.querySelector('#checkin-coupon-error').textContent='';
   }
   editor.oninput=preview;editor.onchange=preview;
   dialog.querySelectorAll('[data-checkin-close]').forEach(function(b){b.onclick=function(){dialog.close();};});
   editor.onsubmit=async function(event){event.preventDefault();preview();if(!editor.reportValidity())return;var value=read();if(!validCoupon(value)||!value.scope){dialog.querySelector('#checkin-coupon-error').textContent='请检查券名、优惠力度、门槛、有效期和库存。';return;}coupons[index]=value;dialog.close();totals();message.textContent='第 '+day+' 天优惠券已应用，请保存签到设置。';};
   preview();dialog.showModal();editor.elements.name.focus();
  }
  var deletedDraft=null;
  function filterRows(){var q=(card.querySelector('#checkin-search').value||'').trim().toLowerCase();Array.from(rows.children).forEach(function(row){var input=row.querySelector('[data-checkin-target]');row.hidden=!!q&&!('第'+input.value+'天 '+row.textContent).toLowerCase().includes(q);});card.querySelector('#checkin-selected').textContent='共 '+rows.children.length+' 条 · 已选 '+rows.querySelectorAll('[data-checkin-select]:checked').length+' 条';}
  function removeRows(indexes){collect();deletedDraft={bonuses:bonuses.slice(),rewards:rewards.slice(),coupons:coupons.slice(),days:targetDayDraft.slice()};var keep=bonuses.map(function(_,i){return i;}).filter(function(i){return !indexes.includes(i);});bonuses=keep.map(function(i){return bonuses[i];});rewards=keep.map(function(i){return rewards[i];});coupons=keep.map(function(i){return coupons[i];});targetDayDraft=keep.map(function(i){return targetDayDraft[i];});draw(bonuses.length);dirty();}
  card.querySelector('#checkin-search').oninput=filterRows;
  card.querySelector('#checkin-select-all').onchange=function(){var checked=this.checked;Array.from(rows.children).filter(function(row){return !row.hidden;}).forEach(function(row){row.querySelector('[data-checkin-select]').checked=checked;});filterRows();};
  card.querySelector('.checkin-list-toolbar').onclick=function(e){var button=e.target.closest('[data-reward-action]');if(!button)return;var action=button.dataset.rewardAction;collect();var selected=Array.from(rows.querySelectorAll('[data-checkin-select]:checked')).map(function(input){return Number(input.dataset.checkinSelect);});
   if(action==='add'){var day=1;while(targetDayDraft.includes(day)&&day<=31)day++;if(day>31){message.textContent='最多配置31个签到日。';return;}targetDayDraft.push(day);bonuses.push(rules.daily);rewards.push({configured:true,type:'points',milestone:true});coupons.push(null);card.querySelector('#checkin-search').value='';draw(bonuses.length);dirty();}
   if(action==='delete'&&selected.length)removeRows(selected);
   if(action==='undo'&&deletedDraft){bonuses=deletedDraft.bonuses;rewards=deletedDraft.rewards;coupons=deletedDraft.coupons;targetDayDraft=deletedDraft.days;deletedDraft=null;draw(bonuses.length);dirty();}
   if(action==='show'||action==='hide'){selected.forEach(function(i){rows.querySelector('[data-checkin-milestone="'+i+'"]').checked=action==='show';});dirty();}
   if(action==='sort'){var order=targetDayDraft.map(function(_,i){return i;}).sort(function(a,b){return targetDayDraft[a]-targetDayDraft[b];});bonuses=order.map(function(i){return bonuses[i];});rewards=order.map(function(i){return rewards[i];});coupons=order.map(function(i){return coupons[i];});targetDayDraft=order.map(function(i){return targetDayDraft[i];});draw(bonuses.length);}
  };
  rows.onclick=function(e){var remove=e.target.closest('[data-row-delete]');if(remove){removeRows([Number(remove.dataset.rowDelete)]);return;}var edit=e.target.closest('[data-row-edit]');if(edit){var row=edit.closest('tr');row.querySelector('[data-checkin-day]').focus();return;}var button=e.target.closest('[data-checkin-edit]');if(button&&!button.disabled)editCoupon(Number(button.dataset.checkinEdit));};
  rows.oninput=function(){totals();dirty();};rows.onchange=function(){totals();filterRows();dirty();};
  form.elements.days.onchange=function(){var count=Number(this.value);if(!Number.isSafeInteger(count)||count<1||count>31)return;dirty();};
  form.elements.timeZone.onchange=function(){schedulePreview();dirty();};form.elements.resetTime.oninput=function(){schedulePreview();dirty();};
  form.onsubmit=async function(e){
   e.preventDefault();collect();var count=rows.children.length,period=Number(form.elements.days.value),next=S.rules();
   if(!Number.isSafeInteger(period)||period<1||period>31||count>31){message.textContent='请填写1–31天，并确认每日奖励表。';return;}
   var values=bonuses.slice(0,count),pointValues=values.filter(function(_,i){return rewards[i].type!=='coupon';}),base=pointValues.length?Math.min.apply(null,pointValues):rules.daily;
   if(values.some(function(n){return !Number.isSafeInteger(n)||n<0||n>100000;})){message.textContent='当日总积分须为0–100000的整数。';return;}
   if(!Number.isSafeInteger(base)||base<0||base>100000){message.textContent='每日基础积分须为0–100000的整数。';return;}
   var selectedRewards=rewards.slice(0,count);
   if(selectedRewards.some(function(d){return d.type!=='points'&&!validCoupon(d.coupon);})){message.textContent='请先配置所有赠券日的优惠券。';return;}
   if(!S.validCheckinZone(form.elements.timeZone.value)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(form.elements.resetTime.value)){message.textContent='请选择有效的签到时区和刷新时间。';return;}
   var targetDays=Array.from(rows.querySelectorAll('[data-checkin-target]')).map(function(input){return Number(input.value);});
   if(targetDays.some(function(n){return !Number.isSafeInteger(n)||n<1||n>31;})||new Set(targetDays).size!==targetDays.length){message.textContent='累计次数须为1–31的整数，每个次数只能配置一次。';return;}
   var cycleLength=Math.max.apply(null,[period].concat(targetDays)),mappedValues=Array(cycleLength).fill(base),mappedRewards=Array.from({length:cycleLength},function(){return {configured:false,type:'points',milestone:false,couponId:'',coupon:null};});
   targetDays.forEach(function(day,i){mappedValues[day-1]=values[i];mappedRewards[day-1]=selectedRewards[i];});
   values=mappedValues;selectedRewards=mappedRewards;
   next.daily=base;next.checkin={timeZone:form.elements.timeZone.value,resetTime:form.elements.resetTime.value,enabled:form.elements.enabled.checked,title:form.elements.title.value.trim(),description:form.elements.description.value.trim(),bonuses:values.map(function(n,i){return selectedRewards[i].type==='coupon'?0:n-base;}),rewards:selectedRewards};
   if(!next.checkin.title){message.textContent='请填写前端标题。';return;}
   try{await S.saveRules(next);targetDayDraft=[];bonuses=values.slice();rewards=selectedRewards.map(function(d){return Object.assign({},d);});coupons=rewards.map(function(d){return d.coupon?Object.assign({},d.coupon):null;});form.elements.days.value=cycleLength;compactDraft();draw(bonuses.length);message.textContent='已保存，签到优惠券已独立配置，前端已同步。';}catch(error){message.textContent='保存失败，请检查网络和服务器设置后重试。';}
  };
  schedulePreview();draw(bonuses.length);
 }
 global.CheckinEditor={mount:mount,render:function(box){box.innerHTML=window.mcMarkup('<div class="notice blue">签到奖励独立配置 · 同一地址、同一浏览器的本地前端同步生效。优惠券支持固定金额减免和百分比折扣。</div>');mount(box);}};
})(window);
