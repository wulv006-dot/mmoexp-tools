/* Publisher lead images take priority; stable random wallpaper choices fill missing images. */
const NewsImages=(()=>{
 const failed=new Set();
 function fallback(n){const pool=OfficialWallpapers.items.filter(w=>w.enabled!==false&&w.category!=='Posters'&&w.preview);let hash=2166136261;for(const c of String(n.id||n.sourceUrl||n.title||''))hash=Math.imul(hash^c.charCodeAt(0),16777619);return pool[(hash>>>0)%pool.length]?.preview||'assets/wallpapers/previews/art_walls_jason_lucia_01.jpg'}
 function url(n){if(failed.has(n.id))return fallback(n);return StandaloneMedia.news[n.id]||(!n.sourceUrl&&n.image)||fallback(n)}
 function image(n,className='',lazy=true){const src=url(n),backup=fallback(n),isFallback=src===backup;return `<img data-news-image="${esc(n.id)}" data-news-fallback="${esc(backup)}"${isFallback?' data-news-fallback-active="true"':''} class="${esc(className)}" src="${esc(src)}" alt="${esc(isFallback?'GTA VI wallpaper':(n.frontEnglish||n).title||'')}" ${lazy?'loading="lazy"':''} decoding="async" referrerpolicy="no-referrer">`}
 document.addEventListener('error',event=>{const el=event.target;if(!el?.matches?.('img[data-news-image]'))return;if(!el.dataset.newsFallbackActive){failed.add(el.dataset.newsImage);el.dataset.newsFallbackActive='true';el.alt='GTA VI wallpaper';el.src=el.dataset.newsFallback;return}const row=el.closest('.story-row');if(row){row.classList.add('no-image');el.closest('.news-thumb')?.remove()}else{el.closest('.news-feature')?.classList.add('no-image');el.remove()}},true);
 return{url,image,fallback};
})();
