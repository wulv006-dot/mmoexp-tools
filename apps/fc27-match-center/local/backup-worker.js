'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{createBundle}=require('./backup');
function createBackupWorker(store,options={}){
 const create=options.create||createBundle,clock=options.now||Date.now;
 const base=process.env.P2_BACKUP_DIR||path.join(path.dirname(store.DB_FILE),'backups');
 let busy=false,lastSuccess=null,lastError=null;
 async function run(){if(busy)return {busy:true};busy=true;try{await fs.mkdir(base,{recursive:true});const target=path.join(base,new Date(clock()).toISOString().replace(/[:.]/g,'-')+'-'+require('node:crypto').randomBytes(3).toString('hex'));await create(store,target,path.resolve(process.env.P2_UPLOAD_DIR||path.join(path.dirname(store.DB_FILE),'uploads')));lastSuccess=new Date(clock()).toISOString();lastError=null;}catch{lastError='backup_failed';}finally{busy=false;}return status();}
 function status(){return {running:busy,lastSuccess,lastError};}
 return {run,status};
}
module.exports={createBackupWorker};
