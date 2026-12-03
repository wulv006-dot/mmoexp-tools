'use strict';
const H=require('./http-security');
const {gatewayRows}=require('./gateway-rows');
function email(value){
 const v=typeof value==='string'?value.trim().toLowerCase():'';
 return v.length<=254&&/^[^\s@,;，；<>*]+@[^\s@,;，；<>*]+\.[a-z]{2,}$/.test(v)?v:null;
}
function createProvider({fetcher=fetch,url='https://www.mmoexp.com/ajax/carnival/user',gateway,emailSource=process.env.MC_EMAIL_SOURCE||'account'}={}){
 if(!['account','member','paused'].includes(emailSource)) throw Error('invalid_email_source');
 async function verify(token){
  let result;
  try{
   const response=await fetcher(url,{headers:{Cookie:'ba-user-token='+token,'X-Requested-With':'XMLHttpRequest'},redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!response.ok) throw Error();
   result=await response.json();
   if(!result||typeof result!=='object'||Array.isArray(result)) throw Error('invalid_identity_response');
  }catch{throw H.fail('main_identity_unavailable',503);}
  const data=result.data;
  if(result.code!==1||data?.logged_in!==true||!Number.isSafeInteger(Number(data.uid))||Number(data.uid)<=0||!/^[1-9]\d*$/.test(String(data.uid))) return null;
  const uid=String(data.uid);
  let address=emailSource==='account'?email(data.account):null;
  if(emailSource==='member'&&gateway){
   try{
    const data=await gateway.member(uid);
    const list=gatewayRows(data,'id',uid,1);
    if(list.length===1&&(data.total===undefined||Number(data.total)===1)) address=email(list[0].email);
   }catch{/* identity remains usable while issuing is paused */}
  }
  return {uid,email:address};
 }
 return {verify};
}
module.exports={createProvider};
