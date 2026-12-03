/* Shared editable map catalog. All changes use the site's existing browser-local store. */
const MapStudio=(()=>{
  let tab='points',query='',category='all',pointState='all',page=1,chosen=null,picking=false,pickingId=null,labelsVisible=true;
  const titles={points:'点位',labels:'地名',categories:'分类',mapIcons:'图标'};
  const uid=prefix=>prefix+'-'+crypto.randomUUID();
  const color=v=>/^#[0-9a-f]{6}$/i.test(v||'')?v:'#b7a4ec';
  const checked=v=>v?'checked':'';
  const button=(text,action,id='',primary=false)=>`<button type="button" class="btn ${primary?'primary':'ghost'}" data-studio="${action}" ${id?`data-id="${esc(id)}"`:''}>${text}</button>`;
  function bootstrap(){
    if(db.mapDataVersion!==MapSeed.version){
      const old=(db.points||[]).filter(p=>{const original=defaults.points.find(d=>d.id===p.id);return !original||['name','category','x','y','description'].some(k=>p[k]!==original[k])});
      db.categories=structuredClone(MapSeed.categories);db.mapIcons=structuredClone(MapSeed.icons);db.labels=structuredClone(MapSeed.labels);
      for(const id of new Set(old.map(p=>p.category))){if(!db.categories.some(c=>c.id===id)){const c=cats[id]||{name:'自定义分类',icon:'pin',color:'#b7a4ec'};db.categories.push({id,name:c.name,group:'我的分类',iconId:c.icon,color:c.color,enabled:true,order:db.categories.length})}}
      db.points=[...structuredClone(MapSeed.points),...old];db.completed=(db.completed||[]).filter(id=>db.points.some(p=>p.id===id));db.mapDataVersion=MapSeed.version;
      try{localStorage.setItem(key,JSON.stringify(db))}catch{db.mapStoragePending=true}
    }
    sync();
  }
  function sync(){cats=Object.fromEntries(db.categories.slice().sort((a,b)=>a.order-b.order).map(c=>[c.id,{...c,icon:c.iconId}]));}
  function activeCategories(){return db.categories.filter(c=>c.enabled!==false).sort((a,b)=>a.order-b.order)}
  function iconHtml(id){const item=db.mapIcons.find(i=>i.id===id)||db.mapIcons[0];if(!item)return icon('pin');if(item.image&&(/^assets\/icons\/(gta|atlas)\/[A-Za-z0-9_-]+\.(svg|webp|png)$/.test(item.image)||/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/i.test(item.image)))return `<img src="${esc(item.image)}" alt="" class="studio-icon-image">`;return item.paths?`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${item.paths}</svg>`:icon(item.symbol||'pin')}
  const located=p=>Number.isFinite(p.x)&&Number.isFinite(p.y);
  function filteredPoints(){return MapFilters.filtered()}
  function markerHtml(p,admin=false){const c=cats[p.category]||{};return `<button class="studio-pin ${db.completed.includes(p.id)?'completed':''} ${selectedPoint===p.id||chosen===p.id?'selected':''}" style="--marker-color:${color(c.color)}" ${admin?'data-studio="select"':'data-action="point"'} data-id="${esc(p.id)}" aria-label="${esc(admin?p.name:FrontLocale.point(p,MapDetails.effective(p)).name)}">${iconHtml(p.iconId||c.iconId)}</button>`}
  function frontView(){return MapFilters.view()}
  function pointDetail(){const p=db.points.find(p=>p.id===selectedPoint);return p&&filteredPoints().some(v=>v.id===p.id)?MapDetails.card(p):''}
  function collection(){return db[tab]||[]}
  function list(){const q=query.toLowerCase();return collection().filter(r=>(!q||[r.name,r.region,r.group,r.subtitle,tab==='points'?MapDetails.searchText(r):'',...(r.tags||[])].join(' ').toLowerCase().includes(q))&&(tab!=='points'||category==='all'||r.category===category)&&(tab!=='points'||pointState==='all'||(pointState==='pending'?!located(r):pointState==='hidden'?r.enabled===false:pointState==='uncertain'?r.uncertain:located(r))))}
  function adminView(){const arr=list(),pages=Math.max(1,Math.ceil(arr.length/40));page=Math.min(page,pages);const rows=arr.slice((page-1)*40,page*40),sel=arr.find(p=>p.id===chosen)||rows[0];if(sel)chosen=sel.id;const mapTab=['points','labels'].includes(tab);return `<section class="studio-admin"><div class="studio-admin-title"><div><div class="eyebrow">地图内容管理</div><h1>地图内容管理</h1><p>管理地点与显示方式，保存后应用到当前浏览器的前台。</p></div><div class="studio-actions">${mapTab?button(picking?'取消地图选点':'在地图上新增','pick','',picking):''}${button(icon('plus')+'新增'+titles[tab],'add','',true)}</div></div><nav class="studio-tabs" aria-label="地图管理内容">${Object.entries(titles).map(([id,name])=>`<button data-studio="tab" data-id="${id}" class="${tab===id?'active':''}">${name}<span>${db[id].length}</span></button>`).join('')}</nav>${mapTab?`<div class="studio-workspace"><section class="console-panel"><header class="console-panel-head"><h2>${picking?(pickingId?'点击地图，设置当前地点的位置':'点击地图空白处，选择新增位置'):'可视化位置预览'}</h2><small>滚轮缩放 · 拖动浏览</small></header><div id="studio-map" class="${picking?'picking':''}" aria-label="后台地图选点"></div></section><section class="console-panel studio-selection"><header class="console-panel-head"><h2>当前${titles[tab]}</h2>${sel?`<span class="status-tag ${sel.enabled===false?'draft':''}">${!located(sel)?'待定位':sel.enabled===false?'已隐藏':'显示中'}</span>`:''}</header>${sel?`<div class="console-panel-body">${tab==='points'?`<div class="studio-preview-icon" style="color:${color(cats[sel.category]?.color)}">${iconHtml(sel.iconId||cats[sel.category]?.iconId)}</div>`:''}<h2>${esc(sel.name)}</h2><p>${esc(sel.region||sel.subtitle||'可在地图上调整位置')}</p>${sel.uncertain?'<span class="status-tag draft">资料待确认</span>':''}<div class="studio-tags">${(sel.tags||[]).slice(0,6).map(t=>`<span>${esc(t)}</span>`).join('')}</div><div class="console-coordinates"><span>游戏坐标 X<strong>${located(sel)?Math.round(sel.x/1200*17000-12000):'待补充'}</strong></span><span>游戏坐标 Y<strong>${located(sel)?Math.round(12000-sel.y/900*22000):'待补充'}</strong></span></div>${tab==='points'?MapDetails.summary(sel):''}<div class="studio-actions">${button('定位','locate',sel.id)}${button(located(sel)?'移动位置':'在地图上定位','move',sel.id)}${button('编辑','edit',sel.id,true)}${button(sel.enabled===false?'显示':'隐藏','toggle',sel.id)}${button('删除','delete',sel.id)}</div><p class="console-inline-note">${tab==='labels'?'地名为独立文字图层，可设置名称、副标题、字号和出现级别。初始位置按对应区域点位居中，可继续校准。':'可修改名称、位置、分类、图标和标签。新增时可先在地图上选位置。'}</p></div>`:'<div class="console-empty">暂无内容，先新增一条。</div>'}</section></div>`:''}<section class="console-panel"><header class="console-panel-head"><h2>${titles[tab]}列表</h2><small>${arr.length} 条结果${tab==='points'?' · '+db.points.filter(p=>!located(p)).length+' 条待定位':''}</small></header><div class="console-toolbar"><form class="search-field" id="studio-search">${icon('search')}<input aria-label="搜索地图管理内容" placeholder="搜索名称、区域或标签" value="${esc(query)}"></form>${tab==='points'?`<select id="studio-category-filter" aria-label="筛选点位分类"><option value="all">全部分类</option>${db.categories.map(c=>`<option value="${esc(c.id)}" ${c.id===category?'selected':''}>${esc(c.name)}</option>`).join('')}</select><select id="studio-status-filter" aria-label="筛选地点资料状态">${[['all','全部资料'],['located','已有位置'],['pending','待定位'],['uncertain','待确认'],['hidden','已隐藏']].map(([id,name])=>`<option value="${id}" ${pointState===id?'selected':''}>${name}</option>`).join('')}</select>`:''}<span class="console-table-sub">${(page-1)*40+(arr.length?1:0)}–${Math.min(page*40,arr.length)} / ${arr.length}</span></div><div class="table-scroll"><table class="studio-table"><thead><tr><th>${titles[tab]}名称</th><th>${tab==='points'?'分类 / 区域':tab==='labels'?'显示设置':tab==='categories'?'分组 / 图标':'图标预览'}</th><th>${tab==='mapIcons'?'使用情况':'状态'}</th><th>操作</th></tr></thead><tbody>${rows.map(r=>row(r)).join('')||'<tr><td colspan="4" class="console-empty">没有符合条件的内容</td></tr>'}</tbody></table></div><div class="studio-pagination">${button('上一页','prev')}<span>第 ${page} / ${pages} 页</span>${button('下一页','next')}</div></section><p class="console-inline-note">本版为可编辑资料快照；所有修改保存在当前浏览器。可使用顶部“导出配置”备份完整数据。</p></section>`}
  function row(r){const mapTab=['points','labels'].includes(tab);let details=tab==='points'?`${esc(cats[r.category]?.name||'未分类')}<div class="console-table-sub">${esc(r.region||'—')}</div>`:tab==='labels'?`${esc(r.subtitle||'地名文字')}<div class="console-table-sub">${r.size}px · 缩放 ${r.minZoom} 起显示</div>`:tab==='categories'?`<div class="studio-icon-line"><span style="color:${color(r.color)}">${iconHtml(r.iconId)}</span>${esc(r.group||'其他')}</div>`:`<span class="studio-preview-icon">${iconHtml(r.id)}</span>`;let status=tab==='mapIcons'?`${db.categories.filter(c=>c.iconId===r.id).length} 个分类 / ${db.points.filter(p=>p.iconId===r.id).length} 个点位`:`<span class="status-tag ${r.enabled===false?'draft':''}">${mapTab&&!located(r)?'待定位':r.enabled===false?'已隐藏':'显示中'}</span>`;return `<tr class="${chosen===r.id?'studio-selected-row':''}"><td><b>${esc(r.name)}</b>${tab==='points'?`<div class="point-type-label">${esc(MapDetails.effective(r).sceneType||'用途待补充')}</div>`:''}${r.uncertain?'<div class="console-table-sub">待确认</div>':''}</td><td>${details}</td><td>${status}</td><td><div class="table-actions">${mapTab?button('定位','select',r.id):''}${button('编辑','edit',r.id)}${button('删除','delete',r.id)}</div></td></tr>`}
  function input(label,name,value='',attrs=''){return `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`}
  function select(label,name,arr,value,empty){return `<label class="field">${label}<select name="${name}">${empty?`<option value="">${empty}</option>`:''}${arr.map(r=>`<option value="${esc(r.id)}" ${r.id===value?'selected':''}>${esc(r.name)}</option>`).join('')}</select></label>`}
  function editor(kind=tab,id,coords){
    const data=db[kind],old=data.find(r=>r.id===id),r=old?{...old,...(coords||{})}:{name:'',x:coords?.x??600,y:coords?.y??450,enabled:true,category:db.categories.find(c=>c.id==='atlas-landmark')?.id||db.categories[0]?.id,iconId:db.mapIcons[0]?.id,color:'#e9a1cd',size:16,minZoom:1,order:db.categories.length,group:'我的分类'};
    const mapTab=['points','labels'].includes(kind);
    let fields=input(titles[kind]+'名称','name',r.name,'required maxlength="180"');
    if(kind==='points')fields+=select('所属分类','category',db.categories,r.category)+select('场景图标','iconId',[{id:'__auto__',name:'按场景自动匹配'},...db.mapIcons],old?(old.iconMode==='scene'?'__auto__':old.iconId||''):'__auto__','跟随分类')+input('所属区域','region',r.region,'maxlength="240"')+input('标签（用逗号分隔）','tags',(r.tags||[]).join(', '),'maxlength="500"')+`<label class="field">资料状态<select name="uncertain"><option value="false">常规资料</option><option value="true" ${r.uncertain?'selected':''}>待确认</option></select></label>`;
    if(kind==='labels')fields+=FrontLocale.labelFields(r)+input('副标题 / 中文译名','subtitle',r.subtitle,'maxlength="100"')+input('字号','size',r.size,'type="number" min="10" max="36" required')+input('开始显示的缩放级别','minZoom',r.minZoom,'type="number" step="0.25" min="-2" max="5" required')+input('文字颜色','color',r.color,'type="color"');
    if(mapTab)fields+=input('游戏坐标 X（-12000 至 5000）','gameX',Number.isFinite(r.x)?+(r.x/1200*17000-12000).toFixed(2):'','type="number" step="any" min="-12000" max="5000"'+(kind==='points'&&r.positionPending?'':' required'))+input('游戏坐标 Y（-10000 至 12000）','gameY',Number.isFinite(r.y)?+(12000-r.y/900*22000).toFixed(2):'','type="number" step="any" min="-10000" max="12000"'+(kind==='points'&&r.positionPending?'':' required'));
    if(kind==='points')fields+=`<label class="field full">地点说明<textarea name="description" maxlength="1600">${esc(MapDetails.effective(r).description||'')}</textarea></label>`+MapDetails.editorFields(r)+FrontLocale.pointFields(r);
    if(kind==='categories')fields+=FrontLocale.categoryFields(r)+input('所属分组','group',r.group,'required maxlength="40" list="studio-groups"')+`<datalist id="studio-groups">${[...new Set(db.categories.map(c=>c.group))].map(v=>`<option value="${esc(v)}"></option>`).join('')}</datalist>`+select('默认图标','iconId',db.mapIcons,r.iconId)+input('分类颜色','color',r.color,'type="color"')+input('显示顺序（数字越小越靠前）','order',r.order,'type="number" min="0" max="999" required');
    if(kind==='mapIcons')fields+=select('内置图形','symbol',MapSeed.icons.map(i=>({id:i.id,name:i.name})),r.symbol||'pin')+input('自定义图片网址（HTTPS）','image',r.image?.startsWith('https:')?r.image:'','type="url" placeholder="https://…"')+`<label class="field full">或上传图片（PNG / JPG / WebP，150 KB 以内）<input name="file" type="file" accept="image/png,image/jpeg,image/webp"></label><label class="field full studio-check"><input name="clearImage" type="checkbox">清除原有图片，使用内置图形</label><div class="studio-dialog-preview full" id="studio-icon-preview">${iconHtml(old?.id||'pin')}</div>`;
    else fields+=`<label class="field full studio-check"><input name="enabled" type="checkbox" ${checked(r.enabled!==false)}>在前台显示${kind==='categories'?'（隐藏分类将同时隐藏所属点位）':''}</label>`;
    showDialog((old?'编辑':'新增')+titles[kind],`<div class="form-grid">${fields}</div>`,async f=>{
      if(!f.get('name').trim()){toast('请填写名称');return false}
      const item={...r,id:old?.id||uid(kind==='points'?'point':kind==='labels'?'label':kind==='categories'?'category':'icon'),name:f.get('name').trim()};
      if(mapTab){const x=String(f.get('gameX')||''),y=String(f.get('gameY')||'');if(kind==='points'&&r.positionPending&&!x&&!y){item.x=null;item.y=null;item.positionPending=true}else{if(!x||!y){toast('请成对填写游戏坐标');return false}item.x=+(1200*(Number(x)+12000)/17000).toFixed(3);item.y=+(900*(12000-Number(y))/22000).toFixed(3);if(!Number.isFinite(item.x)||!Number.isFinite(item.y)||item.x<0||item.x>1200||item.y<0||item.y>900){toast('坐标超出地图范围');return false}delete item.positionPending}}
      if(kind==='points')Object.assign(item,{category:f.get('category'),iconId:f.get('iconId'),region:f.get('region').trim(),tags:f.get('tags').split(/[,，]/).map(t=>t.trim()).filter(Boolean),description:f.get('description').trim(),uncertain:f.get('uncertain')==='true'});
      if(kind==='points'&&(!MapDetails.readForm(f,item)||!FrontLocale.readPoint(f,item,r)))return false;
      if(kind==='labels'){if(!FrontLocale.validEnglish(f.get('englishName'),'前台地名',true)||!FrontLocale.validEnglish(f.get('englishSubtitle'),'前台副标题'))return false;Object.assign(item,{englishName:f.get('englishName').trim(),englishSubtitle:f.get('englishSubtitle').trim()})}
      if(kind==='labels')Object.assign(item,{subtitle:f.get('subtitle').trim(),size:Number(f.get('size')),minZoom:Number(f.get('minZoom')),color:f.get('color')});
      if(kind==='categories'){if(!FrontLocale.validEnglish(f.get('englishName'),'前台分类',true)||!FrontLocale.validEnglish(f.get('groupEnglishName'),'前台分组',true))return false;Object.assign(item,{englishName:f.get('englishName').trim(),groupEnglishName:f.get('groupEnglishName').trim()})}
      if(kind==='categories')Object.assign(item,{group:f.get('group').trim(),iconId:f.get('iconId'),color:f.get('color'),order:Number(f.get('order'))});
      if(kind==='mapIcons'){
        const symbol=MapSeed.icons.find(i=>i.id===f.get('symbol'))||MapSeed.icons[0];item.symbol=symbol.symbol;delete item.paths;if(symbol.paths)item.paths=symbol.paths;
        const file=f.get('file'),url=f.get('image').trim();
        if(url&&!/^https:\/\//i.test(url)){toast('图片网址需要以 https:// 开头');return false}
        if(f.has('clearImage'))delete item.image;else if(url)item.image=url;
        if(file?.size){if(file.size>150*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){toast('请选择 150 KB 以内的 PNG、JPG 或 WebP 图片');return false}item.image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)})}
      }else item.enabled=f.has('enabled');
      if(old)db[kind]=data.map(t=>t.id===old.id?item:t);else db[kind].push(item);
      if(kind==='categories'&&typeof mapCategories!=='undefined')mapCategories.add(item.id);chosen=item.id;picking=false;sync();
    });
    if(kind==='points')MapDetails.bindEditor(r);
    if(kind==='mapIcons'){
      const form=document.getElementById('modal-form');form.elements.symbol.addEventListener('change',()=>{const seed=MapSeed.icons.find(i=>i.id===form.elements.symbol.value);document.getElementById('studio-icon-preview').innerHTML=seed?.paths?`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${seed.paths}</svg>`:icon(seed?.symbol||'pin')});
    }
  }
  function remove(kind,id){const item=db[kind].find(r=>r.id===id);if(!item)return;
    const related=kind==='categories'?db.points.filter(p=>p.category===id).length:kind==='mapIcons'?db.categories.filter(c=>c.iconId===id).length+db.points.filter(p=>p.iconId===id).length:0;
    const replacements=(kind==='categories'?db.categories:kind==='mapIcons'?db.mapIcons:[]).filter(r=>r.id!==id);
    if(related&&!replacements.length){toast('这项仍被使用，请先新增可替换的'+titles[kind]);return}
    showDialog('删除'+titles[kind],`<p>确认删除“${esc(item.name)}”？</p>${related?`<p class="console-inline-note">有 ${related} 处正在使用，删除时将改用下方选项，保留已有点位。</p>${select('替换为','replacement',replacements,replacements[0]?.id)}`:''}<p class="console-inline-note">保存后将从当前浏览器移除。</p>`,f=>{
      const replacement=f.get('replacement');if(kind==='categories'){db.points.forEach(p=>{if(p.category===id){p.category=replacement;if(p.iconMode==='scene')p.iconId=cats[replacement]?.iconId||'pin'}});mapCategories.delete(id);if(replacement)mapCategories.add(replacement)}
      if(kind==='mapIcons'){db.categories.forEach(c=>{if(c.iconId===id)c.iconId=replacement});db.points.forEach(p=>{if(p.iconId===id){p.iconId=replacement;p.iconMode='manual'}})}
      db[kind]=db[kind].filter(r=>r.id!==id);if(kind==='points'){db.completed=db.completed.filter(v=>v!==id);if(selectedPoint===id)selectedPoint=null}chosen=null;sync();
    });document.querySelector('#modal-form button[type=submit]').textContent='确认删除';
  }
  function bind(){
    const form=document.getElementById('studio-search');if(form)form.onsubmit=e=>{e.preventDefault();query=e.target.querySelector('input').value.trim();page=1;chosen=null;render()};
    const filter=document.getElementById('studio-category-filter');if(filter)filter.onchange=e=>{category=e.target.value;page=1;chosen=null;render()};
    const stateFilter=document.getElementById('studio-status-filter');if(stateFilter)stateFilter.onchange=e=>{pointState=e.target.value;page=1;chosen=null;render()};
    if(document.getElementById('studio-map'))MapBase.initAdmin({kind:tab,records:list(),chosen,picking,onPick:coords=>editor(tab,pickingId||undefined,coords)});
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-studio]');if(!el)return;const action=el.dataset.studio,id=el.dataset.id;
    if(action==='tab'){tab=id;query='';category='all';pointState='all';page=1;chosen=null;picking=false;pickingId=null;render()}
    if(action==='add')editor();if(action==='edit')editor(tab,id);if(action==='delete')remove(tab,id);
    if(action==='pick'){picking=!picking;pickingId=null;render()}
    if(action==='move'){picking=true;pickingId=id;document.getElementById('studio-map')?.scrollIntoView({block:'center'});render()}
    if(action==='select'){chosen=id;MapBase.adminFocus(id);render()}
    if(action==='locate')MapBase.adminLocate(id);
    if(action==='prev'||action==='next'){page=Math.max(1,page+(action==='next'?1:-1));render()}
    if(action==='toggle'){const old=structuredClone(db),item=collection().find(r=>r.id===id);item.enabled=item.enabled===false;sync();if(!persist()){db=old;sync();return}render();toast('显示状态已保存')}
    if(action==='front-point'){selectedPoint=id;MapBase.focus(id);render()}
    if(action==='front-label'){MapBase.focus(id);render()}
    if(action==='clear-search'){mapQuery='';selectedPoint=null;render()}
    if(action==='toggle-points')MapBase.toggle(!MapBase.visible);
  });
  document.addEventListener('change',e=>{if(e.target.id==='show-map-points')MapBase.toggle(e.target.checked);if(e.target.id==='show-map-labels'){labelsVisible=e.target.checked;render()}});
  return{bootstrap,sync,frontView,pointDetail,filteredPoints,markerHtml,iconHtml,adminView,bind,editor,remove,get labelsVisible(){return labelsVisible}};
})();
