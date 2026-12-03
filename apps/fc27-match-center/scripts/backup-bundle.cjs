'use strict';
const path=require('node:path'),fs=require('node:fs/promises'),S=require('../local/store');
const {createBundle}=require('../local/backup');
(async()=>{const base=process.env.P2_BACKUP_DIR||path.join(path.dirname(S.DB_FILE),'backups');await fs.mkdir(base,{recursive:true});const target=process.argv[2]||path.join(base,new Date().toISOString().replace(/[:.]/g,'-'));console.log(JSON.stringify(await createBundle(S,target,path.resolve(process.env.P2_UPLOAD_DIR||path.join(path.dirname(S.DB_FILE),'uploads')))));})().catch(e=>{console.error(e.message);process.exitCode=1;});
