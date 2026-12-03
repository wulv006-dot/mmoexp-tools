'use strict';
const {isDeepStrictEqual}=require('node:util');

function gatewayRows(data,field,value,limit){
 const {list,rows,total}=data??{};
 const records=list??rows;
 if(!Array.isArray(records)||records.length>limit||
    (list!==undefined&&rows!==undefined&&!isDeepStrictEqual(list,rows))||
    records.some(row=>!row||typeof row!=='object'||String(row[field])!==String(value))) {
  throw Error('gateway_lookup_unconfirmed');
 }
 if(total!==undefined&&(!/^\d+$/.test(String(total))||!Number.isSafeInteger(Number(total))||Number(total)<records.length)) {
  throw Error('gateway_lookup_count_unconfirmed');
 }
 return records;
}
module.exports={gatewayRows};
