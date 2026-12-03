'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const context=new AsyncLocalStorage();
function withAuditActor(admin,fn){
 const actor=admin?{type:'admin',id:Number(admin.id),role:admin.role,auth_version:admin.auth_version,ip:admin.ip,name:String(admin.name||'管理员')}:{type:'system',name:'系统'};
 return context.run(actor,fn);
}
function auditActor(){return context.getStore()||{type:'system',name:'系统'};}
module.exports={withAuditActor,auditActor};
