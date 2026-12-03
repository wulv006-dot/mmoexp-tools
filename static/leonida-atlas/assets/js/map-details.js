/* Detailed point content and scene-matched GTA symbols, layered over editable records. */
const MapDetails=(()=>{
  const failedImages=new Set();
  const normalize=t=>String(t||'').replace(/^[#@]+/,'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'');
  const located=p=>Number.isFinite(p.x)&&Number.isFinite(p.y);
  const url=value=>{if(!value)return '';try{const u=new URL(value);return u.protocol==='https:'&&u.hostname!=='localhost'?u.href:''}catch{return ''}};
  const baseline=p=>MapCurated.details[p.id]||MapPointContent.points[p.id]||{};
  const importedRealPhoto=value=>{try{const host=new URL(value).hostname;return host==='map.stateofleonida.net'||host==='gtadb.org'||host.endsWith('.gtadb.org')}catch{return false}};
  const effective=p=>{const content={...baseline(p),...p.details,description:p.detailsEdited||p.description?.trim()?p.description||'':baseline(p).description||'',uncertain:p.uncertain};if(importedRealPhoto(content.realImage))delete content.realImage;return content};
  function hydrate(){
    if(db.realPhotoPolicyVersion!==1){for(const p of db.points)if(importedRealPhoto(p.details?.realImage))delete p.details.realImage;db.realPhotoPolicyVersion=1;try{localStorage.setItem(key,JSON.stringify(db))}catch{console.warn('实拍显示设置未能保存。')}}
    if(db.mapContentVersion===MapPointContent.version)return;
    for(const item of MapPointContent.icons)if(!db.mapIcons.some(i=>i.id===item.id))db.mapIcons.push(structuredClone(item));
    const originals=new Map(MapSeed.points.map(p=>[p.id,p]));
    for(const p of db.points){const content=MapPointContent.points[p.id],original=originals.get(p.id);if(!content||!original)continue;
      if((p.iconId||'')===(original.iconId||'')){p.iconId=content.iconId;p.iconMode='scene'}else if(!p.iconMode)p.iconMode='manual';
      if(p.uncertain==null&&content.uncertain)p.uncertain=true;
    }
    for(const c of db.categories){if(c.id==='shops'&&c.iconId==='shop')c.iconId='gta-shopping';if(c.id==='transport'&&c.iconId==='car')c.iconId='gta-car'}
    db.mapContentVersion=MapPointContent.version;
    try{localStorage.setItem(key,JSON.stringify(db))}catch{console.warn('地图内容可浏览；当前浏览器未能保存图标设置。')}
    MapStudio.sync();
  }
  function tagLabel(tag){const key=normalize(tag),stem=MapPointContent.aliases[key]||key;return MapPointContent.tagLabels[tag]||MapPointContent.labels[stem]||({'Screenshots':'截图','Trailer 1':'预告片 1','Trailer 2':'预告片 2','Trailer 3':'预告片 3','Leaks':'早期资料'}[tag])||String(tag).replace(/^[#@]/,'')}
  function resolveIcon(tags,name,category){
    if(cats[category]?.builtinScene)return cats[category].iconId;
    const list=Array.isArray(tags)?tags:[],ordered=[...list.filter(t=>t.startsWith('#')),...list.filter(t=>!t.startsWith('#'))];
    const available=id=>db.mapIcons.some(i=>i.id===id)?id:cats[category]?.iconId||'pin';
    for(const t of ordered){const stem=MapPointContent.aliases[normalize(t)]||normalize(t);if(MapPointContent.files[stem])return available('gta-'+stem)}
    for(const [pattern,stem]of MapPointContent.nameRules)if(new RegExp(pattern,'i').test(name||''))return available('gta-'+stem);
    if(list.includes('hotel'))return 'hotel';if(list.includes('natural'))return 'tree';if(list.includes('transportation'))return 'gta-car';
    if(list.some(t=>['residential','industrial','government','public','office','utilities'].includes(t)))return 'building';
    return category==='landmarks'?'pin':cats[category]?.iconId||'pin';
  }
  function searchText(p){const c=effective(p);return [c.sceneType,c.fullName,c.realAddress,c.referenceCode,...(p.tags||[]).map(tagLabel),p.iconId==='gta-ammunation'?'枪店 武器店':''].join(' ')}
  function hasPhoto(p,field){const value=url(effective(p)[field]);return !!value&&!failedImages.has(value)}
  function photoHTML(p,field,label,compact=false){label=FrontLocale.t(label,field==='realImage'?'Real-world Reference':'In-game Image');const value=url(effective(p)[field]);if(!value||failedImages.has(value))return '';return `<figure class="point-media ${compact?'compact':''}" hidden><button type="button" data-details="image" data-field="${field}" data-id="${esc(p.id)}" aria-label="${esc(FrontLocale.t('查看'+label+'大图','View '+label.toLowerCase()+' full size'))}"><img src="${esc(value)}" alt="${esc(FrontLocale.isAdmin()?p.name:FrontLocale.point(p,effective(p)).name)} · ${label}" loading="eager" referrerpolicy="no-referrer"><span class="point-media-label">${label}${icon('plus')}</span></button></figure>`}

  function facts(p){const c=effective(p);return `<dl class="point-facts"><div><dt>场景类型</dt><dd>${esc(c.sceneType||'未标注用途')}</dd></div>${c.referenceCode?`<div><dt>素材编号</dt><dd>${esc(c.referenceCode)}</dd></div>`:''}${located(p)?`<div><dt>游戏坐标</dt><dd>X ${+(p.x/1200*17000-12000).toFixed(1)} / Y ${+(12000-p.y/900*22000).toFixed(1)}</dd></div>`:'<div><dt>游戏坐标</dt><dd>待定位</dd></div>'}${Number.isFinite(c.heading)?`<div><dt>镜头朝向</dt><dd>${c.heading}°${Number.isFinite(c.viewAngle)?' · 视野 '+c.viewAngle+'°':''}</dd></div>`:''}${c.materialDate?`<div><dt>素材日期</dt><dd>${esc(c.materialDate)}</dd></div>`:''}${c.clipDuration?`<div><dt>镜头片段</dt><dd>${c.clipDuration} 秒${c.pathPoints?' · '+c.pathPoints+' 个轨迹节点':''}</dd></div>`:''}</dl>`}
  function card(p){return p?FrontPoint.card(p):''}
  function summary(p){const c=effective(p);return `<div class="point-admin-content">${photoHTML(p,'gameImage','游戏场景',true)}<div class="point-admin-type">${esc(c.sceneType||'用途待补充')}</div><p>${esc(c.description||'具体说明待补充')}</p>${c.realAddress?`<details><summary>现实地点对照</summary><p>${esc(c.realAddress)}</p></details>`:''}<small>${[c.gameImage?'游戏图片':'',c.realImage?'现实图片':'',c.referenceCode?'素材 '+c.referenceCode:''].filter(Boolean).join(' · ')||'可在编辑窗口补充图片与详细信息'}</small></div>`}
  const field=(label,name,value,extra='')=>`<label class="field ${name.endsWith('Image')||name==='realAddress'||name==='fullName'?'full':''}">${label}<input name="detail_${name}" value="${esc(value??'')}" ${extra}></label>`;
  function editorFields(p){const c=effective(p);return `<div class="point-icon-match full" id="point-icon-match"></div>${field('场景类型','sceneType',c.sceneType,'maxlength="80"')}${field('素材编号','referenceCode',c.referenceCode,'maxlength="80"')}<details class="point-editor-details full"><summary>图片、完整名称与现实场景对照</summary><div class="form-grid">${field('完整地点名称','fullName',c.fullName,'maxlength="300"')}${field('游戏场景图片网址（HTTPS）','gameImage',c.gameImage,'type="url" placeholder="https://…"')}${field('现实地点名称 / 地址','realAddress',c.realAddress,'maxlength="600"')}${field('现实场景图片网址（HTTPS）','realImage',c.realImage,'type="url" placeholder="https://…"')}${field('现实纬度（可留空）','realLat',c.realCoordinates?.[0],'type="number" step="any" min="-90" max="90"')}${field('现实经度（可留空）','realLng',c.realCoordinates?.[1],'type="number" step="any" min="-180" max="180"')}${field('镜头朝向（度，可留空）','heading',c.heading,'type="number" step="any" min="0" max="360"')}${field('镜头视野（度，可留空）','viewAngle',c.viewAngle,'type="number" step="any" min="0" max="180"')}</div></details>`}
  function readForm(f,item){
    const details={...effective(item)};delete details.description;delete details.uncertain;
    for(const name of ['sceneType','fullName','referenceCode','realAddress'])details[name]=String(f.get('detail_'+name)||'').trim();
    for(const name of ['gameImage','realImage']){const value=String(f.get('detail_'+name)||'').trim();if(value&&!url(value)){toast('图片需要使用有效的 HTTPS 地址');return false}details[name]=url(value)}
    const lat=String(f.get('detail_realLat')||''),lng=String(f.get('detail_realLng')||'');if(!!lat!==!!lng){toast('现实地点的经纬度需要成对填写');return false}if(lat){if(!Number.isFinite(+lat)||!Number.isFinite(+lng)||+lat< -90||+lat>90||+lng< -180||+lng>180){toast('请检查现实地点的经纬度');return false}details.realCoordinates=[+lat,+lng]}else delete details.realCoordinates;
    for(const name of ['heading','viewAngle']){const value=f.get('detail_'+name);if(value!==''&&value!=null)details[name]=Number(value);else delete details[name]}
    if(f.get('iconId')==='__auto__'){item.iconId=resolveIcon(item.tags,item.name,item.category);item.iconMode='scene'}else item.iconMode='manual';
    if(!details.sceneType)details.sceneType=(cats[item.category]?.builtinScene?cats[item.category].name:'')||MapPointContent.labels[String(item.iconId).replace(/^gta-/,'')]||(item.tags||[]).map(t=>MapPointContent.tagLabels[t]).find(Boolean)||'未标注用途';
    item.details=details;item.detailsEdited=true;return true;
  }
  function bindEditor(p){const form=document.getElementById('modal-form');if(!form)return;const preview=document.getElementById('point-icon-match');if(!preview)return;const update=()=>{const selected=form.elements.iconId.value,tags=form.elements.tags.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),id=selected==='__auto__'?resolveIcon(tags,form.elements.name.value,form.elements.category.value):selected||cats[form.elements.category.value]?.iconId;preview.innerHTML=`<span>${MapStudio.iconHtml(id)}</span><div><b>${selected==='__auto__'?'按场景自动匹配':'当前使用图标'}</b><small>${esc(db.mapIcons.find(i=>i.id===id)?.name||'地点图标')}</small></div>`};for(const name of ['iconId','tags','name','category'])form.elements[name]?.addEventListener('input',update);form.elements.iconId.addEventListener('change',update);update()}
  function showImage(p,field){const c=effective(p),src=url(c[field]);if(!src)return;const dialog=document.getElementById('editor');dialog.innerHTML=`<div class="point-lightbox"><header><h2>${esc(FrontLocale.isAdmin()?p.name:FrontLocale.point(p,c).name)} · ${field==='realImage'?FrontLocale.t('现实场景','Real-world Reference'):FrontLocale.t('游戏场景','In-game Image')}</h2><button class="icon-btn" data-action="dialog-close" aria-label="${FrontLocale.t('关闭大图','Close image')}">${icon('close')}</button></header><img src="${esc(src)}" alt="${esc(FrontLocale.isAdmin()?p.name:FrontLocale.point(p,c).name)}" referrerpolicy="no-referrer"></div>`;dialog.classList.add('image-dialog');dialog.addEventListener('close',()=>dialog.classList.remove('image-dialog'),{once:true});dialog.showModal()}
  document.addEventListener('click',e=>{const el=e.target.closest('[data-details="image"]');if(el){const p=db.points.find(p=>p.id===el.dataset.id);if(p)showImage(p,el.dataset.field)}});
  document.addEventListener('load',e=>{if(e.target instanceof HTMLImageElement&&e.target.naturalWidth>0){const figure=e.target.closest('.point-media');if(figure)figure.hidden=false}},true);
  document.addEventListener('error',e=>{if(!(e.target instanceof HTMLImageElement))return;const figure=e.target.closest('.point-media');if(!figure)return;failedImages.add(e.target.currentSrc||e.target.src);const reference=figure.closest('.point-real-world');figure.remove();if(reference&&!reference.querySelector('p,small,.point-media'))reference.remove()},true);
  return{hydrate,effective,resolveIcon,tagLabel,searchText,hasPhoto,photoHTML,card,summary,editorFields,readForm,bindEditor};
})();
