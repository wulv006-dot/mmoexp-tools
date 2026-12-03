'use strict';
// Matches the single-recipient Lucky Loot grant receipt contract.
function grantResult(data,email,batch,job){
 const unknown={state:'unknown'};
 if(!data||typeof data!=='object'||(data.batch_no&&data.batch_no!==batch)) return unknown;
 if(job&&String(data.job_id||job)!==job) return unknown;
 if(!job&&data.mode==='async'&&/^[a-zA-Z0-9_-]{1,100}$/.test(String(data.job_id||''))) return {state:'pending',job:String(data.job_id)};
 if(job&&['running','pending'].includes(data.status)) return {state:'pending',job};
 const row=Array.isArray(data.rows)&&data.rows.length===1?data.rows[0]:null;
 if(!row||String(row.email||'').toLowerCase()!==email) return unknown;
 const keys=['success','not_found','pending_register','skipped_limit','failed'];
 if(keys.some(k=>data[k]!==undefined&&![0,1].includes(data[k]))||keys.filter(k=>data[k]===1).length!==1) return unknown;
 if((data.total!==undefined&&data.total!==1)||(data.processed!==undefined&&data.processed!==1)) return unknown;
 const id=String(row.member_coupon_id||'');
 if(data.success===1&&/^[1-9]\d*$/.test(id)&&data.status!=='failed') return {state:'confirmed',id};
 if(data.success!==0||id&&id!=='0') return unknown;
 if(data.pending_register===1) return {state:'pending_register'};
 if(data.skipped_limit===1) return {state:'limit'};
 return {state:'rejected'};
}
module.exports={grantResult};
