'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function verify(dir){
 dir=path.resolve(dir);const manifest=JSON.parse(fs.readFileSync(path.join(dir,'release-manifest.json'),'utf8'));
 if(!Array.isArray(manifest.files)||!manifest.files.length)throw Error('Empty release manifest');
 const expected=new Set();
 for(const f of manifest.files){
  if(typeof f.path!=='string'||path.isAbsolute(f.path)||f.path.split('/').some(x=>!x||x==='.'||x==='..')||f.path.includes('\\')||f.path.includes(':'))throw Error('Invalid release manifest path');
  if(expected.has(f.path))throw Error('Duplicate release manifest path');expected.add(f.path);
  if(/(^|\/)(data|backups|node_modules)(\/|$)|\.db(?:-|$)|(^|\/)\.env$|(^|\/)mail(?:\.gmail)?\.json$/i.test(f.path))throw Error('Private runtime file found in release');
  const file=path.join(dir,f.path);if(!fs.lstatSync(file).isFile())throw Error('Release entries must be regular files');
  if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==f.sha256)throw Error('Release checksum mismatch: '+f.path);
 }
 function walk(folder){for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
  const file=path.join(folder,entry.name),relative=path.relative(dir,file).replace(/\\/g,'/');
  if(entry.isSymbolicLink())throw Error('Release contains a symbolic link');
  if(entry.isDirectory())walk(file);else if(relative!=='release-manifest.json'&&!expected.has(relative))throw Error('Unlisted file in release: '+relative);
 }}walk(dir);return expected.size;
}
if(require.main===module){try{if(!process.argv[2])throw Error('Provide a release directory');const n=verify(process.argv[2]);console.log('PASS: '+n+' files match checksums; no unlisted files, links, runtime database, mail credentials or .env.');}catch(e){console.error('FAIL: '+e.message);process.exitCode=1;}}
module.exports={verify};
