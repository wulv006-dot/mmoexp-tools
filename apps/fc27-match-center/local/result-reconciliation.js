'use strict';
const REVIEW_MS=300000,CONFIRM_MS=30000;
function outcome(match){
 if(match.voided)return {kind:'void',reason:'Match cancelled'};
 if(match.completed&&!match.postponed&&!match.interrupted&&!match.revoked)return match.result==='Draw'&&!match.hasDraw?{kind:'void',reason:'No supported winning outcome'}:{kind:'settled',result:match.result};
 if(match.postponed||match.interrupted||match.revoked||['pre','in'].includes(match.state))return {kind:'pending'};
 return {kind:'unknown'};
}
function current(p){return p.settled?(p.status==='void'?{kind:'void'}:{kind:'settled',result:p.result}):{kind:'pending'};}
const key=o=>JSON.stringify([o.kind,o.result||'']);
function amounts(p,o){if(o.kind==='void')return {coins:p.mode==='ticket'?0:Number(p.stake)||0,tickets:p.mode==='ticket'?1:0,won:false};const won=o.kind==='settled'&&p.option===o.result;return {coins:won?(p.mode==='ticket'?Number(p.rewardCoins)||0:(Number(p.stake)||0)*2):0,tickets:0,won};}
function metadata(p,m){if(m.homeScore==null||m.awayScore==null)return;const score={home:String(m.homeScore),away:String(m.awayScore)};if(m.homeShootoutScore!=null&&m.awayShootoutScore!=null)score.penalties={home:String(m.homeShootoutScore),away:String(m.awayShootoutScore)};p.finalScore=score;if(m.resultBasis)p.resultBasis=m.resultBasis;}
function reconcile(state,pick,match,{A,now,audit=()=>{},resolution=null}){
 const next=outcome(match),old=current(pick);pick.resultReviewAt=now+REVIEW_MS;
 if(['pre','in','post'].includes(match.state))pick.sourceState=match.state;
 pick.sourceCompleted=match.completed===true;
 if(next.kind==='unknown')return;
 const same=key(old)===key(next);
 if(same){
  delete pick.resultCandidate;delete pick.settlementReview;
  if(next.kind!=='pending'){const before=JSON.stringify(pick.finalScore);metadata(pick,match);if(before&&before!==JSON.stringify(pick.finalScore))audit('arena.score.corrected',{matchId:pick.id,league:pick.league,score:pick.finalScore});}
  else {pick.sourceStatus=match.disruption||(match.revoked?'revoked':match.interrupted?'interrupted':match.postponed?'postponed':'awaiting_result');if(Number.isFinite(match.lockAt)){pick.lockAt=match.lockAt;if(match.date)pick.date=match.date;}}
  return;
 }
 // First settlement of a never-finalized prediction keeps the existing engine rules.
 if(!pick.settled&&!pick.settlementRevision){
  if(next.kind==='void')A.voidMatch(state,pick.id,next.reason,now);
  else if(next.kind==='settled')A.settleMatch(state,pick.id,next.result,now);
  metadata(pick,match);return;
 }
 const fingerprint=key(next),candidate=pick.resultCandidate;
 if(!candidate||candidate.fingerprint!==fingerprint){pick.resultCandidate={fingerprint,firstAt:now,lastAt:now,confirmations:1};pick.resultReviewAt=now+CONFIRM_MS;return;}
 if(resolution){if(!pick.settlementReview||pick.settlementReview.fingerprint!==fingerprint||candidate.confirmations<2)throw Error('review_not_confirmed');}
 else {if(now-candidate.lastAt<CONFIRM_MS){pick.resultReviewAt=candidate.lastAt+CONFIRM_MS;return;}candidate.lastAt=now;candidate.confirmations++;}
 const before=amounts(pick,old),after=amounts(pick,next);
 // Actual paid amounts are authoritative for old settlements, including legacy stakes.
 if(old.kind==='settled')before.coins=Number(pick.payout)||0;
 const coins=after.coins-before.coins,tickets=after.tickets-before.tickets;
 if((state.balance+coins<0||(state.tickets||0)+tickets<0)&&!resolution?.waive){
  const fresh=!pick.settlementReview||pick.settlementReview.fingerprint!==fingerprint;
  pick.settlementReview={fingerprint,from:old,to:next,coins,tickets,reason:'Previously used reward coins or refunded ticket require reconciliation',checkedAt:new Date(now).toISOString()};
  if(fresh)audit('arena.result.review',{matchId:pick.id,league:pick.league,coins,tickets});
  return;
 }
 const appliedCoins=resolution?.waive?Math.max(coins,-state.balance):coins,appliedTickets=resolution?.waive?Math.max(tickets,-(state.tickets||0)):tickets;
 const revision=(pick.settlementRevision||0)+1,adjustment={revision,at:new Date(now).toISOString(),expectedCoins:coins,expectedTickets:tickets,appliedCoins,appliedTickets,waivedCoins:appliedCoins-coins,waivedTickets:appliedTickets-tickets,mode:resolution?(resolution.waive?'waive':'apply'):'automatic',actor:resolution?.actor||null,actorName:resolution?.actorName||null,reason:resolution?.note||''};
 const note=(pick.label||pick.id)+' · Result correction #'+revision+' · '+(next.result||next.kind)+(resolution?' · '+resolution.note+' · Waived coins '+adjustment.waivedCoins+', tickets '+adjustment.waivedTickets:'');
 state.balance+=appliedCoins;state.tickets=(state.tickets||0)+appliedTickets;state.score=Math.max(0,(state.score||0)+(after.won?1:0)-(before.won?1:0));
 A.log(state,'settlement_correction',appliedCoins,note);if(appliedTickets||adjustment.waivedTickets)A.ticketLog(state,'match_refund_correction',appliedTickets,note,now);
 (pick.settlementAdjustments||(pick.settlementAdjustments=[])).push(adjustment);
 pick.settlementRevision=revision;pick.settled=next.kind!=='pending';pick.won=after.won;pick.payout=after.coins;
 pick.status=next.kind==='void'?'void':next.kind==='pending'?'pending':after.won?'won':'lost';
 delete pick.result;delete pick.voidReason;delete pick.settledAt;delete pick.resultCandidate;delete pick.settlementReview;
 if(next.kind==='settled')pick.result=next.result;
 if(next.kind==='void')pick.voidReason=next.reason;
  if(pick.settled){pick.settledAt=new Date(now).toISOString();metadata(pick,match);}else {delete pick.finalScore;pick.sourceStatus=match.disruption||(match.revoked?'revoked':match.interrupted?'interrupted':match.postponed?'postponed':'awaiting_result');pick.resultReviewAt=0;}
 audit('arena.result.corrected',{matchId:pick.id,league:pick.league,from:old,to:next,...adjustment});
 return {applied:true,adjustment};
}
module.exports={reconcile,outcome,key,REVIEW_MS,CONFIRM_MS};
