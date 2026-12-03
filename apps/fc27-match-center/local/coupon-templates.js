'use strict';
// Contract verified against the main site's public coupon form and baTable client.
const crypto=require('node:crypto');
const fail=code=>Object.assign(Error(code),{code});
const stable=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const TYPES={currency:'货币',items:'物品',account:'账号',powerleveling:'代练',package:'代练包',cdk:'CDK',gift_cards:'礼品卡',top_up:'充值',coach:'陪玩'};
const SCENES={registration:1,gift:2,activity:3,targeted:4};
const integer=(v,min=0)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<min)throw fail('ISSUER_CONFIG_REQUIRED');return n;};
const money=v=>{const n=Number(v);if(!Number.isFinite(n)||n<0||n>10000000)throw fail('ISSUER_CONFIG_REQUIRED');return Math.round(n*100)/100;};
const ids=v=>{if(v===undefined||v===null||v==='')return [];const a=Array.isArray(v)?v:String(v).split(/[,，;；]/);return [...new Set(a.map(x=>integer(x,1)))].sort((a,b)=>a-b);};
function chinaDate(v){if(!v||v==='0')return '';let t;if(typeof v==='number'||/^\d+$/.test(String(v)))t=Number(v)*(Number(v)<1e12?1000:1);else t=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(v)?v:String(v).replace(' ','T')+'+08:00');if(!Number.isFinite(t))throw fail('ISSUER_CONFIG_REQUIRED');return new Date(t+8*3600000).toISOString().slice(0,19).replace('T',' ');}
const rows=d=>{const a=d?.list??d?.rows;if(!Array.isArray(a))throw fail('PROVIDER_SCHEMA_REQUIRED');return a;};
function scopeRows(v){if(!v)return [];try{return typeof v==='string'?JSON.parse(v):v;}catch{throw fail('PROVIDER_SCHEMA_REQUIRED');}}
function rowPolicy(r){
 const mode=integer(r.mode_type,1),time=integer(r.time_effect,1);if(![1,2,3].includes(mode)||![1,2].includes(time))throw fail('PROVIDER_SCHEMA_REQUIRED');
 let scopes=scopeRows(r.scope_bindings);if(!Array.isArray(scopes))throw fail('PROVIDER_SCHEMA_REQUIRED');
 if(!scopes.length&&Number(r.game_id)>0)scopes=[{game_id:Number(r.game_id),category_ids:Number(r.product_type)>0?[Number(r.product_type)]:[],subcategory_ids:[],area_ids:[]}];
 scopes=scopes.map(s=>({game_id:integer(s.game_id,1),category_ids:ids(s.category_ids),subcategory_ids:ids(s.subcategory_ids),area_ids:ids(s.area_ids)})).sort((a,b)=>a.game_id-b.game_id);
 return {type:integer(r.type??1,1),fetch_scene:integer(r.fetch_scene,1),mode_type:mode,attain:money(r.attain),reduce:money(r.reduce),max_reduce:mode===2?money(r.max_reduce??0):0,limit_qty:integer(r.limit_qty),repeat_qty:integer(r.repeat_qty),time_effect:time,days:time===2?integer(r.days):0,start_time:time===1?chinaDate(r.start_time):'',end_time:time===1?chinaDate(r.end_time):'',site_id:integer(r.site_id),scopes,goods_id:Number(r.goods_id)>0?integer(r.goods_id,1):0,is_open:integer(r.is_open??0),param_code:String(r.param_code||'').trim(),jump_url:String(r.jump_url||'').trim()};
}
module.exports={rowPolicy,stable,chinaDate};
