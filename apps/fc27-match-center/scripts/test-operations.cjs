'use strict';
const {DatabaseSync}=require('node:sqlite'),assert=require('node:assert/strict'),{queryOrders,orderSummary,monitoring,queryAudit}=require('../local/operations');
const db=new DatabaseSync(':memory:'),S={q:{get:(s,...p)=>db.prepare(s).get(...p),all:(s,...p)=>db.prepare(s).all(...p)}};
db.exec('CREATE TABLE arena_orders(id TEXT PRIMARY KEY,status TEXT,data TEXT,created_at INTEGER); CREATE TABLE arena_coupon_dispatch(id TEXT,state TEXT)');
const now=Date.parse('2026-11-17T12:00:00Z');const insert=(id,status,kind,email,age,extra={})=>db.prepare('INSERT INTO arena_orders VALUES(?,?,?,?)').run(id,status,JSON.stringify({orderId:id,status,kind,recipientEmail:email,name:'Reward '+id,cost:300,...extra}),now-age*3600000);
try{
 insert('OLD','pending','coupon','a@example.com',25);insert('NEW','approved','physical','b@example.com',1);insert('MAIL','completed','coupon','c@example.com',48,{emailStatus:'failed',tracking:'REF-123'});insert('CANCEL','cancelled','product','d@example.com',50);insert('PERCENT','pending','coupon','literal%_@example.com',2);
 for(let i=0;i<505;i++)insert('BULK-'+i,'completed','coupon','bulk@example.com',1);
 assert.equal(queryOrders(S,{search:'a@example.com'},now).total,1);assert.equal(queryOrders(S,{search:'REF-123'},now).orders[0].orderId,'MAIL');assert.equal(queryOrders(S,{search:'%_'},now).total,1,'LIKE wildcards are literal');assert.equal(queryOrders(S,{search:"' OR 1=1 --"},now).total,0);
 assert.equal(queryOrders(S,{status:'approved',kind:'physical'},now).total,1);assert.equal(queryOrders(S,{attention:'overdue'},now).orders[0].orderId,'OLD');assert.equal(queryOrders(S,{attention:'email_failed'},now).total,0);
 assert.equal(queryOrders(S,{search:'bulk@example.com',page:26,pageSize:20},now).orders.length,5);assert.equal(queryOrders(S,{search:'bulk@example.com'},now).total,505,'search covers full history beyond legacy 500 limit');assert.equal(queryOrders(S,{page:999,pageSize:100},now).page,6);
 assert.equal(queryOrders(S,{from:'2026-11-17',to:'2026-11-17'},now).total,507);assert.throws(()=>queryOrders(S,{from:'2026-11-18',to:'2026-11-17'},now),/date_range/);assert.throws(()=>queryOrders(S,{pageSize:100000},now),/pagination/);assert.throws(()=>queryOrders(S,{status:'injected'},now),/filter/);
 assert.equal(orderSummary(S,now).overdue,1);assert.equal(orderSummary(S,now).emailFailed,0);
 db.prepare('INSERT INTO arena_coupon_dispatch VALUES(?,?)').run('a','uncertain');db.prepare('INSERT INTO arena_coupon_dispatch VALUES(?,?)').run('b','precheck_paused');
 const result=monitoring(S,{total:2,worker:{},anomalies:[]},{configured:false,jobs:[]},{enabled:true,intervalHours:24,lastSuccess:new Date(now-26*3600000).toISOString()},now);assert.equal(result.backup.stale,true);assert.equal(result.automation.reviewCount,1);assert.equal(result.alertCount,5);assert.equal(db.prepare('SELECT count(*) n FROM arena_orders').get().n,510,'read-only monitor never mutates orders');
 assert.equal(result.queue[0].orderId,'OLD');assert.equal(result.queue[1].orderId,'NEW');assert.equal(result.queue[2].orderId,'PERCENT');
 db.exec('CREATE TABLE admin_audit(id INTEGER PRIMARY KEY,action TEXT,detail TEXT,at TEXT)');
 const audit=(action,detail)=>db.prepare('INSERT INTO admin_audit(action,detail,at) VALUES(?,?,?)').run(action,JSON.stringify(detail),'2026-11-17T12:00:00.000Z');
 audit('arena.order.completed',{orderId:'MC-123',__actor:{id:1,name:'Owner'}});audit('admin.change.rejected',{reason:'admin_target_changed',__actor:{id:1,name:'Owner'}});audit('config.save',{name:'literal%_'});
 assert.equal(queryAudit(S,{category:'orders',search:'MC-123',actor:'Owner',from:'2026-11-17',to:'2026-11-17'}).rows[0].outcome,'success');
 assert.equal(queryAudit(S,{category:'admins'}).rows[0].outcome,'failed');assert.equal(queryAudit(S,{search:'%_'}).total,1);assert.equal(queryAudit(S,{actor:"' OR 1=1 --"}).total,0);assert.equal(queryAudit(S,{search:'MC-123'}).rows[0].detail.__actor,undefined);assert.equal(queryAudit(S,{page:50}).page,1);assert.throws(()=>queryAudit(S,{category:'unknown'}),/filter/);assert.throws(()=>queryAudit(S,{from:'2026-11-18',to:'2026-11-17'}),/date_range/);
 console.log('PASS: order filters, actionable queue priority, audit actor/order/category/date filters, outcomes, literal wildcard handling, pagination and read-only monitoring.');
}finally{db.close();}
