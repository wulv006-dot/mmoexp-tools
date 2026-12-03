(function(global){
 'use strict';
 const S=global.ArenaStore,esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function records(){return ((S.read()||{}).picks||[]).slice().reverse();}
 const same=(p,id,league)=>String(p.id)===String(id)&&(!league||!p.league||p.league===league);
 const icons={saved:'✓',pending:'◷',won:'✓',lost:'−',void:'↩'};
 const htmlCache=new Map();
 function fill(node,html){if(!node)return;let normalized=htmlCache.get(html);if(normalized===undefined){const template=document.createElement('template');template.innerHTML=window.mcMarkup(html);normalized=template.innerHTML;if(htmlCache.size>100)htmlCache.clear();htmlCache.set(html,normalized);}if(node.innerHTML!==normalized)node.innerHTML=window.mcMarkup(normalized);}
 function row(p){
  const href=global.AccountModel?global.AccountModel.matchHref(p):'sports.html',status=PredictionStatus.status(p);
  return '<a class="arena-prediction-row" href="'+esc(href)+'"><b>'+esc(p.label)+'</b><span>'+esc(p.option)+' · '+(p.mode==='ticket'?'1 prediction ticket':'Previous prediction')+'</span><small class="prediction-row-status is-'+status.kind+'"><span aria-hidden="true">'+icons[status.kind]+'</span>'+esc(status.title)+'</small><small class="prediction-row-detail">'+esc(status.text)+'</small></a>';
 }
 function feedback(host,pick,before){
  let note=host.querySelector(':scope > .arena-prediction-status');if(!pick){if(note)note.remove();return;}
  const status=PredictionStatus.status(pick);
  if(!note){note=document.createElement('div');note.setAttribute('aria-label','Prediction status');host.insertBefore(note,before||null);}
  const cls='arena-prediction-status prediction-feedback is-'+status.kind;if(note.className!==cls)note.className=cls;
  fill(note,'<span class="prediction-feedback-icon" aria-hidden="true">'+icons[status.kind]+'</span><div class="prediction-feedback-copy"><strong>'+esc(status.title)+'</strong><small>'+esc(status.text)+'</small>'+(status.kind==='won'?'<a href="account.html?tab=coins">View coin history</a>':'')+'</div>');
 }
 function paintCards(){
  const picks=records();document.querySelectorAll('.match[data-id]').forEach(card=>{
   const pick=picks.find(p=>same(p,card.dataset.id,card.dataset.league));
   const footer=Array.from(card.children).find(x=>x.querySelector('a[href*="match.html"]'));
   feedback(card,pick,footer);
  });
  const panel=document.getElementById('vote-panel');if(panel){const q=new URLSearchParams(location.search);feedback(panel,picks.find(p=>same(p,q.get('id'),q.get('league'))));}
 }
 function counts(picks,full){const total=new Set(picks.map(p=>p.league+'|'+p.id)).size,pending=picks.filter(p=>!p.settled&&p.status!=='void').length,correct=picks.filter(p=>p.settled&&p.won&&p.status!=='void').length;return total+' '+(total===1?'match':'matches')+' · '+pending+' pending'+(full?' · '+correct+' correct':'');}
 function paintMenu(menu){const picks=records();fill(menu,'<div class="arena-prediction-summary">'+counts(picks,false)+'</div>'+(picks.length?picks.map(row).join(''):'<div class="mp-empty">Sign in, collect free tickets and make your first prediction.</div>'));}
 function paintSidebar(){const picks=records(),box=document.getElementById('my-votes'),summary=document.getElementById('my-record'),clear=document.getElementById('mp-clear');if(clear)clear.hidden=true;fill(summary,counts(picks,true));if(summary)summary.title='Your predictions and settled results';fill(box,picks.length?picks.map(row).join(''):'Use 1 free prediction ticket per match. Correct picks earn reward coins.');}
 function paint(){paintCards();paintSidebar();const menu=document.getElementById('mypick-menu');if(menu&&!menu.hidden)paintMenu(menu);}
 let lastState=JSON.parse(JSON.stringify(S.read()||null)),noticeTimer;
 function notifyCredits(){const next=S.read(),credits=global.AccountModel?.newCredits(lastState,next)||[];lastState=JSON.parse(JSON.stringify(next||null));if(!credits.length)return;document.getElementById('arena-credit-notice')?.remove();clearTimeout(noticeTimer);const box=document.createElement('div');box.id='arena-credit-notice';box.className='arena-credit-notice';box.setAttribute('role','status');const amount=credits.reduce((n,p)=>n+Number(p.payout||0),0);box.innerHTML=window.mcMarkup('<div><strong>+'+amount.toLocaleString('en-US')+' reward coins received</strong><span>'+esc(credits.length===1?credits[0].label:credits.length+' predictions settled')+'</span></div><a href="account.html?tab=coins">View coin history</a><button type="button" aria-label="Dismiss reward notification">×</button>');box.querySelector('button').onclick=()=>box.remove();document.body.append(box);noticeTimer=setTimeout(()=>box.remove(),15000);}
 global.addEventListener('arena:changed',notifyCredits);
 global.ArenaPredictions={paint,paintMenu,paintSidebar};
 global.addEventListener('arena:changed',paint);global.addEventListener('storage',e=>{if(e.key===S.key)paint();});
 let queued=false;new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;paint();});}).observe(document.body,{childList:true,subtree:true});
 setInterval(()=>{if(!document.hidden)paint();},15000);paint();
})(window);
