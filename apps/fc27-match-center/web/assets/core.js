/* =========================================================
 *  core.js — shared site capabilities
 *  1) league catalog (NBA + Top-5 leagues + UCL)
 *  2) chrome (nav / footer)
 *  3) ESPN live data + concurrency control
 *  4) prediction models (log5 / Poisson)
 *  5) community vote store
 * ========================================================= */
(function (global) {
  'use strict';

  /* ---------------- sports ---------------- */
  const SPORTS = [
    { id: 'basketball', name: 'Basketball', icon: '🏀' },
    { id: 'soccer',     name: 'Football',   icon: '⚽' },
    { id: 'football',   name: 'NFL & NCAA', icon: '🏈' },
    { id: 'baseball',   name: 'Baseball',   icon: '⚾' },
  ];
  const sportById = id => SPORTS.find(s => s.id === id) || null;

  /* ---------------- league catalog ----------------
     [sport, espnPath, displayName, emoji fallback, tier, alias, colourLogo, monoLogo]
     ESPN ships two cuts of every competition badge: the colour one reads on
     white, the -dark one reads on a dark surface. Both are embedded and the
     stylesheet shows whichever matches the active theme.
     order matters: five European leagues, then the Champions League, NBA last
  ------------------------------------------------- */
  const CDN = 'https://a.espncdn.com/i/leaguelogos/soccer/';
  /* the last field is the IANA timezone of the place the competition is
     played in — the home ground of every club in the league. A Premier
     League fixture kicks off on London time, a LaLiga one on Madrid time,
     the NBA on Eastern time. ESPN never sends a timezone with an event,
     so this is the only way to show "19:00 BST" instead of "02:00 GMT+8". */
  const LG_DEF = [
    ["soccer","por.1","Primeira Liga","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/14.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/14.png","葡超","Europe/Lisbon"],
    ["soccer","ned.1","Eredivisie","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/11.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/11.png","荷甲","Europe/Amsterdam"],
    ['soccer', 'eng.1', 'Premier League', '🏴', 1, 'epl', CDN + '500/23.png', CDN + '500-dark/23.png', 'Premier League', 'Europe/London'],
    ['soccer', 'esp.1', 'LaLiga', '🇪🇸', 1, 'laliga', CDN + '500/15.png', CDN + '500-dark/15.png', 'LaLiga', 'Europe/Madrid'],
    ['soccer', 'ita.1', 'Serie A', '🇮🇹', 1, 'seriea', CDN + '500/12.png', CDN + '500-dark/12.png', 'Serie A', 'Europe/Rome'],
    ['soccer', 'ger.1', 'Bundesliga', '🇩🇪', 1, 'bundesliga', CDN + '500/10.png', CDN + '500-dark/10.png', 'Bundesliga', 'Europe/Berlin'],
    ['soccer', 'fra.1', 'Ligue 1', '🇫🇷', 1, 'ligue1', CDN + '500/9.png', CDN + '500-dark/9.png', 'Ligue 1', 'Europe/Paris'],
    ['soccer', 'uefa.champions', 'Champions League', '🏆', 1, 'ucl', CDN + '500/2.png', CDN + '500-dark/2.png', 'Champions League', 'Europe/Zurich'],
    ["soccer","uefa.europa","Europa League","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/2310.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2310.png","欧联杯","Europe/Zurich"],
    ["soccer","uefa.europa.conf","Conference League","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/20296.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/20296.png","欧协联","Europe/Zurich"],
    ["soccer","eng.fa","FA Cup","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/40.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/40.png","英格兰足总杯","Europe/London"],
    ["soccer","esp.copa_del_rey","Copa del Rey","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/80.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/80.png","西班牙国王杯","Europe/Madrid"],
    ["soccer","eng.league_cup","Carabao Cup","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/41.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/41.png","英格兰联赛杯","Europe/London"],
    ["soccer","ger.dfb_pokal","DFB-Pokal","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/2061.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2061.png","德国杯","Europe/Berlin"],
    ["soccer","ita.coppa_italia","Coppa Italia","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/2192.png","","意大利杯","Europe/Rome"],
    ["soccer","fra.coupe_de_france","Coupe de France","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/182.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/182.png","法国杯","Europe/Paris"],
    ["soccer","usa.1","MLS","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/19.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/19.png","美职联 MLS","America/New_York"],
    ["soccer","uefa.nations","UEFA Nations League","⚽",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/2395.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2395.png","欧国联","Europe/Zurich"],
    ["soccer","ksa.1","Saudi Pro League","🇸🇦",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/2488.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/2488.png","沙特职业联赛","Asia/Riyadh"],
    ["soccer","uefa.euro","UEFA Euro","🏆",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/74.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/74.png","欧洲杯","UTC"],
    ["soccer","conmebol.america","Copa América","🏆",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/83.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/83.png","美洲杯","UTC"],
    ["soccer","fifa.world","FIFA World Cup","🏆",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/4.png","https://a.espncdn.com/i/leaguelogos/soccer/500-dark/4.png","世界杯","UTC"],
    ["soccer","esp.super_cup","Spanish Super Cup","🏆",1,null,"https://a.espncdn.com/i/leaguelogos/soccer/500/431.png","https://a.espncdn.com/guid/f3ea21b4-d55a-317d-9e8e-6dfd6cd7963a/logos/default-dark.png","西班牙超级杯","UTC"],
    ["soccer","eng.charity","FA Community Shield","🏆",1,null,"assets/competitions/eng-charity.png","assets/competitions/eng-charity.png","英格兰社区盾杯","UTC"],
    ["soccer","ita.super_cup","Italian Super Cup","🏆",1,null,"https://a.espncdn.com/guid/9ac93c94-9f6b-4428-839d-1b8a5fdc7a6a/logos/default-dark.png","https://a.espncdn.com/guid/9ac93c94-9f6b-4428-839d-1b8a5fdc7a6a/logos/default-dark.png","意大利超级杯","UTC"],
    ["soccer","ger.super_cup","German Super Cup","🏆",1,null,"assets/competitions/ger-super_cup.png","assets/competitions/ger-super_cup.png","德国超级杯","UTC"],
    ["soccer","fra.super_cup","Trophée des Champions","🏆",1,null,"assets/competitions/fra-super_cup.png","assets/competitions/fra-super_cup.png","法国超级杯","UTC"],
    ['basketball', 'nba', 'NBA', '🏀', 1, 'nba',
      'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
      'https://a.espncdn.com/i/teamlogos/leagues/500-dark/nba.png', 'NBA', 'America/New_York'],
    /* the two American leagues that out-draw the NBA at home, plus the
       college game that owns Saturday — all three already live on the ESPN
       scoreboard endpoint, so they cost nothing beyond this line */
    ['football', 'nfl', 'NFL', '🏈', 1, 'nfl',
      'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
      'https://a.espncdn.com/i/teamlogos/leagues/500-dark/nfl.png', 'NFL', 'America/New_York'],
    ['football', 'college-football', 'NCAA Football', '🏈', 1, 'ncaaf', 'assets/competitions/college-football.png', 'assets/competitions/college-football.png', 'NCAA 大学橄榄球', 'America/New_York'],
    ['baseball', 'mlb', 'MLB', '⚾', 1, 'mlb',
      'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
      'https://a.espncdn.com/i/teamlogos/leagues/500-dark/mlb.png', 'MLB', 'America/New_York']
  ];

  const VERSUS_SPORTS = ['soccer', 'basketball', 'football', 'baseball', 'hockey', 'mma'];

  const LEAGUES = LG_DEF.map(([sport, path, name, flag, tier, alias, logo, logoDark, cn, tz]) => ({
    id: path.replace(/\./g, '-'),
    sport, path, name, cn: cn || name, flag, logo, logoDark, tier: tier || 2, alias: alias || null,
    versus: VERSUS_SPORTS.indexOf(sport) >= 0,
    tz: tz || 'UTC',
    provider: 'espn'
  }));

  const ALIAS = {};
  LEAGUES.forEach(l => { if (l.alias) ALIAS[l.alias] = l.id; });

  /* ---------------- time zones ----------------
     ESPN sends every kick-off as a UTC instant and files it under the
     competition's own local date, but it never says which timezone that
     local time is. Every league therefore carries the IANA zone of the
     country it is played in — the clock the supporters at the ground are
     looking at. A reader can override that default from the dropdown in
     the top bar; the choice is remembered per browser. */
  const TZ_KEY = 'p2pah_tz';
  const TZ_VENUE = 'venue';

  /* labels are the country / region only — the city is already implied by
     the zone id, and a "(Madrid)" tail only made the dropdown harder to scan.
     The four US zones keep their East/Central/Mountain/Pacific qualifier
     because "US" alone cannot tell them apart. */
  /* `flag` is an ISO 3166-1 alpha-2 code; the PNGs live in assets/flags/ so
     the dropdown needs no third-party image host at runtime. UTC borrows the
     UN mark — it is the one flag that stands for "no particular country". */
  /* The site covers only North American and European competitions (plus the
     South American slot the owner asked to keep), so the menu is trimmed to
     those regions: the six European leagues' home countries, the four US
     zones, Brazil, and UTC as the neutral fallback. */
  const TZ_OPTIONS = [
    { id: 'America/New_York', label: 'US Eastern', flag: 'us' },
    { id: 'America/Chicago', label: 'US Central', flag: 'us' },
    { id: 'America/Denver', label: 'US Mountain', flag: 'us' },
    { id: 'America/Los_Angeles', label: 'US Pacific', flag: 'us' },
    { id: 'Europe/London', label: 'UK', flag: 'gb' },
    { id: 'Europe/Madrid', label: 'Spain', flag: 'es' },
    { id: 'Europe/Rome', label: 'Italy', flag: 'it' },
    { id: 'Europe/Berlin', label: 'Germany', flag: 'de' },
    { id: 'Europe/Paris', label: 'France', flag: 'fr' },
    { id: 'Europe/Zurich', label: 'Switzerland', flag: 'ch' },
    { id: 'America/Sao_Paulo', label: 'Brazil', flag: 'br' },
    { id: 'Europe/Lisbon', label: 'Portugal', flag: 'pt' },
    { id: 'Europe/Bucharest', label: 'Romania', flag: 'ro' },
    { id: 'Europe/Moscow', label: 'Russia · Moscow', flag: 'ru' },
    { id: 'Asia/Dubai', label: 'UAE · Dubai', flag: 'ae' },
    { id: 'Australia/Sydney', label: 'Australia · Sydney', flag: 'au' },
    { id: 'Australia/Brisbane', label: 'Australia · Brisbane', flag: 'au' },
    { id: 'Australia/Adelaide', label: 'Australia · Adelaide', flag: 'au' },
    { id: 'Australia/Darwin', label: 'Australia · Darwin', flag: 'au' },
    { id: 'Australia/Perth', label: 'Australia · Perth', flag: 'au' },
    { id: 'UTC', label: 'UTC', flag: 'un' },
    { id: 'Asia/Tokyo', label: 'Japan', flag: 'jp' },
    { id: 'Asia/Seoul', label: 'South Korea', flag: 'kr' }
  ];

  /* The page opens on US Eastern: the NBA is the busiest competition on the
     site, so its home timezone is the least surprising default. "Match venue"
     stays in the dropdown for readers who prefer each fixture in its own
     local time, and an explicit choice is remembered. */
  const TZ_DEFAULT = 'America/New_York';

  let tzPref = TZ_DEFAULT;
  try {
    const saved = localStorage.getItem(TZ_KEY);
    if (saved && (saved === TZ_VENUE || TZ_OPTIONS.some(o => o.id === saved))) tzPref = saved;
  } catch (e) {}

  const Tz = {
    get pref() { return tzPref; },
    /** remember the reader's choice and let every open card know */
    set(v) {
      tzPref = v === TZ_VENUE || TZ_OPTIONS.some(o => o.id === v) ? v : TZ_DEFAULT;
      try { localStorage.setItem(TZ_KEY, tzPref); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('p2pah:tz')); } catch (e) {}
    },
    isVenue() { return tzPref === TZ_VENUE; }
  };

  /** the zone a fixture should be shown in: the reader's choice wins,
      otherwise the place the match is actually played */
  function tzFor(leagueId) {
    if (!Tz.isVenue()) return tzPref;
    const l = leagueById(leagueId);
    return (l && l.tz) || 'UTC';
  }

  /** the zone the match is played in, whatever the reader picked. ESPN
      files a fixture under this zone's calendar day, so it is also the
      day bucket the feed has to be asked for. */
  function tzVenue(leagueId) {
    const l = leagueById(leagueId);
    return (l && l.tz) || 'UTC';
  }

  /** "London", "New York" — the city half of an IANA id */
  function tzCity(tz) {
    const s = String(tz || 'UTC').split('/').pop() || 'UTC';
    return s.replace(/_/g, ' ');
  }

  const _tzFmt = {};
  function tzFmt(tz, opts) {
    const key = tz + '|' + JSON.stringify(opts);
    if (!_tzFmt[key]) {
      /* en-GB names the European zones (BST, CET, CEST); en-US names the
         American ones (EST, EDT) — mixing them up would show "GMT+1" where
         "BST" belongs */
      const locale = /^America\//.test(tz) ? 'en-US' : 'en-GB';
      _tzFmt[key] = new Intl.DateTimeFormat(locale, Object.assign({ timeZone: tz }, opts));
    }
    return _tzFmt[key];
  }
  function tzParts(iso, tz) {
    const f = tzFmt(tz, {
      hourCycle: 'h23', year: 'numeric', month: 'short', day: 'numeric',
      weekday: 'short', hour: '2-digit', minute: '2-digit'
    });
    const out = {};
    f.formatToParts(new Date(iso)).forEach(p => {
      if (p.type !== 'literal') out[p.type] = p.value;
    });
    return out;
  }
  /** "20:00" in the given zone */
  function fmtTimeIn(iso, tz) {
    if (!iso) return '--:--';
    const p = tzParts(iso, tz);
    return `${p.hour}:${p.minute}`;
  }
  /** "Oct 24, Fri" in the given zone */
  function fmtDateIn(iso, tz) {
    const p = tzParts(iso, tz);
    return `${p.month} ${p.day}, ${p.weekday}`;
  }
  /** "BST" / "EDT" / "GMT+8" */
  function tzAbbr(iso, tz) {
    const f = tzFmt(tz, { timeZoneName: 'short' });
    const p = f.formatToParts(new Date(iso)).find(x => x.type === 'timeZoneName');
    return p ? p.value : '';
  }
  /** "20261024" in the given zone — the calendar day a fixture belongs to */
  function dateKeyIn(iso, tz) {
    const f = tzFmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const p = f.formatToParts(new Date(iso));
    const g = t => (p.find(x => x.type === t) || {}).value || '';
    return `${g('year')}${g('month')}${g('day')}`;
  }
  /** "Oct 24, Fri" from a plain "20261024" key — no timezone involved */
  function fmtDateKey(key) {
    const s = String(key || '');
    if (!/^\d{8}$/.test(s)) return '';
    const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)));
    return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${WD[d.getUTCDay()]}`;
  }
  /** the reader's choice, spelled out for the UI */
  function tzPrefLabel() {
    if (Tz.isVenue()) return 'Match venue (auto)';
    const o = TZ_OPTIONS.find(x => x.id === tzPref);
    return o ? o.label : tzPref;
  }

  /** a short sentence describing which zone the kick-off times use */
  function tzSummary() {
    if (Tz.isVenue()) return 'Times in each match’s own time zone';
    const o = TZ_OPTIONS.find(x => x.id === tzPref);
    return o ? `Times in ${o.label}` : `Times in ${tzPref}`;
  }

  /* ---------------- finished matches ----------------
     A match does not vanish the instant the buzzer sounds, and two clocks
     run from the final whistle:

       · the front window — a quarter of an hour during which the result
         sits at the very top of the list, because that is the moment
         people are looking for it. After that it drops back to the later
         pages, where it waits out the rest of its half hour;
       · the half hour — once that is up the card leaves the live lists,
         but only there; browsing a past date has to keep showing every
         result, so the callers decide when this applies.

     ESPN states no finish time anywhere, so the timestamp is read from the
     match's own play-by-play: the last entry of that list carries the
     wall clock of the final whistle ("End of Game" for basketball,
     "… ends" for football). A match we watched finish carries our own
     observation, and kick-off plus a typical match length is the estimate
     of last resort. */
  /* A result stays on the live board for the same half hour it is kept in the
     data (see FINAL_KEEP_MS): owner's call — once the final whistle blows the
     card is what people came back to read, so it sits at the very front for
     the whole window instead of dropping to the back after a quarter of an
     hour and being cut off by the board's card cap. */
  const FINAL_TOP_MS = 30 * 60 * 1000;
  const FINAL_KEEP_MS = 30 * 60 * 1000;
  const FINAL_KEY = 'p2pah:fin:';
  const END_KEY = 'p2pah:end:';

  function _lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function _lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function _lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /** how long this sport normally runs, kick-off to final whistle */
  function matchSpanMs(m) {
    return (m && m.sport === 'basketball' ? 2.5 : 2.2) * 3600 * 1000;
  }

  /** when the match ended, as best we can tell.
      The play-by-play has the last word: it is the real final whistle.
      Our own observation comes next — we can only ever see it a moment
      after it happened, and an overtime game must never be pulled off the
      page while somebody is still reading it. Kick-off plus a typical
      match length is the estimate of last resort. */
  function finalEndAt(m) {
    if (!m) return 0;
    const known = Number(_lsGet(END_KEY + m.id)) || 0;
    const seen = Number(_lsGet(FINAL_KEY + m.id)) || 0;
    if (known || seen) return Math.max(known, seen);
    const start = new Date(m.date).getTime();
    return isFinite(start) ? start + matchSpanMs(m) : 0;
  }

  /** called the moment a match flips to "Final" under our eyes, so the
      timestamp survives a reload a minute later */
  function noteFinal(m) {
    if (!m || !m.id || m.state !== 'post') return;
    if (!_lsGet(FINAL_KEY + m.id)) _lsSet(FINAL_KEY + m.id, String(Date.now()));
  }

  /** true once the result has had its half hour on screen */
  function finalGone(m) {
    if (!m || m.state !== 'post') return false;
    const end = finalEndAt(m);
    if (!end) return false;
    const gone = Date.now() - end > FINAL_KEEP_MS;
    if (gone) _lsDel(FINAL_KEY + m.id);      // the marker has done its job
    return gone;
  }

  /** true while a finished match still belongs at the very top of the
      list — the quarter of an hour after the final whistle in which
      people come looking for the result */
  function finalTopAt(m) {
    if (!m || m.state !== 'post') return false;
    /* a match that kicked off long ago cannot be inside the window, and
       looking it up would mean a storage read for every old result on
       every timer tick */
    const start = new Date(m.date).getTime();
    if (isFinite(start) &&
        Date.now() - start > FINAL_TOP_MS + matchSpanMs(m) + 60 * 60 * 1000) return false;
    const end = finalEndAt(m);
    if (!end) return false;
    return Date.now() - end < FINAL_TOP_MS;
  }

  /** the order of the live lists: a result that has just landed stays at
      the very front for a quarter of an hour, live matches follow, the
      fixtures wait, and everything already finished waits at the back */
  function rankMatch(m) {
    if (!m) return 3;
    if (m.state === 'in') return 0;
    if (m.state === 'post') return finalTopAt(m) ? 1 : 3;
    return 2;
  }

  /** the wall clock of the final whistle, read from the match's own
      play-by-play. ESPN keeps no end-time field anywhere, but the last
      entry of the play list is stamped with the moment the game stopped.
      The answer is cached locally, because it never changes afterwards. */
  async function fetchMatchEnd(m) {
    if (!m || !m.id) return 0;
    const known = Number(_lsGet(END_KEY + m.id)) || 0;
    if (known) return known;
    const lg = leagueById(m.league);
    if (!lg) return 0;
    const cid = m.competitionId || m.id;
    const url = `${API_CORE_REST}${lg.sport}/leagues/${lg.path}/events/${m.id}` +
      `/competitions/${cid}/plays?pageSize=1&sort=desc`;
    try {
      const d = await getJSON(url, 0);
      const it = (d && d.items && d.items[0]) || null;
      const ts = it && it.wallclock ? Date.parse(it.wallclock) : 0;
      if (ts) { _lsSet(END_KEY + m.id, String(ts)); return ts; }
    } catch (e) { /* no play-by-play for this one — the estimate stands */ }
    return 0;
  }

  /** look up the real final-whistle time for the finished matches that are
      close enough to the front window for it to matter. An old result is
      left to the estimate: one extra request per match would be wasted. */
  async function hydrateEndTimes(list) {
    const now = Date.now();
    const need = (list || []).filter(m => {
      if (!m || m.state !== 'post') return false;
      if (_lsGet(END_KEY + m.id)) return false;
      const start = new Date(m.date).getTime();
      if (!isFinite(start)) return false;
      const guess = start + matchSpanMs(m);
      /* the estimate runs short for basketball, so the window is widened
         generously before a result counts as safely old */
      return now - guess < FINAL_TOP_MS + FINAL_KEEP_MS;
    });
    for (const m of need) { await fetchMatchEnd(m); }
  }

  /* ---------------- pagination ----------------
     A long fixture list is unreadable as one endless wall of cards, so
     the list is cut into pages of six — that is exactly two tidy rows on
     the home page's three-column grid, and three rows in the narrower
     Match Center column. The pager is shared by both pages so they
     always behave the same way. */
  const PAGE_SIZE = 6;

  /** the slice of `list` that page `page` shows */
  function pageSlice(list, page) {
    const n = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    const p = Math.min(Math.max(1, page || 1), n);
    return { items: list.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), page: p, pages: n };
  }

  /** the pager markup — Prev / "Page x of y" / Next */
  function pagerHTML(page, pages, total) {
    if (pages <= 1) {
      return `<div class="pager pager-solo">
        <span class="pg-info">${total} match${total === 1 ? '' : 'es'} on this page</span>
      </div>`;
    }
    const dis = c => c ? ' disabled' : '';
    return `<div class="pager">
      <button class="btn btn-ghost pg-btn" data-pg="prev" data-pg-to="${page - 1}"${dis(page <= 1)}>← Previous</button>
      <span class="pg-info">Page ${page} of ${pages} · ${total} match${total === 1 ? '' : 'es'}</span>
      <button class="btn btn-ghost pg-btn" data-pg="next" data-pg-to="${page + 1}"${dis(page >= pages)}>Next →</button>
    </div>`;
  }

  /** wire up a rendered pager; `go` receives the new page number */
  function bindPager(root, go) {
    $$('[data-pg]', root || document).forEach(b => {
      b.onclick = () => {
        const to = parseInt(b.dataset.pgTo, 10);
        if (isFinite(to)) go(to);
      };
    });
  }

  function leagueById(id) {
    const key = ALIAS[id] || id;
    return LEAGUES.find(l => l.id === key) || LEAGUES[0];
  }
  const leaguesBySport = sport => LEAGUES.filter(l => l.sport === sport);

  /* ---------------- site config ----------------
     The admin console writes one document that decides the announcement
     bar, the vote switch, which competitions are listed and how often live
     scores are polled. It is cached in localStorage so the first paint
     already matches what the owner chose, then re-read in the background:
     a newer version triggers exactly one reload (per version) instead of
     patching a half-rendered page. */
  const CFG_KEY = 'p2pah_site_cfg';
  const ALL_LEAGUE_IDS = LEAGUES.map(l => l.id);

  const Cfg = {
    data: null,
    version: 0,
    remote: null,
    read() {
      try {
        const raw = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
        if (raw && raw.data) { this.data = raw.data; this.version = raw.version || 0; }
      } catch (e) {}
      return this.data;
    },
    write(version, data) {
      this.version = version || 0;
      this.data = data || {};
      try { localStorage.setItem(CFG_KEY, JSON.stringify({ version: this.version, data: this.data })); } catch (e) {}
    },
    /** normalised shape — two configs with the same norm render the same */
    norm(d) {
      d = d || {};
      const a = d.announce || {}, v = d.vote || {};
      return JSON.stringify({
        announce: { on: !!a.on, text: String(a.text || '').trim(), level: a.level || 'info' },
        vote: { open: v.open !== false, guest: v.guest !== false },
        leagues: (Array.isArray(d.leagues) && d.leagues.length ? d.leagues : ALL_LEAGUE_IDS),
        featuredLeagues: Array.isArray(d.featuredLeagues) ? d.featuredLeagues : null,
        ads: d.ads || null,
        theme: d.theme === 'dark' ? 'dark' : 'light',
        pollSec: Number(d.pollSec) >= 5 && Number(d.pollSec) <= 60 ? Number(d.pollSec) : 5
      });
    },
    announce() {
      const a = (this.data && this.data.announce) || {};
      const text = String(a.text || '').trim();
      if (!a.on || !text) return null;
      return { text, level: ['info', 'warn', 'promo'].indexOf(a.level) >= 0 ? a.level : 'info' };
    },
    voteOpen() { const v = (this.data && this.data.vote) || {}; return v.open !== false; },
    /* whether a visitor may cast a ballot without an account —
       the owner flips this in the console; the server enforces the same
       flag, so a stale cache cannot slip a guest vote through */
    guestVote() { const v = (this.data && this.data.vote) || {}; return v.guest !== false; },
    pollSec() {
      const n = Number(this.data && this.data.pollSec);
      return n >= 5 && n <= 60 ? n : 5;
    },
    theme() { return (this.data && this.data.theme) === 'dark' ? 'dark' : 'light'; },
    /** pull the cloud copy once cloud.js has installed `remote` */
    async refresh() {
      if (!this.remote) return false;
      let r;
      try { r = await this.remote(); } catch (e) { return false; }
      if (!r || !r.data) return false;
      const changed = this.norm(r.data) !== this.norm(this.data);
      if (!changed) { this.version = r.version || this.version; return false; }
      this.write(r.version, r.data);
      let flag = null;
      try { flag = 'p2pah_cfg_' + r.version; } catch (e) {}
      let seen = false;
      try { seen = !!sessionStorage.getItem(flag); } catch (e) {}
      if (!seen && flag) {
        try { sessionStorage.setItem(flag, '1'); } catch (e) {}
        location.reload();
        return true;
      }
      return false;
    }
  };
  Cfg.read();

  /** competitions the owner left switched on, in the owner's order */
  function visibleLeagues() {
    const ids = (Cfg.data && Array.isArray(Cfg.data.leagues) && Cfg.data.leagues.length)
      ? Cfg.data.leagues : ALL_LEAGUE_IDS;
    const out = [];
    ids.forEach(id => {
      const l = LEAGUES.find(x => x.id === (ALIAS[id] || id));
      if (l && out.indexOf(l) < 0) out.push(l);
    });
    const order = ["eng-1","esp-1","ita-1","ger-1","fra-1","por-1","ned-1","usa-1","ksa-1","uefa-champions","uefa-europa","uefa-europa-conf","eng-fa","eng-league_cup","esp-copa_del_rey","ita-coppa_italia","ger-dfb_pokal","fra-coupe_de_france","eng-charity","esp-super_cup","ita-super_cup","ger-super_cup","fra-super_cup","fifa-world","uefa-euro","conmebol-america","uefa-nations","nba","nfl","college-football","mlb"];
    return (out.length ? out : LEAGUES.slice()).sort((a,b) => { const rank = id => { const i = order.indexOf(id); return i < 0 ? order.length : i; }; return rank(a.id)-rank(b.id); });
  }

  /** real competition badge. Always the -dark (white on transparent) cut, on
      the dark --icon-plate, which is the only combination that stays legible
      in both themes: ESPN ships Ligue 1 / Premier League / UCL as a black
      tile in the colour cut, and shrunken to 16–20px that reads as one solid
      blob (the colour cut of the UCL mark is literally a black square). */
  function leagueIcon(lg, cls) {
    if (!lg) return '';
    const c = cls || 'lg-ico';
    if (!lg.logo) return `<span class="flag">${esc(lg.flag)}</span>`;
    const fb = ` data-image-fallback="${esc(lg.flag)}"`;
    return `<span class="lg-badge"><img class="${c}" src="${esc(lg.logoDark || lg.logo)}" alt="" decoding="async"${fb}></span>`;
  }

  /* ---------------- utilities ---------------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function fmtTime(iso) {
    if (!iso) return '--:--';
    const d = new Date(iso);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtDate(iso) {
    const d = new Date(iso);
    return `${MON[d.getMonth()]} ${d.getDate()}, ${WD[d.getDay()]}`;
  }
  function tzLabel(d) {
    const off = -(d || new Date()).getTimezoneOffset() / 60;
    const abs = Math.abs(off);
    const body = Number.isInteger(abs) ? abs : abs.toFixed(1);
    return `GMT${off >= 0 ? '+' : '-'}${body}`;
  }
  /** compact "how long" label: 2h 14m / 47m / <1m */
  function fmtDur(ms) {
    const min = Math.max(0, Math.floor(ms / 60000));
    if (min >= 60) {
      const h = Math.floor(min / 60), m = min % 60;
      return m ? `${h}h ${m}m` : `${h}h`;
    }
    return min >= 1 ? `${min}m` : 'under 1 min';
  }

  function fmtWhen(iso, withTz) {
    const d = new Date(iso);
    return `${fmtDate(iso)} ${fmtTime(iso)}${withTz === false ? '' : ' ' + tzLabel(d)}`;
  }
  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('on');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 1900);
  }

  /* ---------------- guest email capture ----------------
     A visitor can leave an email so a correct prediction mails them a
     discount code. It is optional — skipping still lets them vote, they just
     miss the code — and once accepted it is remembered on this device so the
     dialog does not reappear. The value rides on every ballot's meta.email. */
  const GuestEmail = {
    KEY: 'p2pah_guest_email',
    shown: false,
    read() {
      try { return localStorage.getItem(this.KEY) || ''; } catch (e) { return ''; }
    },
    write(v) {
      try { localStorage.setItem(this.KEY, v); } catch (e) {}
    },
    valid(v) {
      const s = String(v || '').trim();
      return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
    },
    get() {
      const v = this.read();
      return this.valid(v) ? v.trim() : '';
    },
    /** Both public pages share one browser-stored reward email. */
    initInline() {
      if (this.shown) return;
      this.shown = true;
      /* cloud.js runs in <head> before <main> is parsed, so the hero form may
         not exist yet — defer until the DOM is ready, then bind. */
      const bind = () => {
        const form = $('#hero-email');
        if (!form) return;                 /* this page has no inline email form */
        const field = $('#he-field'), input = $('#he-input'),
              save = $('#he-save');

        const paint = () => {
          const saved = this.get();
          const note = $('#he-note');
          if (saved) {
            input.value = saved;
            form.classList.add('saved');
            form.classList.remove('has-err');
            save.textContent = 'Email saved';
            save.classList.add('done');
            if (note) note.textContent = 'Account email saved. View your rewards in your MMOEXP account.';
          } else {
            form.classList.remove('saved');
            save.textContent = 'Save & predict';
            save.classList.remove('done');
            if (note) note.textContent = 'Add your email to receive a discount code if you pick the winner. Without it, a correct pick cannot be delivered.';
          }
        };

        const submit = (e) => {
          if (e) e.preventDefault();
          const v = input.value.trim();
          if (!this.valid(v)) {
            form.classList.add('has-err');
            field.classList.add('err');
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            return;
          }
          this.write(v);
          input.setAttribute('aria-invalid', 'false');
          form.classList.remove('has-err');
          field.classList.remove('err');
          paint();
          /* surface the email in the console right away (best-effort) */
          if (typeof this.saveRemote === 'function') {
            try { this.saveRemote(v); } catch (e) {}
          }
          toast('Email saved');
        };

        form.addEventListener('submit', submit);
        input.addEventListener('input', () => {
          form.classList.remove('has-err'); field.classList.remove('err');
          input.setAttribute('aria-invalid', 'false');
          if (input.value.trim() !== this.get()) {
            form.classList.remove('saved'); save.classList.remove('done');
            save.textContent = 'Save & predict';
          }
        });
        /* Leaving a valid edited field also saves it before following a link. */
        input.addEventListener('change', () => {
          if (this.valid(input.value) && input.value.trim() !== this.get()) submit();
        });
        window.addEventListener('storage', (e) => { if (e.key === this.KEY) paint(); });
        window.addEventListener('pageshow', paint);
        paint();
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind, { once: true });
      } else {
        bind();
      }
    }
  };

  /** run async tasks with a concurrency cap and an optional stagger between
      starts — ESPN's CDN throttles bursts, so keep both values conservative */
  async function mapLimit(items, limit, fn, gap) {
    const out = new Array(items.length);
    let cursor = 0;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const workers = Array.from({ length: Math.min(limit, items.length) }, async (_, w) => {
      if (gap) await wait(w * gap);
      while (cursor < items.length) {
        const i = cursor++;
        try { out[i] = await fn(items[i], i); } catch (e) { out[i] = null; }
        if (gap) await wait(gap);
      }
    });
    await Promise.all(workers);
    return out;
  }

  /* ---------------- data ---------------- */
  const _cache = new Map();
  /* small payloads (standings, calendars) survive a reload; big scoreboard
     payloads stay in memory only so we never blow the 5MB session bucket */
  const PERSIST_MAX = 60 * 1024;
  function ssRead(url, ttl) {
    try {
      const raw = sessionStorage.getItem('p2c:' + url);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (Date.now() - o.t > ttl) { sessionStorage.removeItem('p2c:' + url); return null; }
      return o.d;
    } catch (e) { return null; }
  }
  function ssWrite(url, d) {
    try {
      const s = JSON.stringify(d);
      if (s.length <= PERSIST_MAX) sessionStorage.setItem('p2c:' + url, JSON.stringify({ t: Date.now(), d }));
    } catch (e) { /* quota — ignore */ }
  }

  /* ---- transport channel ------------------------------------------------
     ESPN's CDN scores the browser fingerprint: a burst of parallel fetches
     from Chrome gets rejected at the connection layer while the very same
     request from Node returns 200. So if the local `serve.js` is running we
     route every upstream call through it — the browser then only talks to
     127.0.0.1, and the server-side cache also cuts upstream traffic a lot.
     If no server is found we stay on the direct path and keep the
     multi-host retry, so opening the files straight from disk still works.
  --------------------------------------------------------------------- */
  const TRANSPORT = { mode: 'direct', base: '', ready: false, probing: null };

  const PROXY_CANDIDATES = (function () {
    const out = [];
    try {
      if (/^https?:$/.test(location.protocol) && location.hostname) out.push(location.origin+(window.__MC_BASE||''));
    } catch (e) { /* ignore */ }
    return out.filter((v, i, a) => a.indexOf(v) === i);
  })();
  async function detectProxy() {
    for (const base of PROXY_CANDIDATES) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 900);
        const r = await fetch(base + '/health', { signal: ctrl.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (!r.ok) continue;
        const j = await r.json();
        if (j && j.proxy) {
          TRANSPORT.mode = 'proxy';
          TRANSPORT.base = base;
          return true;
        }
      } catch (e) { /* not running — fine */ }
    }
    return false;
  }

  function ensureTransport() {
    if (TRANSPORT.ready) return Promise.resolve(TRANSPORT.mode);
    if (!TRANSPORT.probing) {
      TRANSPORT.probing = detectProxy().then(v => {
        TRANSPORT.ready = true;
        try {
          console.info('[P2] data channel: ' +
            (v ? 'local proxy @ ' + TRANSPORT.base : 'direct → ESPN'));
        } catch (e) { /* ignore */ }
        return v;
      });
    }
    return TRANSPORT.probing;
  }
  /* A page served over http(s) is talking to a server that can proxy for it —
     that is the only way it got here: our own serve.js answers /api/espn on
     the very same origin. Probing /health first meant every page load spent a
     whole round trip (150–250 ms on the published host) before the first data
     request could even leave, so the same-origin case is taken as given and
     only confirmed behind the scenes; a plain static host demotes us to the
     direct channel a few hundred milliseconds later. Opening the files
     straight from disk still goes through the full probe. */
  (function () {
    try {
      if (/^https?:$/.test(location.protocol) && location.hostname) {
        TRANSPORT.mode = 'proxy';
        TRANSPORT.base = (location.origin+(window.__MC_BASE||''));
        TRANSPORT.ready = true;
        detectProxy().then(ok => {
          if (ok) return;
          TRANSPORT.mode = 'direct';
          TRANSPORT.base = '';
        }).catch(() => {});
        return;
      }
    } catch (e) { /* file:// or an odd embedder — fall through to the probe */ }
    if (typeof document !== 'undefined') ensureTransport();
  })();

  function channelURL(url, noCache) {
    let target = url;
    /* A unique parameter makes the request miss the edge cache: ESPN's
       own cache can serve a scoreboard that is half a minute old, and a
       stale scoreboard is exactly what a live page must not show. The
       proxy mode busts the local cache with the same parameter, so one
       mechanism covers both. */
    if (noCache) target += (target.indexOf('?') < 0 ? '?' : '&') + '_nc=' + Date.now();
    if (TRANSPORT.mode !== 'proxy') return target;
    return TRANSPORT.base + '/api/espn?u=' + encodeURIComponent(target);
  }

  async function getJSON(url, ttl, signal) {
    const now = Date.now();
    const life = ttl == null ? 60000 : ttl;
    /* ttl 0 means "give me what the upstream has right now" — used by the
       live score poller, which must not read any of the three cache layers */
    const fresh = life <= 0;

    if (!fresh) {
      const hit = _cache.get(url);
      if (hit && now - hit.t < life) return hit.d;

      /* offline snapshot (built by build-share.js): the shipped single-file
         copy carries a captured payload for every URL it needs, so the page
         still renders when there is no network at all. */
      const snap = global.__SNAPSHOT;
      if (snap) {
        const k = url.replace(/^https?:\/\/[^/]+/, '');
        if (snap[k]) { _cache.set(url, { t: now, d: snap[k] }); return snap[k]; }
        /* the build only captures match days; an uncaptured scoreboard means
           that day genuinely has no fixture — answer instantly instead of
           burning through the retry ladder with no network */
        if (/\/scoreboard/.test(k)) return { events: [] };
      }

      const kept = ssRead(url, life);
      if (kept) { _cache.set(url, { t: now, d: kept }); return kept; }
    }

    await ensureTransport();
    const init = { headers: { Accept: 'application/json' }, signal: signal || AbortSignal.timeout(15000) };
    if (fresh) init.cache = 'no-store';
    const res = await fetch(channelURL(url, fresh), init);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    _cache.set(url, { t: now, d });
    if (!fresh) ssWrite(url, d);
    return d;
  }

  /** ESPN serves the same payload from two hosts — fall back when one is throttled.
      site.web.api is listed first: it is the less aggressively rate-limited mirror. */
  const API_SITE = [
    'https://site.web.api.espn.com/apis/site/v2/sports/',
    'https://site.api.espn.com/apis/site/v2/sports/'
  ];
  const API_CORE = [
    'https://site.web.api.espn.com/apis/v2/sports/',
    'https://site.api.espn.com/apis/v2/sports/'
  ];

  /** cycle through every host for 3 rounds with growing backoff */
  async function fetchFrom(hosts, path, ttl) {
    const signal = AbortSignal.timeout(15000);
    let err;
    for (let round = 0; round < 3; round++) {
      /* A blank 200 from ESPN's edge is a poisoned cache key, not an outage:
         retrying the identical URL keeps landing on the same broken entry,
         so from the second round on a unique parameter is stamped on. That
         is how a whole day of fixtures — including the matches in play —
         came back as "no matches". */
      const p = round === 0 ? path
        : path + (path.indexOf('?') < 0 ? '?' : '&') + '_nc=' + Date.now() + round;
      for (let i = 0; i < hosts.length; i++) {
        try { return await getJSON(hosts[i] + p, ttl, signal); }
        catch (e) { if (signal.aborted) throw e; err = e; }
      }
      if (round < 2) await new Promise(r => setTimeout(r, 400 * Math.pow(2, round)));
    }
    throw err || new Error('request failed');
  }

  /** opts.fresh → skip every cache layer and ask upstream for the current score */
  async function fetchScoreboard(leagueId, dateStr, opts) {
    const lg = leagueById(leagueId);
    const fresh = !!(opts && opts.fresh);
    /* the endpoint needs BOTH segments: /sports/{sport}/{league}/scoreboard.
       Never pass ?limit= here: ESPN treats it as a group/week page size and
       hands back a *shorter* range than the plain query (2026-12 NBA went from
       the whole month to Dec 2–11, college football from 269 events to 25). */
    const path = `${lg.sport}/${lg.path}/scoreboard${dateStr ? '?dates=' + dateStr : ''}`;
    const d = await fetchFrom(API_SITE, path, fresh ? 0 : 30000);
    return (d.events || []).map(ev => normalizeEvent(ev, lg));
  }

  async function fetchMatchDetails(leagueId, eventId) {
    const lg = leagueById(leagueId);
    const data = await fetchFrom(API_SITE, lg.sport + '/' + lg.path + '/summary?event=' + encodeURIComponent(eventId), 30000);
    const h = data.header, c = h && h.competitions && h.competitions[0];
    if (!h || String(h.id) !== String(eventId) || !c || !c.competitors || c.competitors.length < 2 || !Number.isFinite(Date.parse(c.date))) throw new Error('Match details are unavailable');
    return normalizeEvent(Object.assign({}, h, {date:c.date}), lg);
  }

  /* ---- one request for a whole board --------------------------------
     Forty separate feeds, each with its own handshake, is what used to hold
     the first card back: nothing could be drawn until the slowest competition
     had answered. /api/board streams the same buckets as newline-delimited
     JSON, so `onChunk` fires the moment one lands and the page paints while
     the rest is still arriving. Callers must treat a rejection as "use the
     per-day path instead": the site is also published as a static build,
     where that endpoint does not exist. */
  async function boardFetch(jobs, onChunk) {
    const deadline = Date.now() + 18000;
    const paths = [], days = [];
    jobs.forEach(j => {
      if (paths.indexOf(j.path) < 0) paths.push(j.path);
      if (days.indexOf(j.day) < 0) days.push(j.day);
    });
    if (!paths.length || !days.length) return;
    if (typeof TextDecoder === 'undefined') throw new Error('no TextDecoder');
    const url = (globalThis.__MC_BASE||'')+'/api/board?p=' + encodeURIComponent(paths.join(',')) +
      '&d=' + encodeURIComponent(days.join(','));
    /* the page may already have started this request from an inline script in
       <head>, before any of these files had even downloaded. Adopt it when it
       covers exactly the same days and the competitions asked for here. */
    let res = null;
    const pre = global.__BOARD;
    if (pre && pre.days === days.slice().sort().join(',') &&
        Date.now() - pre.at < 60000 &&
        paths.every(p => pre.paths.indexOf(p) >= 0)) {
      global.__BOARD = null;
      /* A prefetch that never answers must not become the page's fate: on a
         brand-new connection the first request to this host can sit for
         seconds before anything comes back, and waiting on it forever would
         leave the board empty when a fresh attempt would have worked. */
      try {
        res = await Promise.race([
          pre.res,
          new Promise(r => setTimeout(() => r(null), 2500))
        ]);
      } catch (e) { res = null; }
    }
    if (!res || !res.ok || !res.body || !res.body.getReader) {
      res = await fetch(url, {
        headers: { Accept: 'application/x-ndjson' },
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now()))
      });
    }
    if (!res.ok || !res.body || !res.body.getReader) throw new Error('board ' + res.status);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      let readTimer;
      const step = await Promise.race([
        reader.read(),
        new Promise((resolve, reject) => {
          readTimer = setTimeout(() => {
            reject(new Error('Fixture stream timed out'));
            reader.cancel().catch(() => {});
          }, Math.max(1, deadline - Date.now()));
        })
      ]).finally(() => clearTimeout(readTimer));
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let o;
        try { o = JSON.parse(line); } catch (e) { continue; }
        /* the server forwards each bucket exactly as ESPN sent it: parsing it
           there would block a small container's event loop for every other
           request on it, and this side has to read the events anyway */
        if (typeof o.r === 'string') {
          try { o.e = (JSON.parse(o.r) || {}).events || []; } catch (e) { o.e = null; }
          o.r = null;
        }
        onChunk(o);
      }
    }
  }

  /** raw ESPN events → the shape every card on the site is drawn from */
  function eventsOf(leagueId, list) {
    const lg = leagueById(leagueId);
    return (list || []).map(ev => normalizeEvent(ev, lg));
  }

  /* ---- season calendar ------------------------------------------------
     One request returns every match day of the current season plus the
     stage windows (League Phase / KO Playoffs / R16 / QF / SF / Final).
     Knockout dates appear here as soon as the draw is made, which is how
     post-draw fixtures (e.g. Champions League) get picked up later.
  -------------------------------------------------------------------- */
  const API_CORE_REST = 'https://sports.core.api.espn.com/v2/sports/';
  const CAL_TTL = 6 * 3600 * 1000;
  const DAY_MS = 86400000;

  async function fetchCalendar(leagueId) {
    const lg = leagueById(leagueId);
    const list = await getJSON(`${API_CORE_REST}${lg.sport}/leagues/${lg.path}/calendar`, CAL_TTL);
    const refs = ((list && list.items) || [])
      .map(it => it.$ref || '')
      .filter(u => /calendar\/ondays/.test(u))
      .map(u => u.replace(/^http:/, 'https:'));

    const floor = Date.now() - 7 * DAY_MS;
    let pick = null;
    for (const r of refs.slice(0, 4)) {
      let c;
      try { c = await getJSON(r, CAL_TTL); } catch (e) { continue; }
      const ds = (c.eventDate && c.eventDate.dates) || [];
      if (!ds.length) continue;
      const last = new Date(ds[ds.length - 1]).getTime();
      if (!pick || (last > pick.last && last >= floor)) pick = { c, ds, last };
      if (last >= floor) break;
    }
    if (!pick) return { dates: [], stages: [], end: '' };

    const compact = s => String(s).slice(0, 10).replace(/-/g, '');
    const dates = pick.ds.map(compact).sort();
    const stages = [];
    (pick.c.sections || []).forEach(sec => {
      (sec.entries || []).forEach(e => {
        if (!e.startDate || !e.endDate || !e.label) return;
        stages.push({
          label: calLabel(e.label),
          detail: calDetail(e.detail || ''),
          start: compact(e.startDate),
          end: compact(e.endDate)
        });
      });
    });
    return { dates, stages, end: dates[dates.length - 1] || '' };
  }

  /* ESPN's calendar section titles and date ranges are already English — use them as is */
  function calLabel(label) {
    const s = String(label || '').trim();
    if (!s) return '';
    /* a whole-season entry such as "2026-27 English Premier League" carries no round meaning */
    if (/^(19|20)\d{2}[-\s]?\d{2,4}\b/.test(s)) return '';
    return s;
  }

  function calDetail(detail) {
    return String(detail || '').trim();
  }

  /** which stage window a compact YYYYMMDD date falls into */
  function stageFor(dateStr, stages) {
    if (!stages || stages.length < 2) return null;
    return stages.find(s => dateStr >= s.start && dateStr <= s.end) || null;
  }

  /** tournament / race events (tennis, F1, golf) have no head-to-head competitors */
  function normalizeEvent(ev, lg) {
    const c = (ev.competitions && ev.competitions[0]) || {};
    const comps = c.competitors || [];
    const home = comps.find(x => x.homeAway === 'home') || comps[0] || {};
    const away = comps.find(x => x.homeAway === 'away') || comps[1] || {};
    const st = (c.status || ev.status || {});
    const type = st.type || {};

    const recOf = (t) => {
      const r = (t.records || []).find(x => x.type === 'total') || (t.records || [])[0];
      return r ? r.summary : '';
    };
    const nmOf = (t) => {
      const team = t.team || {}, ath = t.athlete || {};
      return (team.shortDisplayName || team.displayName || team.name ||
        ath.shortName || ath.displayName || ath.fullName || '').replace(/\s+/g, ' ').trim();
    };
    const logoOf = (t) => {
      if(global.TeamBadges){const badge=global.TeamBadges.resolve(t.team||t,lg.sport);if(badge)return badge;}
      const team = t.team || {};
      const localBadge = lg.sport === 'soccer' && ['5464','8678'].includes(String(team.id || t.id)) ? 'assets/team-badges/' + String(team.id || t.id) + '.png' : '';
      return (team.logo || ((team.logos || [])[0] || {}).href || localBadge ||
        (t.athlete && t.athlete.flag && t.athlete.flag.href) || '').replace('500-dark', '500');
    };
    const side = (t) => ({
      id: t.id || (t.team && t.team.id) || '',
      ab: (t.team && t.team.abbreviation) || '',
      nm: nmOf(t),
      logo: logoOf(t),
      score: t.score == null || t.score === '' ? null : t.score,
      shootoutScore: t.shootoutScore == null ? null : String(t.shootoutScore),
      record: recOf(t),
      winner: !!t.winner
    });

    return {
      id: ev.id,
      competitionId: c.id || ev.id,
      league: lg.id,
      sport: lg.sport,
      leagueName: lg.name,
      date: ev.date || c.date,
      state: type.state || 'pre',
      completed: !!type.completed,
      statusText: type.shortDetail || type.description || '',
      /* the raw status name is the only reliable pause signal ESPN gives —
         "STATUS_HALFTIME" / "STATUS_END_PERIOD" / "STATUS_DELAYED" — so it
         has to survive normalisation instead of being flattened away */
      statusName: type.name || '',
      statusDetail: type.description || '',
      clock: st.displayClock || '',
      period: st.period || 0,
      versus: lg.versus && comps.length >= 2,
      stage: (ev.season && ev.season.slug) || '',
      eventName: ev.name || ev.shortName || '',
      fieldSize: comps.length,
      home: side(home),
      away: side(away),
      venue: (c.venue && c.venue.fullName) || (ev.venue && ev.venue.fullName) || '',
    };
  }

  /* ---------------- prediction models ---------------- */
  const FACT = [1]; for (let i = 1; i <= 12; i++) FACT[i] = FACT[i - 1] * i;
  const pois = (k, lam) => Math.exp(-lam) * Math.pow(lam, k) / FACT[k];

  function parseRecord(str) {
    const p = String(str || '').split('-').map(x => parseInt(x, 10)).filter(n => !isNaN(n));
    if (!p.length) return { w: 0, d: 0, l: 0, games: 0 };
    if (p.length >= 3) return { w: p[0], d: p[1], l: p[2], games: p[0] + p[1] + p[2] };
    if (p.length === 2) return { w: p[0], d: 0, l: p[1], games: p[0] + p[1] };
    return { w: p[0], d: 0, l: 0, games: p[0] };
  }

  /* ---------------- live team records ----------------
     The small "1-0" under a team name is not a score — it is that
     team's season record (wins-losses). ESPN prints it on every
     scoreboard entry and keeps it in sync across the whole schedule:
     the moment a team wins somewhere else, every other fixture of that
     team starts showing the new number.

     So the record is refreshed by simply reading the scoreboard again.
     The catch is that the record of a team changes because of a match
     that is NOT on screen — Boston beats Miami, and suddenly Boston
     reads "2-1" on tonight's card. To catch that, the poller asks for
     the league's whole current match day, not just the games being
     watched, and every team record it sees is written into this
     shared table. Cards then read the table instead of their own
     stale copy. */
  const _records = new Map();       // teamId → { s: "2-1", g: 3 }
  const _recordsAt = new Map();      // teamId → when it was last written

  /** remember the record ESPN reported for a team.
      A record only ever grows ("0-0" → "1-0" → "2-1"), and the number of
      games played is embedded in it — so a stale copy that arrives late
      (ESPN serves the same payload from two hosts) is recognised by its
      smaller game count and dropped instead of overwriting a fresher
      value. */
  function noteRecord(teamId, summary) {
    if (!teamId || !summary) return false;
    const key = String(teamId);
    const g = parseRecord(summary).games;
    const cur = _records.get(key);
    if (cur && cur.s === summary) return false;
    if (cur && g < cur.g) return false;          // older snapshot — ignore
    _records.set(key, { s: summary, g: g });
    _recordsAt.set(key, Date.now());
    return true;
  }

  /** the freshest record known for a team ('' when ESPN never gave one) */
  function teamRecord(teamId) {
    if (!teamId) return '';
    const r = _records.get(String(teamId));
    return r ? r.s : '';
  }

  /** absorb every record found in a normalised event */
  function absorbRecords(events) {
    let n = 0;
    (events || []).forEach(m => {
      if (m.home && noteRecord(m.home.id, m.home.record)) n++;
      if (m.away && noteRecord(m.away.id, m.away.record)) n++;
    });
    return n;
  }

  /** copy the freshest known records onto a match; returns true if the
      printed "1-0" actually changed */
  function refreshMatchRecord(m) {
    if (!m) return false;
    let changed = false;
    ['home', 'away'].forEach(side => {
      const s = m[side];
      if (!s) return;
      const fresh = teamRecord(s.id);
      if (fresh && fresh !== s.record) { s.record = fresh; changed = true; }
    });
    return changed;
  }

  /** pull the leagues' current match days and absorb every team record
      found there. A team's record changes because of a game that is not
      on screen — Boston wins in Miami, and Boston reads "2-1" on
      tonight's card. Reading the league's whole current day is what
      catches that, no matter which fixture is being watched. */
  const recordRefreshAt = new Map();
  async function refreshTeamRecords(matches) {
    const leagues = [];
    const seen = new Set();
    (matches || []).forEach(m => {
      if (!m || !m.league || seen.has(m.league)) return;
      seen.add(m.league);
      if (Date.now() - (recordRefreshAt.get(m.league) || 0) < 60000) return;
      recordRefreshAt.set(m.league, Date.now());
      leagues.push(m.league);
    });
    if (!leagues.length) return 0;
    const boards = await mapLimit(leagues, 2, lg => {
      const day = dateKeyIn(new Date(), tzVenue(lg));
      return fetchScoreboard(lg, day, { fresh: true }).catch(() => null);
    }, 200);
    let n = 0;
    boards.forEach(b => { n += absorbRecords(b || []); });
    return n;
  }

  /** ESPN season.slug → readable stage (Champions League league phase etc.) */
  const STAGE_LABEL = {
    'regular-season': '', 'league-phase': 'League phase', 'group-stage': 'Group stage',
    'knockout-round-playoffs': 'Playoff round', 'round-of-16': 'Round of 16',
    'quarterfinals': 'Quarterfinals', 'semifinals': 'Semifinals', 'final': 'Final',
    'postseason': 'Playoffs', 'preseason': 'Preseason'
  };
  const SEASON_SLUG = /^(20\d{2})-?(\d{2})?-(.+)$/;
  const stageLabel = (slug) => {
    if (slug == null) return '';
    const s = String(slug);
    if (STAGE_LABEL[s] !== undefined) return STAGE_LABEL[s];
    /* ESPN season slugs such as "2026-27-laliga" / "2026-27-english-premier-league" are
       just season numbers with no round meaning, so they are ignored here */
    if (SEASON_SLUG.test(s)) return '';
    return String(slug).replace(/-/g, ' ');
  };

  const HOME_ADV = { basketball: 0.035, football: 0.028, baseball: 0.020, hockey: 0.022, mma: 0, soccer: 0 };

  /** generic log5 on win% — basketball / NFL / MLB / NHL / UFC */
  function predictLog5(home, away, adv) {
    const K = 12, P0 = 0.5;
    const hr = parseRecord(home.record), ar = parseRecord(away.record);
    if (!hr.games && !ar.games) {
      return {
        home: 0.5, draw: 0, away: 0.5, lowConfidence: true,
        method: 'No record data yet',
        detail: { homeRec: home.record || '—', awayRec: away.record || '—' }
      };
    }
    const hp = (hr.w + K * P0) / (hr.games + K);
    const ap = (ar.w + K * P0) / (ar.games + K);
    let p = (hp - hp * ap) / Math.max(1e-6, hp + ap - 2 * hp * ap);
    p = p * 0.94 + 0.5 * 0.06;
    p = Math.min(0.95, Math.max(0.05, p + (adv || 0)));
    return {
      home: p, draw: 0, away: 1 - p,
      method: adv ? 'log5 win model + home court' : 'log5 win model',
      detail: { homeRec: home.record || '—', awayRec: away.record || '—', hp, ap }
    };
  }

  /** soccer — Poisson goal model from league attack / defense strength */
  function predictSoccer(home, away, ctx, leagueId) {
    const AVG_H = 1.45, AVG_A = 1.15;
    const stats = (ctx && ctx.stats) || {};
    /* ESPN reuses team ids across competitions — the same number can mean a
       different club in another league — so the table is keyed by league and
       team together. Merging the competitions into one flat map is what made
       the Match Center disagree with the home page: with six leagues in the
       map, 120 teams collapsed to 111 keys and the survivors were whichever
       league was assigned last. Looking a team up through its own league is
       the only way the number can match the card next to it. A bare team id
       is still honoured as a fallback for any caller that hands over a
       single league's table. */
    const rowOf = (side) => {
      if (!side || side.id == null) return null;
      return stats[leagueId + ':' + side.id] || stats[side.id] || null;
    };
    const st = (side) => {
      const s = rowOf(side);
      if (!s || !s.gp) return null;
      return { gpg: s.gf / s.gp, cpg: s.ga / s.gp, gp: s.gp };
    };
    const hs = st(home), as = st(away);
    const K = 6;
    const atk = (s, fb) => s ? (s.gpg * s.gp + fb * K) / (s.gp + K) : fb;
    const def = (s, fb) => s ? (s.cpg * s.gp + fb * K) / (s.gp + K) : fb;

    const hAtk = atk(hs, AVG_H), hDef = def(hs, AVG_H);
    const aAtk = atk(as, AVG_A), aDef = def(as, AVG_A);

    const lamH = Math.max(0.25, AVG_H * (hAtk / AVG_H) * (aDef / AVG_H));
    const lamA = Math.max(0.22, AVG_A * (aAtk / AVG_A) * (hDef / AVG_H));

    let pH = 0, pD = 0, pA = 0, best = { h: 0, a: 0, p: -1 };
    for (let i = 0; i <= 8; i++) {
      for (let j = 0; j <= 8; j++) {
        const p = pois(i, lamH) * pois(j, lamA);
        if (i > j) pH += p; else if (i === j) pD += p; else pA += p;
        if (p > best.p) best = { h: i, a: j, p };
      }
    }
    const sum = pH + pD + pA || 1;
    let over25 = 0;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) if (i + j > 2.5) over25 += pois(i, lamH) * pois(j, lamA);
    return {
      home: pH / sum, draw: pD / sum, away: pA / sum,
      method: 'Poisson goals model',
      detail: {
        lamH: lamH.toFixed(2), lamA: lamA.toFixed(2),
        score: `${best.h}-${best.a}`, scoreP: (best.p / sum * 100).toFixed(1),
        over25: (over25 / sum * 100).toFixed(0),
        homeRec: home.record || '—', awayRec: away.record || '—'
      }
    };
  }

  /** standings → per-team goal data (soccer only) */
  async function fetchTeamStats(leagueId) {
    const lg = leagueById(leagueId);
    if (lg.sport !== 'soccer') return {};
    const d = await fetchFrom(API_CORE, `${lg.sport}/${lg.path}/standings`, 3600 * 1000);
    const out = {};
    const walk = (node) => {
      (node.children || []).forEach(ch => {
        const entries = (ch.standings && ch.standings.entries) || [];
        entries.forEach(e => {
          const val = (n) => { const s = (e.stats || []).find(x => x.name === n); return s ? Number(s.value) : 0; };
          out[lg.id + ':' + e.team.id] = {
            gp: val('gamesPlayed') || 0,
            gf: val('pointsFor'), ga: val('pointsAgainst'),
            pts: val('points'), rank: val('rank') || (e.note && e.note.rank) || 0,
            wins: val('wins'), draws: val('ties'), losses: val('losses')
          };
        });
        walk(ch);
      });
    };
    walk(d);
    return out;
  }

  function predict(leagueId, home, away, ctx) {
    const lg = leagueById(leagueId);
    if (lg.sport === 'soccer') return predictSoccer(home, away, ctx, lg.id);
    return predictLog5(home, away, HOME_ADV[lg.sport] || 0);
  }

  /* ---------------- vote store ----------------
     Counts come from the cloud database (see cloud.js, which installs
     `remote`); this object only caches them for rendering and remembers
     which side this browser picked. There is deliberately no local
     fabrication: before the first response arrives a match is simply not
     `ready`, and the card says "syncing" rather than inventing a number. */
  /* Accounts were removed from the front end — every reader votes as a guest
     and the site no longer carries a session. The owner can still switch
     guest voting off in the console, and the server enforces the same flag,
     so a stale cache cannot slip a vote through. */

  /* A ballot changed on this device. Every view that mirrors the reader's own
     predictions (the top-bar drop-down, the side panel) listens for this
     instead of guessing when to re-read: a cast or a "clear all" that lands
     while such a view is open has to show up in it at once, not the next time
     the reader happens to close and reopen it. */
  function picksChanged() {
    try { document.dispatchEvent(new CustomEvent('p2:picks')); } catch (e) {}
  }

  const VoteStore = {
    KEY: 'p2pah_ballot_v1',
    remote: null,
    enabled: false,
    counts: {},
    ready: {},
    _read() { try { return JSON.parse(localStorage.getItem(this.KEY) || '{}'); } catch (e) { return {}; } },
    _write(o) { try { localStorage.setItem(this.KEY, JSON.stringify(o)); } catch (e) {} },
    mine(matchId) { return this._read()[String(matchId)] || null; },
    remember(matchId, pick) {
      const all = this._read();
      if (all[String(matchId)] === pick) return;
      all[String(matchId)] = pick;
      this._write(all);
    },
    /** drop the picks this device made — the local half of "clear all" */
    forget(matchIds) {
      const all = this._read();
      let n = 0;
      (matchIds || Object.keys(all)).forEach(id => {
        if (Object.prototype.hasOwnProperty.call(all, String(id))) { delete all[String(id)]; n++; }
      });
      this._write(all);
      if (n) picksChanged();
      return n;
    },
    get(matchId) {
      const key = String(matchId);
      const c = this.counts[key] || null;
      return {
        mine: this.mine(key),
        count: c || { h: 0, d: 0, a: 0 },
        total: c ? c.h + c.d + c.a : 0,
        ready: !!this.ready[key]
      };
    },
    apply(matchId, tally) {
      const key = String(matchId);
      /* a cast answers with the new tally, but a backend that returns
         nothing must not wipe the count we already show — the next hydrate
         would correct it, yet the reader would watch the bar drop to zero
         the instant they vote */
      if (!tally) return;
      this.counts[key] = { h: Number(tally.h) || 0, d: Number(tally.d) || 0, a: Number(tally.a) || 0 };
      this.ready[key] = true;
    },
    /** pull the tallies for a batch of ids; resolves false when offline */
    async hydrate(ids) {
      if (!this.remote) return false;
      const list = Array.from(new Set((ids || []).map(String).filter(Boolean)));
      if (!list.length) return false;
      const map = await this.remote.tally(list);
      list.forEach(id => this.apply(id, map[id] || { h: 0, d: 0, a: 0 }));
      return true;
    },
    /** cast a real ballot; { ok } or { ok:false, reason } */
    async vote(matchId, pick, meta) {
      if (!this.remote) return { ok: false, reason: this.enabled ? 'unreachable' : 'offline' };
      /* the owner can close voting to visitors in the console; there is no
         account to fall back on any more, so the card simply says so */
      if (!Cfg.guestVote()) {
        return { ok: false, reason: 'voting_closed' };
      }
      try {
        const meta2 = Object.assign({}, meta || {});
        const gmail = GuestEmail.get();
        if (gmail) meta2.email = gmail;     /* rides to cast_vote as p_email */
        const tally = await this.remote.cast(matchId, pick, meta2);
        this.remember(matchId, pick);
        this.apply(matchId, tally);
        /* the cast may answer without a tally — read the fresh numbers
           rather than leaving the reader's own vote uncounted */
        if (!tally) { try { await this.hydrate([matchId]); } catch (e) {} }
        /* the ballot is on the server now, so the top-bar list can show it */
        picksChanged();
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: (e && e.message) || 'cast_failed' };
      }
    }
  };

  /* the owner can close voting to visitors in the console; the cards are
     already on screen, so patch the notes instead of rebuilding the list */
  function paintVoteNotes() {
    const guest = Cfg.guestVote();
    document.querySelectorAll('.vote-note').forEach(el => {
      el.classList.toggle('vn-lock', !guest);
      el.innerHTML = window.mcMarkup('<span class="vn-dot"></span>' + (guest
        ? 'Your pick is saved on this device'
        : 'Voting is closed for visitors right now'));
    });
  }
  document.addEventListener('p2:auth', paintVoteNotes);

  /** percentage for one side, or null when the tally is not known yet */
  function votePct(v, key) {
    if (!v.ready || !v.total) return null;
    return Math.round(v.count[key] / v.total * 100);
  }

  /** "Community vote · 149 votes" / "· be the first" / "· syncing…" */
  function voteHead(v) {
    if (!v.ready) {
      return VoteStore.remote ? 'Community vote · syncing…'
        : VoteStore.enabled ? 'Community vote · connecting…' : 'Community vote';
    }
    if (!v.total) return 'Community vote · no votes yet';
    return `Community vote · ${v.total} vote${v.total === 1 ? '' : 's'}`;
  }

  /* whether ballots are answering at all, and the sentence that explains it
     when they are not — declared before the first reader of either */
  let votesOffline = false;
  let votesOfflineNote = '';

  /** the vote count on its own — the detail page prints it without the
      "Community vote" prefix, so the in-place patch needs this form */
  function voteCount(v) {
    if (!v.ready) {
      if (votesOfflineNote) return votesOfflineNote;
      return VoteStore.remote ? 'syncing…'
        : VoteStore.enabled ? 'connecting…' : 'Voting is available on the live site only';
    }
    if (!v.total) return votesOfflineNote || 'No votes yet';
    return `${v.total} vote${v.total === 1 ? '' : 's'}`;
  }

  /* A copy of the site with no server behind it (the editor's own preview
     panel, a plain file server, the build-share snapshot) answers 404/405/501
     on /api/rpc. Since 2026-11-02 the published site answers 501 on purpose
     too — it refuses every database call so it cannot spend cloud quota —
     and in that case pointing the reader at "the live site" is nonsense,
     because they are on it. `reason === 'paused'` picks the other sentence.
     Rather than leaving every card on "syncing…" and letting a click fail,
     say what is going on and lock the buttons. `votesOffline` is deliberately
     separate from __SNAPSHOT: that one means "carry a baked payload", and
     flipping it here would blank every fixture. */
  function paintBackendless(reason) {
    votesOffline = true;
    votesOfflineNote = reason === 'paused'
      ? 'Predictions are paused right now'
      : 'Predictions are currently unavailable';
    document.querySelectorAll('.vote').forEach(box => {
      box.querySelectorAll('button').forEach(b => {
        b.disabled = true;
        b.classList.remove('on');
      });
    });
    document.querySelectorAll('.vhead [data-vtotal]').forEach(el => {
      el.textContent = votesOfflineNote;
    });
    document.querySelectorAll('.vote-note').forEach(el => { el.textContent = ''; });
    /* Pages that draw their own vote block (the detail page keeps its own
       buttons, bar and clock) have to redraw it: the lock message is part of
       that block, not a node this function can find by class. Without this
       the detail page kept a yellow "picks open" bar under three dead
       buttons after the first RPC came back 501. */
    try { window.dispatchEvent(new CustomEvent('p2pah:votingoff')); } catch (e) {}
  }

  /** human-readable reason for a failed ballot */
  function voteError(reason) {
    if (reason === 'offline') return votesOfflineNote || 'Voting is available on the live site only';
    if (reason === 'unreachable') return 'Voting service unreachable — please retry';
    if (reason === 'voting_closed') return 'Predictions are closed for this match';
    if (reason === 'voter_blocked') return 'This device cannot vote';
    return 'Vote not saved — please retry';
  }

  /* ---------------- cards ---------------- */
  function predBar(p) {
    const hasD = p.draw > 0.005;
    const h = (p.home * 100).toFixed(0), d = (p.draw * 100).toFixed(0), a = (p.away * 100).toFixed(0);
    return `<div class="bar"><i class="h" data-ui-width="${h}%"></i>${hasD ? `<i class="d" data-ui-width="${d}%"></i>` : ''}<i class="a" data-ui-width="${a}%"></i></div>
      <div class="pred-nums"><span>Home ${h}%</span><span>${hasD ? 'Draw ' + d + '%' : ''}</span><span>Away ${a}%</span></div>`;
  }

  /* ---------------- live clock ----------------
     The clock is printed exactly as ESPN reports it — no local
     interpolation of any kind.

     That used to be the other way round: the fetched value was anchored
     and then counted down here, second by second, between polls. The
     result was a clock that ran ahead of the source it quoted (ESPN
     showing 1:11 while the card said 0:55) and that kept running during
     timeouts and reviews, when the game clock is actually stopped.
     Checking ESPN's own scoreboard in a real browser settles it: the
     page prints the feed value verbatim, so the number only moves when
     ESPN moves it. A feed that does not change for forty seconds is a
     match standing still, and the card stands still with it.

     The value itself comes from the per-event status endpoint rather
     than the league scoreboard: it is a few hundred bytes instead of a
     couple of hundred kilobytes, and it is measurably fresher — the
     scoreboard's own edge cache can trail it by half a minute. */
  function parseGameClock(str) {
    const s = String(str || '').trim();
    if (/^0(?:\.0+)?$/.test(s)) return 0;        // "0.0" at the end of a period
    const m = s.match(/^(\d{1,3}):(\d{2})(?:\.\d)?$/);
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  /** call right after m.clock was replaced with the freshly fetched value */
  function syncClock(m, prevSecs) {
    const secs = parseGameClock(m.clock);
    m.clockSecs = secs;
    m.clockAt = Date.now();
    /* the number is never advanced locally — it is whatever ESPN last
       said, and it only changes when ESPN changes it */
    m.clockRun = false;
  }
  function gameClock(m) {
    const raw = String(m.clock || '').trim();
    if (!raw) return '';
    /* keep the feed's own formatting: "5:43" stays "5:43", and a tenth
       of a second ("23.3") is shown the way ESPN shows it */
    if (m.clockSecs == null) return raw;
    if (/^\d{1,3}:\d{2}(\.\d)?$/.test(raw) || /^0(\.0+)?$/.test(raw)) return raw;
    const s = m.clockSecs;
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }

  /** soccer minute — printed as ESPN prints it, "67'", "45'+2'" */
  function soccerMinute(m) {
    const c = String(m.clock || '').trim();
    const mm = c.match(/^(\d{1,3})'?$/);
    if (!mm) return null;                        // "45'+2'" is a stoppage display
    return (+mm[1]);
  }

  /* ---------------- break detection ----------------
     A break is only ever what ESPN says it is. The feed names half time,
     the end of a period and a delayed restart as distinct statuses, and
     those are repeated here verbatim so the page reads the same as the
     scoreboard a reader is watching on the other monitor.

     A stopped clock is deliberately NOT treated as a break. ESPN keeps
     saying "9:09 - 3rd" during a timeout, so inferring a stoppage from a
     frozen clock made this page disagree with the source it quotes — and
     the clock freezes for free throws and reviews too. The clock is
     printed exactly as ESPN reports it, in every phase. */

  /** 'halftime' | 'period' | 'stop' | null */
  function pauseInfo(m) {
    if (!m || m.state !== 'in') return null;
    const name = String(m.statusName || '');
    const short = String(m.statusText || '');
    const detail = String(m.statusDetail || '');

    if (/HALFTIME/i.test(name) || /\bhalf[\s-]?time\b/i.test(detail) ||
      /^\s*HT\b/i.test(short)) return 'halftime';
    if (/END_PERIOD/i.test(name) || /^end of/i.test(short) || /^end of/i.test(detail)) return 'period';
    if (/DELAY|SUSPEND|POSTPON|PAUSE|INTERRUPT/i.test(name) ||
      /\b(timeout|paused|delayed|suspended|postponed)\b/i.test(detail)) return 'stop';
    return null;
  }

  /** is the match on a break right now? */
  function isPaused(m) {
    return !!pauseInfo(m);
  }

  /** one word for the badge: the badge never distinguishes a break */
  function matchDisruption(m) {
    const text = [m.statusName, m.statusText, m.statusDetail].filter(Boolean).join(' ');
    if (/CANCELLED|CANCELED/i.test(text)) return 'cancelled';
    if (/RESULT_REVOKED|RETRACTED/i.test(text)) return 'revoked';
    if (/POSTPON/i.test(text)) return 'postponed';
    if (/SUSPEND/i.test(text)) return 'suspended';
    if (/INTERRUPT|ABANDON|STATUS_PAUSED/i.test(text)) return 'interrupted';
    if (/DELAY/i.test(text)) return 'delayed';
    return '';
  }

  function awaitingFinal(m) {
    return m.state === 'post' && !matchDisruption(m) && (m.completed !== true || ['home', 'away'].some(side => {
      const score = m[side] && m[side].score;
      return score == null || String(score).trim() === '' || !Number.isFinite(Number(score));
    }));
  }

  function needsScoreRefresh(m) {
    return m.state === 'in' || m.state === 'post' || ['postponed','delayed','suspended','interrupted','revoked'].includes(matchDisruption(m));
  }

  function scoreContext(m) {
    if (m.sport !== 'soccer') return '';
    if (/FINAL_PEN|PENALTIES|SHOOTOUT/i.test(m.statusName || '') || Number(m.period) === 5) {
      const scores = [m.home && m.home.shootoutScore, m.away && m.away.shootoutScore];
      return scores.every(n => n != null && String(n).trim() !== '' && Number.isFinite(Number(n)))
        ? `Penalties ${scores[0]}–${scores[1]}` : 'Penalty shootout';
    }
    if (/FINAL_AET/i.test(m.statusName || '')) return 'After extra time';
    return '';
  }

  function stateText(m) {
    const disruption = matchDisruption(m);
    if (disruption) return {cancelled:'Cancelled',postponed:'Postponed',suspended:'Suspended',interrupted:'Interrupted',delayed:'Delayed',revoked:'Result withdrawn'}[disruption];
    if (m.state === 'in') return 'Live';
    if (m.state === 'post') return awaitingFinal(m) ? 'Confirming result' : 'Final';
    return 'Scheduled';
  }

  /** live phase line: "Q3 · 6:12" for basketball, "67'" / "HT" for soccer */
  function phaseLabel(m) {
    if (m.state !== 'in') return '';
    const pz = pauseInfo(m);
    if (m.sport === 'basketball' || m.league === 'nba') {
      const p = Number(m.period) || 0;
      const q = !p ? '' : p <= 4 ? `Q${p}` : (p === 5 ? 'OT' : `${p - 4}OT`);
      /* the break itself is what the reader wants to know, not the frozen
         clock — "Q4 · Paused" instead of a 8:24 that never moves */
      if (pz === 'halftime') return 'Halftime';
      if (pz === 'period') return ['END', q].filter(Boolean).join(' ');
      if (pz === 'stop') return [q, 'Paused'].filter(Boolean).join(' · ');
      return [q, gameClock(m)].filter(Boolean).join(' · ');
    }
    /* soccer: ESPN already puts the minute in displayClock — "67'", "45'+2'" */
    if (pz === 'halftime') return 'HT';
    if (pz === 'period') return 'End of half';
    if (pz === 'stop') return 'Paused';
    if (/half|ht/i.test(m.statusText || '')) return 'HT';
    if (m.sport === 'soccer' && (/PENALTIES|SHOOTOUT/i.test(m.statusName || '') || Number(m.period) === 5)) return 'Penalties';
    const extra = m.sport === 'soccer' && [3,4].includes(Number(m.period)) ? 'ET · ' : '';
    const min = soccerMinute(m);
    if (min != null) return `${extra}${min}'`;
    const clk = String(m.clock || '').trim();
    if (/^\d{1,3}\+\d+'?$/.test(clk)) return extra + (clk.endsWith("'") ? clk : clk + "'");
    return extra + (m.statusText || '').trim();
  }

  /** walk every live clock label once a second (no card re-render) */
  function visibleScoreTargets(targets, matches) {
    const visible = new Set();
    matches.forEach(m => {
      const el = document.querySelector(`.match[data-id="${m.id}"],.srow[data-id="${m.id}"]`);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < global.innerHeight && r.right > 0 && r.left < global.innerWidth) {
        visible.add(m.league + '|' + (m.bucket || dateKeyIn(m.date, tzVenue(m.league))));
      }
    });
    return targets.filter(([id, day]) => visible.has(id + '|' + day));
  }

  function tickClockLabels(list) {
    if (document.hidden) return;
    list.forEach(m => {
      if (m.state !== 'in') return;
      const el = document.querySelector(`[data-clock="${m.id}"]`);
      if (el) {
        const txt = phaseLabel(m);
        if (el.textContent !== txt) el.textContent = txt;
        /* the break wears the amber accent, not the live red */
        const paused = isPaused(m);
        if (el.classList.contains('paused') !== paused) el.classList.toggle('paused', paused);
      }
      /* the badge is a constant "Live" while the match is in progress — only
         the phase line behind it changes, so there is nothing to patch here */
    });
  }

  /* ---------------- live tallies ----------------
     Ballot counts live in the cloud, so "live" here means polling. A
     repaint that rebuilds the buttons would kill the hover state and
     swallow a click that lands mid-flight, so the numbers are patched in
     place: only the text nodes and the bar widths move, and CSS does the
     easing. Every element carries a `data-v*` hook so no DOM walking is
     needed on the 10-second path. */

  /** flash an element that just received a new value */
  function bump(el) {
    if (!el) return;
    el.classList.remove('v-bump');
    void el.offsetWidth;               // restart the animation
    el.classList.add('v-bump');
  }

  /**
   * Patch a rendered ballot with a fresher tally.
   * Returns how many values actually changed (0 = nothing to redraw).
   */
  function paintVoteNumbers(root, v, keys) {
    if (!root) return 0;
    let n = 0;
    (keys || ['h', 'd', 'a']).forEach(k => {
      const pct = votePct(v, k);

      const inBtn = root.querySelector(`[data-vpct="${k}"]`);
      if (inBtn) {
        const want = pct == null ? '' : `${pct}%`;
        if (inBtn.textContent !== want) {
          inBtn.textContent = want;
          if (want) bump(inBtn);
          n++;
        }
      }

      const num = root.querySelector(`[data-vnum="${k}"]`);
      if (num) {
        const want = pct == null ? '—' : `${pct}%`;
        if (num.textContent !== want) { num.textContent = want; bump(num); n++; }
      }

      const bar = root.querySelector(`[data-vbar="${k}"]`);
      if (bar) {
        const want = `${pct || 0}%`;
        if (bar.style.width !== want) { bar.style.width = want; n++; }
      }
    });

    const tot = root.querySelector('[data-vtotal]');
    if (tot) {
      const want = voteHead(v);
      if (tot.textContent !== want) { tot.textContent = want; n++; }
    }

    /* the detail panel prints the bare count under the bar */
    const cnt = root.querySelector('[data-vcount]');
    if (cnt) {
      const want = voteCount(v);
      if (cnt.textContent !== want) { cnt.textContent = want; bump(cnt); n++; }
    }
    return n;
  }

  /** true when two tallies differ in any side (not just their sum) */
  function sameTally(a, b) {
    if (!a || !b) return false;
    if (a.ready !== b.ready) return false;
    return a.count.h === b.count.h && a.count.d === b.count.d &&
      a.count.a === b.count.a && a.mine === b.mine;
  }

  /** walk every countdown once a second — a page left open overnight must
      not keep claiming "Closes in 15h" */
  function tickVoteClocks(list) {
    if (document.hidden) return;
    (list || []).forEach(m => {
      const el = document.querySelector(`[data-vsclock="${esc(m.id)}"]`);
      if (!el) return;
      const vs = voteState(m);
      if (el.textContent !== vs.msg) el.textContent = vs.msg;
      /* the amber accent only belongs to a ballot that is actually open */
      if (el.classList.contains('v-open') !== (vs.key === 'open')) {
        el.classList.toggle('v-open', vs.key === 'open');
      }
    });
  }

  /** numeric score increase between two polls (0 when nothing was scored) */
  function scoreDelta(before, after) {
    const a = Number(before), b = Number(after);
    if (!isFinite(a) || !isFinite(b)) return 0;
    return b > a ? b - a : 0;
  }

  /** goal / basket: glow the scoring team and float a "+2" above the score */
  function scoreFlash(root, side, delta) {
    if (!root || !delta) return;
    const away = side === 'away';
    const team = root.querySelector(away ? '.team.away' : '.team:not(.away)') ||
      (root.querySelectorAll('.mh-team') || [])[away ? 1 : 0];
    const score = root.querySelector('.sbox') || root.querySelector('.mh-score');
    if (team) {
      team.classList.remove('scored'); void team.offsetWidth;
      team.classList.add('scored');
      setTimeout(() => team.classList.remove('scored'), 1700);
    }
    if (score) {
      score.classList.remove('scored'); void score.offsetWidth;
      score.classList.add('scored');
      setTimeout(() => score.classList.remove('scored'), 1000);
      const b = document.createElement('span');
      b.className = 'score-pop';
      b.textContent = '+' + delta;
      score.appendChild(b);
      setTimeout(() => b.remove(), 1500);
    }
  }

  function stateBadge(m) {
    if (matchDisruption(m)) return `<span class="m-state st-pre">${stateText(m)}</span>`;
    if (m.state === 'in') {
      /* the badge only ever says Live. A timeout is still a match in
         progress as far as the feed is concerned, and the phase line next to
         the score already carries the break (Halftime / End of Q3). */
      return `<span class="m-state st-live" data-badge="${esc(m.id)}">` +
        '<span class="live-dot"></span>Live</span>';
    }
    if (m.state === 'post') return `<span class="m-state st-post">${stateText(m)}</span>`;
    return `<span class="m-state st-pre">Scheduled</span>`;
  }

  /** pick window: open from the moment a fixture is listed, closes 30 min
      before kick-off (no early opening window — only the deadline matters) */
  const PRED_CLOSE_BEFORE = 30 * 60 * 1000;

  function voteState(m) {
    const start = new Date(m.date).getTime();
    const now = Date.now();
    /* a build with no database behind it (or the published one that keeps
       the cloud switched off) cannot take a ballot whatever the clock says —
       "picks open, closes in 15h" over three dead buttons was the confusing
       half of this, so the state itself reports it */
    if (votesOffline) return { key: 'off', canVote: false, msg: votesOfflineNote || 'Voting is unavailable here' };
    if (!Cfg.voteOpen()) return { key: 'closed', canVote: false, msg: 'Predictions are paused by the admin' };
    const disruption = matchDisruption(m);
    if (disruption) return { key: disruption, canVote: false, msg: 'Predictions closed · ' + stateText(m).toLowerCase() };
    if (m.state === 'in') return { key: 'live', canVote: false, msg: 'Predictions closed · match in progress' };
    if (m.state === 'post' || start <= now) return { key: 'closed', canVote: false, msg: 'Predictions are closed' };
    const left = start - now;
    if (left <= PRED_CLOSE_BEFORE) {
      return { key: 'late', canVote: false, left,
        msg: `Predictions closed · kick-off in ${fmtDur(left)}` };
    }
    return { key: 'open', canVote: true, left, msg: `Closes in ${fmtDur(left - PRED_CLOSE_BEFORE)}` };
  }

  function matchCard(m, pred) {
    const hasD = pred ? pred.draw > 0.005 : leagueById(m.league).sport === 'soccer';
    const zone = tzFor(m.league);
    const tz = tzAbbr(m.date, zone);
    const vs = voteState(m);
    const winCls = (t) => (m.state === 'post' && m.completed === true && !awaitingFinal(m) && !matchDisruption(m) && (m.sport === 'soccer' ? Number(t.score) > Number(t === m.home ? m.away.score : m.home.score) : t.winner)) ? ' class="win"' : '';

    const phase = phaseLabel(m);
    const scoreTxt = (m.state === 'pre')
      ? `<div class="sbox"><div class="score pre">${fmtTimeIn(m.date, zone)}<span data-layout="display-block-font-size-9-5px-color-var-txt-3-font-weight-600-margin-top-1px">Kick-off</span></div></div>`
      : `<div class="sbox">
           <div class="score"><span${winCls(m.home)}>${esc(m.home.score ?? '-')}</span><span class="sep">:</span><span${winCls(m.away)}>${esc(m.away.score ?? '-')}</span></div>
           ${phase ? `<div class="s-meta"><span data-clock="${esc(m.id)}"${isPaused(m) ? ' class="paused"' : ''}>${esc(phase)}</span></div>` : ''}
         </div>`;

    /* every card stamps the same thing in the top-right corner — date, clock
       and zone — so a scheduled fixture and a live one read alike; the big
       kick-off time in the middle of a scheduled card is a second, louder
       copy of the same instant, not a different value */
    const timeTxt = `${fmtDateIn(m.date, zone)} · ${fmtTimeIn(m.date, zone)} ${tz}`;

    const v = VoteStore.get(m.id);
    const dis = vs.canVote ? '' : ' disabled';
    /* label and percentage are separate nodes so a fresher tally can patch
       just the number — replacing the whole button would drop the hover
       state and any click already in flight */
    const btnInner = (k, label) => {
      const p = votePct(v, k);
      return `${esc(label)}<span data-vpct="${k}" data-layout="opacity-8-margin-left-6px">${p == null ? '' : p + '%'}</span>`;
    };
    const btnCls = (k) => `vbtn ${v.mine === k ? 'on' : ''}`;

    const teamMark = t => global.TeamBadges.html(t,m.sport);
    const recLine = (side) => `<i class="ha ${side === 'h' ? 'h' : 'a'}">${side === 'h' ? 'Home' : 'Away'}</i>${esc(side === 'h' ? (m.home.record || m.home.ab) : (m.away.record || m.away.ab))}`;

    /* the baked snapshot has no origin, so the cloud gateway will not accept
       a ballot from it — say so instead of showing buttons that always fail */
    /* the reader should never have to guess whether a click will be counted:
       the line under the buttons says the pick is kept on this device, and
       switches wording when the owner closes voting to visitors */
    const guestNote = vs.key === 'late' ? ''
      : Cfg.guestVote()
        ? (GuestEmail.get()
          ? `<div class="vote-note"><span class="vn-dot"></span>Your pick is saved — view the result in My picks.</div>`
          : `<div class="vote-note"><span class="vn-dot"></span>Your pick is saved on this device · <b>add your email above to get the code</b></div>`)
        : `<div class="vote-note vn-lock"><span class="vn-dot"></span>Voting is closed for visitors right now</div>`;

    const voteBlock = (global.__SNAPSHOT || votesOffline)
      ? `<div class="vote-lock" data-layout="border-color-var-line-color-var-txt-3">${esc(votesOfflineNote || 'Predictions are currently unavailable')}</div>`
      : vs.key === 'late'
      ? `<div class="vote-lock">🔒 ${esc(vs.msg)}</div>`
      : `<div class="vhead"><span data-vtotal>${esc(voteHead(v))}</span>${v.mine ? '<span data-layout="color-var-blue-2-margin-left-auto">You voted</span>' : ''}
           <span data-vsclock="${esc(m.id)}" class="v-clock${vs.key === 'open' ? ' v-open' : ''}" data-layout="margin-left-auto">${esc(vs.msg)}</span></div>
         <div class="vote" data-vote="${esc(m.id)}">
           <button class="${btnCls('h')}" data-pick="h"${dis}>${btnInner('h', 'Home win')}</button>
           ${hasD ? `<button class="${btnCls('d')}" data-pick="d"${dis}>${btnInner('d', 'Draw')}</button>` : ''}
           <button class="${btnCls('a')}" data-pick="a"${dis}>${btnInner('a', 'Away win')}</button>
         </div>${guestNote}`;

    return `
    <div class="match${m.state==='in'&&!matchDisruption(m)?' is-live':''}" data-match-state="${esc(m.state)}" data-league="${esc(m.league)}" data-id="${esc(m.id)}" data-kickoff="${esc(m.date)}" data-final-result="${m.state==='post'&&!matchDisruption(m)&&m.completed===true&&m.home.score!==null&&m.away.score!==null&&String(m.home.score).trim()!==''&&String(m.away.score).trim()!==''&&Number.isFinite(Number(m.home.score))&&Number.isFinite(Number(m.away.score))?(Number(m.home.score)>Number(m.away.score)?'Home win':Number(m.home.score)<Number(m.away.score)?'Away win':'Draw'):''}">
      <div class="m-top">
        ${stateBadge(m)}
        <a class="m-lg" href="sports.html?league=${encodeURIComponent(m.league)}" title="${esc(m.leagueName)}">${leagueIcon(leagueById(m.league), 'm-top-ico')}<span class="m-lg-t">${esc(m.leagueName)}</span></a>
        ${stageLabel(m.stage) ? `<span class="m-stage" title="${esc(stageLabel(m.stage))}">${esc(stageLabel(m.stage))}</span>` : ''}
        <span class="m-time">${timeTxt}</span>
      </div>
      <div class="row">
        <div class="team">
          ${teamMark(m.home)}
          <div>
            <div class="nm">${esc(m.home.nm)}</div>
            <div class="rec">${recLine('h')}</div>
          </div>
        </div>
        ${scoreTxt}
        <div class="team away">
          ${teamMark(m.away)}
          <div>
            <div class="nm">${esc(m.away.nm)}</div>
            <div class="rec">${recLine('a')}</div>
          </div>
        </div>
      </div>
      ${scoreContext(m) ? `<div class="match-score-context" data-layout="text-align-center-font-size-12px-line-height-1-5-margin-6px-0-color-var-txt-2">${esc(scoreContext(m))}</div>` : ''}
      ${!pred ? '<div class="pred" role="status">Loading win probability…</div>' : pred.lowConfidence
        ? `<div class="pred">
             <div class="pred-top"><span>AI win probability</span><b>Not enough data</b></div>
             <div class="pred-note">Both teams are 0&ndash;0 on the season, so the model has no sample yet.
               Numbers appear once a few games have been played.</div>
           </div>`
        : `<div class="pred">
             <div class="pred-top"><span>${m.state === 'in' ? 'Win probability' : 'AI win probability'}</span></div>
             ${predBar(pred)}
           </div>`}
      ${voteBlock}
      <div data-layout="margin-top-12px-display-flex-align-items-center-gap-8px">
        <a class="btn btn-ghost" data-layout="height-30px-flex-1-justify-content-center-font-size-12px" href="match.html?league=${esc(m.league)}&id=${esc(m.id)}&d=${esc(m.bucket || ymd(new Date(m.date)))}">View details</a>
      </div>
    </div>`;
  }

  /** tournament / race / major cards (tennis, F1, golf) */
  function eventCard(m) {
    const zone = tzFor(m.league);
    const tz = tzAbbr(m.date, zone);
    const meta = [m.venue, m.fieldSize > 2 ? `${m.fieldSize} entries` : ''].filter(Boolean).join(' · ');
    return `
    <div class="match" data-league="${esc(m.league)}" data-id="${esc(m.id)}">
      <div class="m-top">
        ${stateBadge(m)}
        <a class="m-lg" href="sports.html?league=${encodeURIComponent(m.league)}">${leagueIcon(leagueById(m.league), 'm-top-ico')}${esc(m.leagueName)}</a>
        <span class="m-time">${fmtDateIn(m.date, zone)} · ${fmtTimeIn(m.date, zone)} ${tz}</span>
      </div>
      <div class="ev-icon">${leagueIcon(leagueById(m.league), 'ev-ico')}</div>
      <div class="ev-name">${esc(m.eventName || m.leagueName)}</div>
      <div class="ev-meta">${esc(meta || 'Upcoming')}</div>
      <div data-layout="margin-top-16px-display-flex-align-items-center-gap-8px">
        <span data-layout="font-size-11px-color-var-txt-3">${m.state === 'in' ? 'In progress' : m.state === 'post' ? 'Finished' : 'Upcoming'}</span>
        <a class="btn btn-ghost" data-layout="margin-left-auto-height-28px-font-size-11-5px" href="match.html?league=${esc(m.league)}&id=${esc(m.id)}&d=${esc(m.bucket || ymd(new Date(m.date)))}">Details →</a>
      </div>
    </div>`;
  }

  /** render any normalised event */
  function anyCard(m, ctx) {
    if (!m.versus) return eventCard(m);
    if (leagueById(m.league).sport === 'soccer' && !ctx) return matchCard(m, null);
    if (!m._pred) m._pred = predict(m.league, m.home, m.away, ctx);
    return matchCard(m, m._pred);
  }

  /* ---------------- chrome ----------------
     This build is a pure Match Center: the marketplace link bar (Currency /
     Items / … / My Orders) and the currency switcher are gone, because no
     trading surface is published here any more. The topbar carries the entry
     links, the reader's own predictions and the time-zone picker.
     The day / night button came out on the owner's call (2026-10-29) — the
     theme itself is untouched: the saved choice still wins and a visitor who
     never chose one gets the console default, which is applied before paint.
     Any later trigger just needs a [data-theme-btn] attribute. */
function renderChrome() {
    const hosted = !!(global.MatchHost && global.MatchHost.enabled);
    const ann = Cfg.announce();
    const head = document.createElement('div');
    head.innerHTML = window.mcMarkup(`
    ${ann ? `<div class="announce ${esc(ann.level)}"><div class="wrap"><span class="a-ico">📣</span><span>${esc(ann.text)}</span></div></div>` : ''}
    <div class="topbar">
      <div class="wrap">
        <a class="site-brand" href="index.html" aria-label="MMOEXP Match Center home"><img class="site-brand-logo" src="assets/mmoexp-brand.svg" width="164" height="30" alt="MMOEXP"><span class="site-brand-product">MATCH CENTER</span></a>
        <nav class="primary-nav" aria-label="Main navigation">
          <a class="btn btn-ghost tn-home" href="index.html">Home</a>
          <a class="btn btn-ghost tn-mc" href="sports.html">Match Center</a>
          <a class="btn btn-ghost tn-rewards" href="rewards.html">Rewards Store</a>
        </nav>
        <div class="top-actions">
          <div class="mypick">
            <button class="mypick-btn" id="mypick-btn" type="button" aria-haspopup="menu" aria-expanded="false">
              <span class="mypick-ico" aria-hidden="true">▤</span>
              <span>My picks</span>
              <span class="tz-caret" aria-hidden="true"></span>
            </button>
            <div class="mypick-menu" id="mypick-menu" hidden></div>
          </div>
          <div class="tz-pick">
            <button class="tz-btn" id="tz-btn" type="button" aria-haspopup="listbox" aria-expanded="false"
                    title="Kick-off times follow the match venue unless you pick a zone">
              <span class="tz-btn-ico" id="tz-btn-ico"></span>
              <span class="tz-cur" id="tz-btn-label">Match venue (auto)</span>
              <span class="tz-caret" aria-hidden="true"></span>
            </button>
            <div class="tz-menu" id="tz-menu" role="listbox" aria-label="Time zone for kick-off times" hidden></div>
          </div>
          <button class="header-account" type="button" data-arena="verify">Sign in</button>
        </div>
      </div>
    </div>`);
    const currentPage = location.pathname.split('/').pop() || 'index.html';
    head.querySelectorAll('.primary-nav>a').forEach(a => { if (a.getAttribute('href') === currentPage) a.setAttribute('aria-current','page'); });
    if (hosted) {
      head.querySelector('.site-brand')?.remove();
      const account = head.querySelector('.header-account');
      if (account) {const link=document.createElement('a');link.href='account.html';link.className='btn btn-ghost';link.textContent='My account';account.replaceWith(link);}
      head.querySelector('.primary-nav')?.setAttribute('aria-label','Match Center navigation');
    }
    while (head.firstChild) document.body.insertBefore(head.firstChild, document.body.firstChild);
    Theme.paint();                    // the button only exists from here on
    paintTzSelect();
    paintMyPredictions();
  }

  /* ---------------- time zone picker ----------------
     A native <select> cannot carry a flag per row, so the picker is a button
     plus a listbox. Rows are built once and only the highlight moves, which
     keeps the popup cheap to reopen on a phone. */
  let tzPickBound = false;

  function tzFlagHTML(flag) {
    /* A missing png used to leave the browser's broken-image glyph in the row
       (Türkiye did exactly that until tr.png was added). Swapping in the globe
       mark keeps the row readable even if a file is ever missing again. */
    return flag
      ? `<img class="tz-f" src="assets/flags/${flag}.${flag==='ro'?'svg':'png'}" alt="" width="18" height="18" decoding="async" loading="lazy" data-image-fallback="&#9678;">`
      : '<span class="tz-f tz-f-globe" aria-hidden="true">◎</span>';
  }

  function tzRowHTML(id, label, flag, cls) {
    return `<button class="tz-row${cls ? ' ' + cls : ''}" type="button" role="option" aria-selected="false" data-tz="${esc(id)}">` +
      tzFlagHTML(flag) + `<span class="tz-nm">${esc(label)}</span></button>`;
  }

  /* Both header popovers hang off the right edge of their own button, so on a
     phone the panel pokes out past the left of the viewport. Reset to the
     stylesheet position, measure, and if it escapes either edge re-anchor it
     with an explicit left offset (margin-left does nothing on an absolutely
     positioned box whose right edge is pinned). */
  function clampPopover(menu, btn) {
    if (!menu||!btn) return;
    menu.style.left='';menu.style.right='';menu.style.top='';menu.style.maxHeight='';
    const pad=8,vw=window.innerWidth,op=menu.offsetParent||document.body,origin=op.getBoundingClientRect(),bar=btn.closest('.topbar')?.getBoundingClientRect(),anchor=btn.getBoundingClientRect();
    const top=Math.max(anchor.bottom+6,bar?.bottom||0),room=Math.max(64,window.innerHeight-top-pad),limit=parseFloat(getComputedStyle(menu).maxHeight);
    menu.style.top=Math.round(top-origin.top)+'px';menu.style.maxHeight=Math.floor(Number.isFinite(limit)?Math.min(limit,room):room)+'px';
    const r=menu.getBoundingClientRect();
    if(r.left<pad||r.right>vw-pad){const want=Math.max(pad,Math.min(r.left,vw-pad-r.width));menu.style.right='auto';menu.style.left=Math.round(want-origin.left)+'px';}
  }

  function tzPickSync() {
    const btn = $('#tz-btn'), menu = $('#tz-menu'), ico = $('#tz-btn-ico'), lbl = $('#tz-btn-label');
    if (!btn || !menu) return;
    const opt = TZ_OPTIONS.find(o => o.id === tzPref);
    if (ico) ico.innerHTML = window.mcMarkup(tzFlagHTML(opt && opt.flag));
    if (lbl) lbl.textContent = opt ? opt.label : 'Match venue (auto)';
    /* the phone layout drops the full label and prints this short code instead,
       so "Match venue (auto)" has to become something a 180px-wide half row can
       hold — "Venue" reads better there than the bare "Auto" it used to be */
    let abbr = 'Venue';
    if (opt) {
      try {
        const p = new Intl.DateTimeFormat('en-US', { timeZone: opt.id, timeZoneName: 'short' })
          .formatToParts(new Date());
        abbr = ((p.find(x => x.type === 'timeZoneName') || {}).value || opt.label.split(' ')[0])
          .replace(/^GMT/, 'UTC');
      } catch (e) { abbr = opt.label.split(' ')[0]; }
    }
    btn.dataset.abbr = abbr;
    $$('.tz-row', menu).forEach(r => {
      const on = r.dataset.tz === tzPref;
      r.classList.toggle('on', on);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  /** build the listbox once, then keep the current-value label in sync */
  function paintTzSelect() {
    const btn = $('#tz-btn'), menu = $('#tz-menu');
    if (!btn || !menu) return;

    if (!tzPickBound) {
      tzPickBound = true;
      menu.innerHTML = window.mcMarkup(tzRowHTML(TZ_VENUE, 'Match venue (auto)', null, 'tz-row-venue') +
        TZ_OPTIONS.map(o => tzRowHTML(o.id, o.label, o.flag)).join(''));

      const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
      const open = () => {
        const other=$('#mypick-menu');if(other&&!other.hidden)$('#mypick-btn')?.click();
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        clampPopover(menu, btn);
        const on = menu.querySelector('.tz-row.on');
        if(on){const bounds=menu.getBoundingClientRect(),row=on.getBoundingClientRect();if(row.top<bounds.top)menu.scrollTop+=row.top-bounds.top;else if(row.bottom>bounds.bottom)menu.scrollTop+=row.bottom-bounds.bottom;}
      };

      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (menu.hidden) open(); else close();
      });
      menu.addEventListener('click', e => {
        const row = e.target.closest('.tz-row');
        if (!row) return;
        Tz.set(row.dataset.tz);       /* fires p2pah:tz → every card re-renders */
        close();
        tzPickSync();
      });
      document.addEventListener('click', e => {
        if (menu.hidden) return;
        if (e.target === btn || btn.contains(e.target) || menu.contains(e.target)) return;
        close();
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      window.addEventListener('resize',()=>{if(!menu.hidden)clampPopover(menu,btn);});
      window.addEventListener('p2pah:tz', tzPickSync);
    }
    tzPickSync();
  }

  /* ---------------- "My Predictions" drop-down ----------------
     Lives in the top bar on every page. It reads this browser's own ballot
     history from the server (team names + verdicts ride along in the row, so
     nothing has to be re-fetched from ESPN) and paints settled picks with a
     ✓/✗ and still-open ones with a kick-off time. */
  let mypickBound = false;
  let mypickLoaded = false;
  let mypickSeq = 0;          /* guards against an older read landing last */
  let mypickTimer = null;     /* live refresh while the menu is open */
  let mypickPing = null;      /* debounce for picksChanged bursts */

  const PICK_LABEL = { h: 'Home', d: 'Draw', a: 'Away' };

  /* The drop-down is the only place a visitor sees every pick they ever made,
     so it is also the natural place to throw them away. A settled row is the
     reader's record and a pick inside the 30-minute lock cannot be withdrawn —
     both stay, and the row count in the toast says how many actually went. */
  function mypickFootHTML(canClear, hint, lockedOnly) {
    const title = canClear
      ? 'Remove every pick that is still open — settled ones are kept'
      : lockedOnly
        ? 'These picks are locked — a match cannot be withdrawn once it has kicked off'
        : 'Nothing to clear — settled predictions are kept as your record';
    return `<div class="mp-foot">` +
      (hint ? `<span class="mp-foot-n">${esc(hint)}</span>` : '') +
      `<button class="mp-clr" type="button"${canClear ? '' : ' disabled'} title="${title}">Clear all</button>` +
      `</div>`;
  }

  /* a pick is locked from 30 minutes before kick-off, exactly like the ballot
     on the card — the server refuses to delete those, so the panel must not
     offer a button that would report "cleared 0" */
  const PICK_LOCK_MS = 30 * 60e3;
  function pickLocked(p) {
    if (p.settled) return false;
    const k = p.kickoff ? new Date(p.kickoff).getTime() : NaN;
    return isFinite(k) && k - Date.now() <= PICK_LOCK_MS;
  }

  /* A row is a way into the fixture, not just a label: the reader opened this
     panel to check on a call, and the detail page is where the score, the
     model's line and their own pick sit together. Same ?league&id&d trio the
     cards carry, plus the share code when the host gates the site behind one. */
  function pickHref(p) {
    if (!p.league || !p.match_id) return null;
    let sc = null;
    try { sc = new URLSearchParams(location.search).get('sharecode'); } catch (e) {}
    /* the day is the competition's own calendar day — ESPN files a fixture
       under that zone, so the reader's own clock must not shift the bucket
       (a 20:00Z kick-off is still "30 Oct" in Madrid, "31 Oct" in Shanghai) */
    return 'match.html?league=' + encodeURIComponent(p.league) +
      '&id=' + encodeURIComponent(p.match_id) +
      '&d=' + (p.kickoff ? dateKeyIn(p.kickoff, tzVenue(p.league)) : '') +
      (sc ? '&sharecode=' + encodeURIComponent(sc) : '');
  }

  /* ---------------- did the pick come in? ----------------
     The server stamps hit/miss only when the console settles the match, so a
     fixture that finished an hour ago still reads as "locked" until somebody
     opens the console. That is the exact question the reader opens this list
     to answer, so the score is read as well and the pick judged here. The
     house's own flag always wins where it exists — that is the record the
     discount codes are issued against. */
  const pickScoreCache = new Map();     // match_id -> { hs, as, state }
  let pickScoreBusy = false;

  function pickKickedOff(p) {
    const k = p && p.kickoff ? new Date(p.kickoff).getTime() : NaN;
    return isFinite(k) && k <= Date.now();
  }

  function verdictOfScore(pick, sc) {
    if (!sc || sc.state !== 'post') return null;
    if (!isFinite(sc.hs) || !isFinite(sc.as)) return null;
    return (sc.hs > sc.as && pick === 'h') ||
      (sc.hs < sc.as && pick === 'a') ||
      (sc.hs === sc.as && pick === 'd');
  }

  /** 'hit' | 'miss' | 'live' | 'pending' | 'open' for one ballot */
  function pickVerdict(p) {
    if (!p) return 'open';
    if (p.settled) return p.hit ? 'hit' : 'miss';
    /* the ballot rows on the Match Center sidebar carry `id`, the ones from
       the server carry `match_id` — both name the same fixture */
    const id = String(p.match_id != null ? p.match_id : p.id != null ? p.id : '');
    const sc = p._sc || pickScoreCache.get(id) || null;
    if (sc && sc.state === 'in') return 'live';
    const ok = verdictOfScore(p.pick, sc);
    if (ok !== null) return ok ? 'hit' : 'miss';
    /* kicked off and still no score to read — the result is not out yet */
    return pickKickedOff(p) ? 'pending' : 'open';
  }

  /* One scoreboard call per league+day covers every ballot of that day, and
     the answer is cached for the life of the page: a settled console read and
     an open menu just re-render, they do not fetch again. */
  async function hydratePickScores(picks) {
    if (pickScoreBusy) return false;
    const jobs = new Map();
    (picks || []).forEach(p => {
      if (!p || p.settled || !p.league || !p.kickoff) return;
      const cp = pickScoreCache.get(String(p.match_id));
      /* a finished score never changes, a live one does — so a cached "in"
         entry is re-read once a minute instead of standing for ever */
      if (cp && !(cp.state === 'in' && Date.now() - (cp.at || 0) > 60000)) return;
      if (!pickKickedOff(p)) return;
      const day = dateKeyIn(p.kickoff, tzVenue(p.league));
      jobs.set(p.league + '|' + day, { league: p.league, day });
    });
    if (!jobs.size) return false;
    pickScoreBusy = true;
    let got = false;
    try {
      await Promise.all(Array.from(jobs.values()).map(async j => {
        try {
          const list = await fetchScoreboard(j.league, j.day);
          (list || []).forEach(m => {
            if (!m || !m.home || !m.away) return;
            pickScoreCache.set(String(m.id),
              { hs: m.home.score, as: m.away.score, state: m.state, at: Date.now() });
          });
          got = true;
        } catch (e) { /* a quiet feed leaves the row "awaiting result" */ }
      }));
    } finally { pickScoreBusy = false; }
    return got;
  }

  function mypickRowHTML(p) {
    const pick = PICK_LABEL[p.pick] || '—';
    const zone = tzFor(p.league);
    const teams = (p.home && p.away)
      ? `${esc(p.home)} <span class="mp-vs">vs</span> ${esc(p.away)}`
      : `<span class="mp-missing">fixture #${esc(p.match_id)}</span>`;
    /* the verdict first: "did I get that one right?" is the reason the panel
       gets opened, and a finished fixture is judged from its score even
       before the console settles it */
    const v = pickVerdict(p);
    let tail;
    if (v === 'hit' || v === 'miss') {
      tail = `<span class="mp-verdict ${v === 'hit' ? 'mp-win' : 'mp-lose'}">${v === 'hit' ? '✓' : '✗'}</span>`;
    } else if (v === 'live') {
      const sc = p._sc || pickScoreCache.get(String(p.match_id)) || {};
      tail = `<span class="mp-when mp-live">${isFinite(sc.hs) && isFinite(sc.as) ? `${sc.hs}–${sc.as}` : 'Live'}</span>`;
    } else if (pickLocked(p)) {
      /* kicked off — the pick stands and can no longer be withdrawn */
      tail = `<span class="mp-when mp-lock">Locked</span>`;
    } else {
      /* "Oct 31, Sat 20:30" was eating a third of a 330px panel and squeezing
         the team names into "Chelsea vs…" — the weekday earns its place on a
         card, not on a row that already carries a date */
      tail = p.kickoff
        ? `<span class="mp-when">${esc(fmtDateIn(p.kickoff, zone).replace(/,\s*\S+$/, ''))} ${esc(fmtTimeIn(p.kickoff, zone))}</span>`
        : '';
    }
    const inner = `<span class="mp-pick">${pick}</span>
      <span class="mp-teams">${teams}</span>
      ${tail}
      <span class="mp-go" aria-hidden="true">›</span>`;
    const href = pickHref(p);
    return href
      ? `<a class="mypick-row" href="${esc(href)}">${inner}</a>`
      : `<div class="mypick-row">${inner}</div>`;
  }

  function paintPickList(menu, picks, localN) {
    const open = picks.filter(p => !p.settled);
    /* only the picks the server will actually drop — a locked one is still
       "open" in the tally but must not enable the button */
    const clearable = open.filter(p => !pickLocked(p)).length;
    /* the tally is counted from the same verdicts the rows show, so the line
       above the list can never disagree with it */
    let hit = 0, miss = 0, pending = 0;
    picks.forEach(p => {
      const v = pickVerdict(p);
      if (v === 'hit') hit += 1;
      else if (v === 'miss') miss += 1;
      else pending += 1;
    });
    const stat = [];
    if (hit) stat.push(`<span class="mp-hit">${hit} ✓</span>`);
    if (miss) stat.push(`<span class="mp-miss">${miss} ✗</span>`);
    if (pending) stat.push(`<span>${pending} to come</span>`);
    const head = `<div class="mp-stat">${stat.join('') || '<span>0 picks</span>'}</div>`;
    /* The panel is re-painted on every tally refresh, and rebuilding the list
       would drop a reader who is halfway down their history back to row one.
       The position is carried across the rebuild; a first paint has none and
       starts at the top by itself. */
    const prev = menu.querySelector('.mp-rows');
    const keepTop = prev ? prev.scrollTop : 0;
    const rows = picks.map(mypickRowHTML).join('');
    /* the ballot lives in its own scrollport: the tally above and the action
       below stay put while a long history scrolls between them */
    const list = `<div class="mp-rows">${rows}</div>`;
    const hint = (open.length && !clearable && !localN)
      ? `${open.length} locked at kick-off`
      : '';
    menu.innerHTML = window.mcMarkup(head + list +
      mypickFootHTML(clearable > 0 || localN > 0, hint, !clearable && open.length > 0));
    if (keepTop) {
      const sc = menu.querySelector('.mp-rows');
      if (sc) sc.scrollTop = keepTop;
    }
  }

  function paintMyPredictions() {
    const btn = $('#mypick-btn'), menu = $('#mypick-menu');
    if (!btn || !menu) return;

    if (!mypickBound) {
      mypickBound = true;
      const stopPoll = () => {
        if (mypickTimer) { clearInterval(mypickTimer); mypickTimer = null; }
      };
      const close = () => {
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        stopPoll();
      };
      const open = () => {
        const other=$('#tz-menu');if(other&&!other.hidden)$('#tz-btn')?.click();
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        clampPopover(menu, btn);
        /* always re-read while opening. A ballot cast since the last visit
           (this card, the detail page, another tab) has to be in the list
           the next time the menu comes down — the old code cached the first
           answer for the life of the page, so a fresh vote never showed up.
           When rows are already on screen the refresh stays silent so the
           list does not blink back to "Reading…". */
        loadMyPredictions(menu, mypickLoaded);
        /* An open list is a live view, not a snapshot: a match can settle in
           the console, or a ballot can be cast on another tab, while the list
           is on screen. This poll keeps it honest, and it stops the moment the
           menu closes or the tab goes to the background, so a menu nobody is
           looking at costs nothing. */
        stopPoll();
        mypickTimer = setInterval(() => {
          if (menu.hidden || document.hidden) return;
          loadMyPredictions(menu, true);
        }, 10000);
      };
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (menu.hidden) open(); else close();
      });
      document.addEventListener('click', e => {
        if (menu.hidden) return;
        if (e.target === btn || btn.contains(e.target) || menu.contains(e.target)) return;
        close();
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      window.addEventListener('resize',()=>{if(!menu.hidden)clampPopover(menu,btn);});
      /* "Clear all" lives at the bottom of the list. The menu is rebuilt on
         every read, so the handler is delegated from the panel instead of
         bound to the button itself. */
      menu.addEventListener('click', e => {
        const b = e.target.closest && e.target.closest('.mp-clr');
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        if (b.disabled) return;
        clearPicks(b);
      });
      /* a cast or a "clear all" in this tab — repaint at once instead of
         waiting for the next poll tick. Bursts (cast + tally) collapse into a
         single read. */
      document.addEventListener('p2:picks', () => {
        if (menu.hidden) return;
        if (mypickPing) clearTimeout(mypickPing);
        mypickPing = setTimeout(() => {
          mypickPing = null;
          if (!menu.hidden) loadMyPredictions(menu, true);
        }, 150);
      });
      /* Keep the already-open list in sync with the selected display zone. */
      window.addEventListener('p2pah:tz', () => {
        if (!menu.hidden && mypickLoaded) loadMyPredictions(menu, true);
      });
    }
  }

  async function loadMyPredictions(menu, silent) {
    if (global.ArenaPredictions) { global.ArenaPredictions.paintMenu(menu); return; }
    const seq = ++mypickSeq;
    if (!silent) menu.innerHTML = window.mcMarkup(`<div class="mp-loading">Reading your predictions…</div>`);
    const remote = VoteStore && VoteStore.remote;
    const localN = Object.keys(VoteStore._read()).length;
    if (!remote || !remote.myPicks) {
      menu.innerHTML = window.mcMarkup(`<div class="mp-empty">Predictions are not available right now.</div>`
        + (localN ? mypickFootHTML(true, `${localN} kept on this device`) : ''));
      mypickLoaded = true;
      return;
    }
    try {
      const picks = await remote.myPicks();
      if (seq !== mypickSeq) return;         /* a newer read won the race */
      mypickLoaded = true;
      if (!picks.length) {
        menu.innerHTML = window.mcMarkup(`<div class="mp-empty">No predictions yet — pick a winner on any match card.</div>`
          + (localN ? mypickFootHTML(true, `${localN} kept on this device`) : ''));
        return;
      }
      paintPickList(menu, picks, localN);
      /* the rows can read a finished score even before the console settles
         the match, so the verdicts are filled in a moment after the list is
         already usable — never in front of it */
      hydratePickScores(picks).then(ok => {
        if (!ok || seq !== mypickSeq || menu.hidden) return;
        paintPickList(menu, picks, localN);
        clampPopover(menu, $('#mypick-btn'));
      });
    } catch (e) {
      if (seq !== mypickSeq) return;
      /* a failed refresh keeps whatever is already on screen — a stale list
         beats an error box the reader did not ask for. Only the first read
         (nothing on screen yet) gets to report the failure, and it leaves the
         cache cold so the next open tries again. */
      if (silent) return;
      menu.innerHTML = window.mcMarkup(`<div class="mp-empty">Could not load predictions (${esc((e && e.message) || 'error')}).</div>`);
      mypickLoaded = false;
    }
  }

  /* ---------- clear the ballot from the drop-down ----------
     Two halves have to agree, exactly like the sidebar card on the Match
     Center page: the server owns the ballots (and refuses to touch a settled
     match or one inside the 30-minute lock window) while localStorage owns the
     "you voted" marks the cards draw. Clearing one alone would leave a card
     still showing an old pick, so both go together, the panels that are on
     screen are asked to redraw, and the toast reports what actually went. */
  async function clearPicks(btn) {
    const menu = $('#mypick-menu');
    const label = btn.textContent;
    const remote = VoteStore.remote;
    const localN = Object.keys(VoteStore._read()).length;
    if (!localN && !(remote && remote.clear)) return;

    btn.disabled = true;
    btn.textContent = 'Clearing…';
    let deleted = 0;
    try {
      if (remote && remote.clear) {
        const r = await remote.clear();
        deleted = Number(r && r.deleted) || 0;
      }
      const n = VoteStore.forget();
      toast(deleted
        ? `Cleared ${deleted} prediction${deleted === 1 ? '' : 's'}`
        : n
          ? `Cleared ${n} prediction${n === 1 ? '' : 's'} on this device`
          : `Nothing cleared — picks are locked once the match kicks off`);
      /* the page under the panel has to drop its highlight and re-read the
         tallies — it knows which matches it is showing, this file does not */
      try { document.dispatchEvent(new CustomEvent('p2:cleared', { detail: { deleted } })); } catch (e) {}
      if (menu && !menu.hidden) loadMyPredictions(menu, true);
    } catch (e) {
      toast('Could not clear predictions — please retry');
    } finally {
      btn.textContent = label;
      btn.disabled = false;
    }
  }

  function footer() {
    const footerOrder = ["eng-1","esp-1","ita-1","ger-1","fra-1","por-1","ned-1","usa-1","ksa-1","uefa-champions","uefa-europa","uefa-europa-conf","eng-fa","eng-league_cup","esp-copa_del_rey","ita-coppa_italia","ger-dfb_pokal","fra-coupe_de_france","eng-charity","esp-super_cup","ita-super_cup","ger-super_cup","fra-super_cup","fifa-world","uefa-euro","conmebol-america","uefa-nations","nba","nfl","college-football","mlb"];
    const vis = visibleLeagues().slice().sort((a, b) => {
      const rank = id => { const index = footerOrder.indexOf(id); return index < 0 ? footerOrder.length : index; };
      return rank(a.id) - rank(b.id);
    });
    /* a way into the whole schedule, not just one competition at a time —
       same badge plate as the league marks, generic grid glyph inside */
    const allIco = '<span class="lg-badge"><svg class="fl-ico" viewBox="0 0 24 24" fill="none" ' +
      'stroke="#fff" stroke-width="2.4" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="3.2" y="3.2" width="7.6" height="7.6" rx="1.8"/>' +
      '<rect x="13.2" y="3.2" width="7.6" height="7.6" rx="1.8"/>' +
      '<rect x="3.2" y="13.2" width="7.6" height="7.6" rx="1.8"/>' +
      '<rect x="13.2" y="13.2" width="7.6" height="7.6" rx="1.8"/></svg></span>';
    const f = document.createElement('footer');
    f.innerHTML = window.mcMarkup(`<div class="wrap">
      <div>
        <div class="footer-heading"><a href="index.html" class="footer-wordmark"><img class="footer-brand-logo" src="assets/mmoexp-brand.svg" width="150" height="28" alt="MMOEXP"></a><span>Match Center</span><div class="footer-tools"><button class="footer-theme-toggle" data-theme-btn type="button" aria-label="Switch theme">Theme</button><a class="footer-rewards" href="rewards.html">Rewards store ↗</a></div></div>
        <div class="fl">
          <a class="fl-all" href="sports.html">${allIco}<span>Match Center</span></a>
          ${vis.map(l => `<a href="sports.html?league=${esc(l.id)}">${(l.logo || l.id === 'college-football') ? leagueIcon(Object.assign({},l,{logoDark:l.logo}), 'fl-ico') : '<span class="lg-badge" title="Competition icon"><svg class="fallback-trophy" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v6a4 4 0 0 1-8 0V3Z"/><path d="M8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4M12 13v5m-4 3h8m-7-3h6v3H9z"/></svg></span>'}<span>${esc(l.name)}</span></a>`).join('')}
        </div>
      </div>
    </div>`);
    document.body.appendChild(f);
    Theme.paint();
  }

  /* ---------------- day / night mode ----------------
     the theme lives on <html data-theme>, so the stylesheet swaps tokens
     and no component has to re-render when it changes */
  const Theme = {
    KEY: 'p2pah_theme',
    read() {
      try {
        const v = localStorage.getItem(this.KEY);
        return (v === 'light' || v === 'dark') ? v : null;
      } catch (e) { return null; }
    },
    current() {
      return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    },
    paint() {
      const t = this.current();
      /* the topbar button is gone, so this now mostly keeps <meta theme-color>
         in step with the page and paints any [data-theme-btn] a later trigger
         might add */
      $$('#theme-btn,[data-theme-btn]').forEach(b => {
        b.textContent = t === 'dark' ? '☀ Light' : '☾ Dark';
        b.title = t === 'dark' ? 'Switch to day mode' : 'Switch to night mode';
        b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
        b.setAttribute('aria-pressed', t === 'light' ? 'true' : 'false');
      });
      const m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', t === 'dark' ? '#080b10' : '#eef2f8');
    },
    set(t) {
      document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
      try { localStorage.setItem(this.KEY, t); } catch (e) {}
      this.paint();
    },
    toggle() { this.set(this.current() === 'dark' ? 'light' : 'dark'); },
    init() {
      const saved = this.read();
      /* Keep an existing visitor's choice; new visitors use the site default. */
      const t = saved || Cfg.theme();
      document.documentElement.setAttribute('data-theme', t);
      this.paint();
      document.addEventListener('click', e => {
        const b = e.target && e.target.closest && e.target.closest('#theme-btn,[data-theme-btn]');
        if (!b) return;
        e.preventDefault();
        this.toggle();
      });
    }
  };
  Theme.init();

  global.P2 = {
    SPORTS, sportById, LEAGUES, leagueById, leaguesBySport, leagueIcon, Theme, Cfg, visibleLeagues,
    $, $$, pad, ymd, esc, fmtTime, fmtDate, fmtWhen, fmtDur, tzLabel, toast, mapLimit,
    /* time zones: "venue" follows the competition, anything else is the
       reader's explicit choice from the dropdown */
    Tz, TZ_OPTIONS, TZ_VENUE, TZ_DEFAULT, tzFor, tzVenue, tzCity, tzAbbr, tzParts, dateKeyIn, fmtTimeIn, fmtDateIn,
    fmtDateKey, tzPrefLabel, tzSummary, PAGE_SIZE, pageSlice, pagerHTML, bindPager,
    /* finished matches: a quarter of an hour at the top of the list, then
       half an hour in the live lists, then gone */
    FINAL_TOP_MS, FINAL_KEEP_MS, finalEndAt, noteFinal, finalGone, finalTopAt, rankMatch,
    fetchMatchEnd, hydrateEndTimes,
    TRANSPORT, ensureTransport,
    /* true for the self-contained build-share.js output: fixtures come from
       the baked snapshot, so the live poller must stay off there */
    OFFLINE: !!global.__SNAPSHOT,
    fetchScoreboard, fetchMatchDetails, boardFetch, eventsOf, fetchTeamStats, fetchCalendar, stageFor, predict, predictLog5, predictSoccer,
    VoteStore, votePct, voteHead, voteCount, voteError, paintBackendless, pickLocked, pickVerdict, hydratePickScores, pickHref, matchCard, eventCard, anyCard, predBar, stateBadge, phaseLabel, syncClock,
    pauseInfo, isPaused, stateText,
    /* live team records: the "1-0" under a team name */
    noteRecord, teamRecord, absorbRecords, refreshMatchRecord, refreshTeamRecords,
    tickClockLabels, visibleScoreTargets, awaitingFinal, needsScoreRefresh, matchDisruption, stateText, scoreContext, scoreFlash, scoreDelta, voteState, stageLabel,
    /* live ballots: patch numbers in place instead of rebuilding buttons */
    paintVoteNumbers, sameTally, tickVoteClocks, bump,
    PRED_CLOSE_BEFORE, renderChrome, footer, paintTzSelect, GuestEmail
  };
})(window);
