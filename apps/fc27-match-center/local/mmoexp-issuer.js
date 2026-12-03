'use strict';
const {createHash}=require('node:crypto');
const {rowPolicy,stable,chinaDate}=require('./coupon-templates');
const {grantResult,receiptJob}=require('./targeted-receipt');
const {gatewayRows}=require('./gateway-rows');
const {validJobId}=require('./gateway-policy');
const {validPercentageCoupon}=require('../web/assets/arena-store');
function createMmoexpIssuer(gateway,now=Date.now){
 async function precheck(order){
  if(!validPercentageCoupon(order)) return false;
  const {row}=await gateway.template(order.templateId);
  if(!row||Number(row.id)!==Number(order.templateId)||Number(row.status)!==1||
     !Number.isSafeInteger(Number(row.fetch_qty))||Number(row.fetch_qty)<0||
     !Number.isSafeInteger(Number(row.limit_qty))||Number(row.limit_qty)<0||
     // limit_qty 0 means unlimited on the main site; only a positive limit can be exhausted.
     Number(row.limit_qty)>0&&Number(row.fetch_qty)>=Number(row.limit_qty)) return false;
  const p=rowPolicy(row), ratio=order.discountRatio??100-Number(order.percentOff);
  const mode={fixed:1,percent:2,percent_fixed:3}[order.couponType||'fixed'];
  const scopes=(order.couponScopes||[]).map(s=>({
   game_id:Number(s.gameId),category_ids:[...(s.productTypes||[s.productType])].filter(Boolean).map(Number).sort((a,b)=>a-b),
   subcategory_ids:(s.categoryIds||[]).map(Number).sort((a,b)=>a-b),area_ids:(s.serverIds||[]).map(Number).sort((a,b)=>a-b)
  })).sort((a,b)=>a.game_id-b.game_id);
  if(!scopes.length&&order.gameId) scopes.push({game_id:Number(order.gameId),category_ids:[],subcategory_ids:[],area_ids:[]});
  const relative=order.validityMode!=='absolute';
  const end=chinaDate(row.end_time);
  if(end&&Date.parse(end.replace(' ','T')+'+08:00')<=now()) return false;
  return p.type===1&&p.fetch_scene===4&&p.site_id===(order.couponSite==='all'?0:266)&&p.mode_type===mode&&
   p.reduce===Number(mode===2?ratio:order.couponValue)&&p.attain===Number(order.minOrder)&&
   p.max_reduce===Number(mode===2?order.maxDiscount||0:0)&&p.repeat_qty===Number(order.userClaimLimit)&&
   p.limit_qty===Number(order.claimLimit)&&p.time_effect===(relative?2:1)&&
   (relative?p.days===Number(order.validDays):p.start_time===chinaDate(order.validFrom)&&p.end_time===chinaDate(order.validUntil))&&
   p.goods_id===Number(order.couponGoodsId||0)&&p.is_open===Number(!!order.stackable)&&stable(p.scopes)===stable(scopes);
 }
 function match(row,order,batch,id){
  return /^[1-9]\d*$/.test(String(row.id))&&(!id||String(row.id)===id)&&String(row.member_id)===order.recipient_uid&&
    String(row.coupon_id)===String(order.templateId)&&row.grant_batch_no===batch;
 }
 async function lookup(order,batch,{watch=false}={}){
  const data=await gateway.byBatch(batch);
  if(watch){
   const lists=[data?.rows,data?.list].filter(Array.isArray);
   const exact=lists.flat().find(row=>row&&match(row,order,batch));
   const duplicate=lists.some(rows=>rows.filter(row=>row?.grant_batch_no===batch).length>1);
   if(exact) return {state:'issued',id:String(exact.id),duplicate};
   if(duplicate) return {state:'duplicate_batch'};
  }
  const list=gatewayRows(data,'grant_batch_no',batch,20);
  if(list.length===0&&data.total===0) return {state:'absent'};
  if(list.length===1&&data.total===1&&match(list[0],order,batch)) return {state:'issued',id:String(list[0].id)};
  return {state:'uncertain'};
 }
 async function resolve(data,order,batch,job){
  const reported=receiptJob(data);
  const evidence=reported??job;
  if((evidence&&!validJobId(evidence))||(job&&reported&&reported!==job)) {
   return {state:'uncertain',job:evidence,reason:'job_unqueryable'};
  }
  const receipt=grantResult(data,order.recipientEmail,batch,job);
  if(receipt.state==='confirmed'){
   try{
    const list=gatewayRows(await gateway.byMember(order.recipient_uid),'member_id',order.recipient_uid,20);
    if(list.filter(row=>row.grant_batch_no===batch).length===1&&list.some(row=>match(row,order,batch,receipt.id))) {
     return {state:'issued',id:receipt.id,job:evidence};
    }
   }catch{}
   return {state:'uncertain',job:evidence,reason:'possible_grant'};
  }
  if(receipt.state==='pending') return receipt;
  if(receipt.state==='pending_register') return {state:'hold_pending_register',job:evidence,reason:receipt.state};
  if(['limit','rejected'].includes(receipt.state)) {
   return {state:'failed_refundable',job:evidence,reason:receipt.state};
  }
  return {state:'uncertain',job:evidence,reason:possibleGrant(data)?'possible_grant':undefined};
 }
 function possibleGrant(data){
  return Boolean(data?.mode==='async'||data?.success||data?.pending_register||Array.isArray(data?.rows)&&
   data.rows.some(row=>row?.member_coupon_id&&!['0',0].includes(row.member_coupon_id)));
 }
 async function issue(order,batch){
  if(!validPercentageCoupon(order)) return {state:'precheck_paused',reason:'gateway_not_submitted'};
  const {submission,data,job=receiptJob(data),envelope}=await gateway.grant({templateId:Number(order.templateId),batch,email:order.recipientEmail});
  if(job&&!validJobId(job)) return {state:'uncertain',job,reason:'job_unqueryable'};
  const {conflict,evidence}=receiptBinding(envelope,data,batch,job);
  if(conflict) return {state:'uncertain',reason:'grant_receipt_unbound',jobReceiptIssue:{binding:'conflict',fields:evidence}};
  if(submission==='not_submitted') return {state:'precheck_paused',reason:'gateway_not_submitted'};
  if(submission!=='submitted'||job&&job!==receiptJob(data)) {
   return {state:'uncertain',job,reason:possibleGrant(data)?'possible_grant':'submission_unconfirmed'};
  }
  return resolve(data,order,batch);
 }
 function receiptBinding(envelope,data,batch,job){
  const evidence={};
  let jobMatches=false,conflict=false;
  for(const [layer,payload] of [['outer',envelope],['inner',data]]){
   for(const [field,expected] of [['job_id',job],['batch_no',batch]]){
    if(!payload||!Object.hasOwn(payload,field)) continue;
    const value=payload[field];
    const comparable=typeof value==='string'||field==='job_id'&&Number.isSafeInteger(value);
    const matches=comparable&&String(value)===expected;
    if(matches&&field==='job_id') jobMatches=true;
    if(!matches) conflict=true;
    evidence[layer+'.'+field]=matches?'match':comparable?
     {mismatchSha256:createHash('sha256').update(String(value)).digest('hex')}:{invalid:true};
   }
  }
  return {conflict,jobMatches,evidence};
 }
 async function poll(order,batch,job){
  const {envelope,httpOk}=await gateway.job(job);
  const {conflict,jobMatches,evidence}=receiptBinding(envelope,envelope?.data,batch,job);
  if(conflict||!jobMatches) return {state:'uncertain',job,reason:'job_receipt_unbound',
   jobReceiptIssue:{binding:conflict?'conflict':'job_id_missing',fields:evidence}};
  if(!httpOk||envelope?.code!==1||!envelope.data||typeof envelope.data!=='object') {
   return {state:'uncertain',job,reason:'job_read_unconfirmed'};
  }
  return resolve(envelope.data,order,batch,job);
 }
 return {precheck,lookup,issue,poll,catalog:gateway.catalog,autoCreateTemplates:false};
}
module.exports={createMmoexpIssuer};
