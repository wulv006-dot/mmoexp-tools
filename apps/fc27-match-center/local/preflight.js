'use strict';
const H=require('./http-security');
function check(){
 const problems=[];
 if(!process.env.P2_DATA_DIR)problems.push('P2_DATA_DIR must point to persistent storage');
 for(const [name,value] of [['APP_ORIGIN',process.env.APP_ORIGIN],['MC_ADMIN_ORIGIN',H.adminOrigin]]){
  try{const url=new URL(value);if(url.origin!==value||url.protocol!=='https:')throw Error();}catch{problems.push(name+' must be an HTTPS origin');}
 }
 if(H.adminOrigin===H.appOrigin)problems.push('MC_ADMIN_ORIGIN requires a separate origin');
 if((process.env.MC_SESSION_PEPPER||'').length<32)problems.push('MC_SESSION_PEPPER must contain at least 32 characters');
 if((process.env.P2_LOGIN_MODE||'mmoexp')!=='mmoexp'){
  const provider=process.env.MAIL_PROVIDER;
  if(provider==='gmail'){if(!process.env.GMAIL_USER||!process.env.GMAIL_APP_PASSWORD)problems.push('Gmail user and app password are required');}
  else if(provider==='resend'){if(!process.env.RESEND_API_KEY||!process.env.MAIL_FROM||/onboarding@resend\.dev/.test(process.env.MAIL_FROM))problems.push('Resend requires a verified production sender');}
  else problems.push('MAIL_PROVIDER must be gmail or resend');
 }
 if(problems.length)throw Error('Production configuration incomplete:\n- '+problems.join('\n- '));
}
module.exports={check};
