'use strict';
const {DatabaseSync}=require('node:sqlite');
if(!process.argv[2])throw Error('Provide the backup filename.');
const db=new DatabaseSync(process.argv[2],{readOnly:true});
try{const result=db.prepare('PRAGMA integrity_check').get();if(result.integrity_check!=='ok')throw Error('Backup integrity check failed');console.log('PASS: backup integrity is OK.');}finally{db.close();}
