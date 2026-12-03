/* Same-origin UI bridge only. Identity always comes from the account server. */
(function(g){'use strict';if(document.head.dataset.mcHostHeader!=='external')return;
 document.documentElement.dataset.mainSiteHeader='external';
 var css=document.createElement('link');css.rel='stylesheet';css.href='assets/host-integration.css';document.head.appendChild(css);
 var framed=g.parent!==g;
 function tell(type,data){if(framed)g.parent.postMessage(Object.assign({channel:'mmoexp-match-center',type:type},data||{}),location.origin);}
 async function refresh(){if(g.ArenaAuth)await g.ArenaAuth.refresh({force:true});}
 g.MatchHost={enabled:true,login:function(){if(!framed)return false;tell('login-request',{returnTo:location.pathname+location.search+location.hash});return true;},refresh:refresh};
 g.addEventListener('message',function(e){if(e.origin!==location.origin||e.source!==g.parent||!e.data||e.data.channel!=='mmoexp-match-center'||e.data.type!=='session-changed')return;refresh().catch(function(){});});
 g.addEventListener('mmoexp:session-changed',function(){refresh().catch(function(){});});
 var pending=false;function height(){if(pending)return;pending=true;requestAnimationFrame(function(){pending=false;tell('height',{height:Math.ceil(document.body.getBoundingClientRect().height)});});}
 g.addEventListener('load',function(){if(g.ResizeObserver)new ResizeObserver(height).observe(document.body);height();});
})(window);
