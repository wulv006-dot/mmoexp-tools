(function(g){'use strict';
 const states={account:{ok:null,at:0,pending:true},scores:g.__scoreSync||{ok:null,at:0,pending:true}};
 function text(s){if(navigator.onLine===false)return 'Offline · Saved data';if(s.pending)return s.ok===false?'Reconnecting…':'Updating…';if(s.ok===false)return 'Update delayed · Saved data';if(!s.at)return 'Waiting for first update';const age=Math.max(0,Math.floor((Date.now()-s.at)/1000));return age<15?'Updated just now':age<60?'Updated '+age+'s ago':'Updated '+Math.floor(age/60)+'m ago';}
 function mount(parent,channel,dot=false){if(!parent)return;let el=parent.querySelector('[data-sync-channel="'+channel+'"]');if(!el){el=document.createElement('span');el.dataset.syncChannel=channel;el.className=dot?'sync-indicator':'sync-inline';el.setAttribute('aria-live','off');if(dot)el.setAttribute('role','img');parent.append(el);}return el;}
 function paint(){if(!document.body)return;
  mount(document.querySelector('.fixture-filter-popover>summary'),'scores',true);
  const freshness=document.querySelector('.fixture-freshness');if(freshness)freshness.dataset.syncChannel='scores';
  mount(document.querySelector('#hero .mh-league'),'scores');mount(document.querySelector('.list-toolbar')||document.getElementById('list-title')?.parentElement,'scores');
  mount(document.querySelector('.account-head>div>p'),'account');mount(document.querySelector('.reward-store-head>div'),'account');
  document.querySelectorAll('[data-sync-channel]').forEach(el=>{const s=states[el.dataset.syncChannel],label=text(s),state=navigator.onLine===false||s.ok===false?'delayed':s.pending?'updating':'ready';if(el.dataset.syncState!==state)el.dataset.syncState=state;if(el.title!==label)el.title=label;if(el.classList.contains('sync-indicator')){if(el.getAttribute('aria-label')!==label)el.setAttribute('aria-label',label);}else if(el.textContent!==label)el.textContent=label;});
 }
 g.ExperienceSync={set(channel,patch){if(!states[channel])return;states[channel]={...states[channel],...patch};paint();},state:channel=>({...states[channel]})};
 let queued=false;const queue=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;paint();});};new MutationObserver(queue).observe(document.body,{childList:true,subtree:true});
 g.addEventListener('offline',paint);g.addEventListener('online',()=>{for(const key of Object.keys(states))states[key].pending=true;paint();});setInterval(paint,5000);paint();
})(window);
