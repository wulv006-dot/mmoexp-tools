'use strict';
const {isIP,BlockList}=require('node:net');
const base=process.env.APP_BASE_PATH ?? '/tools/fc27/match-center';
if (!/^(?:\/[a-zA-Z0-9_-]+)*$/.test(base)) throw Error('invalid_app_base_path');
const appOrigin=process.env.APP_ORIGIN || 'https://www.mmoexp.com';
const adminOrigin=process.env.MC_ADMIN_ORIGIN || '';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
function cookie(req,name){
 const values=String(req.headers.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));
 if(values.length>1) throw fail('ambiguous_cookie',400);
 if(values.length&&values[0]===name+'=') throw fail('empty_cookie',400);
 return values[0]?.slice(name.length+1)||'';
}
const trustedProxies=new BlockList();
for(const entry of (process.env.P2_TRUSTED_PROXIES||'').split(/[ ,]+/).filter(Boolean)){
 const [address,prefix,...extra]=entry.split('/');
 const version=isIP(address), family=version===4?'ipv4':'ipv6';
 if(!version||extra.length||prefix!==undefined&&!/^\d+$/.test(prefix))throw Error('invalid_trusted_proxy');
 if(prefix===undefined)trustedProxies.addAddress(address,family);
 else trustedProxies.addSubnet(address,Number(prefix),family);
}
const clientHeader=(process.env.P2_CLIENT_IP_HEADER||'').toLowerCase();
if(clientHeader&&!/^[a-z0-9-]+$/.test(clientHeader))throw Error('invalid_client_ip_header');
function trustedProxy(req){
 const peer=req.socket.remoteAddress||'';
 const version=isIP(peer);
 return !!version&&trustedProxies.check(peer,version===4?'ipv4':'ipv6');
}
function ip(req){
 const address=req.headers[clientHeader];
 if(clientHeader&&trustedProxy(req)&&typeof address==='string'&&isIP(address))return address;
 return req.socket.remoteAddress||'unknown';
}
function requireOrigin(req,origin){
 if(!origin||req.headers.origin!==origin) throw fail('invalid_origin',403);
}
async function jsonBody(req,max=8192){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) throw fail('json_required',415);
 let size=0;
 const chunks=[];
 for await(const chunk of req){
  size+=chunk.length;
  if(size>max) throw fail('body_too_large',413);
  chunks.push(chunk);
 }
 let value;
 try{value=JSON.parse(Buffer.concat(chunks));}catch{throw fail('invalid_json');}
 if(!value||typeof value!=='object'||Array.isArray(value)) throw fail('invalid_json');
 return value;
}
function json(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
 res.end(JSON.stringify(data));
}
function safeReturn(value){
 const home=base+'/';
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\s]/.test(value)) return home;
 try{
  const url=new URL(value,appOrigin), path=decodeURIComponent(url.pathname);
  const rel=path.slice(base.length);
  if(url.origin!==appOrigin||!path.startsWith(home)||!/^\/(?:[a-z0-9-]+\.html)?$/i.test(rel)) return home;
  return url.pathname+url.search+url.hash;
 }catch{return home;}
}
module.exports={base,appOrigin,adminOrigin,fail,cookie,ip,trustedProxy,requireOrigin,jsonBody,json,safeReturn};
