'use strict';
const {validJobId}=require('./gateway-policy');
const terminalJobStates=new Set(['completed','finished','done','success','failed']);
function identifier(value){
 return typeof value==='string'||Number.isSafeInteger(value)?String(value):'';
}
// Matches the single-recipient Lucky Loot grant receipt contract.
function grantResult(data,email,batch,job){
 const unknown={state:'unknown'};
 if(!data||typeof data!=='object'||(data.batch_no!==undefined&&data.batch_no!==batch)) return unknown;
 if(job&&data.job_id!==undefined&&identifier(data.job_id)!==job) return unknown;
 const keys=['success','not_found','pending_register','skipped_limit','failed'];
 const hasOutcome=keys.some(k=>data[k]!==undefined&&data[k]!==0)||data.rows?.length;
 if(!job&&data.mode==='async'){
  const acceptedJob=identifier(data.job_id);
  if(!hasOutcome&&(data.status===undefined||['running','pending'].includes(data.status))&&
     validJobId(acceptedJob)) return {state:'pending',job:acceptedJob};
  return unknown;
 }
 if(['running','pending'].includes(data.status)) return job&&!hasOutcome?{state:'pending',job}:unknown;
 if(data.status!==undefined&&!terminalJobStates.has(data.status)) return unknown;
 if(!job&&data.job_id!==undefined) return unknown;
 const row=Array.isArray(data.rows)&&data.rows.length===1?data.rows[0]:null;
 if(!row||typeof row.email!=='string'||row.email.toLowerCase()!==email) return unknown;
 if(keys.some(k=>data[k]!==undefined&&![0,1].includes(data[k]))||keys.filter(k=>data[k]===1).length!==1) return unknown;
 if((data.total!==undefined&&data.total!==1)||(data.processed!==undefined&&data.processed!==1)) return unknown;
 const rawId=row.member_coupon_id;
 const id=identifier(rawId);
 if(data.success===1&&/^[1-9]\d*$/.test(id)&&data.status!=='failed') return {state:'confirmed',id};
 if(data.success!==0||![undefined,null,'',0,'0'].includes(rawId)||job&&!terminalJobStates.has(data.status)) return unknown;
 if(data.pending_register===1) return {state:'pending_register'};
 if(data.skipped_limit===1) return {state:'limit'};
 return {state:'rejected'};
}
// Keep evidence even when a contradictory receipt cannot be used as an outcome.
function receiptJob(data){
 if(!data||!Object.hasOwn(data,'job_id')) return undefined;
 const id=identifier(data.job_id);
 return validJobId(id)?id:'!unqueryable';
}
module.exports={grantResult,receiptJob};
