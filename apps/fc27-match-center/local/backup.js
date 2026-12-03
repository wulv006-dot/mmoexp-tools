'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),{backup,DatabaseSync}=require('node:sqlite');
async function files(dir,prefix=''){const result=[];for(const e of await fs.readdir(path.join(dir,prefix),{withFileTypes:true})){const name=path.join(prefix,e.name);if(e.isDirectory())result.push(...await files(dir,name));else if(e.isFile())result.push(name);else throw Error('Unsupported backup entry');}return result;}
async function createBundle(store,target,uploads){
 target=path.resolve(target);await fs.mkdir(target,{recursive:false});
 const incomplete=path.join(target,'INCOMPLETE');await fs.writeFile(incomplete,'Backup not complete');
 await backup(store.open(),path.join(target,'p2.db'));
 if(uploads){try{await fs.cp(uploads,path.join(target,'uploads'),{recursive:true,errorOnExist:true,force:false});}catch(e){if(e.code!=='ENOENT')throw e;}}
 const records=[];for(const name of await files(target)){if(name==='INCOMPLETE')continue;const data=await fs.readFile(path.join(target,name));records.push({path:name.replace(/\\/g,'/'),bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')});}
 await fs.writeFile(path.join(target,'manifest.json'),JSON.stringify({version:1,createdAt:new Date().toISOString(),files:records},null,2));await fs.unlink(incomplete);return {directory:target,files:records.length};
}
async function verifyBundle(target){
 target=path.resolve(target);try{await fs.access(path.join(target,'INCOMPLETE'));throw Error('Backup is incomplete');}catch(e){if(e.code!=='ENOENT')throw e;}
 const m=JSON.parse(await fs.readFile(path.join(target,'manifest.json'),'utf8'));
 if(m.version!==1||!Array.isArray(m.files)||!m.files.some(x=>x.path==='p2.db'))throw Error('Invalid backup manifest');
 for(const f of m.files){if(typeof f.path!=='string'||f.path.includes('\\')||f.path.split('/').some(x=>!x||x==='.'||x==='..')||path.isAbsolute(f.path)||!(f.path==='p2.db'||f.path.startsWith('uploads/')))throw Error('Invalid backup path');const data=await fs.readFile(path.join(target,f.path));if(data.length!==f.bytes||crypto.createHash('sha256').update(data).digest('hex')!==f.sha256)throw Error('Backup checksum failed');}
 const db=new DatabaseSync(path.join(target,'p2.db'),{readOnly:true});try{if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Database integrity failed');}finally{db.close();}return m;
}
module.exports={createBundle,verifyBundle};
