'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const entries=['serve.js','package.json','package-lock.json','.env.example','README.md','local','web','admin','scripts'];
const files=[];
function scan(name){
 const absolute=path.join(root,name),stat=fs.lstatSync(absolute);
 if(stat.isSymbolicLink())throw Error('Unexpected symlink: '+name);
 if(stat.isDirectory()){
  for(const child of fs.readdirSync(absolute).sort()){
   const rel=name+'/'+child;
   if(rel.startsWith('web/assets/uploads/')&&rel!=='web/assets/uploads/README.md')continue;
   scan(rel);
  }
 }else files.push({path:name,sha256:crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex')});
}
for(const entry of entries)scan(entry);
const manifest=JSON.stringify({files},null,2)+'\n';
if(process.argv.includes('--check')){
 if(fs.readFileSync(path.join(root,'release-manifest.json'),'utf8').replace(/\r\n/g,'\n')!==manifest)throw Error('release-manifest.json is stale');
}else if(process.argv[2]){
 const output=path.resolve(process.argv[2]);
 if(output===root||root.startsWith(output+path.sep)||entries.some(name=>output===path.join(root,name)||output.startsWith(path.join(root,name)+path.sep)))throw Error('Unsafe output directory');
 if(fs.existsSync(output)&&(fs.lstatSync(output).isSymbolicLink()||fs.readdirSync(output).length))throw Error('Output directory must be empty');
 for(const record of files){
  const target=path.join(output,record.path);
  fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,record.path),target);
 }
 fs.writeFileSync(path.join(output,'release-manifest.json'),manifest);
}else fs.writeFileSync(path.join(root,'release-manifest.json'),manifest);
console.log(JSON.stringify({files:files.length}));
