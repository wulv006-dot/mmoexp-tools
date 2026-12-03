'use strict';
const {fail}=require('./http-security');
const hour=3600000;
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
 S.tx(()=>{
  const columns=new Set(S.q.all('PRAGMA table_info(arena_coupon_dispatch)').map(column=>column.name));
  for(const name of ['submitted_at','uncertain_at','first_empty_at','last_empty_at','refunded_at','late_coupon_id']){
   if(!columns.has(name)) S.q.exec('ALTER TABLE arena_coupon_dispatch ADD COLUMN '+name+(name==='late_coupon_id'?' TEXT':' INTEGER'));
  }
  // Legacy submission reservations have no exact time or qualifying empty reads.
  const migratedAt=now();
  S.q.run(`UPDATE arena_coupon_dispatch SET submitted_at=? WHERE submitted_at IS NULL
   AND state IN ('submitting','pending','uncertain')
   AND order_id IN (SELECT order_id FROM mc_coupon_submissions)`,migratedAt);
  S.q.run("UPDATE arena_coupon_dispatch SET uncertain_at=? WHERE state='uncertain' AND uncertain_at IS NULL",migratedAt);
  const priorRefunds=S.q.all(`SELECT d.order_id,o.data FROM arena_coupon_dispatch d JOIN arena_orders o ON o.id=d.order_id
   WHERE d.state='refunded' AND d.absence_at IS NOT NULL AND d.refunded_at IS NULL`);
  for(const row of priorRefunds){
   const refundedAt=Date.parse(JSON.parse(row.data).cancelledAt);
   if(Number.isFinite(refundedAt)&&migratedAt-refundedAt<=7*24*hour){
    S.q.run('UPDATE arena_coupon_dispatch SET refunded_at=?,next_at=? WHERE order_id=?',refundedAt,refundedAt+6*hour,row.order_id);
   }
  }
 });
 let running=false;
 const enabled=()=>Boolean(S.q.get('SELECT enabled FROM mc_coupon_control WHERE id=1').enabled);
 const get=id=>S.q.get('SELECT * FROM arena_coupon_dispatch WHERE order_id=?',id);
 const order=id=>{const row=S.q.get('SELECT data FROM arena_orders WHERE id=?',id);return row&&JSON.parse(row.data);};
 const businessDay=()=>new Date(now()+8*3600000).toISOString().slice(0,10);
 function reserve(o){
  if(!enabled()||!issuer||!o.recipientEmail||!o.recipient_uid||!/^[1-9]\d*$/.test(String(o.templateId||''))||
     o.couponAutoIssue!==true||o.couponScene!=='targeted') throw fail('coupon_issuance_paused',409);
  const day=businessDay(), template=String(o.templateId);
  if(S.q.get('SELECT count(*) n FROM mc_coupon_limits WHERE uid=? AND day=?',o.recipient_uid,day).n>=uidLimit||
     S.q.get('SELECT count(*) n FROM mc_coupon_limits WHERE template_id=? AND day=?',template,day).n>=templateLimit) throw fail('coupon_daily_limit',409);
  S.q.run('INSERT INTO mc_coupon_limits VALUES(?,?,?,?)',o.orderId,o.recipient_uid,template,day);
 }
 function write(o,result,expected){
  const {state,id,job,reason}=result;
  return S.tx(()=>{
   if((get(o.orderId)?.state??null)!==expected)return false;
   const next=state==='pending'?now()+30000:state==='submitting'?now()+105000:0;
   S.q.run(`INSERT INTO arena_coupon_dispatch(order_id,batch,state,job_id,coupon_id,reason,next_at,uncertain_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET state=excluded.state,
    job_id=COALESCE(job_id,excluded.job_id),coupon_id=excluded.coupon_id,reason=excluded.reason,next_at=excluded.next_at,
    uncertain_at=COALESCE(uncertain_at,excluded.uncertain_at)`,
    o.orderId,'MC_'+o.orderId,state,job||null,id||null,reason||null,next,state==='uncertain'?now():null);
   wallet.syncCoupon(o.orderId,state,id);
   S.audit('coupon.'+state,{orderId:o.orderId,reason:reason||null});
   return true;
  });
 }
 async function process(o,row){
  if(row&&(!['submitting','pending'].includes(row.state)||row.next_at>now())) return;
  const batch=row?.batch||'MC_'+o.orderId;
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
   S.q.run('UPDATE arena_coupon_dispatch SET submitted_at=? WHERE order_id=?',now(),o.orderId);
   S.q.run('INSERT INTO mc_coupon_submissions VALUES(?,?,?)',o.orderId,template,day);
   return true;
  });
  if(!submitted)return;
  try{
   const result=await issuer.issue(o,batch);
   S.tx(()=>{
    if(!write(o,result,'submitting')||result.reason!=='gateway_not_submitted') return;
    S.q.run('DELETE FROM mc_coupon_submissions WHERE order_id=?',o.orderId);
    S.q.run('UPDATE arena_coupon_dispatch SET submitted_at=NULL WHERE order_id=?',o.orderId);
   });
  }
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
   const watches=S.q.all(`SELECT * FROM arena_coupon_dispatch WHERE state='refunded'
    AND refunded_at IS NOT NULL AND late_coupon_id IS NULL AND next_at>0 AND next_at<=?
    ORDER BY next_at LIMIT 10`,now());
   for(const row of watches) await monitorRefund(row);
  }finally{running=false;}
 }
 function refundEligible(row,t=now()){
  return row?.state==='uncertain'&&!row.job_id&&row.submitted_at!=null&&t-row.submitted_at>=24*hour&&
   row.first_empty_at!=null&&row.last_empty_at-row.first_empty_at>=hour;
 }
 async function monitorRefund(row){
  let result;
  try{result=await issuer.lookup(order(row.order_id),row.batch);}
  catch{result={state:'unconfirmed'};}
  S.tx(()=>{
   const current=get(row.order_id);
   if(current?.state!=='refunded'||current.next_at!==row.next_at||current.late_coupon_id) return;
   const end=row.refunded_at+7*24*hour;
   const next=now()<end?Math.min(now()+6*hour,end):0;
   S.q.run('UPDATE arena_coupon_dispatch SET next_at=?,late_coupon_id=? WHERE order_id=?',
    result.state==='issued'?0:next,result.state==='issued'?result.id:null,row.order_id);
   if(result.state==='issued') S.audit('coupon.issued_after_refund',{orderId:row.order_id,memberCouponId:result.id});
   if(result.state==='unconfirmed') S.audit('coupon.refund_watch_unconfirmed',{orderId:row.order_id});
  });
 }
 async function reconcile(id,ensureOwner){
  const o=order(id), row=get(id);
  if(!issuer||!o||row?.state!=='uncertain') throw fail('reconciliation_unavailable',409);
  let result;
  const checkedAt=now();
  try{result=await (row.job_id?issuer.poll(o,row.batch,row.job_id):issuer.lookup(o,row.batch));}
  catch{throw fail('reconciliation_unavailable',503);}
  if(!ensureOwner){S.audit('coupon.reconciliation_requested',{orderId:id,result:result.state});return {state:result.state,refundEligible:false};}
  return S.tx(()=>{
   ensureOwner();
   if(get(id)?.state!=='uncertain'||order(id).status!=='pending') throw fail('order_changed',409);
   if(['issued','failed_refundable'].includes(result.state)) write(o,result,'uncertain');
   else if(!row.job_id){
    if(result.state==='absent'){
     S.q.run(`UPDATE arena_coupon_dispatch SET first_empty_at=COALESCE(first_empty_at,?),last_empty_at=?
      WHERE order_id=? AND (last_empty_at IS NULL OR last_empty_at<=?)`,now(),checkedAt,id,checkedAt);
    }else S.q.run('UPDATE arena_coupon_dispatch SET first_empty_at=NULL,last_empty_at=NULL WHERE order_id=?',id);
   }
   S.audit('coupon.reconciled',{orderId:id,result:result.state});
   return {state:result.state,refundEligible:refundEligible(get(id))};
  });
 }
 async function refund(id,note,ensureOwner){
  ensureOwner();
  const before=get(id);
  const verified=before?.state==='uncertain';
  if(verified){
   if(!issuer||!refundEligible(before)||typeof note!=='string'||!note.trim()) throw fail('refund_not_permitted',409);
   let result;
   try{result=await issuer.lookup(order(id),before.batch);}catch{throw fail('reconciliation_unavailable',503);}
   if(result.state!=='absent'){
    S.tx(()=>{
     ensureOwner();
     if(result.state==='issued') write(order(id),result,'uncertain');
     else S.q.run("UPDATE arena_coupon_dispatch SET first_empty_at=NULL,last_empty_at=NULL WHERE order_id=? AND state='uncertain'",id);
    });
    throw fail('refund_not_permitted',409);
   }
  }
  return S.tx(()=>{
   ensureOwner();
   const row=get(id);
   if(!row||row.state!==before.state||(!verified&&!['precheck_paused','failed_refundable'].includes(row.state))||
    (verified&&(!refundEligible(row)||row.first_empty_at!==before.first_empty_at||row.last_empty_at!==before.last_empty_at))) {
    throw fail('refund_not_permitted',409);
   }
   wallet.refundCoupon(id);
   const watch=row.uncertain_at!==null;
   S.q.run("UPDATE arena_coupon_dispatch SET state='refunded',refunded_at=?,next_at=? WHERE order_id=?",
    watch?now():null,watch?now()+6*hour:0,id);
   S.audit('coupon.refunded',{orderId:id,note:String(note||'').slice(0,500)});
   return {ok:true};
  });
 }
 function setEnabled(value){
  if(typeof value!=='boolean'||value&&!issuer) throw fail('invalid_coupon_control',409);
  S.q.run('UPDATE mc_coupon_control SET enabled=? WHERE id=1',+value);
  S.audit('coupon.control.changed',{enabled:value});
 }
 function status(){
  const jobs=S.q.all('SELECT * FROM arena_coupon_dispatch ORDER BY late_coupon_id IS NOT NULL DESC,rowid DESC LIMIT 100')
   .map(row=>({...row,refundEligible:refundEligible(row)}));
  return {configured:!!issuer,enabled:enabled(),running,jobs};
 }
 return {run,reserve,reconcile,refund,setEnabled,status};
}
module.exports={createAutomation};
