'use strict';
const path=require('node:path'),fs=require('node:fs'),{backup}=require('node:sqlite');
const S=require('../local/store');
const target=path.resolve(process.argv[2]||path.join(process.cwd(),'backups','p2-'+new Date().toISOString().replace(/[:.]/g,'-')+'.db'));
if(fs.existsSync(target))throw Error('Refusing to overwrite an existing backup');
fs.mkdirSync(path.dirname(target),{recursive:true});
backup(S.open(),target).then(()=>console.log('Database backup created: '+target)).catch(e=>{console.error(e.message);process.exitCode=1;});
