/* The board is the one request this page cannot do without, so it starts here —
   before a single asset has been downloaded — instead of after three scripts
   have parsed and a config round trip has finished. core.js adopts this
   response when the days and competitions match what it was about to ask for,
   and asks for itself when they do not. */
(function () {
  try {
    if (!window.fetch || !window.URLSearchParams) return;
    var PATHS = ['soccer/eng.1', 'soccer/esp.1', 'soccer/ita.1', 'soccer/ger.1',
      'soccer/fra.1', 'soccer/por.1', 'soccer/ned.1', 'soccer/uefa.champions', "soccer/uefa.europa","soccer/uefa.europa.conf","soccer/eng.fa","soccer/esp.copa_del_rey","soccer/eng.league_cup","soccer/ger.dfb_pokal","soccer/ita.coppa_italia","soccer/fra.coupe_de_france","soccer/usa.1","soccer/uefa.nations","soccer/ksa.1","soccer/uefa.euro","soccer/conmebol.america","soccer/fifa.world","soccer/esp.super_cup","soccer/eng.charity","soccer/ita.super_cup","soccer/ger.super_cup","soccer/fra.super_cup", 'basketball/nba',
      'football/nfl', 'football/college-football', 'baseball/mlb'];
    var q = new URLSearchParams(location.search);
    var raw = String(q.get('d') || '');
    var base = /^(\d{4})(\d{2})(\d{2})$/.test(raw)
      ? new Date(+raw.slice(0, 4), +raw.slice(4, 6) - 1, +raw.slice(6, 8))
      : new Date();
    var key = function (dt) {
      return '' + dt.getFullYear() + ('0' + (dt.getMonth() + 1)).slice(-2) + ('0' + dt.getDate()).slice(-2);
    };
    var at = function (n) { var x = new Date(base); x.setDate(x.getDate() + n); return key(x); };
    /* the fixture list shows one day and pads a day either side; the home
       board looks one behind and three ahead */
    var days = /sports\.html$/.test(location.pathname)
      ? [at(0), at(-1), at(1)]
      : [at(-1), at(0), at(1), at(2)];
    var url = window.__MC_BASE+'/api/board?p=' + encodeURIComponent(PATHS.join(',')) +
      '&d=' + encodeURIComponent(days.join(','));
    window.__BOARD = {
      days: days.slice().sort().join(','),
      paths: PATHS,
      at: Date.now(),
      res: fetch(url, { headers: { Accept: 'application/x-ndjson' } }).catch(function () { return null; })
    };
  } catch (e) { /* the page asks for itself */ }
})();
