/* Public settings for the stand-alone static front end.
   This contains only site-wide presentation settings, never visitor data,
   admin credentials, or the local database. */
(function (global) {
  'use strict';
  var P2 = global.P2;
  if (!P2 || !P2.Cfg) return;
  if (!P2.Cfg.data) P2.Cfg.write(14, {
    announce: { on: false, text: '', level: 'info' },
    vote: { open: true, guest: true },
    leagues: ['eng-1','esp-1','ita-1','ger-1','fra-1','por-1','ned-1','uefa-champions','nba','nfl','college-football','mlb'],
    theme: 'light',
    pollSec: 5,
    ads: {
      fc: { enabled: true, deleted: false, title: 'FC 27 Coins', imageUrl: 'assets/uploads/ad-mw01mccx-9bf3bafcf266.png', mobileImageUrl: 'assets/uploads/ad-fc-mobile-v2.png', href: 'https://www.mmoexp.com/Fc-27/Coins.html' },
      nba: { enabled: true, deleted: false, title: 'NBA 2K27 VC', imageUrl: 'assets/uploads/ad-mw01mhdp-b274d5acab85.png', mobileImageUrl: 'assets/uploads/ad-nba-mobile-v2.png', href: 'https://www.mmoexp.com/Nba-2k27/Vc.html' },
      ncaaf: { enabled: true, deleted: false, title: 'NCAA Football', imageUrl: 'assets/uploads/ad-mw01ph4z-929432070604.png', mobileImageUrl: 'assets/uploads/ad-ncaaf-mobile-v2.png', href: 'https://www.mmoexp.com/' },
      nfl: { enabled: true, deleted: false, title: 'NFL', imageUrl: 'assets/uploads/ad-mw01t0vx-855f169ead78.png', mobileImageUrl: 'assets/uploads/ad-nfl-mobile-v2.png', href: 'https://www.mmoexp.com/' }
    },
    hero: {},
    footer: {}
  });
  // Static hosting keeps its bundled settings; a running backend owns live settings.
  if (global.__STATIC_FRONTEND) return;
  function paintAnnouncement() {
    var bar=document.querySelector('.announce'),ann=P2.Cfg.announce(),top=document.querySelector('.topbar');
    if(!ann){if(bar)bar.remove();return;}
    if(!top)return;
    if(!bar){bar=document.createElement('div');top.parentNode.insertBefore(bar,top);}
    bar.className='announce '+ann.level;
    bar.innerHTML=window.mcMarkup('<div class="wrap"><span class="a-ico" aria-hidden="true">📣</span><span class="announcement-text"></span></div>');
    bar.querySelector('.announcement-text').textContent=ann.text;
    bar.setAttribute('role','status');
  }
  async function syncSettings(){
    try{
      var response=await fetch(window.__MC_BASE+'/api/rpc/site_config_public',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok)return;
      var config=await response.json();if(!config||!config.data)return;
      P2.Cfg.write(config.version,config.data);paintAnnouncement();
      global.dispatchEvent(new Event('mc:public-config'));
    }catch(e){/* Retain the last successfully loaded settings while offline. */}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',syncSettings,{once:true});else syncSettings();
  global.addEventListener('focus',syncSettings);
  setInterval(function(){if(!document.hidden)syncSettings();},30000);
})(window);
