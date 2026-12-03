'use strict';
const fs=require('node:fs'),path=require('node:path');
function config(){let c={};try{c=JSON.parse(fs.readFileSync(path.join(__dirname,'../backend/mail.json'),'utf8'));}catch{}return c;}
const explanations={mail_not_configured:'邮件服务未配置完整',mail_auth_failed:'邮件服务授权无效或已失效',mail_test_sender_restricted:'当前为 Resend 测试发件人，仅能发送到该服务账户自己的邮箱；客户邮件需验证发信域名',mail_domain_unverified:'发信域名未验证，请核对 Resend 域名及发件人',mail_rate_limited:'邮件服务限流，请稍后重试',mail_recipient_rejected:'收件地址被邮件服务拒绝',mail_payload_invalid:'邮件内容或参数无效',mail_delivery_failed:'邮件服务拒绝发送，请核对服务配置',mail_delivery_unknown:'邮件请求未获确认，可能已被服务商接收；请核对服务商记录',mail_reconciliation_required:'邮件结果需要人工核对，已停止自动重发'};
function failure(code,extra={}){return Object.assign(Error(code),{code,...extra});}
function describeError(e){return explanations[e?.code||e?.message]||explanations.mail_delivery_failed;}
function readiness(c=config(),env=process.env){const provider=env.MAIL_PROVIDER||c.provider||'resend';const testSender=provider==='resend'&&/@resend\.dev(?:>|$)/i.test(env.MAIL_FROM||c.from||'');return {provider,configured:provider==='gmail'?!!((env.GMAIL_USER||c.user)&&(env.GMAIL_APP_PASSWORD||c.appPassword)):provider==='resend'&&!!((env.RESEND_API_KEY||c.apiKey)&&(env.MAIL_FROM||c.from)),testSender,customerReady:provider==='gmail'?!!((env.GMAIL_USER||c.user)&&(env.GMAIL_APP_PASSWORD||c.appPassword)):provider==='resend'&&!testSender&&!!((env.RESEND_API_KEY||c.apiKey)&&(env.MAIL_FROM||c.from)),verification:'configuration_only'};}
function createMailer(options={}){const read=options.readConfig||config,env=options.env||process.env,request=options.request||fetch;
 return async function sendMessage(to,subject,text,html,meta={}){
 const c=read(),provider=env.MAIL_PROVIDER||c.provider||'resend';
 if(typeof to!=='string'||!/^\S+@\S+\.\S+$/.test(to)||/[\r\n]/.test(to)||typeof subject!=='string'||/[\r\n]/.test(subject))throw failure('mail_payload_invalid');
 if(provider==='gmail'){
  const user=env.GMAIL_USER||c.user,pass=String(env.GMAIL_APP_PASSWORD||c.appPassword||'').replace(/\s/g,'');if(!user||!pass)throw failure('mail_not_configured');
  const transport=(options.createTransport||require('nodemailer').createTransport)({host:'smtp.gmail.com',port:465,secure:true,auth:{user,pass},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,disableFileAccess:true,disableUrlAccess:true});
  try{const info=await transport.sendMail({from:{name:c.fromName||'MMOEXP Match Center',address:user},to,subject,text,html});if(info.rejected?.length||!info.accepted?.length||!info.messageId)throw failure('mail_recipient_rejected');return {id:info.messageId,provider:'gmail',status:'accepted'};}catch(e){if(e.code&&explanations[e.code])throw e;throw failure(e.code==='EAUTH'?'mail_auth_failed':e.code==='EENVELOPE'?'mail_recipient_rejected':'mail_delivery_unknown',{retrySafe:false});}finally{transport.close();}
 }
 if(provider!=='resend')throw failure('mail_not_configured');const key=env.RESEND_API_KEY||c.apiKey,from=env.MAIL_FROM||c.from;if(!key||!from)throw failure('mail_not_configured');
 const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'};if(meta.idempotencyKey){if(!/^[a-zA-Z0-9_./:-]{1,256}$/.test(meta.idempotencyKey))throw failure('mail_payload_invalid');headers['Idempotency-Key']=meta.idempotencyKey;}
 let r;try{r=await request('https://api.resend.com/emails',{method:'POST',headers,signal:AbortSignal.timeout(15000),body:JSON.stringify({from,to:[to],subject,text,html})});}catch{throw failure('mail_delivery_unknown',{retrySafe:!!meta.idempotencyKey});}
 let d;try{d=await r.json();}catch{throw failure('mail_delivery_unknown',{retrySafe:!!meta.idempotencyKey});}
 if(!r.ok){const message=String(d.message||'');let code=r.status===409?'mail_delivery_unknown':r.status===429?'mail_rate_limited':r.status===401?'mail_auth_failed':/only send testing emails/i.test(message)?'mail_test_sender_restricted':/domain.*not verified/i.test(message)?'mail_domain_unverified':r.status>=500?'mail_delivery_unknown':r.status===400||r.status===422?'mail_payload_invalid':'mail_delivery_failed';throw failure(code,{retrySafe:code==='mail_delivery_unknown'&&r.status!==409&&!!meta.idempotencyKey});}
 if(!d.id)throw failure('mail_delivery_unknown',{retrySafe:!!meta.idempotencyKey});return {id:String(d.id),provider:'resend',status:'accepted'};
 };}
module.exports={sendMessage:createMailer(),createMailer,readiness,describeError};
