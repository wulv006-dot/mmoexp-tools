(function(g){'use strict';
 const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const knownGames=[['1327','FC 27'],['1329','NBA 2K27'],['1307','College Football 27'],['1309','Madden NFL 27'],['925','ARC Raiders'],['927','MLB 26']];
 const types=[['','通用 / 不限'],['currency','货币'],['items','物品'],['account','账号'],['powerleveling','代练'],['package','代练包'],['cdk','CDK'],['gift_cards','礼品卡'],['top_up','充值'],['coach','陪玩']];
 const field=(label,name,value,type='text',extra='')=>'<div class="field"><label class="lbl">'+label+'<input class="inp" name="'+name+'" type="'+type+'" value="'+E(value)+'" '+extra+'></label></div>';
 const select=(label,name,value,options)=>'<div class="field"><label class="lbl">'+label+'<select class="inp" name="'+name+'">'+options.map(o=>'<option value="'+o[0]+'" '+(o[0]===value?'selected':'')+'>'+o[1]+'</option>').join('')+'</select></label></div>';
 function mount(form,r){
  const host=form.querySelector('#coupon-fields');form.querySelector('.product-form-grid').append(host);let closed=false,catalogMeta=null,gameDirectory=new Map(knownGames.map(([id,title])=>[id,title]));
  form.closest('dialog')?.addEventListener('close',()=>closed=true,{once:true});
  const date=iso=>iso&&Number.isFinite(Date.parse(iso))?new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,16):'';
  host.innerHTML=window.mcMarkup('<h4>主站定向券</h4><p class="hint">绑定运营已创建的 scene 4 模板并填写一致的券规则。</p>'+
   field('主站券模板 ID（选填，填写后只使用此模板）','templateId',r.templateId||'','text','inputmode="numeric" maxlength="20"')+
   field('主站券标题（新建时默认使用商品名称）','couponTitle',r.couponTitle||'','text','maxlength="100"')+
   field('场景业务码（选填，多张券可共用）','sceneCode',r.sceneCode||'','text','maxlength="50"')+
   select('折扣模式','couponType',r.couponType||'fixed',[['fixed','固定值'],['percent','百分比']])+
   field('满多少钱（USD，0 为无门槛）','minOrder',r.minOrder??0,'number','min="0" step="0.01" required')+
   field('减多少钱（USD）','couponValue',r.couponValue??1,'number','min="0.01" step="0.01" required')+
   field('折后比例（80 = 八折，优惠 20%）','discountRatio',r.discountRatio??100-(r.percentOff??10),'number','min="0.01" max="99.99" step="0.01" required')+
   '<p class="hint" data-ratio-note></p>'+field('封顶金额（USD，0 不封顶）','maxDiscount',r.maxDiscount??0,'number','min="0" step="0.01" required')+
   select('是否累加折扣码','couponStackable',r.stackable?'yes':'no',[['no','否'],['yes','是']])+
   field('限制领取数（主站总上限，0 不限制；商城库存另算）','claimLimit',r.claimLimit??0,'number','min="0" step="1" required')+
   field('用户最大领取次数（0 不限制）','userClaimLimit',r.userClaimLimit??0,'number','min="0" step="1" required')+
   select('券时效类型','validityMode',r.validityMode||'relative',[['relative','相对时间：领取后 N 天'],['absolute','绝对时间：北京时间起止']])+
   field('领取后有效天数（0 表示不限期）','validDays',r.validDays??30,'number','min="0" max="3650" step="1" required')+
   field('开始时间（北京时间 GMT+8）','validFrom',date(r.validFrom),'datetime-local')+
   field('结束时间（北京时间 GMT+8，留空不限）','validUntil',date(r.validUntil),'datetime-local')+
   select('站点','couponSite',r.couponSite||'mmoexp',[['all','0 | ALL（通用券，发给 MMOEXP 用户）'],['mmoexp','266 | www.mmoexp.com']])+
   '<h4>游戏与产品范围</h4><p class="hint">不添加游戏表示不限。每个游戏分别限定产品类型、子类目和服务区，子类目包含下级；订单内所有商品均需符合限制。主站目录读取需要有效的服务端授权。</p><button class="btn sm" type="button" data-catalog-meta>读取主站目录</button><p class="hint" data-catalog-message role="status"></p><div data-coupon-scopes></div><button class="btn sm" type="button" data-add-coupon-game>＋ 添加游戏范围</button><datalist id="coupon-game-options"></datalist>'+
   field('指定商品 ID（选填，仅单游戏、单产品类型且不另限子类目/服务区时可用）','couponGoodsId',r.couponGoodsId||'','text','inputmode="numeric" maxlength="20"')+
   ''+
   field('跳转 URL（可留空自动跳转；不代表适用范围）','couponUrl',r.couponUrl||'','text','maxlength="2048"')+
   field('主站券包简述','couponBrief',r.couponBrief||'','text','maxlength="1000"')+
   '<div class="notice blue" data-scope-summary></div><p class="hint">历史订单保留兑换时规则。活动专用百分比转固定券在主站创建后不可改，不能用定向发放流程。</p>');
  const val=n=>String(form.elements[n].value||'').trim(),num=n=>Number(val(n));
  function populateGames(){host.querySelector('#coupon-game-options').innerHTML=window.mcMarkup([...gameDirectory].map(([id,title])=>'<option value="'+E(title)+'">'+id+'</option>').join(''));}populateGames();
  const list=input=>String(input||'').split(/[,，;；]/).map(s=>s.trim()).filter(Boolean);
  function scopes(){return [...host.querySelectorAll('.coupon-scope-row')].map(row=>{const v=n=>row.querySelector('[name='+n+']').value.trim(),selected=[...row.querySelector('[name=scopeTypes]').selectedOptions].map(o=>o.value);return {gameName:v('scopeGame'),gameId:v('scopeGameId'),productTypes:selected.filter(Boolean),productType:selected.filter(Boolean).length===1?selected.filter(Boolean)[0]:'',category:v('scopeCategory'),server:v('scopeServer'),includeChildren:true};});}
  async function catalog(body){if(!g.ServerArenaAdmin)throw Error('服务端目录接口尚未连接');return g.ServerArenaAdmin.api('coupon-catalog',body);}
  function productId(value){if(/^\d+$/.test(value))return Number(value);const label=types.find(t=>t[0]===value)?.[1];const found=Object.entries(catalogMeta?.productTypes||{}).find(([id,name])=>name===label);if(!found)throw Error('请先读取主站目录并核对产品类型。');return Number(found[0]);}
  function add(scope={}){
   const row=document.createElement('div');row.className='coupon-scope-row';row.dataset.layout='padding-14px-border-1px-solid-var-line-border-radius-6px-margin-12px-0';
   const selected=(scope.productTypes?.length?scope.productTypes:scope.productType?[scope.productType]:['']).map(String),options=[...types];for(const value of selected)if(!options.some(t=>t[0]===value))options.push([value,'主站类型 ID '+value]);
   row.innerHTML=window.mcMarkup(field('游戏名称','scopeGame',scope.gameName||'','text','list="coupon-game-options" maxlength="100" required')+field('主站游戏 ID','scopeGameId',scope.gameId||'','text','inputmode="numeric" maxlength="20"')+'<div class="field"><label class="lbl">产品类型（可多选）<select class="inp" name="scopeTypes" multiple size="4">'+options.map(([value,label])=>'<option value="'+E(value)+'" '+(selected.includes(value)?'selected':'')+'>'+E(label)+'</option>').join('')+'</select></label></div>'+field('子类目 ID（逗号分隔；留空不限，包含下级）','scopeCategory',scope.categoryIds?.join(',')||scope.category||'','text','maxlength="500"')+field('服务区 ID（逗号分隔；留空不限）','scopeServer',scope.serverIds?.join(',')||scope.server||'','text','maxlength="500"')+'<button class="btn danger sm" type="button" data-remove-game>移除此游戏</button>');
   row.querySelector('[data-remove-game]').onclick=()=>{row.remove();refresh();};row.querySelector('[name=scopeGame]').onchange=e=>{const found=[...gameDirectory].find(([id,title])=>title.toLowerCase()===e.target.value.toLowerCase());row.querySelector('[name=scopeGameId]').value=found?found[0]:'';refresh();};
   host.querySelector('[data-coupon-scopes]').append(row);refresh();
  }
  function refresh(){
   const coupon=form.elements.kind.value==='coupon',percent=val('couponType')!=='fixed',converted=val('couponType')==='percent_fixed',absolute=val('validityMode')==='absolute';host.hidden=!coupon;host.disabled=!coupon;
   for(const [name,show]of [['couponValue',!percent],['discountRatio',percent],['maxDiscount',percent&&!converted],['validDays',!absolute],['validFrom',absolute],['validUntil',absolute]]){const el=form.elements[name];el.closest('.field').hidden=!show;el.disabled=!coupon||!show;}
   form.elements.validFrom.required=coupon&&absolute;host.querySelector('[data-ratio-note]').textContent=converted?'领券时由主站换算为固定金额；活动专用，创建后不可改。':percent?'优惠 '+Math.round((100-num('discountRatio'))*100)/100+'%。':'';
   const ss=scopes();host.querySelector('[data-scope-summary]').textContent=(val('couponSite')==='all'?'通用站点券':'MMOEXP')+' · '+(ss.length?ss.map(s=>s.gameName+' / '+(s.productTypes.length?s.productTypes.map(v=>types.find(t=>t[0]===v)?.[1]||v).join('、'):'产品不限')+(s.category?' / 子类目 '+s.category:'')+(s.server?' / 服务区 '+s.server:'')).join('；'):'所有游戏')+' · 订单内所有商品均需符合范围';
  }
  host.querySelector('[data-catalog-meta]').onclick=async e=>{const button=e.target,message=host.querySelector('[data-catalog-message]');button.disabled=true;message.textContent='正在读取主站目录…';try{const meta=await catalog({kind:'meta'});if(closed)return;if(!meta||!meta.productTypes||typeof meta.productTypes!=='object'){message.textContent='主站目录未返回产品类型，请直接填写数字类型 ID。';return;}catalogMeta=meta;message.textContent='已读取主站产品类型。游戏、子类目与服务区请填写主站数字 ID。';}catch(err){if(!closed)message.textContent='主站目录暂不可用：'+err.message+'。配置可保存，无接口授权时，请按电脑发券任务在主站界面核对目录。';}finally{button.disabled=false;}};
  host.querySelector('[data-add-coupon-game]').onclick=()=>add();(r.couponScopes||[]).forEach(add);
  return {refresh,read(){
   const ss=scopes();if(ss.some(s=>!s.gameName))throw Error('请填写每行游戏名称，或移除空行。');if(new Set(ss.map(s=>s.gameId||s.gameName.toLowerCase())).size!==ss.length)throw Error('同一游戏请只添加一行，在该行多选产品类型。');
   const auto=true,mode=val('couponType');if(auto&&('targeted'!=='targeted'||mode==='percent_fixed'))throw Error('主站定向发券只接受后台定向场景。注册、赠送、活动及百分比转固定券请选择人工处理。');if(mode==='percent_fixed'&&'targeted'!=='activity')throw Error('百分比转化固定值是主站活动专用模式，请选择活动页面场景。');
   if(r.templateId&&r.couponType==='percent_fixed'&&mode!==r.couponType)throw Error('主站活动专用百分比转固定券创建后不可改，请创建另一件奖品配置。');
   if(!/^[1-9]\d*$/.test(val('templateId')))throw Error('主站模板 ID 必须是正整数。');
   for(const row of host.querySelectorAll('.coupon-scope-row')){const values=[...row.querySelector('[name=scopeTypes]').selectedOptions].map(o=>o.value);if(values.includes('')&&values.length>1)throw Error('产品类型的“不限”不能与指定类型同时选择。');}
   for(const s of ss){s.productTypes=s.productTypes.map(x=>String(productId(x)));s.productType=s.productTypes.length===1?s.productTypes[0]:'';if(!s.gameId||(!/^\d+$/.test(s.gameId)||Number(s.gameId)<1))throw Error('主站游戏 ID 必须是正整数。');for(const [legacy,key]of [['category','categoryIds'],['server','serverIds']])if(!s[legacy])s[key]=[];else if(/^\d+(?:\s*[,，;；]\s*\d+)*$/.test(s[legacy])){s[key]=list(s[legacy]).map(Number);s[legacy]='';}}
   for(const [index,row]of [...host.querySelectorAll('.coupon-scope-row')].entries()){const d=row.scopeDirectory;if(d){ss[index].categoryNames=(ss[index].categoryIds||[]).map(id=>d.categories?.find(c=>Number(c.id)===id)?.title).filter(Boolean);ss[index].serverNames=(ss[index].serverIds||[]).map(id=>d.areas?.find(c=>Number(c.id)===id)?.title).filter(Boolean);}}return {couponPolicyVersion:3,couponAutoIssue:true,couponTitle:val('couponTitle'),couponBrief:val('couponBrief'),couponGoodsId:val('couponGoodsId'),templateId:val('templateId'),couponScene:'targeted',sceneCode:val('sceneCode'),discountRatio:num('discountRatio'),percentOff:Math.round((100-num('discountRatio'))*100)/100,claimLimit:num('claimLimit'),userClaimLimit:num('userClaimLimit'),validityMode:val('validityMode'),validFrom:val('validFrom')?new Date(val('validFrom')+':00+08:00').toISOString():null,validUntil:val('validUntil')?new Date(val('validUntil')+':00+08:00').toISOString():null,couponSite:val('couponSite'),couponScopes:ss,couponUrl:val('couponUrl'),stackable:val('couponStackable')==='yes'};
  }};
 }
 g.CouponPolicyEditor={mount};
})(window);
