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
 const layoutProperties={
  'data-ui-width':['width',/^\d+(?:\.\d+)?%$/],
  'data-ui-height':['height',/^\d+(?:\.\d+)?%$/],
  'data-ui-indent':['padding-left',/^\d+px$/],
  'data-ui-color':['background-color',/^#[\da-f]{3}(?:[\da-f]{3})?$/i]
 };
 const layoutSelector=Object.keys(layoutProperties).map(name=>'['+name+']').join(',');
 function applyLayout(element){
  for(const [name,[property,pattern]] of Object.entries(layoutProperties)){
   const value=element.getAttribute(name);
   if(value!==null&&pattern.test(value)) element.style.setProperty(property,value);
  }
 }
 new MutationObserver(records=>{
  for(const record of records) for(const node of record.addedNodes){
   if(!(node instanceof Element)) continue;
   if(node.matches(layoutSelector)) applyLayout(node);
   node.querySelectorAll(layoutSelector).forEach(applyLayout);
  }
 }).observe(document.documentElement,{childList:true,subtree:true});
 DOMPurify.addHook('uponSanitizeAttribute',(_node,data)=>{
  if(Object.hasOwn(layoutProperties,data.attrName)){
   data.keepAttr=layoutProperties[data.attrName][1].test(data.attrValue);
   return;
  }
  if(!['href','src','xlink:href','action','formaction','srcset'].includes(data.attrName)) return;
  if(['action','formaction'].includes(data.attrName)){data.keepAttr=false;return;}
  const value=data.attrValue;
  if(data.attrName==='srcset'&&/[\s,]/.test(value)){data.keepAttr=false;return;}
  if(data.attrName==='src'&&/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(value)) return;
  try{
   const url=new URL(value,location.href);
   data.keepAttr=!url.username&&!url.password&&['http:','https:'].includes(url.protocol)&&
    (url.origin===location.origin||url.protocol==='https:');
  }catch{data.keepAttr=false;}
 });
 window.mcMarkup=value=>DOMPurify.sanitize(String(value??''),{USE_PROFILES:{html:true,svg:true},
  FORBID_TAGS:['style','iframe','object','embed','link','meta','base','foreignobject'],FORBID_ATTR:['style'],SANITIZE_DOM:true});
})();
