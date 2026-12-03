'use strict';
const OVERDUE_HOURS=24;
function queryOrders(S,body={},now=Date.now()){
 const status=String(body.status||''),kind=String(body.kind||''),attention=String(body.attention||'');
 if(status&&!['pending','approved','completed','cancelled'].includes(status))throw Error('invalid_order_filter');
 if(kind&&!['coupon','product','physical'].includes(kind))throw Error('invalid_order_filter');
 if(attention&&!['overdue','email_failed'].includes(attention))throw Error('invalid_order_filter');
 const page=Number(body.page??1),pageSize=Number(body.pageSize??20);
 if(!Number.isSafeInteger(page)||page<1||page>1000000||![20,50,100].includes(pageSize))throw Error('invalid_pagination');
 const where=[],params=[],cutoff=now-OVERDUE_HOURS*3600000;
 if(status){where.push('status=?');params.push(status);}
 if(kind){where.push("COALESCE(json_extract(data,'$.kind'),'product')=?");params.push(kind);}
 const search=String(body.search||'').trim().slice(0,200);
 if(search){where.push("(id||' '||COALESCE(json_extract(data,'$.name'),'')||' '||COALESCE(json_extract(data,'$.recipientEmail'),'')||' '||COALESCE(json_extract(data,'$.tracking'),'')) LIKE ? ESCAPE '\\'");params.push('%'+search.replace(/[\\%_]/g,'\\$&')+'%');}
 if(attention==='overdue'){where.push("status IN ('pending','approved') AND created_at<=?");params.push(cutoff);}
 if(attention==='email_failed')where.push('0');
 for(const [field,operator,delta] of [['from','>=',0],['to','<',86400000]])if(body[field]){const value=String(body[field]);if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw Error('invalid_date');where.push('created_at'+operator+'?');params.push(Date.parse(value+'T00:00:00Z')+delta);}
 if(body.from&&body.to&&body.from>body.to)throw Error('invalid_date_range');
 const clause=where.length?' WHERE '+where.join(' AND '):'',total=S.q.get('SELECT count(*) n FROM arena_orders'+clause,...params).n;
 const actualPage=Math.min(page,Math.max(1,Math.ceil(total/pageSize)));
 const rows=S.q.all('SELECT * FROM arena_orders'+clause+' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',...params,pageSize,(actualPage-1)*pageSize);
 return {orders:rows.map(r=>({...JSON.parse(r.data),createdAt:r.created_at,overdue:['pending','approved'].includes(r.status)&&r.created_at<=cutoff})),total,page:actualPage,pageSize,overdueHours:OVERDUE_HOURS};
}
function orderSummary(S,now=Date.now()){
 const n=(where,...p)=>S.q.get('SELECT count(*) n FROM arena_orders WHERE '+where,...p).n;
 return {pending:n("status='pending'"),approved:n("status='approved'"),overdue:n("status IN ('pending','approved') AND created_at<=?",now-OVERDUE_HOURS*3600000),emailFailed:0,overdueHours:OVERDUE_HOURS};
}
function monitoring(S,settlement,automation,backup,now=Date.now()){
 const orders=orderSummary(S,now),jobs=automation.jobs||[];
 const backupInfo=backup||{enabled:false};
 const backupStale=!!backupInfo.enabled&&!backupInfo.running&&(!backupInfo.lastSuccess||now-Date.parse(backupInfo.lastSuccess)>(backupInfo.intervalHours||24)*3600000+3600000);
 const jobsCount=state=>S.q.get('SELECT count(*) n FROM arena_coupon_dispatch WHERE state=?',state).n;
 const queue=S.q.all("SELECT id,status,created_at,data FROM arena_orders WHERE status IN ('pending','approved') ORDER BY CASE WHEN status IN ('pending','approved') AND created_at<=? THEN 0 WHEN status='completed' THEN 1 WHEN status='approved' THEN 2 ELSE 3 END,created_at ASC LIMIT 8",now-OVERDUE_HOURS*3600000).map(r=>{const o=JSON.parse(r.data);return {orderId:r.id,name:o.name,email:o.recipientEmail,status:r.status,createdAt:r.created_at,overdue:['pending','approved'].includes(r.status)&&r.created_at<=now-OVERDUE_HOURS*3600000,reason:r.status==='approved'?'delivery':'review'};});
 return {checkedAt:new Date(now).toISOString(),queue,orders,settlement,automation:{...automation,jobs,reviewCount:jobsCount('uncertain'),retryCount:jobsCount('pending'),blockedCount:jobsCount('precheck_paused')},backup:{...backupInfo,stale:backupStale},alertCount:orders.overdue+orders.emailFailed+settlement.total+jobsCount('uncertain')+(backupInfo.lastError||backupStale?1:0)};
}
function queryAudit(S,body={}){
 const page=Number(body.page||1),size=Number(body.pageSize||20);if(!Number.isSafeInteger(page)||page<1||page>1000000||![20,50,100].includes(size))throw Error('invalid_pagination');
 const groups={orders:["arena.order.%","arena.browser_delivery.%","arena.automation.%"],admins:['admin.%'],settlement:['settle%','unsettle%','arena.result.%','arena.score.%','arena.settlement.%'],inventory:['inventory.%','arena.rules.%'],settings:['config.%','ads.%','leagues.%']},category=String(body.category||''),where=[],params=[];
 if(category){if(!groups[category])throw Error('invalid_audit_filter');where.push('('+groups[category].map(()=> 'action LIKE ?').join(' OR ')+')');params.push(...groups[category]);}
 const literal=v=>'%'+String(v).trim().slice(0,200).replace(/[\\%_]/g,'\\$&')+'%';
 if(body.search){where.push("(action||' '||COALESCE(detail,'')) LIKE ? ESCAPE '\\'");params.push(literal(body.search));}
 if(body.actor){where.push("(CASE WHEN json_valid(detail) THEN COALESCE(json_extract(detail,'$.__actor.name'),'')||' '||COALESCE(json_extract(detail,'$.__actor.id'),'') ELSE '' END) LIKE ? ESCAPE '\\'");params.push(literal(body.actor));}
 for(const [key,op,delta]of [['from','>=',0],['to','<',86400000]])if(body[key]){const date=String(body[key]);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)throw Error('invalid_date');where.push('at'+op+'?');params.push(new Date(Date.parse(date+'T00:00:00Z')+delta).toISOString());}
 if(body.from&&body.to&&body.from>body.to)throw Error('invalid_date_range');
 const clause=where.length?' WHERE '+where.join(' AND '):'',total=S.q.get('SELECT count(*) n FROM admin_audit'+clause,...params).n,current=Math.min(page,Math.max(1,Math.ceil(total/size)));
 const rows=S.q.all('SELECT * FROM admin_audit'+clause+' ORDER BY id DESC LIMIT ? OFFSET ?',...params,size,(current-1)*size).map(r=>{let detail={};try{detail=JSON.parse(r.detail)||{};}catch{}const actor=detail.__actor||null;delete detail.__actor;const outcome=/rejected|failed|\.fail$/.test(r.action)||['failed','error'].includes(detail.status)?'failed':/reserved|retry/.test(r.action)?'pending':/review/.test(r.action)?'review':/^admin\.|arena.order.(completed|cancelled|approved|auto_completed)|settle|config.save|inventory.adjust/.test(r.action)||detail.status==='sent'?'success':'recorded';return {...r,detail,actor,outcome};});
 return {rows,total,page:current,pageSize:size};
}
module.exports={queryOrders,orderSummary,monitoring,queryAudit,OVERDUE_HOURS};
