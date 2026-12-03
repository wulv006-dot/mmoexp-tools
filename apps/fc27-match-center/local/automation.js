'use strict';
const {fail}=require('./http-security');
function createAutomation(S,wallet,{now=Date.now,issuer,uidLimit=Number(process.env.MC_UID_DAILY_LIMIT||3),templateLimit=Number(process.env.MC_TEMPLATE_DAILY_LIMIT||20)}={}){
 if(![uidLimit,templateLimit].every(n=>Number.isSafeInteger(n)&&n>0)) throw Error('invalid_coupon_limit');
 S.q.exec(`CREATE TABLE IF NOT EXISTS mc_coupon_control(id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL);
 INSERT OR IGNORE INTO mc_coupon_control VALUES(1,0);
 CREATE TABLE IF NOT EXISTS arena_coupon_dispatch(order_id TEXT PRIMARY KEY,batch TEXT UNIQUE,state TEXT NOT NULL,
  job_id TEXT,coupon_id TEXT,reason TEXT,next_at INTEGER NOT NULL DEFAULT 0,absence_at INTEGER);
 CREATE TABLE IF NOT EXISTS mc_coupon_limits(order_id TEXT PRIMARY KEY,uid TEXT NOT NULL,template_id TEXT NOT NULL,day TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS mc_coupon_uid_day ON mc_coupon_limits(uid,day);
 CREATE INDEX IF NOT EXISTS mc_coupon_template_day ON mc_coupon_limits(template_id,day);
 CREATE TABLE IF NOT EXISTS mc_coupon_submissions(order_id TEXT PRIMARY KEY,template_id TEXT NOT NULL,day TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS mc_coupon_submission_day ON mc_coupon_submissions(template_id,day);`);
 let running=false;
 const enabled=()=>Boolean(S.q.get('SELECT enabled FROM mc_coupon_control WHERE id=1').enabled);
 const get=id=>S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',id);
 const order=id=>{const row=S.q.get('SELECT data FROM arena_orders WHERE id=?',id);return row&&JSON.parse(row.data);};
 const businessDay=()=>new Date(now()+8*3600000).toISOString().slice(0,10);
 function reserve(o){
  if(!enabled()||!issuer||!o.recipientEmail||!o.recipient_uid||!/^[1-9]\d*$/.test(String(o.templateId||''))||o.couponAutoIssue!==true) throw fail('coupon_issuance_paused',409);
  const day=businessDay(), template=String(o.templateId);
  if(S.q.get('SELECT count(*) n FROM mc_coupon_limits WHERE uid=? AND day=?',o.recipient_uid,day).n>=uidLimit||
     S.q.get('SELECT count(*) n FROM mc_coupon_limits WHERE template_id=? AND day=?',template,day).n>=templateLimit) throw fail('coupon_daily_limit',409);
  S.q.run('INSERT INTO mc_coupon_limits VALUES(?,?,?,?)',o.orderId,o.recipient_uid,template,day);
 }
 function write(o,result,expected){
  const {state,id,job,reason}=result;
  return S.tx(()=>{
   if((get(o.orderId)?.state??null)!==expected)return false;
   S.q.run(`INSERT INTO arena_coupon_dispatch(order_id,batch,state,job_id,coupon_id,reason,next_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET state=excluded.state,
    job_id=COALESCE(excluded.job_id,job_id),coupon_id=excluded.coupon_id,reason=excluded.reason,next_at=excluded.next_at,absence_at=NULL`,
    o.orderId,'MC_'+o.orderId,state,job||null,id||null,reason||null,state==='pending'?now()+30000:state==='submitting'?now()+105000:0);
   wallet.syncCoupon(o.orderId,state,id);
   S.audit('coupon.'+state,{orderId:o.orderId,reason:reason||null});
   return true;
  });
 }
 async function process(o,row){
  const batch='MC_'+o.orderId;
  if(row?.state==='submitting'){write(o,{state:'uncertain',reason:'submission_interrupted'},'submitting');return;}
  if(row?.state==='pending'){
   try{write(o,await issuer.poll(o,batch,row.job_id),'pending');}
   catch{write(o,{state:'uncertain',reason:'job_read_unconfirmed'},'pending');}
   return;
  }
  if(!enabled()){write(o,{state:'precheck_paused',reason:'issuance_paused'},null);return;}
  let lookup;
  try{lookup=await issuer.lookup(o,batch);}
  catch{write(o,{state:'uncertain',reason:'batch_lookup_unconfirmed'},null);return;}
  if(lookup.state!=='absent'){write(o,lookup,null);return;}
  try{
   if(!await issuer.precheck(o)){write(o,{state:'precheck_paused',reason:'template_drift'},null);return;}
  }catch{write(o,{state:'precheck_paused',reason:'template_unavailable'},null);return;}
  if(!enabled()){write(o,{state:'precheck_paused',reason:'issuance_paused'},null);return;}
  const submitted=S.tx(()=>{
   const day=businessDay(),template=String(o.templateId);
   if(S.q.get('SELECT count(*) n FROM mc_coupon_submissions WHERE template_id=? AND day=?',template,day).n>=templateLimit){
    write(o,{state:'precheck_paused',reason:'template_daily_limit'},null);return false;
   }
   if(!write(o,{state:'submitting'},null))return false;
   S.q.run('INSERT INTO mc_coupon_submissions VALUES(?,?,?)',o.orderId,template,day);
   return true;
  });
  if(!submitted)return;
  try{write(o,await issuer.issue(o,batch),'submitting');}
  catch{write(o,{state:'uncertain',reason:'submission_unconfirmed'},'submitting');}
 }
 async function run(){
  if(running||!issuer) return;
  running=true;
  try{
   const list=S.q.all(`SELECT o.id FROM arena_orders o JOIN mc_coupon_limits l ON l.order_id=o.id
    LEFT JOIN arena_coupon_dispatch d ON d.order_id=o.id WHERE o.status='pending'
    AND (d.state IS NULL OR (d.state IN ('pending','submitting') AND d.next_at<=?)) ORDER BY o.created_at LIMIT 10`,now());
   for(const {id} of list) await process(order(id),get(id));
  }finally{running=false;}
 }
 async function reconcile(id,ensureOwner){
  const o=order(id), row=get(id);
  if(!issuer||!o||row?.state!=='uncertain') throw fail('reconciliation_unavailable',409);
  let result;
  try{result=await issuer.lookup(o,row.batch);}catch{throw fail('reconciliation_unavailable',503);}
  if(!ensureOwner){S.audit('coupon.reconciliation_requested',{orderId:id,result:result.state});return {state:result.state,refundEligible:false};}
  return S.tx(()=>{
   ensureOwner();
   if(get(id)?.state!=='uncertain'||order(id).status!=='pending') throw fail('order_changed',409);
   if(result.state==='issued') write(o,result,'uncertain');
   else S.q.run('UPDATE arena_coupon_dispatch SET absence_at=? WHERE order_id=?',result.state==='absent'&&!row.job_id?now():null,id);
   S.audit('coupon.reconciled',{orderId:id,result:result.state});
   return {state:result.state,refundEligible:result.state==='absent'&&!row.job_id};
  });
 }
 function refund(id,note){
  return S.tx(()=>{
   const row=get(id);
   const verified=row?.state==='uncertain'&&row.absence_at!==null&&!row.job_id&&now()-row.absence_at<=900000&&typeof note==='string'&&note.trim().length>=10;
   if(!row||!['precheck_paused','failed_refundable'].includes(row.state)&&!verified) throw fail('refund_not_permitted',409);
   wallet.refundCoupon(id);
   S.q.run("UPDATE arena_coupon_dispatch SET state='refunded' WHERE order_id=?",id);
   S.audit('coupon.refunded',{orderId:id,note:String(note||'').slice(0,500)});
   return {ok:true};
  });
 }
 function setEnabled(value){
  if(typeof value!=='boolean'||value&&!issuer) throw fail('invalid_coupon_control',409);
  S.q.run('UPDATE mc_coupon_control SET enabled=? WHERE id=1',+value);
  S.audit('coupon.control.changed',{enabled:value});
 }
 function status(){return {configured:!!issuer,enabled:enabled(),running,jobs:S.q.all('SELECT * FROM arena_coupon_dispatch ORDER BY rowid DESC LIMIT 100')};}
 return {run,reserve,reconcile,refund,setEnabled,status};
}
module.exports={createAutomation};
