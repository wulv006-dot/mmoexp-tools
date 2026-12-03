(function(g){
 'use strict';
 var key='mmoexp_home_banners_v1',index=0,timer=null,shared=null;
 var fallback={enabled:true,autoplay:true,seconds:5,slides:[{id:'matchday',enabled:true,image:'assets/matchday-feature.svg',title:'Your matchday. Your call.',description:'Follow the fixtures. Make your picks.',label:'THE MATCHDAY EDIT',brand:'MMOEXP MATCH CENTRE',button:'Explore matches',url:'sports.html',overlay:true}]};
 function read(){if(shared)return shared;try{var c=JSON.parse(localStorage.getItem(key));return c&&Array.isArray(c.slides)?c:fallback;}catch(e){return fallback;}}
 function esc(s){return String(s||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function url(s){s=String(s||'').trim().replace(/^\/assets\/uploads\//,'assets/uploads/');return /^(https?:\/\/|\/(?!\/)|[a-z0-9_.-]+(?:[/?#]|$)|#)/i.test(s)&&!/^javascript:/i.test(s)?s:'';}
 function mount(panel){
  clearInterval(timer);var c=read(),slides=c.slides.map(function(s,i){return Object.assign({sort:i},s);}).filter(function(s){return s.enabled!==false&&url(s.image)&&(!s.endsAt||Number.isFinite(Date.parse(s.endsAt))&&Date.parse(s.endsAt)>Date.now());}).sort(function(a,b){return a.sort-b.sort;});
  if(c.enabled===false||!slides.length)return;
  index=index%slides.length;
  var host=document.createElement('section');host.className='home-banner-carousel';host.setAttribute('aria-label','Featured promotions');host.setAttribute('aria-roledescription','carousel');
  panel.prepend(host);
  function draw(){var s=slides[index];host.innerHTML=window.mcMarkup('<a class="home-feature-banner is-image-only" href="'+esc(url(s.url)||'sports.html')+'"'+(s.newWindow?' target="_blank"':'')+' rel="'+(s.newWindow?'noopener noreferrer ':'')+(s.nofollow?'nofollow':'')+'" style="background:'+(/^#[0-9a-f]{6}$/i.test(s.background||'')?s.background:'#14212d')+'"><picture>'+(url(s.mobileImage)?'<source media="(max-width:760px)" srcset="'+esc(url(s.mobileImage))+'">':'')+'<img src="'+esc(url(s.image))+'" alt="'+esc(s.title||'Featured promotion')+'" '+(index?'loading="lazy"':'fetchpriority="high"')+'></picture>'+(s.bannerTextEnabled===true&&(s.title||s.description||s.button)?'<span class="banner-bottom-copy">'+(s.title?'<strong>'+esc(s.title)+'</strong>':'')+(s.description?'<span>'+esc(s.description)+'</span>':'')+(s.button?'<span class="banner-bottom-cta">'+esc(s.button)+' ↗</span>':'')+'</span>':'')+'</a>'+(slides.length>1?'<div class="home-banner-controls"><button type="button" data-banner-prev aria-label="Previous banner">‹</button><div class="home-banner-dots">'+slides.map(function(x,i){return '<button type="button" data-banner-index="'+i+'" aria-label="Banner '+(i+1)+'" aria-current="'+(i===index?'true':'false')+'"></button>';}).join('')+'</div><button type="button" data-banner-next aria-label="Next banner">›</button></div>':''));}
  function advance(n){index=(index+n+slides.length)%slides.length;draw();}
  host.onclick=function(e){var b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-banner-prev'))advance(-1);else if(b.hasAttribute('data-banner-next'))advance(1);else if(b.hasAttribute('data-banner-index')){index=Number(b.dataset.bannerIndex);draw();}else if(b.hasAttribute('data-banner-pause')){c.autoplay=c.autoplay===false;draw();}};
  draw();
  timer=setInterval(function(){if(!host.isConnected){clearInterval(timer);return;}if(slides.some(function(s){return s.endsAt&&Date.parse(s.endsAt)<=Date.now();})){host.remove();mount(panel);return;}if(slides.length>1&&c.autoplay!==false&&!document.hidden&&!host.matches(':hover')&&!host.contains(document.activeElement)&&!matchMedia('(prefers-reduced-motion: reduce)').matches)advance(1);},Math.max(2,Math.min(60,Number(c.seconds)||5))*1000);
 }
 g.HomeBanner={key:key,read:read,mount:mount};
 function refresh(){fetch(window.__MC_BASE+'/api/rpc/site_config_public',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(function(r){if(!r.ok)throw Error('local_config_unavailable');return r.json();}).then(function(res){var config=res&&res.data&&res.data.hero&&res.data.hero.homeBanners;if(config&&Array.isArray(config.slides)&&JSON.stringify(config)!==JSON.stringify(shared)){shared=config;g.dispatchEvent(new Event('arena:rules'));}}).catch(function(){});}
 refresh();setInterval(refresh,10000);
 addEventListener('storage',function(e){if(e.key===key)g.dispatchEvent(new Event('arena:rules'));});
})(window);
