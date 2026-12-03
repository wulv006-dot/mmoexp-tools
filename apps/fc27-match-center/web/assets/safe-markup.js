'use strict';
(() => {
 document.addEventListener('error',event=>{
  const img=event.target;
  if(!(img instanceof HTMLImageElement))return;
  if(img.hasAttribute('data-image-team')){window.TeamBadges?.fail(img);return;}
  if(img.hasAttribute('data-image-hide')){img.hidden=true;return;}
  if(!img.hasAttribute('data-image-fallback'))return;
  const fallback=document.createElement('span');
  fallback.className=img.classList.contains('tz-f')?'tz-f tz-f-globe':'flag';
  fallback.textContent=img.dataset.imageFallback;
  img.replaceWith(fallback);
 },true);
 const imageOrigins=new Set([location.origin,'https://a.espncdn.com']);
 DOMPurify.addHook('uponSanitizeAttribute',(_node,data)=>{
  if(!['href','src','xlink:href','action','formaction','srcset'].includes(data.attrName)) return;
  if(['action','formaction'].includes(data.attrName)){data.keepAttr=false;return;}
  const value=data.attrValue;
  if(data.attrName==='src'&&/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(value)) return;
  try{
   const url=new URL(value,location.href);
   data.keepAttr=!url.username&&!url.password&&['http:','https:'].includes(url.protocol)&&
    (['src','srcset'].includes(data.attrName)?imageOrigins.has(url.origin):url.origin===location.origin||url.protocol==='https:');
  }catch{data.keepAttr=false;}
 });
 window.mcMarkup=value=>DOMPurify.sanitize(String(value??''),{USE_PROFILES:{html:true,svg:true},
  FORBID_TAGS:['style','iframe','object','embed','link','meta','base','foreignobject'],SANITIZE_DOM:true});
})();
