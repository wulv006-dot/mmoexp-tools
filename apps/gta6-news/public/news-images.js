/* Publisher lead images take priority; stable random wallpaper choices fill missing images. */
const NewsImages=(()=>{
 function fallback(n){const pool=OfficialWallpapers.items.filter(w=>w.enabled!==false&&w.category!=='Posters'&&w.preview);let hash=2166136261;for(const c of String(n.id||n.sourceUrl||n.title||''))hash=Math.imul(hash^c.charCodeAt(0),16777619);return pool[(hash>>>0)%pool.length]?.preview||'assets/wallpapers/previews/art_walls_jason_lucia_01.jpg'}
 function url(n) {
   if (/^\/tools\/gta6\/leonida-atlas\/api\/news\/image\/[A-Za-z0-9_-]+$/.test(n.image)) {
     return n.image + '?v=' + encodeURIComponent(n.imageVersion ?? '');
   }
   return StandaloneMedia.news[n.id] || fallback(n);
 }
 function image(n, className='', lazy=true) {
   const src=url(n), wallpaper=fallback(n);
   const alt=src===wallpaper ? 'GTA VI wallpaper' : n.frontEnglish?.title || '';
   return `<img data-news-image="${esc(n.id)}" data-primary="${esc(src)}" data-backup="${esc(StandaloneMedia.news[n.id] || '')}" data-wallpaper="${esc(wallpaper)}" class="${esc(className)}" src="${esc(src)}" alt="${esc(alt)}" ${lazy?'loading="lazy"':''} decoding="async" referrerpolicy="no-referrer">`;
 }
 document.addEventListener('error', event => {
   const el=event.target;
   if (!el?.matches?.('img[data-news-image]')) return;
   const data=el.dataset, current=el.getAttribute('src');
   if (current===data.primary && data.backup && data.backup!==current) el.src=data.backup;
   else if (current!==data.wallpaper) { el.src=data.wallpaper; el.alt='GTA VI wallpaper'; }
   else el.hidden=true;
   data.retryAt=String(Date.now()+60000);
 }, true);
 function retry() {
   for (const el of document.querySelectorAll('img[data-news-image][data-retry-at]')) {
     if (Number(el.dataset.retryAt)>Date.now()) continue;
     delete el.dataset.retryAt;
     el.hidden=false;
     el.alt=el.closest('.story-row,.news-feature')?.querySelector('h3')?.textContent || '';
     el.src=el.dataset.primary;
   }
 }
 return {url,image,fallback,retry};
})();
