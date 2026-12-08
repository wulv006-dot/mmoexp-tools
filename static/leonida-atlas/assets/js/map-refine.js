/* Replace unidentified imported scene records with named, categorized locations. */
const MapRefine=(()=>{
  const stable=value=>JSON.stringify(value??null);
  const same=(a,b)=>stable(a)===stable(b);
  function edited(p,original){
    const source=MapPointContent.points[p.id]||{};
    if(['name','region','x','y','category','tags'].some(k=>!same(p[k],original[k])))return true;
    if(p.description?.trim()&&p.description!==source.description)return true;
    if(p.detailsEdited&&p.description===''&&source.description)return true;
    if(p.iconMode==='manual'&&![original.iconId||'',source.iconId||''].includes(p.iconId||''))return true;
    if(p.enabled===false)return true;
    const baseline=source;
    return p.details&&['sceneType','fullName','realAddress','realCoordinates','gameImage','realImage','referenceCode','heading','viewAngle'].some(k=>!same(p.details[k]||undefined,baseline[k]||undefined));
  }
  function apply(){
    if(db.mapCuratedVersion===MapCurated.version)return;
    const original=new Map(MapSeed.points.map(p=>[p.id,p])),oldPoints=db.points,oldCategories=db.categories;
    const oldIds=new Set(oldPoints.map(p=>p.id)),linked=new Map();for(const [from,to]of Object.entries(MapCurated.oldToNew)){if(!linked.has(to))linked.set(to,[]);linked.get(to).push(from)}
    const deletedTargets=new Set([...linked].filter(([,ids])=>ids.every(id=>!oldIds.has(id))).map(([id])=>id));
    const points=structuredClone(MapCurated.points.filter(p=>!deletedTargets.has(p.id))),byId=new Map(points.map(p=>[p.id,p])),completed=new Set();
    const removed=new Set(),retainedCustom=[];let preserved=0;
    for(const p of oldPoints){
      const base=original.get(p.id),target=byId.get(MapCurated.oldToNew[p.id]);
      if(!base){retainedCustom.push({...p,quality:'custom'});if(db.completed.includes(p.id))completed.add(p.id);continue}
      if(target&&db.completed.includes(p.id))completed.add(target.id);
      if(!edited(p,base)){if(!target)removed.add(p.id);continue}
      if(target){
        for(const field of ['name','region','x','y','tags','enabled'])if(!same(p[field],base[field])&&p[field]!==undefined)target[field]=structuredClone(p[field]);
        if((p.description?.trim()&&p.description!==MapPointContent.points[p.id]?.description)||(p.detailsEdited&&p.description==='')){target.description=p.description;if(p.detailsEdited)target.detailsEdited=true}
        if(p.iconMode==='manual'){target.iconId=p.iconId;target.iconMode='manual'}
        if(p.details){const src=MapPointContent.points[p.id]||{},overrides={};for(const field of ['sceneType','fullName','realAddress','realCoordinates','gameImage','realImage','referenceCode','heading','viewAngle'])if(!same(p.details[field]||undefined,src[field]||undefined))overrides[field]=p.details[field];if(Object.keys(overrides).length)target.details=overrides}
        if(p.category!==base.category)target.category=p.category;
        if(p.uncertain!==undefined)target.uncertain=p.uncertain;
        preserved++;
      }else{retainedCustom.push({...p,quality:'custom'});if(db.completed.includes(p.id))completed.add(p.id);preserved++}
    }
    const kept=[...points,...retainedCustom],usedCategories=new Set(kept.map(p=>p.category));
    const categories=structuredClone(MapCurated.categories);
    for(const c of oldCategories)if((usedCategories.has(c.id)||!MapSeed.categories.some(b=>b.id===c.id))&&!categories.some(n=>n.id===c.id))categories.push({...c,group:c.group||'我的分类',groupId:'custom',order:10000+(c.order||0)});
    for(const item of MapCurated.icons)if(!db.mapIcons.some(i=>i.id===item.id))db.mapIcons.push(structuredClone(item));
    db.points=kept;db.categories=categories;db.completed=[...completed].filter(id=>kept.some(p=>p.id===id));
    db.mapCuratedVersion=MapCurated.version;db.mapCleanup={at:new Date().toISOString(),replacedImported:oldPoints.filter(p=>original.has(p.id)).length,removedUnmatched:removed.size,preservedCustom:preserved,preservedDeleted:deletedTargets.size,activeRecords:kept.length};
    try{localStorage.setItem(key,JSON.stringify(db))}catch{console.warn('地图资料已更新；浏览器未能保存本次整理结果。')}
    MapStudio.sync();
  }
  return{apply};
})();
