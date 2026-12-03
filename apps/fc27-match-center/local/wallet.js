'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const arenaSource=fs.readFileSync(path.join(__dirname,'../web/assets/arena-store.js'),'utf8');
const LEAGUES={'eng-1':['soccer','eng.1'],'esp-1':['soccer','esp.1'],'ita-1':['soccer','ita.1'],'ger-1':['soccer','ger.1'],'fra-1':['soccer','fra.1'],'uefa-champions':['soccer','uefa.champions'],nba:['basketball','nba'],nfl:['football','nfl'],'college-football':['football','college-football'],mlb:['baseball','mlb']};
let walletEpochClock=0;
for(const league of require('./football-leagues')) LEAGUES[league.id]=['soccer',league.path];
function createWallet(S,auth,options={}){
 const snapshotEpoch=crypto.randomUUID(),snapshotEpochAt=Math.max(Date.now(),walletEpochClock+1);walletEpochClock=snapshotEpochAt;
 const membership=require('./membership').createMembership(S,options.now||Date.now);
 const now=options.now||Date.now;const getMatch=options.getMatch||fetchMatch;
 S.q.exec(`CREATE TABLE IF NOT EXISTS arena_wallets(owner TEXT PRIMARY KEY,state TEXT NOT NULL,updated_at INTEGER NOT NULL,converted_to TEXT,version INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS arena_rules(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS arena_orders(id TEXT PRIMARY KEY,owner TEXT NOT NULL,reward_id TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS arena_order_sequences(day TEXT PRIMARY KEY,last_number INTEGER NOT NULL CHECK(last_number>0));
 CREATE INDEX IF NOT EXISTS arena_order_reward ON arena_orders(reward_id,status);
 CREATE TABLE IF NOT EXISTS mc_checkin_days(uid TEXT NOT NULL,day TEXT NOT NULL,PRIMARY KEY(uid,day));
 CREATE TABLE IF NOT EXISTS arena_requests(owner TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,result TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner,request_id));`);
 if(S.q.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='arena_order_notifications'"))S.q.run("UPDATE arena_order_notifications SET state='disabled' WHERE state IN ('pending','failed','sending')");
 if(!S.q.all('PRAGMA table_info(arena_wallets)').some(c=>c.name==='version'))S.q.exec('ALTER TABLE arena_wallets ADD COLUMN version INTEGER NOT NULL DEFAULT 0');
 const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
 const err=(message,status=400)=>Object.assign(new Error(message),{status});
 function engine(){class ClockDate extends Date{constructor(...args){super(...(args.length?args:[now()]));}static now(){return now();}};const row=S.q.get('SELECT data FROM arena_rules WHERE id=1');const data=new Map(row?[['mmoexp_local_arena_rules_v1',row.data]]:[]);const w={localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},crypto,Event:function(){},dispatchEvent(){},URL,Intl,Date:ClockDate};w.window=w;vm.createContext(w);vm.runInContext(arenaSource,w);return w.ArenaStore;}
 function initial(A,balance){const s={balance:balance===undefined?0:balance,email:'',verified:false,picks:[],daily:'',score:0,redemptions:[],ledger:[]};if(s.balance)A.log(s,'guest',s.balance,'Welcome points');return s;}
 function read(owner,A){const row=S.q.get('SELECT state FROM arena_wallets WHERE owner=?',owner);const s=row?JSON.parse(row.state):initial(A);if(owner.startsWith('account:')&&s.ticketVersion!==1){s.tickets=A.rules().loginTickets??1;s.ticketVersion=1;A.ticketLog(s,'first_login',s.tickets,'One-time sign-in tickets',now());}else s.tickets=s.tickets||0;if(!s.ticketLedger){s.ticketLedger=[];A.ticketLog(s,'opening',s.tickets,'Opening balance · previous ticket details unavailable',now());}return s;}
 function save(owner,s){S.q.run('INSERT INTO arena_wallets(owner,state,updated_at,version) VALUES(?,?,?,1) ON CONFLICT(owner) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at,version=arena_wallets.version+1',owner,JSON.stringify(s),now());}
 const H=require('./http-security');
 async function identity(req,res,fresh=false){
  const account=await auth.resolve(req,res,{fresh});
  if(!account)throw err('login_required',401);
  return {owner:'account:'+account.id,account,A:engine()};
 }
 function stateFor({owner,account,A}){
  const s=read(owner,A);
  s.email=account.email||'';s.verified=true;s.accountId=account.id;s.serverManaged=true;
  save(owner,s);
  const rules=inventoryRules(A);rules.guest=0;
  return {state:s,rules,owner,revision:Number(S.q.get('SELECT version FROM arena_wallets WHERE owner=?',owner).version),snapshotEpoch,snapshotEpochAt};
 }
 const chinaMonth=()=>new Date(now()+8*3600000).toISOString().slice(0,7);
 const chinaMonthStart=()=>Date.parse(chinaMonth()+'-01T00:00:00+08:00');
 function redeemed(r){
  const args=[r.id,'cancelled'];
  let sql='SELECT count(*) n FROM arena_orders WHERE reward_id=? AND status<>?';
  if(Number.isSafeInteger(r.monthlyStock)){
   const [year,month]=chinaMonth().split('-').map(Number);
   sql+=' AND created_at>=? AND created_at<?';
   args.push(chinaMonthStart(),Date.UTC(year,month,1)-8*3600000);
  }
  return S.q.get(sql,...args).n;
 }
 function stockLimit(r){return r.monthlyStock??(r.claimLimit>0?Math.min(r.stock,r.claimLimit):r.stock);}
 function inventoryRules(A=engine()){
  const rules=A.rules();
  rules.rewards=rules.rewards.map(r=>({...r,availableStock:stock(r),totalStock:r.monthlyStock===null?null:stockLimit(r),redeemedCount:redeemed(r)}));
  return rules;
 }
 function stock(r){
  if(r.monthlyStock===null)return Number.MAX_SAFE_INTEGER;
  const limit=stockLimit(r),offset=r.monthlyStock===undefined||r.stockOffsetMonth===chinaMonth()?r.stockOffset||0:0;
  return Math.min(limit,Math.max(0,limit+offset-redeemed(r)));
 }
 function validCoupon(p){
  return engine().couponValid(p)&&(!p.couponAutoIssue||(/^[1-9]\d*$/.test(String(p.templateId||''))&&p.couponScene==='targeted'));
 }
 function nextOrderId(){
  // Order dates follow the local operating time (UTC+8). The caller's wallet
  // transaction reserves the sequence together with the order and the debit.
  const day=new Date(now()+8*3600000).toISOString().slice(2,10).replace(/-/g,'');
  let id;
  do{const row=S.q.get('INSERT INTO arena_order_sequences(day,last_number) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET last_number=last_number+1 RETURNING last_number',day);if(!Number.isSafeInteger(row.last_number))throw err('order_number_exhausted',503);id='MC-'+day+'-'+String(row.last_number).padStart(4,'0');}while(S.q.get('SELECT 1 ok FROM arena_orders WHERE id=?',id));
  return id;
 }
 function queueOrder(owner,order,account){order.orderId=nextOrderId();order.status='pending';if(order.kind==='coupon'){delete order.couponCode;order.couponStatus='pending';order.fulfillment='MMOEXP account delivery';order.deliveryMode='automatic';order.recipient_uid=account.mmoexpUserId;order.recipientEmail=account.email;automation.reserve(order);}S.q.run('INSERT INTO arena_orders VALUES(?,?,?,?,?,?)',order.orderId,owner,order.rewardId||'',order.status,JSON.stringify(order),now());return order;}
 const settlementOffsets=new Map(),sourceEpoch=crypto.randomUUID();let sourceSequence=0;
 const shouldCheck=p=>(!p.settled||!p.resultReviewAt||p.resultReviewAt<=now())&&(!p.sourceRetryAt||p.sourceRetryAt<=now());
 async function settle(identity,{reviewSettled=true}={}){
  const s=read(identity.owner,identity.A),eligible=[...new Map(s.picks.filter(p=>(reviewSettled||!p.settled)&&shouldCheck(p)).map(p=>[p.id,p])).values()];
  const offset=(settlementOffsets.get(identity.owner)||0)%Math.max(1,eligible.length),list=Array.from({length:Math.min(20,eligible.length)},(_,i)=>eligible[(offset+i)%eligible.length]);
  if(eligible.length)settlementOffsets.set(identity.owner,(offset+list.length)%eligible.length);else settlementOffsets.delete(identity.owner);
  for(const p of list){
   const sequence=++sourceSequence;let match;
   try{match=await getMatch(p.league,p.id);}catch{
    S.tx(()=>{const state=read(identity.owner,identity.A),pick=state.picks.find(x=>x.id===p.id);if(!pick||pick.resultSource?.epoch===sourceEpoch&&pick.resultSource.sequence>sequence)return;
     pick.resultSource={epoch:sourceEpoch,sequence};pick.sourceFailures=(pick.sourceFailures||0)+1;pick.sourceError='赛果数据暂时不可用';pick.sourceCheckedAt=new Date(now()).toISOString();pick.sourceRetryAt=now()+Math.min(1800000,60000*Math.pow(2,Math.min(pick.sourceFailures-1,5)));save(identity.owner,state);});continue;
   }
   S.tx(()=>{const state=read(identity.owner,identity.A),pick=state.picks.find(x=>x.id===p.id);if(!pick||pick.resultSource?.epoch===sourceEpoch&&pick.resultSource.sequence>sequence)return;
    pick.resultSource={epoch:sourceEpoch,sequence};pick.sourceCheckedAt=new Date(now()).toISOString();pick.sourceFailures=0;delete pick.sourceError;delete pick.sourceRetryAt;
    require('./result-reconciliation').reconcile(state,pick,match,{A:identity.A,now:now(),audit:(type,detail)=>S.audit(type,{owner:identity.owner,...detail})});
    save(identity.owner,state);
   });
  }
 }
 const workerStatus={running:false,lastStartedAt:null,lastFinishedAt:null,lastError:null,accountsChecked:0};let sweepCursor='';
 async function sweep(){if(workerStatus.running)return {busy:true};workerStatus.running=true;workerStatus.lastStartedAt=new Date(now()).toISOString();workerStatus.lastError=null;workerStatus.accountsChecked=0;try{const rows=S.q.all("SELECT owner,state FROM arena_wallets WHERE owner LIKE 'account:%' AND owner>? ORDER BY owner LIMIT 10",sweepCursor);if(!rows.length)sweepCursor='';for(const row of rows){sweepCursor=row.owner;const state=JSON.parse(row.state);if((state.picks||[]).some(shouldCheck)){await settle({owner:row.owner,A:engine()});workerStatus.accountsChecked++;}}}catch{workerStatus.lastError='定时结算检查失败，请查看服务日志';}finally{workerStatus.running=false;workerStatus.lastFinishedAt=new Date(now()).toISOString();}return {...workerStatus};}
 function settlementStatus(){
 const anomalies=[],recentReviews=[];
 for(const row of S.q.all("SELECT owner,state FROM arena_wallets WHERE owner LIKE 'account:%'")){
  const state=JSON.parse(row.state);
  for(const p of state.picks||[]){
   if(p.settlementReview||!p.settled&&(p.sourceError||now()-Number(p.lockAt)>48*3600000))anomalies.push({owner:row.owner,review:!!p.settlementReview,email:state.email||row.owner,label:p.label,id:p.id,reason:p.settlementReview?'赛果更正需核对已使用的奖励或退券':p.sourceError||(p.sourceStatus==='postponed'?'比赛延期':'超过48小时未结算'),checkedAt:p.sourceCheckedAt||'',failures:p.sourceFailures||0});
   for(const adjustment of p.settlementAdjustments||[])if(adjustment.mode!=='automatic')recentReviews.push({owner:row.owner,email:state.email||row.owner,label:p.label,id:p.id,...adjustment});
  }
 }
 recentReviews.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
 return {worker:{...workerStatus},anomalies:anomalies.slice(0,200),total:anomalies.length,recentReviews:recentReviews.slice(0,50)};
 }
 function ensureVotingOpen(){if(!S.q.get("SELECT 1 ok FROM sqlite_master WHERE type='table' AND name='site_config'"))return;const row=S.q.get('SELECT data FROM site_config WHERE id=1');if(row&&JSON.parse(row.data).vote?.open===false)throw err('voting_disabled');}
 async function act(identity,action,b){const {owner,account,A}=identity;
  if(b.accountId!==undefined&&b.accountId!==(account?.id??null))throw err('account_changed',409);
  if(['pick','daily','redeem'].includes(action)&&!account)throw err('verify_required',401);
  let match;if(action==='pick'){ensureVotingOpen();if(!LEAGUES[b.league]||!/^\d{1,20}$/.test(String(b.id)))throw err('invalid_match');match=await getMatch(b.league,String(b.id));if(match.voided||match.postponed||match.interrupted||match.revoked||match.completed||match.lockAt<=now())throw err('prediction_locked');if(b.option==='Draw'&&!match.hasDraw)throw err('invalid_pick');}
  if(action==='redeem'&&!b.requestId)throw err('request_id_required');
  if(b.requestId!==undefined&&!/^[a-zA-Z0-9_-]{8,100}$/.test(b.requestId))throw err('invalid_request_id');
  return S.tx(()=>{const fingerprint=hash(JSON.stringify({action,rewardId:b.rewardId,delivery:b.delivery||{}}));if(action==='redeem'&&b.requestId){const prior=S.q.get('SELECT * FROM arena_requests WHERE owner=? AND request_id=?',owner,b.requestId);if(prior){if(prior.fingerprint!==fingerprint)throw err('request_conflict');return {result:JSON.parse(prior.result),...stateFor(identity)};}}const s=read(owner,A);s.verified=!!account;s.email=account?account.email:'';let result;
   if(action==='pick'){if(!s.picks.some(p=>p.id===String(b.id))&&s.picks.some(p=>p.settlementReview?.tickets<0))throw err('settlement_review_required',409);ensureVotingOpen();result=A.commitPick(s,{id:String(b.id),league:b.league,label:match.label,option:b.option,lockAt:match.lockAt,hasDraw:match.hasDraw},b.stake,now());}
   else if(action==='daily'){
    const at=now();
    result=A.claimDaily(s,at);
    const checkinUid=account.mmoexpUserId||owner;
    if(!S.q.run('INSERT OR IGNORE INTO mc_checkin_days VALUES(?,?)',checkinUid,result.day).changes) throw err('daily_claimed',409);
    if(result.rewardType!=='points'){
     if(!require('./gateway-policy').validGrantEmail(account.email)) throw err('coupon_email_unsupported',409);
     const reward=result.coupon;
     const alreadyClaimed=reward?.monthlyCheckin&&S.q.get("SELECT 1 FROM arena_orders WHERE json_extract(data,'$.recipient_uid')=? AND json_extract(data,'$.source')='checkin' AND created_at>=?",checkinUid,chinaMonthStart());
     result.couponUnavailable=true;
     if(!alreadyClaimed&&reward&&reward.enabled!==false&&reward.couponScene==='targeted'&&reward.couponAutoIssue===true&&
        /^[1-9]\d*$/.test(String(reward.templateId||''))&&account.email&&account.mmoexpUserId&&stock(reward)>0&&A.couponValid(reward)){
      const order=A.checkinCoupon(s,reward,result,at);
      S.q.exec('SAVEPOINT checkin_coupon');
      try{
       queueOrder(owner,order,account);
       s.redemptions.push(order);
       s.checkinClaims.at(-1).couponOrderId=order.orderId;
       result.couponOrder=order;
       result.couponUnavailable=false;
      }catch(error){
       S.q.exec('ROLLBACK TO checkin_coupon');
       if(!['coupon_issuance_paused','coupon_daily_limit'].includes(error.message)) throw error;
      }finally{S.q.exec('RELEASE checkin_coupon');}
     }
    }
   }
   else if(action==='redeem'){if(!account)throw err('verify_required',401);if(s.picks.some(p=>p.settlementReview?.coins<0))throw err('settlement_review_required',409);const current=engine(),r=current.rules().rewards.find(x=>x.id===b.rewardId&&x.enabled!==false);if(!r)throw err('unavailable');if(typeof b.rewardQuote!=='string'||b.rewardQuote!==current.rewardQuote(r))throw err('reward_changed',409);if(stock(r)<1)throw err('sold_out');result=current.redeemReward(s,r,now(),b.delivery);queueOrder(owner,result,account);}
   else throw err('unknown_action',404);
   save(owner,s);if(action==='redeem'&&b.requestId)S.q.run('INSERT INTO arena_requests VALUES(?,?,?,?,?)',owner,b.requestId,fingerprint,JSON.stringify(result),now());return {result,...stateFor(identity)};
  });
 }
 function authorize(owner=false){
  const actor=require('./audit-context').auditActor();
  if(actor.type!=='admin'||!S.q.get('SELECT 1 FROM admin_users WHERE id=? AND active=1 AND auth_version=?',actor.id,actor.auth_version))throw err('unauthorized',401);
  if(owner&&actor.role!=='owner')throw err('owner_required',403);
  return actor;
 }
 function adminRules(body){authorize();const r=body.rules;if(r){r.guest=0;r.verify=0;}if(!r||!Array.isArray(r.rewards)||r.rewards.length>500)throw err('invalid_rules');for(const k of ['guest','verify','daily','minStake','matchStakeLimit','couponEveryDays','couponMonthlyLimit','loginTickets','dailyTickets','correctCoins'])if(!Number.isSafeInteger(r[k])||r[k]<0||r[k]>100000)throw err('invalid_rules');if(r.checkin&&r.checkin.ticketMilestones!==undefined){const ms=r.checkin.ticketMilestones,seen=new Set();if(!Array.isArray(ms)||ms.length>31||ms.some(m=>!m||!Number.isSafeInteger(m.day)||m.day<1||m.day>31||!Number.isSafeInteger(m.tickets)||m.tickets<1||m.tickets>100000||seen.has(m.day)||!seen.add(m.day)))throw err('invalid_checkin_milestones');}if(r.checkin?.rewards!==undefined&&!Array.isArray(r.checkin.rewards))throw err('invalid_checkin_coupon');
 for(const [index,entry] of (r.checkin?.rewards||[]).entries()){
  const p=entry?.coupon;
  if(p&&!engine().couponValid(p))throw err('invalid_checkin_coupon');
  if(p?.monthlyCheckin&&(index!==19||p.percentOff!==3||p.maxDiscount!==3||p.minOrder!==20||p.validDays!==14||p.stackable||p.couponType!=='percent'||p.couponSite!=='mmoexp'||p.couponScene!=='targeted'))throw err('invalid_checkin_coupon');
 }const ids=new Set();for(const p of r.rewards){if(!p.id||ids.has(p.id)||!Number.isSafeInteger(p.cost)||p.cost<1||!Number.isSafeInteger(p.stock)||p.stock<0||p.monthlyStock!==undefined&&p.monthlyStock!==null&&(!Number.isSafeInteger(p.monthlyStock)||p.monthlyStock<0))throw err('invalid_reward');if(p.kind==='coupon'&&!validCoupon(p))throw err('invalid_coupon');const old=engine().rules().rewards.find(x=>x.id===p.id);p.stockOffset=old?.stockOffset||0;p.stockOffsetMonth=old?.stockOffsetMonth;if(p.setRemainingStock!==undefined){const limit=stockLimit(p);if(p.monthlyStock===null||!Number.isSafeInteger(p.setRemainingStock)||p.setRemainingStock<0||p.setRemainingStock>limit)throw err('invalid_remaining_stock');if(old&&p.expectedRemainingStock!==stock(old))throw err('stock_changed_refresh');const used=redeemed(p);p.stockOffset=p.setRemainingStock-limit+used;p.stockOffsetMonth=chinaMonth();S.audit('inventory.adjust',{rewardId:p.id,total:p.stock,remaining:p.setRemainingStock,previous:old?stock(old):0});}delete p.setRemainingStock;delete p.expectedRemainingStock;delete p.availableStock;delete p.totalStock;delete p.redeemedCount;ids.add(p.id);}const value=JSON.stringify(r);if(Buffer.byteLength(value)>2*1024*1024)throw err('rules_too_large');S.q.run('INSERT INTO arena_rules(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=version+1',value);S.audit('arena.rules.save',{products:r.rewards.length});return {ok:true};}
 function orders(body){authorize();return S.q.all('SELECT owner,data FROM arena_orders ORDER BY created_at DESC LIMIT 500').map(x=>({...JSON.parse(x.data),owner:x.owner}));}
 function updateOrder(body){return S.tx(()=>{authorize(true);const row=S.q.get('SELECT * FROM arena_orders WHERE id=?',body.orderId);if(!row)throw err('order_not_found',404);const o=JSON.parse(row.data);if(o.kind==='coupon')throw err('coupon_workflow_required',409);if(['cancelled','completed'].includes(o.status))throw err('order_closed');if(!['approved','completed','cancelled'].includes(body.status))throw err('invalid_status');const A=engine(),s=read(row.owner,A),stored=s.redemptions.find(x=>x.orderId===o.orderId);if(!stored)throw err('order_not_found');if(body.status==='completed'&&!String(body.tracking||'').trim())throw err('delivery_reference_required');if(body.status==='cancelled'){s.balance+=o.cost;A.log(s,'refund',o.cost,'Cancelled '+o.orderId);o.cancelledAt=new Date(now()).toISOString();}if(body.status==='completed')o.completedAt=new Date(now()).toISOString();o.status=body.status;o.tracking=String(body.tracking||'').slice(0,500);if(o.kind==='coupon'&&o.status==='completed')o.couponStatus='issued_to_mmoexp_account';Object.assign(stored,o);save(row.owner,s);S.q.run('UPDATE arena_orders SET status=?,data=? WHERE id=?',o.status,JSON.stringify(o),o.orderId);S.audit('arena.order.'+o.status,{orderId:o.orderId,reference:o.tracking});return {ok:true};});}
 function updateCoupon(id,update){
  const row=S.q.get('SELECT * FROM arena_orders WHERE id=?',id);
  if(!row||row.status!=='pending')throw err('order_closed',409);
  const order=JSON.parse(row.data),A=engine(),state=read(row.owner,A);
  const entry=state.redemptions.find(x=>x.orderId===id);
  if(!entry||order.kind!=='coupon')throw err('order_not_found',404);
  update(order,state,A);
  Object.assign(entry,order);
  save(row.owner,state);
  S.q.run('UPDATE arena_orders SET status=?,data=? WHERE id=?',order.status,JSON.stringify(order),id);
 }
 function syncCoupon(id,couponStatus,memberCouponId){
  updateCoupon(id,order=>{
   order.couponStatus=couponStatus;
   if(couponStatus==='issued'){
    order.status='completed';order.completedAt=new Date(now()).toISOString();order.memberCouponId=memberCouponId;
    if(order.validityMode!=='absolute'&&order.validDays>0)order.expiresAt=new Date(now()+order.validDays*86400000).toISOString();
   }
  });
 }
 function refundCoupon(id){
  updateCoupon(id,(order,state,A)=>{
   order.status='cancelled';order.couponStatus='refunded';order.cancelledAt=new Date(now()).toISOString();
   state.balance+=order.cost;A.log(state,'refund',order.cost,'Cancelled '+id);
  });
 }
 const automation=require('./automation').createAutomation(S,{syncCoupon,refundCoupon},{now,issuer:options.issuer});
 const resultReviews=require('./result-review').createResultReview({S,read,save,engine,getMatch,now});
 async function handle(req,res,url,body){
  const action=url.pathname.slice('/api/arena/'.length);
  let result;
  if(action.startsWith('admin/')){
   authorize();
   switch(action.slice(6)){
    case 'result-review': result=await resultReviews.handle(body);break;
    case 'membership':
     if(body.operation==='config')result=membership.setConfig(body);
     else if(body.operation==='save')result=membership.save(body);
     else result={config:membership.config(),membership:membership.get(body.email)};
     break;
    case 'state': result={rules:inventoryRules(),configured:!!S.q.get('SELECT 1 FROM arena_rules WHERE id=1')};break;
    case 'rules': result=adminRules(body);break;
    case 'orders': result={orders:orders(body)};break;
    case 'order-list': result=require('./operations').queryOrders(S,body,now());break;
    case 'operations': result=require('./operations').monitoring(S,settlementStatus(),automation.status(),options.backupStatus?.(),now());break;
    case 'order': result=updateOrder(body);break;
    case 'settlement': result=settlementStatus();break;
    case 'coupon-catalog':
     if(!options.issuer?.catalog) throw err('coupon_issuance_paused',409);
     result=await options.issuer.catalog();break;
    case 'automation':
     if(body.operation==='reconcile'){
      result=await automation.reconcile(String(body.orderId||''),authorize().role==='owner'?()=>authorize(true):null);
     }else if(body.operation==='refund'){
      result=await automation.refund(String(body.orderId||''),body.note,()=>authorize(true));
     }else if(body.operation==='note'){
      authorize(true);result=automation.notePendingRegistration(String(body.orderId||''),body.note);
     }else if(body.operation==='control'){
      authorize(true);automation.setEnabled(body.enabled);result=automation.status();
     }else if(!body.operation||body.operation==='status') result=automation.status();
     else throw err('invalid_operation');
     break;
    case 'ban':
     S.tx(()=>{
      S.q.run('UPDATE auth_accounts SET banned=? WHERE id=?',body.banned?1:0,String(body.accountId||''));
      if(body.banned){
       S.q.run('DELETE FROM auth_sessions WHERE account_id=?',String(body.accountId||''));
       S.q.run('DELETE FROM mc_sessions WHERE account_id=?',String(body.accountId||''));
      }
      S.audit('arena.account.ban',{id:body.accountId,banned:!!body.banned});
     });
     result={ok:true};break;
    case 'accounts': result={accounts:S.q.all("SELECT a.id AS accountId,a.email,a.banned,w.state FROM arena_wallets w JOIN auth_accounts a ON w.owner='account:'||a.id").map(x=>({...JSON.parse(x.state),accountId:x.accountId,email:x.email,banned:!!x.banned}))};break;
    default: throw err('not_found',404);
   }
  }else if(req.method==='GET'&&action==='catalog')result={rules:inventoryRules()};
  else if(req.method==='GET'&&action==='state')result=stateFor(await identity(req,res));
  else if(req.method==='POST'){
   H.requireOrigin(req,options.appOrigin||H.appOrigin);
   body=await H.jsonBody(req,32768);
   const account=await identity(req,res,['redeem','daily','pick'].includes(action));
   if(action==='membership')result={config:membership.config(),membership:membership.get(account.account.email||'')};
   else{
    try{result=await act(account,action,body);}
    catch(error){
     if(!error.status&&/^[a-z]+(?:_[a-z]+)+$/.test(error.message))throw err(error.message,409);
     throw error;
    }
   }
   if(['redeem','daily'].includes(action))setImmediate(()=>automation.run().catch(()=>console.error('Coupon worker failed')));
  }else throw err('method_not_allowed',405);
  H.json(res,200,result);
  return true;
 }
 return {handle,automation,sweep,settlementStatus,engine,read,initial,save,stateFor,act,settle,resultReviews,adminRules,orders,updateOrder};

}
const matchCache=new Map();
async function fetchMatch(league,id,opts={}){const key=league+':'+id,hit=matchCache.get(key);if(!opts.fresh&&hit&&Date.now()-hit.at<15000)return hit.value;const p=LEAGUES[league];if(!p)throw Error('invalid_match');const r=await fetch('https://site.api.espn.com/apis/site/v2/sports/'+p[0]+'/'+p[1]+'/summary?event='+encodeURIComponent(id)+(opts.fresh?'&_nc='+Date.now():''),{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('match_unavailable');const data=await r.json(),h=data.header,c=h&&h.competitions&&h.competitions[0];if(!h||String(h.id)!==String(id)||!c)throw Error('match_unavailable');const home=c.competitors.find(x=>x.homeAway==='home'),away=c.competitors.find(x=>x.homeAway==='away');if(!home||!away||!Number.isFinite(Date.parse(c.date)))throw Error('match_unavailable');const hs=Number(home.score),as=Number(away.score),completed=c.status?.type?.completed===true;const statusName=String(c.status?.type?.name||'').toLowerCase();const value={voided:/cancelled|canceled/.test(statusName),revoked:/result_revoked|retracted/.test(statusName),postponed:/postponed|delayed/.test(statusName),interrupted:/suspended|interrupted|abandoned|paused/.test(statusName),disruption:/result_revoked|retracted/.test(statusName)?'revoked':/cancelled|canceled/.test(statusName)?'cancelled':/postponed/.test(statusName)?'postponed':/suspended/.test(statusName)?'suspended':/interrupted|abandoned|paused/.test(statusName)?'interrupted':/delayed/.test(statusName)?'delayed':'',state:c.status?.type?.state,statusName:c.status?.type?.name,date:c.date,homeScore:home.score,awayScore:away.score,homeShootoutScore:home.shootoutScore,awayShootoutScore:away.shootoutScore,resultBasis:p[0]==='soccer'?'including_extra_time_excluding_penalties':'final_score',label:home.team.displayName+' vs '+away.team.displayName,lockAt:Date.parse(c.date)-1800000,hasDraw:p[0]==='soccer',completed:completed&&(!c.status?.type?.state||c.status.type.state==='post')&&!/cancel|postpon|suspend|interrupt|abandon|delay|pause|revok|retract/.test(statusName)&&Number.isFinite(hs)&&Number.isFinite(as)&&home.score!=null&&away.score!=null&&String(home.score).trim()!==''&&String(away.score).trim()!=='',result:hs>as?'Home win':hs<as?'Away win':'Draw'};matchCache.set(key,{at:Date.now(),value});if(matchCache.size>1000)matchCache.delete(matchCache.keys().next().value);return value;}
module.exports={createWallet};
