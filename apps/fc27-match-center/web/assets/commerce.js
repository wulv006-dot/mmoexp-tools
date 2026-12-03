(function () {
  'use strict';
  var products = [
    { id: 'fc', sport: 'soccer', title: 'FC 27 Coins', image: 'https://assets.mmoexp.com/images/202609/16eef8c532e9bf0d3c2825538b8c6906d9652432.svg', href: 'https://www.mmoexp.com/Fc-27/Coins.html', action: 'Shop FC Coins', tag: 'FC 27' },
    { id: 'nba', sport: 'basketball', title: 'NBA 2K27 VC', image: 'https://www.mmoexp.com/mmoexp-v250528/images/ball/1329.jpg', href: 'https://www.mmoexp.com/Nba-2k27/Vc.html', action: 'Shop NBA 2K27 VC', tag: 'NBA 2K27' },
    { id: 'ncaaf', sport: 'ncaaf', title: 'NCAA Football', image: 'assets/ad-ncaaf.png', href: 'https://www.mmoexp.com/', action: 'Shop NCAA Football', tag: 'COLLEGE FOOTBALL' },
    { id: 'nfl', sport: 'nfl', title: 'NFL', image: 'assets/ad-nfl.png', href: 'https://www.mmoexp.com/', action: 'Shop NFL', tag: 'PRO FOOTBALL' }
  ];
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function safeURL(v) { if (typeof v !== 'string' || !v.trim()) return ''; try { var u = new URL(v.replace(/^\/assets\//,'assets/'),location.href); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch(e) { return ''; } }
  var defaults = products;
  var host = document.getElementById('shop-products');
  if (!host) return;
  var originalParent = host.parentNode, originalNext = host.nextSibling;
  var originalGrid, originalAds, lastMobileState, previous;
  function draw() {
  var settings = (P2.Cfg.data && P2.Cfg.data.ads) || {};
  if (Array.isArray(settings)) settings = Object.fromEntries(settings.map(function(x) { return [x.id, x]; }));
  var signature=JSON.stringify(settings);
  if(signature===previous)return;
  previous=signature;
  products = defaults.map(function(p) {
    var conf = settings[p.id] || {};
    var desktopImage = safeURL(conf.imageUrl) || (['ncaaf', 'nfl'].includes(p.id) ? p.image : '');
    var mobileImage = safeURL(conf.mobileImageUrl);
    return Object.assign({}, p, { showTextPC: conf.showTextPC === true, showTextMobile: conf.showTextMobile !== false, kicker: conf.kicker == null ? 'MMOEXP · GAME STORE' : String(conf.kicker), buttonText: conf.buttonText == null ? 'SHOP NOW' : String(conf.buttonText), enabled: conf.enabled !== false, title: conf.title || p.title,
      href: safeURL(conf.href) || p.href, customImage: desktopImage || mobileImage, mobileImage: mobileImage, removed: conf.deleted === true });
  }).filter(function(p) { return p.enabled && !p.removed; });
  var league = new URLSearchParams(location.search).get('league');
  var lg = league && P2.leagueById(league);
  var list = products;
  if (!list.length) { host.hidden = true; return; }
  host.hidden=false;
  host.classList.add('ad-placement');
  host.innerHTML = window.mcMarkup('<div class="ad-label">MMOEXP · GAME STORE</div><div class="ad-grid">' + list.map(function(p) {
    if (p.customImage) return '<a class="ad-banner ad-custom ad-' + p.id + ' ' + (p.mobileImage ? 'ad-has-mobile' : 'ad-no-mobile') + (p.showTextPC ? ' ad-copy-pc' : '') + (p.showTextMobile ? '' : ' ad-copy-mobile-off') + '" href="' + esc(p.href) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(p.title) + '"><picture class="ad-picture">' + (p.mobileImage ? '<source media="(max-width:1659px)" srcset="' + esc(p.mobileImage) + '">' : '') + '<img class="ad-custom-image" src="' + esc(p.customImage) + '" alt="' + esc(p.title) + '" decoding="async" loading="lazy"></picture><span class="ad-mobile-copy"><span class="ad-mobile-kicker">' + esc(p.kicker) + '</span><strong>' + esc(p.title) + '</strong><span class="ad-mobile-cta">' + esc(p.buttonText) + '</span></span></a>';
    return '<a class="ad-banner ad-' + p.id + '" href="' + esc(p.href) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(p.action) + ' on MMOEXP"><span class="ad-brand">MMOEXP<span>MAX MY ONLINE EXP</span></span><span class="ad-art">' + (p.image ? '<img src="' + esc(safeURL(p.image)) + '" alt="' + esc(p.title) + '" decoding="async">' : '<span class="ad-sport-emblem" aria-hidden="true">' + esc(p.id === 'ncaaf' ? 'NCAA' : 'NFL') + '</span>') + '</span><span class="ad-message"><span class="ad-sport">' + esc(p.tag) + '</span><strong>' + esc(p.title) + '</strong><span class="ad-line">SHOP GAME<br>CURRENCY</span></span><span class="ad-cta">SHOP NOW <span aria-hidden="true">↗</span></span><span class="ad-foot">GAME CURRENCY · MMOEXP.COM</span></a>';
  }).join('') + '</div>');
  originalGrid = host.querySelector('.ad-grid');
  originalAds = Array.from(originalGrid.querySelectorAll('.ad-banner'));
  lastMobileState = null;
  placeAdsByViewport();
  }
  draw();
  window.addEventListener('mc:public-config',draw);
  function placeAdsByViewport() {
    var isMobile = window.matchMedia('(max-width:1659px)').matches;
    if (isMobile === lastMobileState) return;
    lastMobileState = isMobile;
    if (!originalAds?.length) return;
    if (isMobile) {
      originalGrid.replaceChildren(...originalAds);
      var main = host.closest('main') || document.querySelector('main');
      if (main) {
        main.appendChild(host);
      }
    } else {
      originalAds.forEach(function(ad) { originalGrid.appendChild(ad); });
      if (originalParent) {
        originalParent.insertBefore(host, originalNext && originalNext.parentNode === originalParent ? originalNext : null);
      }
    }
  }
  placeAdsByViewport();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){lastMobileState=null;placeAdsByViewport();},{once:true});
  var adViewport = window.matchMedia('(max-width:1659px)');
  if (adViewport.addEventListener) adViewport.addEventListener('change', placeAdsByViewport);
  else if (adViewport.addListener) adViewport.addListener(placeAdsByViewport);
})();
