'use strict';
function createMembership(S, now=Date.now) {
 S.q.exec('CREATE TABLE IF NOT EXISTS mmoexp_membership(email TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS mmoexp_membership_config(id INTEGER PRIMARY KEY,data TEXT NOT NULL)');
 const normalize=e=>String(e||'').trim().toLowerCase();
 function config(){const r=S.q.get('SELECT data FROM mmoexp_membership_config WHERE id=1');return r?JSON.parse(r.data):{required:true};}
 function get(email){const r=S.q.get('SELECT data FROM mmoexp_membership WHERE email=?',normalize(email));return r?JSON.parse(r.data):{registered:'unknown',purchase:'unknown',source:'pending',checkedAt:null};}
 function save(b){const email=normalize(b.email);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!['yes','no','unknown'].includes(b.registered)||!['yes','no','unknown'].includes(b.purchase))throw Error('invalid_membership');if(b.purchase==='yes'&&b.registered!=='yes')throw Error('purchase_requires_registered');const d={registered:b.registered,purchase:b.purchase,memberId:String(b.memberId||'').slice(0,80),note:String(b.note||'').slice(0,500),source:'manual',checkedAt:new Date(now()).toISOString()};S.q.run('INSERT INTO mmoexp_membership VALUES(?,?) ON CONFLICT(email) DO UPDATE SET data=excluded.data',email,JSON.stringify(d));S.audit('membership.verify',{email,...d});return d;}
 function setConfig(b){const d={required:b.required!==false};S.q.run('INSERT INTO mmoexp_membership_config VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(d));S.audit('membership.config',d);return d;}
 function assertEligible(email){if(!config().required)return;const d=get(email);if(d.registered==='no')throw Object.assign(Error('mmoexp_registration_required'),{status:409});if(d.registered!=='yes')throw Object.assign(Error('mmoexp_membership_pending'),{status:409});}
 return {config,get,save,setConfig,assertEligible};
}
module.exports={createMembership};
