(function(g){'use strict';var S=g.ArenaStore,A=g.Api,save=S.saveRules;function api(name,body){return AdminAuth.request('arena/admin/'+name,body||{});}
 var orderCache=[];const read=S.read;S.read=function(){return Object.assign({balance:0,picks:[],ledger:[]},read()||{},{redemptions:orderCache});};
 async function load(){var d=await api('state');orderCache=(await api('orders')).orders;if(!localStorage.getItem('mmoexp_legacy_rules_backup_v1')&&localStorage.getItem(S.rulesKey))localStorage.setItem('mmoexp_legacy_rules_backup_v1',localStorage.getItem(S.rulesKey));save(d.rules);}
 var me=A.me;A.me=async function(){var user=await me.call(A);await load();return user;};
 S.saveRules=function(r){return api('rules',{rules:r}).then(async()=>{await load();g.dispatchEvent(new Event('arena:rules-saved'));}).catch(e=>{alert('服务器保存失败：'+e.message);throw e;});};
 async function importLegacy(){const old=localStorage.getItem('mmoexp_legacy_rules_backup_v1');if(!old){alert('此浏览器没有旧规则备份。');return;}if(!confirm('将此浏览器备份中的旧商品和签到规则保存到服务器？这将替换当前服务器配置。'))return;await S.saveRules(JSON.parse(old));location.reload();}
 g.ServerArenaAdmin={api,load,importLegacy};
})(window);
