'use strict';
const crypto=require('node:crypto'),R=require('./result-reconciliation');
function createResultReview({S,read,save,engine,getMatch,now}){
 const fail=(code,status=409)=>{throw Object.assign(Error(code),{status});};
 function admin(){const actor=require('./audit-context').auditActor();if(actor.type!=='admin'||!S.q.get('SELECT 1 FROM admin_users WHERE id=? AND active=1 AND auth_version=?',actor.id,actor.auth_version))fail('unauthorized',401);return actor;}
 function locate(body){const owner=String(body.owner||''),id=String(body.matchId||'');if(!/^account:[\w@.+ -]{1,180}$/.test(owner)||!/^\d{1,20}$/.test(id))fail('invalid_review',400);const state=read(owner,engine()),pick=state.picks.find(p=>p.id===id);if(!pick?.settlementReview)fail('review_closed');return {owner,id,state,pick};}
 const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
 function details(x,actor,match){const {state,pick,owner,id}=x,r=pick.settlementReview;
  const target=match&&R.outcome(match),sourceVerified=!!target&&target.kind!=='unknown'&&R.key(target)===r.fingerprint;
  const coins=Number(r.coins),tickets=Number(r.tickets),appliedCoins=Math.max(coins,-state.balance),appliedTickets=Math.max(tickets,-(state.tickets||0));
  const verifiedScore=match&&match.homeScore!=null&&match.awayScore!=null?{home:String(match.homeScore),away:String(match.awayScore),homePenalties:match.homeShootoutScore,awayPenalties:match.awayShootoutScore}:null;
  const token=hash([owner,id,r.fingerprint,pick.settlementRevision||0,pick.status,pick.payout,state.balance,state.tickets,coins,tickets,state.ledger?.length,state.ticketLedger?.length,(state.redemptions||[]).map(o=>[o.orderId,o.status]),verifiedScore]);
  return {owner,matchId:id,email:state.email||owner,label:pick.label||id,league:pick.league,from:r.from,to:r.to,previousScore:pick.finalScore||null,verifiedScore,sourceCheckedAt:new Date(now()).toISOString(),expectedCoins:coins,expectedTickets:tickets,balance:state.balance,tickets:state.tickets||0,appliedCoins,appliedTickets,waivedCoins:appliedCoins-coins,waivedTickets:appliedTickets-tickets,canApply:state.balance+coins>=0&&(state.tickets||0)+tickets>=0,canWaive:actor.role==='owner',sourceVerified,token,checkedAt:r.checkedAt,coinLedger:(state.ledger||[]).slice(-30),ticketLedger:(state.ticketLedger||[]).slice(-30),orders:(state.redemptions||[]).slice(-20),history:pick.settlementAdjustments||[]};
 }
 async function fresh(x){try{return await getMatch(x.pick.league,x.id,{fresh:true});}catch{fail('review_source_unavailable',503);}}
 async function handle(body){const actor=admin(body.key),op=body.operation||'preview';
  if(op==='preview'){const x=locate(body);let match=null,sourceError=null;try{match=await fresh(x);}catch{sourceError='review_source_unavailable';}const latest=locate(body);return {...details(latest,actor,match),sourceError};}
  if(op==='recheck'){const x=locate(body),match=await fresh(x);return S.tx(()=>{admin();const cur=locate(body),d=details(cur,actor,match),resolution=d.sourceVerified&&d.canApply&&cur.pick.resultCandidate?.confirmations>=2?{waive:false,note:'管理员重新核对后按更正赛果冲正',actor:actor.id,actorName:actor.name}:null;R.reconcile(cur.state,cur.pick,match,{A:engine(),now:now(),resolution,audit:(type,d)=>S.audit(type,{owner:cur.owner,...d})});save(cur.owner,cur.state);S.audit('arena.review.recheck',{owner:cur.owner,matchId:cur.id,actor:actor.id,actorName:actor.name});return {status:cur.pick.settlementReview?'pending_review':cur.pick.resultCandidate?'waiting_confirmation':'resolved'};});}
  if(op!=='resolve')fail('invalid_operation',400);
  const owner=String(body.owner||''),id=String(body.matchId||''),mode=body.mode,note=String(body.note||'').trim(),requestId=String(body.requestId||'');
  if(!['apply','waive'].includes(mode)||note.length<5||note.length>1000||body.confirm!==true||!/^[\w-]{8,100}$/.test(requestId))fail('review_confirmation_required',400);
  if(mode==='waive'&&actor.role!=='owner')fail('owner_required',403);
  const requestOwner='review:'+owner,fingerprint=hash([owner,id,mode,note,body.token]),prior=()=>S.q.get('SELECT fingerprint,result FROM arena_requests WHERE owner=? AND request_id=?',requestOwner,requestId);
  const replay=row=>{if(row.fingerprint!==fingerprint)fail('request_conflict');return JSON.parse(row.result);};
  const cached=prior();if(cached)return replay(cached);
  const x=locate(body),match=await fresh(x);
  return S.tx(()=>{admin();const duplicate=prior();if(duplicate)return replay(duplicate);const cur=locate(body),d=details(cur,actor,match);
   if(!d.sourceVerified)fail('review_result_changed');if(d.token!==body.token)fail('review_changed_refresh');if(mode==='apply'&&!d.canApply)fail('insufficient_for_correction');
   const result=R.reconcile(cur.state,cur.pick,match,{A:engine(),now:now(),resolution:{waive:mode==='waive',note,actor:actor.id,actorName:actor.name},audit:(type,data)=>S.audit(type,{owner:cur.owner,...data})});
   if(!result?.applied)fail('review_not_confirmed');save(cur.owner,cur.state);
   const response={status:'resolved',owner:cur.owner,matchId:cur.id,balance:cur.state.balance,tickets:cur.state.tickets,adjustment:result.adjustment};
   S.q.run('INSERT INTO arena_requests VALUES(?,?,?,?,?)',requestOwner,requestId,fingerprint,JSON.stringify(response),now());S.audit('arena.review.resolved',{owner:cur.owner,matchId:cur.id,actor:actor.id,...result.adjustment});return response;
  });
 }
 return {handle};
}
module.exports={createResultReview};
