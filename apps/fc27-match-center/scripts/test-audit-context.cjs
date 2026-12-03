'use strict';
const assert=require('node:assert/strict');
const {withAuditActor,auditActor}=require('../local/audit-context');
(async()=>{
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const rows=await Promise.all([
  withAuditActor({id:1,name:'管理员甲',key:'must-not-leak'},async()=>{await wait(10);return auditActor();}),
  withAuditActor({id:2,name:'管理员乙'},async()=>{await wait(1);return auditActor();})
 ]);
 assert.deepEqual(rows.map(r=>r.name),['管理员甲','管理员乙']);
 assert.equal(rows[0].key,undefined);assert.equal(auditActor().type,'system');
 console.log('PASS: concurrent administrators remain isolated; credentials excluded; background operations use system actor.');
})().catch(e=>{console.error(e);process.exitCode=1;});
