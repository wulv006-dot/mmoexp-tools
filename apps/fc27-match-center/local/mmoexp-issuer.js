'use strict';
const {rowPolicy,stable,chinaDate}=require('./coupon-templates');
const {grantResult}=require('./targeted-receipt');
const {gatewayRows}=require('./gateway-rows');
function createMmoexpIssuer(gateway,now=Date.now){
 async function precheck(order){
  const {row}=await gateway.template(order.templateId);
  if(!row||Number(row.id)!==Number(order.templateId)||Number(row.status)!==1||
     !Number.isSafeInteger(Number(row.fetch_qty))||Number(row.fetch_qty)<0||!(Number(row.fetch_qty)<Number(row.limit_qty))) return false;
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
 async function lookup(order,batch){
  const data=await gateway.byBatch(batch), list=gatewayRows(data,'grant_batch_no',batch,20);
  if(list.length===0&&data.total!==undefined&&Number(data.total)===0) return {state:'absent'};
  if(list.length===1&&Number(data.total)===1&&match(list[0],order,batch)) return {state:'issued',id:String(list[0].id)};
  return {state:'uncertain'};
 }
 async function resolve(data,order,batch,job){
  const receipt=grantResult(data,order.recipientEmail,batch,job);
  if(receipt.state==='confirmed'){
   const list=gatewayRows(await gateway.byMember(order.recipient_uid),'member_id',order.recipient_uid,20);
   if(list.filter(row=>row.grant_batch_no===batch).length===1&&list.some(row=>match(row,order,batch,receipt.id))) return {state:'issued',id:receipt.id};
   return {state:'uncertain'};
  }
  if(receipt.state==='pending') return receipt;
  if(['pending_register','limit','rejected'].includes(receipt.state)) {
   return {state:'failed_refundable',reason:receipt.state};
  }
  return {state:'uncertain'};
 }
 async function issue(order,batch){
  const {submission,data}=await gateway.grant({templateId:Number(order.templateId),batch,email:order.recipientEmail});
  if(submission==='not_submitted') return {state:'precheck_paused',reason:'gateway_not_submitted'};
  if(submission!=='submitted') return {state:'uncertain',reason:'submission_unconfirmed'};
  return resolve(data,order,batch);
 }
 return {precheck,lookup,issue,
  poll:async(order,batch,job)=>resolve(await gateway.job(job),order,batch,job),catalog:gateway.catalog,autoCreateTemplates:false};
}
module.exports={createMmoexpIssuer};
