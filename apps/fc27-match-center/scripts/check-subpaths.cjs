'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {base,safeReturn}=require('../local/http-security');
const root=path.join(__dirname,'..');
function walk(dir){
 return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);
}
for(const dir of ['web','admin']){
 for(const file of walk(path.join(root,dir))){
  if(!/\.(html|js|css)$/.test(file))continue;
  const source=fs.readFileSync(file,'utf8');
  const label=path.relative(root,file);
  assert.doesNotMatch(source,/(?:src|href|srcset)=["']\/(?:api|assets|health)\b|\bfetch\s*\(\s*["'`]\/(?:api|assets|health)\b|url\(\s*["']?\/assets\b/i,label);
  if(file.endsWith('.html')){
   assert.doesNotMatch(source,/<script(?![^>]*\bsrc=)[^>]*>|\son\w+\s*=/i,label);
  }
  if(file.endsWith('.js')){
   new vm.Script(source,{filename:label});
   assert.doesNotMatch(source,/\son(?:error|load|click|submit|change|focus)\s*=\s*["']/i,label);
   for(const [,rhs] of source.matchAll(/\.(?:innerHTML|outerHTML)\s*=(?!=)\s*([^\r\n]+)/g)){
    assert.match(rhs,/^window\.mcMarkup\(/,label);
   }
  }
 }
}
assert.equal(safeReturn(base+'/sports.html?d=20261203'),base+'/sports.html?d=20261203');
for(const value of ['//other.example.test/','/outside',base+'/../private',base+'/api/arena/state',base+'/%2fother']){
 assert.equal(safeReturn(value),base+'/');
}
console.log('PASS: subpath, CSP markup and return URL checks');
