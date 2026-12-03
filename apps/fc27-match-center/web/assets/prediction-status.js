(function(g){'use strict';
 const amount=p=>Math.max(0,Number(p.payout??(p.mode==='ticket'?p.rewardCoins:Number(p.stake)*2))||0);
 function phase(p,now=Date.now()){
  if(p.settlementReview||p.resultCandidate||p.sourceStatus==='revoked'&&!p.settled)return 'review';
  if(p.status==='void')return 'refunded';
  if(p.settled)return p.won?'won':'lost';
  if(p.sourceError||['postponed','suspended','interrupted','delayed'].includes(p.sourceStatus))return 'waiting';
  if(p.sourceState==='in')return 'live';
  if(p.sourceState==='post'||p.sourceCompleted)return 'settling';
  if(Number(p.lockAt)>now)return 'upcoming';
  const kickoff=Date.parse(p.date||p.kickoff||'')||Number(p.lockAt)+1800000;
  return kickoff>now?'locked':p.sourceState==='pre'?'waiting':'settling';
 }
 function describe(p,now=Date.now()){
  if(p.settlementReview)return {kind:'pending',title:'Result correction pending',text:'The result changed. Previously used rewards or refunded tickets require review; your balance will not go below zero.'};
  if(p.resultCandidate)return {kind:'pending',title:'Result being rechecked',text:'A changed result is being verified before rewards or tickets are adjusted.'};
  if(p.sourceStatus==='revoked'&&!p.settled)return {kind:'pending',title:'Result withdrawn',text:'The previous result was withdrawn. Waiting for an official result.'};
  if(p.status==='void')return {kind:'void',title:'Match cancelled',text:p.mode==='ticket'?'1 prediction ticket returned.':'Your previous commitment was returned.'};
  if(p.settled){
   if(!p.won)return {kind:'lost',title:'Incorrect prediction',text:'No reward this time. Your reward coins are unchanged.'};
   return {kind:'won',title:'Correct prediction',text:'Reward received · +'+amount(p).toLocaleString('en-US')+' coins',amount:amount(p)};
  }
  if(p.sourceError)return {kind:'pending',title:'Result delayed',text:'Your pick is saved. Waiting for a confirmed final result.'};
  if(p.sourceStatus==='postponed')return {kind:'pending',title:'Match postponed',text:'Your pick is saved. Waiting for the rearranged match.'};
  if(['suspended','interrupted'].includes(p.sourceStatus))return {kind:'pending',title:'Match interrupted',text:'Your pick is saved. Waiting for play to resume or an official decision.'};
  if(p.sourceStatus==='delayed')return {kind:'pending',title:'Match delayed',text:'Your pick is saved. Waiting for the match to start.'};
  if(phase(p,now)==='live')return {kind:'pending',title:'In progress',text:'Your pick is locked. Follow the live score; rewards are added after the final result is confirmed.'};
  if(phase(p,now)==='locked')return {kind:'pending',title:'Locked · Awaiting kick-off',text:'Predictions close 30 minutes before kick-off. Your saved pick is ready for the match.'};
  if(phase(p,now)==='waiting')return {kind:'pending',title:'Awaiting match update',text:'Your pick is saved. The score provider has not confirmed that play has started.'};
  return Number(p.lockAt)>now
   ?{kind:'saved',title:'Not started',text:'1 ticket used · You can change your pick for free before predictions close.'}
   :{kind:'pending',title:'Awaiting settlement',text:'Your pick is locked. Rewards follow the confirmed final result.'};
 }
 function status(p,now=Date.now()){return {...describe(p,now),phase:phase(p,now)};}
 function receipt(result,pick,tickets){
  const edited=!!result.edited,unchanged=result.changed===false;
  return {title:unchanged?'Prediction unchanged':edited?'Prediction updated':'Prediction saved',
   option:pick.option,ticketCost:edited||unchanged?0:1,
   text:unchanged?'This is already your saved pick. No additional ticket used.':edited?'Your new pick is saved. No additional ticket used.':'Your pick is saved. 1 prediction ticket used.',
   tickets:Math.max(0,Number(tickets)||0)};
 }
 const api={status,phase,receipt};g.PredictionStatus=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
