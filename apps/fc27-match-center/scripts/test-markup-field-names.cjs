'use strict';
// window.mcMarkup runs DOMPurify with SANITIZE_DOM, which drops any name/id whose value is a
// property of document or HTMLFormElement. A form field named "name" then vanishes from FormData.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const clobbering=new Set(('action method target name length elements encoding enctype acceptCharset autocomplete '+
 'noValidate rel relList submit reset requestSubmit checkValidity reportValidity id title lang dir hidden style role '+
 'className classList children attributes dataset matches closest remove append prepend before after replaceWith '+
 'contains focus blur click form body head cookie domain location forms images links scripts URL referrer '+
 'readyState documentElement defaultView all anchors plugins embeds fonts open close write').split(' '));
const root=path.join(__dirname,'..');
const found=[];
for(const dir of ['admin/assets','web/assets']){
 for(const file of fs.readdirSync(path.join(root,dir))){
  if(!file.endsWith('.js')||file==='purify.js')continue;
  const source=fs.readFileSync(path.join(root,dir,file),'utf8');
  for(const match of source.matchAll(/\b(name|id)=\\?["']([A-Za-z_$][\w$-]*)\\?["']/g)){
   if(clobbering.has(match[2]))found.push(dir+'/'+file+': '+match[1]+'="'+match[2]+'"');
  }
 }
}
assert.deepEqual(found,[],'mcMarkup strips these field names/ids');
console.log('PASS: markup field names survive DOMPurify SANITIZE_DOM');
