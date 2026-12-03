(function(){
 var viewport=matchMedia('(max-width:1020px)');
 function place(){
  var hero=document.querySelector('#hero.match-hero'),node=document.querySelector('.match-points-balance'),side=document.querySelector('.match-layout>aside');
  if(!hero||!node||!side)return;
  if(viewport.matches){if(node.nextElementSibling!==hero)hero.before(node);node.classList.add('is-above-match');}
  else{if(node.parentElement!==side)side.append(node);node.classList.remove('is-above-match');}
 }
 function update(){
  place();
  var node=document.getElementById('match-points-value');if(!node||!window.ArenaStore)return;
  var state=ArenaStore.read(),balance=state?Number(state.balance):Number(ArenaStore.rules().guest);
  node.textContent=Number.isFinite(balance)?Math.max(0,balance).toLocaleString('en-US'):'—';
  var ticket=document.getElementById('match-tickets-summary');
  if(!ticket){ticket=document.createElement('div');ticket.id='match-tickets-summary';ticket.style.cssText='width:100%;font-size:12px;line-height:1.7;padding-top:10px;border-top:1px solid var(--line);margin-top:10px';node.parentElement.style.flexWrap='wrap';node.parentElement.append(ticket);}
  var text=state&&state.verified?(state.tickets||0)+' prediction tickets · Correct pick: +'+(ArenaStore.rules().correctCoins??20)+' coins':'Sign in to predict · Get your first free ticket';
  if(ticket.textContent!==text)ticket.textContent=text;
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',update);else update();
 window.addEventListener('arena:changed',update);
 window.addEventListener('arena:rules',update);
 window.addEventListener('storage',update);
 window.addEventListener('pageshow',update);
 viewport.addEventListener('change',place);
})();
