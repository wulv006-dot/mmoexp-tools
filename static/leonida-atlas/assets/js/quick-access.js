/* Visitor-owned shortcuts. Only stable catalogue IDs are stored, never shared site configuration. */
const QuickAccess=(()=>{
  const key='gta6-personal-shortcuts-v1',limit=6,L=SiteLanguage;
  let stored=null,dialog,error='';
  function catalog(){
    const items=[],add=(id,title,href,group,glyph)=>items.push({id,title,href,group,glyph});
    for(const [id,title,glyph]of [['map','Interactive Map','map'],['wallpapers','Wallpapers','grid'],['news','News & Stories','news'],['guides','All Guides','bookmark'],['database','Database','car'],['completion','Completion & Trophies','star']])if(enabled(id))add('page:'+id,L.t(title),'#/'+id,'Pages',glyph);
    if(enabled('guides')){
      const guides=SiteLibrary.guides(),story=guides.find(g=>g.id==='story-mode');
      for(const c of story?.storyChapters||[])if(Number.isInteger(c.number)&&Array.isArray(c.missions))add('chapter:'+c.number,L.t('Chapter {n}',{n:c.number}),'#/guides/story-mode?chapter='+c.number,'Story Chapters','bookmark');
      for(const g of guides){
        if(g.id==='all-collectibles'){add('collection:'+g.id,L.t('All Collectibles'),'#/guides/'+encodeURIComponent(g.id),'Collectibles','pin');continue}
        const types=(g.mapCategoryIds||[]).filter(id=>db.categories.some(c=>c.id===id&&c.enabled!==false&&['collectibles','collectible-cards'].includes(c.groupId)));
        if(!g.mapPointId&&types.length===1)add('collection:'+g.id,L.t(g.title),'#/guides/'+encodeURIComponent(g.id),'Collectibles','pin');
      }
      if(guides.some(g=>g.section==='cards'&&g.published))add('collection:trading-cards',L.t('Trading Cards'),'#/guides?section=cards','Collectibles','pin');
    }
    return items;
  }
  function sanitize(value,items=catalog()){const valid=new Set(items.map(i=>i.id));return [...new Set((Array.isArray(value)?value:[]).filter(id=>typeof id==='string'&&valid.has(id)))].slice(0,limit)}
  function read(){if(stored===null){try{stored=JSON.parse(localStorage.getItem(key)||'[]')}catch{stored=[]}}return sanitize(stored)}
  function write(ids){stored=sanitize(ids);error='';try{localStorage.setItem(key,JSON.stringify(stored))}catch{error='Shortcuts could not be saved in this browser.'}refresh()}
  function view(){const all=catalog(),selected=read().map(id=>all.find(i=>i.id===id)).filter(Boolean);return `<section class="personal-shortcuts" data-quick-access><header><div><span class="quick-kicker">${esc(L.t('Make it yours'))}</span><h3>${esc(L.t('Your Shortcuts'))}</h3></div><button type="button" class="quick-edit" data-quick="edit" aria-label="${esc(L.t('Customize shortcuts'))}">${icon('settings')}</button></header>${selected.length?`<div class="quick-links">${selected.map(item=>`<a href="${esc(item.href)}">${icon(item.glyph)}<span>${esc(item.title)}</span></a>`).join('')}</div>`:`<div class="quick-empty">${icon('bookmark')}<p>${esc(L.t('Keep your favorite destinations close.'))}</p><button type="button" class="btn ghost small" data-quick="edit">${icon('plus')}${esc(L.t('Add shortcuts'))}</button></div>`}<footer><span>${esc(L.t(error?'This session only':'Saved in this browser'))}</span><span>${selected.length} / ${limit}</span></footer>${error?`<p class="quick-error" role="alert">${esc(L.t(error))}</p>`:''}</section>`}
  function refresh(){for(const node of document.querySelectorAll('[data-quick-access]'))node.outerHTML=view();if(dialog?.open)paintDialog()}
  function paintDialog(){
    if(!dialog)return;const previous=dialog.querySelector('select')?.value,all=catalog(),ids=read(),selected=ids.map(id=>all.find(item=>item.id===id)),remaining=all.filter(i=>!ids.includes(i.id));
    dialog.lang=L.current;dialog.dir=L.rtl?'rtl':'ltr';
    dialog.innerHTML=`<div class="quick-dialog-header"><h2 id="quick-dialog-title">${esc(L.t('Customize shortcuts'))}</h2><button type="button" class="icon-btn" data-quick="close" aria-label="${esc(L.t('Done'))}">${icon('close')}</button></div><p class="quick-dialog-intro">${esc(L.t('Choose up to six destinations. Use Up and Down to change the order.'))}</p><ol class="quick-selected">${selected.map((item,index)=>`<li><span>${icon(item.glyph)}${esc(item.title)}</span><div><button type="button" data-quick="up" data-id="${esc(item.id)}" ${index===0?'disabled':''}>${esc(L.t('Up'))}</button><button type="button" data-quick="down" data-id="${esc(item.id)}" ${index===ids.length-1?'disabled':''}>${esc(L.t('Down'))}</button><button type="button" data-quick="remove" data-id="${esc(item.id)}">${esc(L.t('Remove'))}</button></div></li>`).join('')||`<li class="quick-list-empty">${esc(L.t('No shortcuts yet.'))}</li>`}</ol><form id="quick-add-form"><label for="quick-choice">${esc(L.t('Destination'))}</label><div class="quick-add-row"><select id="quick-choice" ${!remaining.length||ids.length>=limit?'disabled':''}>${['Pages','Story Chapters','Collectibles'].map(group=>`<optgroup label="${esc(L.t(group))}">${remaining.filter(item=>item.group===group).map(item=>`<option value="${esc(item.id)}">${esc(item.title)}</option>`).join('')}</optgroup>`).join('')}</select><button type="submit" class="btn primary small" ${!remaining.length||ids.length>=limit?'disabled':''}>${esc(L.t('Add'))}</button></div></form><p class="quick-dialog-note">${esc(L.t('Saved in this browser'))} · ${ids.length} / ${limit}</p>${error?`<p class="quick-error" role="alert">${esc(L.t(error))}</p>`:''}<div class="quick-dialog-footer"><button type="button" class="btn ghost small" data-quick="close">${esc(L.t('Done'))}</button></div>`;
    const select=dialog.querySelector('select');if(remaining.some(item=>item.id===previous))select.value=previous;
    dialog.querySelector('form').onsubmit=e=>{e.preventDefault();if(ids.length<limit&&select.value&&all.some(item=>item.id===select.value)){write([...ids,select.value]);dialog.querySelector('select')?.focus()}};
    dialog.onclick=e=>{const button=e.target.closest('[data-quick]');if(!button)return;const action=button.dataset.quick,id=button.dataset.id;if(action==='close'){dialog.close();document.querySelector('[data-quick="edit"]')?.focus();return}const index=read().indexOf(id);if(index<0)return;const next=read();if(action==='remove')next.splice(index,1);else if(action==='up'&&index>0)[next[index-1],next[index]]=[next[index],next[index-1]];else if(action==='down'&&index<next.length-1)[next[index+1],next[index]]=[next[index],next[index+1]];else return;write(next)};
  }
  function open(){if(!dialog){dialog=document.createElement('dialog');dialog.id='personal-shortcuts-editor';dialog.className='quick-dialog';dialog.setAttribute('aria-labelledby','quick-dialog-title');document.body.append(dialog);dialog.addEventListener('close',()=>document.querySelector('[data-quick="edit"]')?.focus())}paintDialog();if(!dialog.open)dialog.showModal();dialog.querySelector('select')?.focus()}
  function bind(){if(dialog?.open)paintDialog()}
  document.addEventListener('click',event=>{if(event.target.closest('[data-quick-access] [data-quick="edit"]'))open()});
  window.addEventListener('storage',event=>{if(event.key===key){stored=null;refresh()}});
  return {catalog,sanitize,read,view,bind};
})();
