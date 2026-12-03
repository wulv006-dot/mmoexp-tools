'use strict';
const {DatabaseSync}=require('node:sqlite'),crypto=require('node:crypto'),{createWallet}=require('../../local/wallet');
function fixture(){const db=new DatabaseSync(':memory:'),audits=[],matches=new Map(),accounts=new Map();let now=Date.now(),sequence=10000,sourceDown=false;
 const S={q:{exec:s=>db.exec(s),get:(s,...p)=>db.prepare(s).get(...p),all:(s,...p)=>db.prepare(s).all(...p),run:(s,...p)=>db.prepare(s).run(...p)},tx(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},audit:(type,data)=>audits.push({type,data}),hashKey:s=>crypto.createHash('sha256').update(s).digest('hex')};
 S.q.exec('CREATE TABLE admin_users(id INTEGER PRIMARY KEY,name TEXT,role TEXT,active INTEGER,auth_version INTEGER)');
 for(const [index,role] of ['owner','operator'].entries())S.q.run('INSERT INTO admin_users VALUES(?,?,?,1,1)',index+1,role,role);
 const {withAuditActor}=require('../../local/audit-context');
 const as=(key,fn)=>withAuditActor(S.q.get('SELECT * FROM admin_users WHERE id=?',{'owner-test-key':1,'admin-test-key':2}[key]||0),fn);
 const options={issuer:{},now:()=>now,getMatch:async(l,id,opts)=>{if(sourceDown)throw Error('upstream unavailable');if(options.beforeMatch)await options.beforeMatch(l,id);return {...matches.get(id)};}},wallet=createWallet(S,{account:token=>accounts.get(token)||null},options);
 wallet.automation.setEnabled(true);
 const rules=wallet.engine().rules();
 Object.assign(rules.rewards[0],{cost:15,couponAutoIssue:true,couponScene:'targeted',templateId:7});
 S.q.run('INSERT INTO arena_rules(id,data) VALUES(1,?)',JSON.stringify(rules));
 function refund(orderId){
  S.q.run("INSERT INTO arena_coupon_dispatch(order_id,batch,state) VALUES(?,?,'precheck_paused')",orderId,'MC_'+orderId);
  return as('owner-test-key',()=>wallet.automation.refund(orderId,'',()=>{}));
 }
 function state(owner){return wallet.stateFor({owner,account:{id:owner.slice(8),email:owner.slice(8)+'@example.invalid'},A:wallet.engine()}).state;}
 async function seed(name,kind='coins'){
  const id=String(sequence++),owner='account:'+name,identity={owner,account:{id:name,email:name+'@example.invalid',mmoexpUserId:name},A:wallet.engine()};
  accounts.set(name,identity.account);
  matches.set(id,{state:'pre',lockAt:now+60000,hasDraw:true,label:'Review '+name,completed:false,homeScore:'2',awayScore:'1'});
  await wallet.act(identity,'pick',{league:'eng-1',id,option:'Home win'});now+=60001;
  if(kind==='tickets'){
   Object.assign(matches.get(id),{voided:true,state:'post'});await wallet.settle(identity);
   const used=String(sequence++);matches.set(used,{state:'pre',lockAt:now+7200000,hasDraw:true,label:'Used refunded ticket',completed:false});await wallet.act(identity,'pick',{league:'eng-1',id:used,option:'Away win'});
   Object.assign(matches.get(id),{voided:false,state:'post',completed:true,result:'Home win'});
  }else{
   Object.assign(matches.get(id),{state:'post',completed:true,result:'Home win'});await wallet.settle(identity);
   await wallet.act(identity,'redeem',{rewardId:rules.rewards[0].id,rewardQuote:identity.A.rewardQuote(rules.rewards[0]),delivery:{recipientEmail:identity.account.email},requestId:'fixture-redemption-'+name});
   Object.assign(matches.get(id),{result:'Away win',homeScore:'1',awayScore:'2'});
  }
  now+=300001;await wallet.settle(identity);now+=30001;await wallet.settle(identity);
  return {owner,matchId:id,identity};
 }
 return {db,S,wallet,as,refund,options,matches,accounts,audits,seed,state,now:()=>now,time:ms=>{now+=ms;},down:v=>{sourceDown=v;}};
}
module.exports={fixture};
