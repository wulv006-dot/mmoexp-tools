/* =========================================================
 *  ui.js — console views
 *
 *  One delegated click handler drives every screen: buttons carry
 *  data-act / data-id, so a re-render never leaves a stale listener
 *  behind. Views are plain functions that fetch and print HTML.
 * ========================================================= */
(function () {
  'use strict';

  var A = window.Api;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };

  var THEME_KEY = 'p2pah_admin_theme';

  var S = {
    view: 'overview',
    days: 14,
    qDays: 30,
    /* settlement schedule window — one day at a time, the same control the
       public Match Center uses (seven-cell rail over an anchor date) plus a
       league filter. `lgSel` stays null until the console has read the
       config, so the first paint shows every competition. */
    fxAnchor: null,     // 'YYYY-MM-DD' — the day the table is built from
    lgSel: null,        // null = all leagues, otherwise an array of ids
    base: 10,
    Q_PER: 10,          // settlement table: rows per page
    qPage: 1,           // settlement table: current page
    userSearch: '',
    users: [],
    rules: null,
    dCodes: [],
    codes: [],          // discount-code management page: the full pool
    codeFilter: '',     // all | open | expired | void ('' = 可用，若一张可用的都没有则看全部)
    codeSearch: '',
    C_PER: 10,          // code table: rows per page
    cPage: 1,
    cOpen: {},          // code -> true when its holders panel is expanded
    dcOpen: {},         // match_id -> true when that fixture's code panel is expanded
    dcEdit: {},         // code -> unsaved inline edits {code, pct, days, tpl}
    cfg: null,
    cfgEdit: null,
    ov: null,
    trend: [],
    leagues: [],
    queue: [],
    summary: [],
    topv: [],
    bans: [],
    audit: [],
    busy: false
  };

  /* ---------------- theme ---------------- */
  var Theme = {
    current: function () { return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; },
    paint: function () {},
    toggle: function () {
      document.documentElement.setAttribute('data-theme', 'light');
      this.paint();
    }
  };

  /* ---------------- tiny utils ---------------- */
  var toastTimer;
  function toast(msg, bad) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 2600);
  }
  function copy(text) {
    var done = function () { toast('已复制 ' + text); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动选中', true); }
    ta.remove();
  }
  function fmt(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes());
  }
  /* yyyy-mm-dd for <input type="date">, in the operator's own timezone */
  function dateVal(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  /* yyyy-mm-dd N days from today, for a code's default expiry */
  function dateIn(days) { return dateVal(new Date(Date.now() + (Number(days) || 30) * 864e5).toISOString()); }
  function codeErr(e) {
    var m = String((e && (e.code || e.message)) || e);
    if (/code_taken/.test(m)) return '这个码已经被别的场次占用了';
    if (/code_too_short/.test(m)) return '码至少 3 个字符';
    if (/code_too_long/.test(m)) return '码最多 40 个字符';
    if (/code_bad_chars/.test(m)) return '码只能用字母、数字、汉字和短横';
    if (/no_fixture_data/.test(m)) return '这场没有投票数据，先用模板结算一次';
    if (/no_such_code/.test(m)) return '找不到这张码，刷新一下';
    return m;
  }
  /* ---- the code template, evaluated in the browser ---------------------
     the console shows the exact string the server would mint (same rules as
     public.team_slug + admin_issue_code_for_match) so an operator sees the
     real code instead of an empty box waiting for a placeholder. */
  /* accents are folded to their base letter, not deleted: "Alavés" must
     become "Alaves", not "Alavs". Matches the server's unaccent() step. */
  function foldName(name) {
    var s = String(name == null ? '' : name);
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return s
      .replace(/ø/g, 'o').replace(/Ø/g, 'O')
      .replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .replace(/ß/g, 'ss')
      .replace(/æ/g, 'ae').replace(/Æ/g, 'AE')
      .replace(/œ/g, 'oe').replace(/Œ/g, 'OE')
      .replace(/þ/g, 'th').replace(/Þ/g, 'Th')
      .replace(/ð/g, 'd').replace(/Ð/g, 'D');
  }
  function teamSlug(name) {
    var parts = foldName(name).trim().split(' ');
    var last = parts[parts.length - 1] || '';
    var s = last.replace(/[^A-Za-z0-9]/g, '');
    return s || 'Team';
  }
  /* full club name with spaces and punctuation dropped — "Real Madrid" →
     "RealMadrid". A football code names both clubs, and the last word
     alone ("Madrid") would not say which side it is. Mirrors the server's
     public.team_code(). */
  function teamCode(name) {
    var s = foldName(name).replace(/[^A-Za-z0-9]/g, '');
    return s || teamSlug(name);
  }
  /* Soccer codes carry both teams and the score; other supported sports
     only name the winner. Mirrors the server's is_hoops(). */
  function isHoops(league) {
    return /^(nba|wnba|ncaa-?m|ncaa-?w|euroleague|nfl|ncaaf|ncaa-?f|mlb|nhl)$/i.test(String(league || ''));
  }
  var TPL_SOCCER = '{home}{hs}{as}{away}{MMDD}';
  var TPL_HOOPS = '{team}{MMDD}';
  function pad2(n) { return String(n).padStart(2, '0'); }

  /* ---- who actually won this fixture ----
     A finished match knows its winner from the score, but the stored
     result only lands in match_votes once the match is settled — so a
     fixture nobody voted on, or one that has not been settled yet, has
     no result at all. Reading the feed score first is what keeps the
     previewed code pointed at the winner instead of the losing side. */
  function feedResult(f) {
    if (!f || f.state !== 'post') return '';
    if (f.home.score == null || f.away.score == null) return '';
    var h = Number(f.home.score), a = Number(f.away.score);
    if (isNaN(h) || isNaN(a)) return '';
    return h > a ? 'h' : h < a ? 'a' : 'd';
  }
  /* the settled result wins over the feed; the feed wins over nothing */
  function resultOf(r) {
    if (!r) return '';
    if (r.result) return r.result;
    return feedResult(r.feed);
  }

  /* characters a code may keep: letters, digits, hyphen and Chinese — the
     draw template needs 「平」, everything else gets dropped */
  var CODE_KEEP = /[^-A-Za-z0-9\u4e00-\u9fa5]/g;
  var CODE_RE = /^[-A-Za-z0-9\u4e00-\u9fa5]{3,40}$/;
  function tplCode(tpl, ctx) {
    var s = String(tpl || TPL_HOOPS);
    var d = ctx.kickoff ? new Date(ctx.kickoff) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    var sc = function (n) {
      return (n == null || n === '' || isNaN(Number(n))) ? '' : String(Number(n));
    };
    s = s.split('{team}').join(teamSlug(ctx.win))
      .split('{home}').join(teamCode(ctx.home))
      .split('{away}').join(teamCode(ctx.away))
      /* mirror of server tplCode: pin a hyphen after the home score so the
         score does not run into the names or the date */
      .split('{hs}').join(sc(ctx.hs) ? sc(ctx.hs) + '-' : '')
      .split('{as}').join(sc(ctx.as))
      .split('{MMDD}').join(pad2(d.getMonth() + 1) + pad2(d.getDate()))
      .split('{YY}').join(String(d.getFullYear()).slice(2))
      .split('{YYYY}').join(String(d.getFullYear()))
      .split('{LEAGUE}').join(String(ctx.league || 'MC').replace(/-/g, '').toUpperCase());
    s = s.replace(CODE_KEEP, '');
    return (s || 'P2').slice(0, 40);
  }

  function ago(iso) {
    var ms = Date.now() - new Date(iso).getTime();
    if (!isFinite(ms)) return '';
    var m = Math.floor(ms / 60000);
    if (m < 1) return '刚刚';
    if (m < 60) return m + ' 分钟前';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' 小时前';
    return Math.floor(h / 24) + ' 天前';
  }
  function num(n) { return (Number(n) || 0).toLocaleString('zh-CN'); }
  function money(n) { return '¥' + (Number(n) || 0).toFixed(2); }
  function voter(v) {
    var s = String(v || '');
    return s.length > 13 ? s.slice(0, 9) + '…' + s.slice(-3) : s;
  }
  function lgMeta(id) { return A.meta(id) || { name: id || '—', cn: id || '—', logo: '' }; }
  function leagueName(id) {
    var m = A.meta(id);
    return m ? m.cn : (id ? String(id) : '未标注联赛');
  }
  /* team names come from ESPN in English; the console shows them in Chinese
     where a translation is known and leaves them alone otherwise */
  function teamCn(n) { return A.cnTeam ? A.cnTeam(n) : (n || ''); }
  /* "Lakers vs Warriors" stored on a discount code → 「湖人 对 勇士」 */
  function cnLabel(s) {
    var parts = String(s || '').split(/\s+vs\.?\s+/i);
    if (parts.length !== 2) return s || '';
    return teamCn(parts[0]) + ' 对 ' + teamCn(parts[1]);
  }
  /* ESPN's status line is English too: "Final", "4th - 2:31", "Scheduled" */
  function cnState(f) {
    if (!f) return '';
    var d = String(f.detail || '');
    if (f.state === 'post') return '已终场';
    if (f.state === 'pre') return '未开赛';
    var m = d.match(/^(\d)(?:st|nd|rd|th)\s*[-·]?\s*([\d:]+)?/i);
    if (m) return '第 ' + m[1] + ' 节' + (m[2] ? ' · ' + m[2] : '');
    if (/^half|^halftime/i.test(d)) return '中场';
    if (/^end of/i.test(d)) {
      var q = d.match(/(\d)(?:st|nd|rd|th)/i);
      return q ? '第 ' + q[1] + ' 节结束' : '小节结束';
    }
    if (/^ft$/i.test(d)) return '已终场';
    if (/^ht$/i.test(d)) return '中场';
    return d || '进行中';
  }
  function lgBadge(id) {
    var m = lgMeta(id);
    if (!m.logo) {
      var ch = (m.cn && m.cn !== '—') ? String(m.cn).slice(0, 1) : '·';
      return '<span class="lgb lgb-none">' + esc(ch) + '</span>';
    }
    return '<span class="lgb"><img src="' + esc(m.logo) + '" alt="" ' +
      'data-image-hide></span>';
  }
  function distHTML(h, d, a) {
    var t = (h || 0) + (d || 0) + (a || 0);
    var w = function (n) { return t ? (n / t * 100).toFixed(1) + '%' : '0%'; };
    return '<div class="dist"><i class="h" data-ui-width="' + w(h) + '"></i>' +
      (d ? '<i class="d" data-ui-width="' + w(d) + '"></i>' : '') +
      '<i class="a" data-ui-width="' + w(a) + '"></i></div>' +
      '<div class="dist-nums"><span>主 <b>' + (h || 0) + '</b></span>' +
      (d ? '<span>平 <b>' + d + '</b></span>' : '') +
      '<span>客 <b>' + (a || 0) + '</b></span>' +
      '<span data-layout="margin-left-auto">共 <b>' + t + '</b></span></div>';
  }
  function kpi(label, value, sub, cls) {
    return '<div class="kpi ' + (cls || '') + '"><div class="l">' + label + '</div>' +
      '<div class="v">' + value + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>';
  }
  function card(title, actions, body, flush) {
    return '<div class="card"><header><h3>' + title + '</h3><div class="grow"></div>' +
      (actions || '') + '</header><div class="body' + (flush ? ' flush' : '') + '">' + body + '</div></div>';
  }
  function empty(text) { return '<div class="empty">' + text + '</div>'; }

  /* ---------------- auth ---------------- */
  function showAuth(msg){
    $('#auth').hidden=false;$('#shell').hidden=true;
    $('#login-msg').textContent=msg||'';
    $('#username-input').focus();
  }
  async function enter(me){
    if(!me)return;
    paintMe(me);$('#auth').hidden=true;$('#shell').hidden=false;
    $('#login-msg').textContent='';Theme.paint();
    await loadConfig();route(true);
  }

  /* ---------------- config ---------------- */
  async function loadConfig() {
    try {
      var c = await A.config();
      S.cfg = c;
      var d = (c && c.data) || {};
      if (typeof d.pollSec === 'number') { /* keep server value */ }
      $('#cfg-ver').textContent = '配置版本 v' + ((c && c.version) || 1);
    } catch (e) {
      if(!A.session||e.message==='admin_session_changed')return;
      $('#cfg-ver').textContent = '配置读取失败';
    }
  }

  /* ---------------- router ---------------- */
  var TITLES = {
    monitor: '异常监控', overview: '总览', settle: '结算与发码', codes: '折扣码管理', users: '注册用户',
    admins: '管理员', votes: '赛事预测', points: '奖励规则', checkin: '奖励规则', banners: '首页 Banner 管理', featured: '首页奖励展示', orders: '兑换订单管理', products: '兑换商品管理', settings: '站点设置', ads: '广告位管理', log: '操作日志'
  };

  /* Gateway errors arrive as English machine codes. translate the ones that
     mean "the cloud itself is the problem", so the operator knows not to
     retype the key or poke at the table. */
  function humanError(m) {
    if (/DATABASE_RESOURCE_ISOLATED/i.test(m)) {
      return '云端数据库被平台隔离（资源已停用），此刻读写都不可用。' +
        '这是平台侧状态，刷新页面没用；需要先在「设置—数据管理—应用」确认云服务是否被暂停/到期并恢复。';
    }
    if (/ACCESS_TOKEN_INVALID|invalid_client|credential is invalid/i.test(m)) {
      return '云端凭证失效（应用或密钥被吊销），请检查应用状态。';
    }
    if (/sdk_blocked/i.test(m)) {
      return '云端 SDK 没加载出来（CDN 被拦），本机请用 http://127.0.0.1:8787/admin/ 打开。';
    }
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
      return '连不上云端，检查网络后点顶部「刷新」。';
    }
    return m;
  }

  function route(force) {
    if(!A.session)return;
    var v = (location.hash || '').replace(/^#\/?/, '') || 'overview';
    if (v === 'settle' || v === 'codes') { location.hash = '#/points'; return; }
    if (!TITLES[v]) v = 'overview';
    if (!force && v === S.view && $('#view').children.length) return;
    S.view = v;
    window.scrollTo({top:0,left:0,behavior:'instant'});
    var main = document.querySelector('.main');
    if (main) main.scrollTop = 0;
    $$('#nav a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === v); });
    $('#view-title').textContent = TITLES[v];
    render();
  }

  async function render() {
    if(!A.session)return;
    var box = $('#view');
    if (!box) return;
    var nextBox = box.cloneNode(false);
    box.replaceWith(nextBox);
    box = nextBox;
    box.setAttribute('aria-busy', 'true');
    box.innerHTML = window.mcMarkup(empty('正在加载…'));
    var failed = false;
    try {
      if (S.view === 'overview') await window.ServerArenaViews.overview(box);
      else if (S.view === 'settle') await vSettle(box);
      else if (S.view === 'codes') await vCodes(box);
      else if (S.view === 'users') await window.ServerArenaViews.users(box);
      else if (S.view === 'votes') await window.PointsReport.render(box);
      else if (S.view === 'points' || S.view === 'checkin') await window.RewardRules.render(box,S.view);
      else if (S.view === 'banners') await window.HomeBannerManager.render(box);
      else if (S.view === 'featured') await window.FeaturedRewards.render(box);
      else if (S.view === 'orders') await window.RedemptionOrders.render(box);
      else if (S.view === 'monitor') await window.OperationsMonitor.render(box);
      else if (S.view === 'products') await window.ProductManager.render(box);
      else if (S.view === 'admins') await vAdmins(box);
      else if (S.view === 'ads') await vAds(box);
      else if (S.view === 'settings') await vSettings(box);
      else if (S.view === 'log') await vLog(box);
    } catch (e) {
      if (!box.isConnected) return;
      var m = String(e && e.code || e && e.message || e);
      if (/unauthorized/.test(m)) { showAuth('登录已失效，请重新输入密钥。'); return; }
      box.innerHTML = window.mcMarkup('<div class="notice">加载失败：' + esc(humanError(m)) + '</div>');
      failed = true;
    }
    if (!box.isConnected) return;
    box.removeAttribute('aria-busy');
    if (!failed) stampSync();
    paintCounts();
  }

  /* The console does not refresh itself. A timer would repaint the table
     under the operator's hands and wipe a half-typed discount code, so the
     only way fresh numbers arrive is the 刷新 button in the top bar.
     What the top bar does show is the clock of the last read, so a page
     that has been sitting open for an hour is never mistaken for live. */
  function stampSync() {
    var el = $('#feed-state');
    if (!el) return;
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    var hhmmss = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    el.className = 'pill stamp';
    el.textContent = '读取于 ' + hhmmss;
    el.title = '本页数据读取于 ' + d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hhmmss +
      '\n不会自动更新，点顶部「刷新」重新读取（含 ESPN 最新赛果）。';
  }

  function paintCounts() {
    /* S.queue can be left holding a stale/partial value when a read failed;
       a badge count is never worth throwing over. */
    var rows = Array.isArray(S.queue) ? S.queue : [];
    var pending = rows.filter(function (r) {
      return !r.settled_at && new Date(r.kickoff).getTime() + 3 * 3600e3 < Date.now();
    }).length;
    var c = $('#cnt-settle');
    if (c) {
      c.textContent = pending ? pending : '';
      c.className = 'cnt' + (pending ? ' hot' : '');
    }
  }

  /* =========================================================
   *  概览
   * ========================================================= */
  async function vOverview(box) {
    var res = await Promise.all([
      A.overview(), A.trend(14), A.leagueReport(30), A.queue(30)
    ]);
    var ov = res[0] || {};
    var trend = res[1] || [];
    var leagues = res[2] || [];
    var queue = res[3] || [];
    var dcodes = res[4] || [];
    S.ov = ov; S.trend = trend; S.leagues = leagues; S.queue = queue;

    var pending = queue.filter(function (r) { return !r.settled_at && new Date(r.kickoff) < new Date(); });
    var codeOpen = dcodes.filter(function (c) { return c.status === 'open'; }).length;
    var claimed = dcodes.reduce(function (n, c) { return n + Number(c.user_count || 0); }, 0);

    var max = Math.max.apply(null, trend.map(function (d) { return Number(d.ballots) || 0; }).concat([1]));
    var bars = trend.map(function (d) {
      var v = Number(d.ballots) || 0;
      var h = Math.round(v / max * 100);
      var day = String(d.day || '');
      return '<div class="col' + (v ? '' : ' idle') + '" title="' + esc(day) + ' · ' + v + ' 票">' +
        '<b data-ui-height="' + Math.max(h, 2) + '%"></b></div>';
    }).join('');
    var xs = trend.map(function (d) {
      var day = String(d.day || '');
      return '<span>' + esc(day.slice(5)) + '</span>';
    }).join('');

    /* the report only lists leagues that actually got votes; the console
       shows the full roster so a quiet league never silently disappears.
       Ballots saved before a fixture had a league (or by an older client)
       come back as "-"/null — they are folded into one honest 「未标注联赛」
       bucket and listed last instead of showing a bare dash mid-chart. */
    var byLeague = {};
    (leagues || []).forEach(function (l) {
      var k = String(l.league == null ? '' : l.league).trim().toLowerCase();
      if (k === '-' || k === '—' || k === 'unknown' || k === 'null') k = '';
      k = k.replace(/\./g, '-');          /* esp.1 → esp-1 */
      byLeague[k] = byLeague[k] || { league: k, ballots: 0, matches: 0, voters: 0 };
      byLeague[k].ballots += Number(l.ballots) || 0;
      byLeague[k].matches += Number(l.matches) || 0;
      byLeague[k].voters += Number(l.voters) || 0;
    });
    var seen = {};
    var lgList = A.LEAGUE_ORDER.map(function (id) {
      seen[id] = true;
      return byLeague[id] || { league: id, ballots: 0, matches: 0, voters: 0 };
    });
    Object.keys(byLeague).forEach(function (k) {
      if (k && !seen[k]) lgList.push(byLeague[k]);
    });
    lgList.sort(function (a, b) { return Number(b.ballots || 0) - Number(a.ballots || 0); });
    if (byLeague['']) lgList.push(byLeague['']);     /* unlabelled always last */

    var leagueMax = Math.max.apply(null, lgList.map(function (l) { return Number(l.ballots); }).concat([1]));
    var lgRows = lgList.map(function (l) {
      var w = Math.round(Number(l.ballots) / leagueMax * 100);
      return '<div class="row" data-layout="gap-10px-margin-bottom-9px">' +
        '<div class="row tight" data-layout="width-150px">' +
        (l.league ? lgBadge(l.league) : '<span class="lgb lgb-none">?</span>') +
        '<span data-layout="font-size-12-5px-font-weight-650">' +
        esc(l.league ? leagueName(l.league) : '未标注联赛') + '</span></div>' +
        '<div data-layout="flex-1-height-7px-background-var-panel-3-border-radius-999px-overflow-hidden">' +
        '<i data-layout="display-block-height-100-background-var-blue" data-ui-width="' + w + '%"></i></div>' +
        '<span class="mono" data-layout="width-56px-text-align-right">' + num(l.ballots) + ' 票</span>' +
        '<span class="sub" data-layout="width-64px-text-align-right-color-var-txt-3-font-size-11px">' +
        num(l.matches) + ' 场</span></div>';
    }).join('');

    var helloName = S.me && S.me.name ? S.me.name : '管理员';
    box.innerHTML =
      window.mcMarkup('<section class="dashboard-welcome"><div><h1>' + esc(helloName) + '，欢迎回来！</h1><p>今天是 ' + esc(new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Shanghai' })) + ' · 赛事营销工作台</p></div><a href="/" target="_blank" rel="noopener">查看预测前台 ↗</a></section>' +
      '<div class="grid kpi">' +
      kpi('累计票数', num(ov.ballots), '共 ' + num(ov.matches) + ' 场') +
      kpi('参与访客', num(ov.voters), '今日 ' + num(ov.today) + ' 票') +
      kpi('积分待结算', num(((window.ArenaStore.read() || {}).picks || []).filter(function(p) { return !p.settled; }).length), '本地体验记录') +
      kpi('可兑换奖励', num(window.ArenaStore.rules().rewards.length), '本地积分体验奖励配置', 'accent') +
      '</div>' +

      card('快捷操作', '', '<div class="dashboard-shortcuts">' +
        '<a href="#/points"><span>✓</span><b>积分结算</b><small>查看预测与结算积分</small></a>' +
        '<a href="#/points"><span>▤</span><b>奖励兑换</b><small>配置商品与积分门槛</small></a>' +
        '<a href="#/votes"><span>▥</span><b>投票管理</b><small>查看预测记录</small></a>' +
        '<a href="#/users"><span>♙</span><b>用户管理</b><small>查看参与用户</small></a>' +
        '<a href="#/ads"><span>▧</span><b>广告位管理</b><small>换图与跳转链接</small></a>' +
        '<a href="#/log"><span>≡</span><b>操作日志</b><small>查看管理记录</small></a></div>') +
      '<div class="grid two">' +
      card('近 14 天投票', '<span class="hint">按北京时间自然日</span>',
        (ov.ballots
          ? '<div class="trend">' + bars + '</div><div class="x">' + xs + '</div>'
          : empty('还没有投票。把公开站点发出去，收到第一票这里就会开始跳。'))) +
      card('联赛分布', '<span class="hint">近 30 天</span>',
        lgRows || empty('暂无数据')) +
      '</div>' +

      card('接下来做什么',
        '',
        '<div class="grid" data-layout="grid-template-columns-repeat-auto-fit-minmax-220px-1fr">' +
        '<a class="notice blue" href="#/points" data-layout="display-block">' +
        '<b>① 结算积分</b><br>查看赛事预测，模拟赛果结算并核对积分流水。</a>' +
        '<a class="notice" href="#/points" data-layout="display-block">' +
        '<b>② 配置奖励</b><br>添加游戏商品、设置兑换积分，再到前端体验兑换流程。</a>' +
        '<a class="notice blue" href="#/settings" data-layout="display-block">' +
        '<b>③ 调整站点</b><br>公告、预测开关、联赛显隐、刷新间隔。</a>' +
        '</div>' +
        '<div class="hint" data-layout="margin-top-12px">最近一次投票：' +
        (ov.last_at ? esc(fmt(ov.last_at)) + '（' + ago(ov.last_at) + '）' : '暂无') + '</div>'));
  }

  /* =========================================================
   *  结算
   * ========================================================= */

  /* ---------------- schedule window: day / week / month ----------------
     The public Match Center browses fixtures exactly this way — pick the
     competitions you care about, then a day / week / month window around
     an anchor date. The console mirrors it so the two screens never
     disagree about which fixtures are "current". */
  var DOW_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function ymdOf(d) {
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function dayKeyOf(d) { return ymdOf(d).replace(/-/g, ''); }
  function shiftDay(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function cnDate(d) { return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); }
  function anchorDay() {
    return S.fxAnchor ? new Date(S.fxAnchor + 'T00:00:00') : new Date();
  }
  function todayYmd() { return ymdOf(new Date()); }

  /** the window the settlement table is built from — a single day, because
      that is what the public Match Center shows since the day/week/month
      ladder was retired there. Rows from other days still reach the table
      when they need work; they are appended with a 「范围外」 mark. */
  function fxWindow() {
    var a = anchorDay();
    var t = new Date();
    var diff = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) -
      new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000);
    var head = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === -1 ? '昨天' : '';
    return {
      from: dayKeyOf(a), to: dayKeyOf(a), fromD: a, toD: a,
      label: (head ? head + ' · ' : '') + cnDate(a),
      sub: DOW_CN[a.getDay()]
    };
  }

  /** the seven cells of the rail — the console's copy of the public control:
      Monday-first week, the day the table is showing lit up, today marked */
  function railCells() {
    var a = anchorDay();
    var mon = shiftDay(a, -((a.getDay() + 6) % 7));
    var todayK = todayYmd(), selK = ymdOf(a);
    var out = '';
    for (var i = 0; i < 7; i++) {
      var d = shiftDay(mon, i), k = ymdOf(d), on = k === selK;
      out += '<button type="button" class="dcell' + (on ? ' on' : '') +
        (k === todayK ? ' today' : '') + '" data-act="fx-day" data-day="' + k + '"' +
        ' role="tab" aria-selected="' + on + '"' +
        ' title="' + esc(cnDate(d) + ' ' + DOW_CN[d.getDay()]) + '">' +
        '<span class="dc-dow">' + DOW_CN[d.getDay()] + '</span>' +
        '<span class="dc-num">' + (d.getMonth() + 1) + '/' + d.getDate() + '</span></button>';
    }
    return out;
  }

  /** the competitions currently ticked (all of them until one is unticked) */
  function selLeagues() {
    var all = A.LEAGUE_ORDER;
    if (!S.lgSel) return all.slice();
    return all.filter(function (id) { return S.lgSel.indexOf(id) >= 0; });
  }

  function stepWindow(dir) {
    S.fxAnchor = ymdOf(shiftDay(anchorDay(), dir));
    S.qPage = 1;
  }

  async function vSettle(box) {
    var res = await Promise.all([
      A.queue(S.qDays), A.codeRules(), A.discountCodes(''), A.pendingEmails()
    ]);
    var rows = res[0] || [];
    var rules = res[1] || {};
    var codeList = res[2] || [];
    var pendingMail = (res[3] || []).length;
    S.rules = rules;
    S.dCodes = codeList;

    rows = await A.enrichQueue(rows).catch(function () { return rows; });
    S.queue = rows;

    /* one code per fixture, stored against match_id — so the settle table
       and the code table are the same table: every row can be settled AND
       carry its own code text / % / expiry, edited in place */
    var byMatch = {};
    codeList.forEach(function (c) { byMatch[String(c.match_id)] = c; });

    /* a fixture slides out of the queue window while its code is still
       live (people redeem for weeks), so codes the queue no longer lists
       are appended instead of disappearing */
    var seen = {};
    rows.forEach(function (r) { seen[String(r.match_id)] = true; });
    var extra = codeList.filter(function (c) { return !seen[String(c.match_id)]; })
      .map(function (c) {
        return {
          match_id: c.match_id, league: c.league, kickoff: c.issued_at,
          h: 0, d: 0, a: 0, result: null, settled_at: c.issued_at,
          winners: (c.users || []).length, _code: c, _outOfWindow: true
        };
      });
    var all = rows.concat(extra);

    /* the public site lists the whole card; the console should too, so pull
       the schedule for the same window and add every fixture that nobody
       has voted on yet — those can still carry a code, and an operator
       needs to see the match before it fills up with votes */
    var win = fxWindow();
    var picked = selLeagues();
    var want = {};
    picked.forEach(function (id) { want[id] = true; });

    var fx = await A.fixturesRange(picked, win.from, win.to).catch(function () { return []; });
    var fxCount = {};
    (fx || []).forEach(function (f) { fxCount[f.league] = (fxCount[f.league] || 0) + 1; });

    var knownIds = {};
    all.forEach(function (r) { knownIds[String(r.match_id)] = true; });
    (fx || []).forEach(function (f) {
      if (knownIds[f.id]) return;
      knownIds[f.id] = true;
      all.push({
        match_id: f.id, league: f.league, kickoff: f.kickoff,
        h: 0, d: 0, a: 0, result: null, settled_at: null, winners: 0,
        feed: f, _noVotes: true
      });
    });

    /* an unticked competition must disappear from the table, but whatever is
       still waiting for an operator is counted first so it cannot be lost
       behind a filter */
    var otherBusy = all.filter(function (r) {
      return r.league && !want[r.league] && (!r.settled_at || r._outOfWindow);
    }).length;
    all = all.filter(function (r) { return !r.league || want[r.league]; });

    /* rows outside the chosen window stay only while they still need work:
       switching to "day" must never hide a fixture nobody settled yet, nor a
       code that is still being redeemed */
    var inWin = function (r) {
      var dk = A.dayKey(r.kickoff);
      return dk && dk >= win.from && dk <= win.to;
    };
    var inRange = all.filter(inWin);
    var offRange = all.filter(function (r) {
      return !inWin(r) && (!r.settled_at || r._outOfWindow || byMatch[String(r.match_id)]);
    }).map(function (r) {
      return Object.assign({}, r, { _offRange: true });
    });
    all = inRange.concat(offRange);

    var now = Date.now();
    /* in-window rows read top-to-bottom like a fixture list and land the
       operator on the next kick-off; anything carried over from outside the
       window sits below them, never interleaved */
    var ts = function (r) { var t = new Date(r.kickoff).getTime(); return isFinite(t) ? t : 0; };
    all.sort(function (a, b) {
      if (!!a._offRange !== !!b._offRange) return a._offRange ? 1 : -1;
      return ts(a) - ts(b);
    });

    /* the whole card, not just the voted-on part: a fixture nobody voted
       on still needs its score and kickoff when the operator creates a
       code for it, and those only live on this list */
    S.all = all;

    /* ten a page — a full weekend is ~70 fixtures, and one endless table
       made finding a single match a scrolling exercise */
    var perPage = S.Q_PER;
    var pages = Math.max(1, Math.ceil(all.length / perPage));
    if (!S.qPage || S.qPage < 1) S.qPage = 1;
    if (S.qPage > pages) S.qPage = pages;
    var pageRows = all.slice((S.qPage - 1) * perPage, S.qPage * perPage);

    var mailState = { sent: '已发', pending: '待发', failed: '失败', skipped: '不发' };
    /* one template per sport: football carries the score (win / draw /
       loss all readable off the code), basketball only names the winner */
    var tplSoccer = rules.template_soccer || TPL_SOCCER;
    var tplHoops = rules.template_hoops || TPL_HOOPS;
    function tplOf(league) { return isHoops(league) ? tplHoops : tplSoccer; }

    /* codes already in the pool, so a preview never lands on a live code —
       a clash gets the same -2 / -3 suffix the server appends */
    var usedCodes = {};
    all.forEach(function (r) {
      var cc = byMatch[String(r.match_id)] || r._code;
      if (cc && cc.code) usedCodes[String(cc.code).toUpperCase()] = true;
    });
    /* the code this row would get from the template, shown straight in the
       input: no more "leave empty to use the template" guesswork */
    function nextCode(r, reserve) {
      var f = r.feed;
      var hn = f ? f.home.name : null;
      var an = f ? f.away.name : null;
      if (!hn && !an) {
        var lbl = (byMatch[String(r.match_id)] || r._code || {}).match_label || '';
        var sp = String(lbl).split(' vs ');
        if (sp.length === 2) { hn = sp[0]; an = sp[1]; }
      }
      if (!hn && !an) return '';
      /* the winner comes from the settled result, or — when nobody has
         settled this fixture yet — straight from the ESPN final score.
         Without the score the code fell back to the home side and named
         the loser, which is what the operator caught on screen. */
      var res = resultOf(r);
      var win = res === 'a' ? (an || 'Away')
        : res === 'd' ? (hn || 'Draw')
          : (hn || 'Home');
      var hs = (f && f.home && f.home.score != null) ? f.home.score : null;
      var as = (f && f.away && f.away.score != null) ? f.away.score : null;
      var base = tplCode(tplOf(r.league), {
        kickoff: r.kickoff, home: hn, away: an, win: win, league: r.league, hs: hs, as: as
      });
      var code = base, n = 2;
      while (usedCodes[code.toUpperCase()] && n <= 40) { code = base + '-' + n; n++; }
      /* only the code that will really be created takes a slot in the pool;
         the draw candidate is an alternative, it must not push the next
         fixture onto a -2 suffix that the server would never mint */
      if (reserve !== false) usedCodes[code.toUpperCase()] = true;
      return code;
    }
    var codeCount = all.filter(function (r) { return byMatch[String(r.match_id)] || r._code; }).length;

    /* ---- the one code this fixture owns, editable straight in the cell ----
       three separate columns (code / % / expiry) so every input sits
       directly under its own header instead of stacking in one cell */
    function codeCell(key, c, open) {
      if (!c) return null;
      var users = c.users || [];
      var mail = !users.length ? ''
        : (Number(c.pending_count)
          ? '<span class="pill warn">待发 ' + num(c.pending_count) + '</span>'
          : '<span class="pill ok">已发 ' + num(c.sent_count) + '</span>');
      return '<td class="cc">' +
        '<input class="inp mono" data-f="code" value="' + esc(c.code) + '" ' +
        'spellcheck="false" title="折扣码，可直接改">' +
        '<div class="row tight" data-layout="margin-top-6px-flex-wrap-wrap-gap-6px">' +
        '<button class="btn ghost sm" data-act="dc-users" data-id="' + esc(key) + '">' +
        num(users.length) + ' 位 ' + (open ? '▴' : '▾') + '</button>' +
        (c.status === 'void' ? '<span class="pill bad">已作废</span>' : '') + mail +
        '</div></td>' +
        '<td class="cp"><div class="row tight" data-layout="flex-wrap-nowrap">' +
        '<input class="inp num" data-f="pct" type="number" min="1" max="100" value="' + num(c.pct) +
        '" title="折扣 %"><span class="sub">%</span></div></td>' +
        '<td class="ce"><input class="inp" data-f="exp" type="date" value="' + dateVal(c.expires_at) +
        '" title="有效期"></td>';
    }

    /* ---- expanded: template, claimants, void / restore ---- */
    function codeDetail(key, c, r) {
      var users = c.users || [];
      var used = users.filter(function (u) { return u.status === 'used'; }).length;
      var tplForRow = tplOf(r ? r.league : '');
      var tplRow = '<div data-layout="display-flex-gap-10px-align-items-center-padding-8px-0-bor-103">' +
        '<span class="sub" data-layout="min-width-96px">' + (isHoops(r ? r.league : '') ? '除足球外模板（本场）' : '足球码模板（本场）') + '</span>' +
        '<input class="inp" id="tpl-' + esc(key) + '" value="' + esc(tplForRow) + '" data-layout="width-200px">' +
        '<button class="btn sm" data-act="dc-regen" data-id="' + esc(key) +
        '" data-code="' + esc(c.code) + '">按模板重写这张码</button>' +
        '<span class="hint">只重写本场，撞码自动加后缀</span>' +
        '<span data-layout="flex-1"></span>' +
        (c.status === 'void'
          ? '<button class="btn ghost sm" data-act="dcode-open" data-code="' + esc(c.code) + '">恢复这张码</button>'
          : '<button class="btn danger sm" data-act="dcode-void" data-code="' + esc(c.code) + '">作废这张码</button>') +
        '</div>';

      var inner = users.length ? users.map(function (u) {
        var btn = u.status === 'used'
          ? '<button class="btn ghost sm" data-act="dc-unclaim" data-code="' + esc(c.code) +
            '" data-email="' + esc(u.email || '') + '">撤销核销</button>'
          : '<button class="btn sm" data-act="dc-claim" data-code="' + esc(c.code) +
            '" data-email="' + esc(u.email || '') + '">标记已用</button>';
        return '<div data-layout="display-flex-align-items-center-gap-12px-padding-8px-2px-b-104">' +
          '<b data-layout="min-width-110px">' + esc(u.username || '—') + '</b>' +
          '<span class="sub" data-layout="flex-1-min-width-0-overflow-hidden-text-overflow-ellipsis">' +
          esc(u.email || '') + '</span>' +
          '<span class="pill ' + (u.status === 'used' ? '' : 'ok') + '">' +
          (u.status === 'used' ? '已核销' : '未核销') + '</span>' + btn + '</div>';
      }).join('') : '<div class="sub" data-layout="padding-8px-2px">这场还没有命中用户。结算后猜中的人会出现在这里。</div>';

      return '<tr><td colspan="9" data-layout="background-var-panel-2-padding-2px-18px-12px">' +
        tplRow +
        '<div class="hint" data-layout="margin-8px-0-2px">共 ' + num(users.length) + ' 位命中 · 已核销 ' + num(used) +
        ' 位' + '</div>' +
        inner + '</td></tr>';
    }

    var trs = pageRows.map(function (r) {
      var f = r.feed;
      var started = new Date(r.kickoff).getTime() < now;
      var settled = !!r.settled_at;
      var key = String(r.match_id);
      var c = byMatch[key] || r._code || null;
      var open = !!S.dcOpen[key];

      /* the score is never typed by hand: it comes straight from the feed,
         and only a state=post row is settleable */
      var fs = f && f.home.score != null && f.away.score != null &&
        (f.state === 'post' || f.state === 'in')
        ? { h: f.home.score, a: f.away.score, final: f.state === 'post' } : null;

      /* The team row reads 客队 @ 主队 (away left, home right), and each side
         is now named in words as well: 客 / 主 sit right next to the club, so
         the @ never has to be decoded. Each score is printed directly under
         its own club name, so the number always sits with the team it
         belongs to — there is no way to read a result against the wrong
         side, which is the one mistake this table must never make. */
      var fixture = f
        ? '<div class="row tight" data-layout="margin-bottom-3px">' + lgBadge(r.league) +
          '<span class="sub">' + esc(lgMeta(r.league).cn) + '</span></div>' +
          '<div class="who">' +
          '<span class="wt"><img src="' + esc(f.away.logo) + '" alt="" data-image-hide>' +
          '<span class="nm" title="' + esc(teamCn(f.away.name)) + '">' + esc(teamCn(f.away.name)) + '</span>' +
          '<span class="tag"><i class="ha g">客</i>' + (fs ? '<b class="sc mono">' + fs.a + '</b>' : '') + '</span></span>' +
          '<span class="vs">@</span>' +
          '<span class="wt"><img src="' + esc(f.home.logo) + '" alt="" data-image-hide>' +
          '<span class="nm" title="' + esc(teamCn(f.home.name)) + '">' + esc(teamCn(f.home.name)) + '</span>' +
          '<span class="tag"><i class="ha hm">主</i>' + (fs ? '<b class="sc mono">' + fs.h + '</b>' : '') + '</span></span>' +
          '</div>' +
          '<div class="sub">' + (fs ? (fs.final ? 'ESPN 终场' : '进行中 · 比分随 ESPN 更新') : esc(cnState(f))) + '</div>'
        : '<div class="row tight" data-layout="margin-bottom-3px">' + lgBadge(r.league) +
          '<span class="sub">' + esc(lgMeta(r.league).cn) + '</span></div>' +
          '<div class="nm">' + esc(c ? cnLabel(c.match_label) : '比赛 ' + String(r.match_id).slice(0, 10) + '…') + '</div>' +
          '<div class="sub">' + (r._outOfWindow ? '已离开候选窗口，码仍有效' : '赛程里没找到这场，等 ESPN 补') + '</div>';

      var status = settled
        ? '<span class="pill ok">已结算 · ' + esc(r.result === 'h' ? '主胜' : r.result === 'a' ? '客胜' : r.result === 'd' ? '平' : '—') +
          ' · 中 ' + num(r.winners) + ' 人</span>'
        : fs && fs.final
          ? (r._noVotes ? '<span class="pill">已终场 · 无投票</span>'
            : '<span class="pill warn">已终场 · 待结算</span>')
        : fs ? '<span class="pill live">进行中</span>'
        : started ? '<span class="pill warn">已开赛 · 等终场</span>'
        : '<span class="pill">未开赛</span>';

      var acts = [];
      if (c) {
        acts.push('<button class="btn primary sm" data-act="dc-save" data-id="' + esc(key) +
          '" data-code="' + esc(c.code) + '">保存码</button>');
      } else {
        acts.push('<button class="btn primary sm" data-act="dc-create" data-id="' + esc(key) + '"' +
          ' data-home="' + esc(f ? f.home.name : '') + '"' +
          ' data-away="' + esc(f ? f.away.name : '') + '">创建折扣码</button>');
      }
      if (!settled) {
        acts.push(r._noVotes
          ? '<button class="btn sm" disabled title="这场比赛还没有人投票，先不用结算">无投票</button>'
          : fs && fs.final
            ? '<button class="btn primary sm" data-act="settle" data-id="' + esc(r.match_id) + '">结算</button>'
            : '<button class="btn sm" disabled title="ESPN 终场后才能结算">待终场</button>');
      } else {
        acts.push('<button class="btn ghost sm" data-act="unsettle" data-id="' + esc(r.match_id) + '">撤销</button>');
      }
      if (!r._outOfWindow) {
        acts.push('<button class="btn danger sm" data-act="clear-match" data-id="' + esc(r.match_id) + '">清票</button>');
      }

      var codeHtml = codeCell(key, c, open);
      if (!codeHtml) {
        /* every row carries the same three boxes — unsettled fixtures too,
           so a code can be prepared before kickoff. The code box is not a
           blank: it already holds the string the template would mint, so
           what you see is what gets created. */
        var pv = nextCode(r);
        var usedTpl = tplOf(r.league);
        codeHtml =
          '<td class="cc"><input class="inp mono" data-f="new-code" value="' + esc(pv) + '"' +
          ' data-auto="' + esc(pv) + '"' +
          ' placeholder="留空=按模板" spellcheck="false"' +
          ' title="已按' + (isHoops(r.league) ? '除足球外' : '足球') + '码模板 ' + esc(usedTpl) + ' 预填，也可直接改">' +
          (settled
            ? '<div class="sub" data-layout="margin-top-6px">' +
              (Number(r.winners) > 0 ? num(r.winners) + ' 位命中' : '无命中用户') +
              (pv ? '' : ' · 码手填') + '</div>'
            : '<div class="sub" data-layout="margin-top-6px">' +
              (pv ? '按模板预填 · 结算沿用' : '码手填 · 结算沿用') + '</div>') +
          '</td>' +
          '<td class="cp"><div class="row tight" data-layout="flex-wrap-nowrap">' +
          '<input class="inp num" data-f="new-pct" type="number" min="1" max="100" value="' +
          (Number(rules.default_pct) || 10) + '" title="折扣 %"><span class="sub">%</span></div></td>' +
          '<td class="ce"><input class="inp" data-f="new-exp" type="date" value="' +
          dateIn(Number(rules.expires_days) || 30) + '" title="有效期"></td>';
      }

      return '<tr data-row="' + esc(key) + '">' +
        '<td class="fx">' + fixture + '</td>' +
        '<td class="num when">' + esc(fmt(r.kickoff)) +
        '<div class="sub">' + esc(ago(r.kickoff)) +
        (r._offRange ? ' · <b data-layout="color-var-gold">范围外</b>' : '') + '</div></td>' +
        '<td class="dist-td">' +
        (r._outOfWindow ? '<span class="sub">—</span>'
          : r._noVotes ? '<span class="sub">暂无投票</span>'
          : distHTML(r.h, r.d, r.a)) + '</td>' +
        '<td>' + status + '</td>' +
        codeHtml +
        '<td class="ac"><div class="acts">' + acts.join('') + '</div></td>' +
        '</tr>' + (open && c ? codeDetail(key, c, r) : '');
    }).join('');

    box.innerHTML =
      window.mcMarkup('<div class="notice blue">' +
      '结算 = 定结果 + 发码。比分与胜负一律取自 ESPN，<b>不需要人工填写</b>；ESPN 标记终场后该场才能结算。' +
      '点「结算」后这场只生成 <b>一张</b> 折扣码，猜中的注册用户都挂在这张码上、各人各自核销；' +
      '每一行的「折扣码」列都能直接填 <b>码 / 折扣 / 有效期</b> 再点「创建折扣码」；' +
      '码框里已经按模板预先算好（撞码自动加 -2）：足球 <b>' + esc(tplSoccer) + '</b>、篮球 <b>' + esc(tplHoops) + '</b>；' +
      '足球码里<b>主队在前</b>（表格是「客 @ 主」，码里反过来先写主队），比分也写进码里，所以胜平负一眼能看出；' +
      '篮球码只写赢家。' +
      '显示的就是会创建的那一张，改了就按改的来（未开赛时先建好、结算时会沿用这张，不会另发一张）。结算可撤销重来。' +
      '只改已经发出去的码（改折扣、改有效期、作废、删除）请去左侧 <b>折扣码管理</b>。</div>' +

      card('折扣码规则',
        '<button class="btn primary" data-act="save-code-rules">保存规则</button>',
        '<div class="row" data-layout="gap-18px-flex-wrap-wrap">' +
        '<div class="field" data-layout="margin-0"><div class="lbl">默认折扣</div>' +
        '<div class="row" data-layout="gap-6px-align-items-center">' +
        '<input class="inp num" id="rule-pct" type="number" min="1" max="100" value="' + esc(rules.default_pct || 10) + '" data-layout="width-80px">' +
        '<span class="hint">按百分比减免</span></div></div>' +
        '<div class="field" data-layout="margin-0"><div class="lbl">足球码模板 <span class="sub">主客＋比分</span></div>' +
        '<input class="inp" id="rule-tpl-soccer" value="' + esc(rules.template_soccer || TPL_SOCCER) + '" data-layout="width-240px"></div>' +
        '<div class="field" data-layout="margin-0"><div class="lbl">除足球外码模板 <span class="sub">只写胜队</span></div>' +
        '<input class="inp" id="rule-tpl-hoops" value="' + esc(rules.template_hoops || TPL_HOOPS) + '" data-layout="width-200px"></div>' +
        '<div class="field" data-layout="margin-0"><div class="lbl">有效天数</div>' +
        '<input class="inp num" id="rule-days" type="number" min="1" max="365" value="' + esc(rules.expires_days || 30) + '" data-layout="width-90px"></div>' +
        '</div>' +
        '<div class="hint" data-layout="margin-top-10px">可用变量：<b>{home}</b> 主队英文名 · <b>{away}</b> 客队英文名 · ' +
        '<b>{hs}</b> 主队比分 · <b>{as}</b> 客队比分 · <b>{team}</b> 获胜队英文名 · ' +
        '<b>{MMDD}</b> 月日 · <b>{YY}</b> / <b>{YYYY}</b> 年份 · <b>{LEAGUE}</b> 联赛。' +
        '<br><b>足球码模板</b>：主队在前、带比分，胜负平都看得出来。例 <b>{home}{hs}{as}{away}{MMDD}</b> → ' +
        '<b>Barcelona21RealMadrid1024</b>（巴萨 2:1 皇马）、打平 → <b>Barcelona11RealMadrid1024</b>。' +
        '<br><b>除足球外码模板</b>：只写赢家。例 <b>{team}{MMDD}</b> → <b>Lakers1024</b>。' +
        '<br>用哪个由联赛决定（NBA 走篮球模板，其余走足球模板）；队伍名会自动去掉空格和符号，整码最长 40 位。' +
        '<br>码面允许 <b>英文、数字、汉字、短横线</b>（空格和斜杠会被去掉）。' +
        '<br>这里只是 <b>以后新结算场次</b> 的默认值；已经生成的场次请在下面表格里逐场改，不受影响。' +
        (rules.send_email ? '' : '<br>活动邮件通知已移除，兑换和奖品状态只在站内展示。') +
        '</div>') +

      card('赛程与筛选',
        '<button class="btn" data-act="fill-feed">重新获取赛果</button>' +
        '<button class="btn primary" data-act="bulk-settle">一键结算已终场</button>' +
        '<button class="btn danger" data-act="clear-all-votes" ' +
        'title="删除全部投票、结算结果与积分台账，折扣码不受影响">一键清除所有投票</button>',

        /* the same single-day rail the public Match Center uses: seven cells
           for the visible week, arrows that step one day, a date field for
           jumping anywhere. The day/week/month ladder is gone because the
           public site retired it — one date is what both screens show. */
        '<div class="fxbar">' +
        '<div class="fxrail">' +
        '<button class="btn ghost sm fxarrow" data-act="fx-prev" title="前一天" aria-label="前一天">‹</button>' +
        '<div class="fxstrip" id="fx-strip" role="tablist" aria-label="日期">' + railCells() + '</div>' +
        '<button class="btn ghost sm fxarrow" data-act="fx-next" title="后一天" aria-label="后一天">›</button>' +
        '<input class="inp fxdate" type="date" id="fx-pick" value="' +
        (S.fxAnchor || todayYmd()) + '" title="选择日期" aria-label="选择日期">' +
        '</div>' +

        '<div class="grow"></div>' +
        '<div class="field" data-layout="margin-0"><div class="lbl">投票窗口</div>' +
        '<select class="sel" id="queue-days">' +
        [7, 30, 90].map(function (d) {
          return '<option value="' + d + '"' + (d === S.qDays ? ' selected' : '') + '>近 ' + d + ' 天</option>';
        }).join('') + '</select></div>' +
        '</div>' +

        '<div class="lgs" id="lg-chips">' +
        A.LEAGUE_ORDER.map(function (id) {
          var on = !!want[id];
          var m = lgMeta(id);
          return '<button type="button" class="lgchip' + (on ? ' on' : '') + '"' +
            ' data-act="lg-pick" data-lg="' + esc(id) + '" title="点一下只看 / 不看这个联赛">' +
            '<img src="' + esc(m.logo) + '" alt="" data-image-hide>' +
            '<span>' + esc(m.cn || m.name) + '</span>' +
            /* the count only exists for ticked competitions — an unticked one
               is never fetched, so a 0 there would read as "no matches" */
            (on ? '<i>' + num(fxCount[id] || 0) + '</i>' : '') + '</button>';
        }).join('') +
        '<span class="grow"></span>' +
        '<button class="btn ghost sm" data-act="lg-all">全选</button>' +
        '<button class="btn ghost sm" data-act="lg-none">清空</button>' +
        '</div>' +

        (otherBusy
          ? '<div class="notice" data-layout="margin-top-10px">另有 <b>' + num(otherBusy) + '</b> 场其他联赛还有事要做' +
            '（没结算 / 还挂着折扣码），当前被联赛筛选挡住了。' +
            '<button class="btn sm ghost" data-act="lg-all" data-layout="margin-left-8px">全部联赛</button></div>'
          : '') +

        (offRange.length
          ? '<div class="notice" data-layout="margin-top-10px"><b>' + num(offRange.length) + '</b> 场不在这一天，' +
            '但还没处理完（没结算 / 码仍有效），已经排在表尾带「范围外」标记。</div>'
          : '') +

        '<div class="hint" data-layout="margin-top-10px">' +
        '表里是 ESPN 的<b>全部赛程</b>（含还没有人投票的场次），和前台 Match Center 看到的是同一份日程：' +
        '先挑联赛，再用上面的<b>七天日期条</b>选一天（‹ › 前后翻一天，日期框可跳到任意一天）。' +
        '比分显示在<b>对阵那行队名下面</b>，左右两队各自对着自己的比分，只读不可改；' +
        '「重新获取赛果」会丢掉本地缓存再向数据源取一次，赛果有延迟时点它。</div>') +

      card('场次与折扣码 <span class="pill">' + esc(win.label) + ' · ' + num(all.length) + ' 场 · 码 ' +
        num(codeCount) + ' 张</span>', '',
        all.length
          ? qPager(all.length, pages) +
            '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
            '<th>对阵</th><th>开赛</th><th>预测分布</th><th>状态</th>' +
            '<th class="cc">折扣码</th><th class="cp">折扣</th><th class="ce">有效期</th>' +
            '<th class="ah"></th>' +
            '</tr></thead><tbody>' + trs + '</tbody></table></div>'
          : picked.length === 0
            ? empty('没有选中任何联赛。<br>点上面任意一个联赛把它加回来，或点「全选」。')
            : empty('这一天没有比赛。<br>点上面的日期条换个日子，或者把联赛加回来。'), true));

    /* on a phone the rail scrolls — keep the day the table is showing in
       view. The offset comes from the cell index, not offsetLeft, which is
       measured from the card and would shift the window by one cell. */
    var strip = $('#fx-strip');
    if (strip && strip.scrollWidth > strip.clientWidth + 4) {
      var onCell = strip.querySelector('.dcell.on');
      if (onCell) {
        var idx = Array.prototype.indexOf.call(strip.children, onCell);
        var c0 = strip.children[0], c1 = strip.children[1];
        var step = (c0 && c1) ? (c1.offsetLeft - c0.offsetLeft) : onCell.offsetWidth;
        strip.scrollLeft = Math.max(0, Math.min(
          idx * step - (strip.clientWidth - onCell.offsetWidth) / 2,
          strip.scrollWidth - strip.clientWidth));
      }
    }
  }

  /* ten a page, with the range spelled out — the operator asked for a
     page-turn instead of one very long table */
  function qPager(total, pages) {
    var p = Math.min(Math.max(1, S.qPage || 1), pages);
    var from = total ? (p - 1) * S.Q_PER + 1 : 0;
    var to = Math.min(total, p * S.Q_PER);
    return '<div class="tbl-bar">' +
      '<button class="btn sm ghost" data-act="q-prev"' + (p <= 1 ? ' disabled' : '') + '>← 上一页</button>' +
      '<button class="btn sm ghost" data-act="q-next"' + (p >= pages ? ' disabled' : '') + '>下一页 →</button>' +
      '<span class="sub">第 <b>' + p + '</b> / ' + pages + ' 页 · 第 ' + from + '–' + to + ' 条，共 ' + total + ' 场</span>' +
      '<span data-layout="flex-1"></span>' +
      '<span class="hint">每页 ' + S.Q_PER + ' 条</span>' +
      '</div>';
  }

  /* =========================================================
   *  折扣码管理
   * ========================================================= */
  /* the settle table is organised by fixture; this page is organised by
     code — you come here when someone says "my code doesn't work" and you
     need to find that one string, see who holds it, and fix or kill it */
  var CODE_STATE_CN = { open: '可用', expired: '已过期', void: '已作废' };
  var MAIL_CN = { sent: '已发', pending: '待发', failed: '失败', skipped: '不发' };

  function codeState(c) {
    if (c.status === 'void') return 'void';
    var t = c.expires_at ? new Date(c.expires_at).getTime() : 0;
    return t && t < Date.now() ? 'expired' : 'open';
  }

  function codeHoldersRow(c) {
    var users = c.users || [];
    if (!users.length) {
      return '<tr><td colspan="6" data-layout="background-var-panel-2-padding-10px-18px">' +
        '<span class="sub">这张码还没有人领。结算时猜中的注册用户会自动挂到这里。</span></td></tr>';
    }
    var used = users.filter(function (u) { return u.status === 'used'; }).length;
    var inner = users.map(function (u) {
      var btn = u.status === 'used'
        ? '<button class="btn ghost sm" data-act="dc-unclaim" data-code="' + esc(c.code) +
          '" data-email="' + esc(u.email || '') + '">撤销核销</button>'
        : '<button class="btn sm" data-act="dc-claim" data-code="' + esc(c.code) +
          '" data-email="' + esc(u.email || '') + '">标记已用</button>';
      return '<div data-layout="display-flex-align-items-center-gap-12px-padding-8px-2px-b-104">' +
        '<b data-layout="min-width-110px">' + esc(u.username || '—') + '</b>' +
        '<span class="sub" data-layout="flex-1-min-width-0-overflow-hidden-text-overflow-ellipsis">' +
        esc(u.email || '') + '</span>' +
        '<span class="pill ' + (u.status === 'used' ? '' : 'ok') + '">' +
        (u.status === 'used' ? '已核销' : '未核销') + '</span>' + btn + '</div>';
    }).join('');
    return '<tr><td colspan="6" data-layout="background-var-panel-2-padding-2px-18px-12px">' +
      '<div class="hint" data-layout="margin-6px-0-2px">共 ' + num(users.length) + ' 位领取 · 已核销 ' +
      num(used) + ' 位' + '</div>' + inner + '</td></tr>';
  }

  async function vCodes(box) {
    var list = (await A.discountCodes('')) || [];
    S.codes = list;

    var counts = { open: 0, expired: 0, void: 0 };
    var claims = 0, used = 0;
    list.forEach(function (c) {
      counts[codeState(c)]++;
      claims += Number(c.user_count || 0);
      used += Number(c.user_count || 0) - Number(c.open_count || 0);
    });

    /* 可用优先；如果一张可用的都没有（全被作废/过期），直接给全量，
       免得打开就是一片空白 */
    var f = S.codeFilter || (counts.open ? 'open' : 'all');
    var q = String(S.codeSearch || '').trim().toLowerCase();
    var rows = list.filter(function (c) {
      if (f !== 'all' && codeState(c) !== f) return false;
      if (!q) return true;
      return (c.code + ' ' + (c.match_label || '') + ' ' + (c.league || '')).toLowerCase().indexOf(q) >= 0;
    });
    /* usable codes float up, then the ones expiring soonest */
    var rank = { open: 0, expired: 1, void: 2 };
    rows.sort(function (a, b) {
      if (rank[codeState(a)] !== rank[codeState(b)]) return rank[codeState(a)] - rank[codeState(b)];
      var ta = a.expires_at ? new Date(a.expires_at).getTime() : 0;
      var tb = b.expires_at ? new Date(b.expires_at).getTime() : 0;
      return ta - tb;
    });

    var per = S.C_PER;
    var pages = Math.max(1, Math.ceil(rows.length / per));
    if (!S.cPage || S.cPage < 1) S.cPage = 1;
    if (S.cPage > pages) S.cPage = pages;
    var pageRows = rows.slice((S.cPage - 1) * per, S.cPage * per);

    var trs = pageRows.map(function (c) {
      var st = codeState(c);
      var open = !!S.cOpen[c.code];
      var label = c.match_label ? cnLabel(c.match_label) : '比赛 ' + String(c.match_id || '').slice(0, 10) + '…';
      var pill = st === 'open' ? '<span class="pill ok">可用</span>'
        : st === 'expired' ? '<span class="pill warn">已过期</span>'
          : '<span class="pill bad">已作废</span>';
      return '<tr data-code="' + esc(c.code) + '">' +
        '<td class="cc"><input class="inp mono" data-f="ccode" value="' + esc(c.code) + '" ' +
        'spellcheck="false" title="折扣码，可直接改"><div class="row tight" data-layout="margin-top-6px-gap-6px">' +
        '<button class="btn ghost sm" data-act="copy" data-text="' + esc(c.code) + '">复制</button>' +
        (c.league ? '<span class="sub">' + esc(lgMeta(c.league).cn) + '</span>' : '') + '</div></td>' +
        '<td class="cfx">' + esc(label) +
        '<div class="sub mono">' + esc(String(c.match_id || '—')) + '</div></td>' +
        '<td class="cp"><div class="row tight" data-layout="flex-wrap-nowrap">' +
        '<input class="inp num" data-f="cpct" type="number" min="1" max="100" value="' + num(c.pct) +
        '" title="折扣 %"><span class="sub">%</span></div></td>' +
        '<td>' + pill +
        '<div class="sub">领 ' + num(c.user_count) + ' · 用 ' +
        num(Number(c.user_count || 0) - Number(c.open_count || 0)) + '</div></td>' +
        '<td class="ce"><input class="inp" data-f="cexp" type="date" value="' + dateVal(c.expires_at) +
        '" title="有效期"><div class="sub">发放 ' + esc(dateVal(c.issued_at)) + '</div></td>' +
        '<td class="ac"><div class="acts">' +
        '<button class="btn primary sm" data-act="cd-save" data-code="' + esc(c.code) + '">保存</button>' +
        (st === 'void'
          ? '<button class="btn ghost sm" data-act="dcode-open" data-code="' + esc(c.code) + '">恢复</button>'
          : '<button class="btn danger sm" data-act="dcode-void" data-code="' + esc(c.code) + '">作废</button>') +
        '<button class="btn sm ghost" data-act="cd-users" data-code="' + esc(c.code) + '">' +
        num(c.user_count) + ' 位 ' + (open ? '▴' : '▾') + '</button>' +
        '<button class="btn danger sm" data-act="cd-del" data-code="' + esc(c.code) + '">删除</button>' +
        '</div></td></tr>' + (open ? codeHoldersRow(c) : '');
    }).join('');

    var p = S.cPage;
    var from = rows.length ? (p - 1) * per + 1 : 0;
    var to = Math.min(rows.length, p * per);
    var pager = '<div class="tbl-bar">' +
      '<button class="btn sm ghost" data-act="cd-prev"' + (p <= 1 ? ' disabled' : '') + '>← 上一页</button>' +
      '<button class="btn sm ghost" data-act="cd-next"' + (p >= pages ? ' disabled' : '') + '>下一页 →</button>' +
      '<span class="sub">第 <b>' + p + '</b> / ' + pages + ' 页 · 第 ' + from + '–' + to + ' 条，共 ' +
      num(rows.length) + ' 张</span><span data-layout="flex-1"></span>' +
      '<span class="hint">每页 ' + per + ' 条</span></div>';

    box.innerHTML =
      window.mcMarkup('<div class="grid kpi">' +
      kpi('可用折扣码', num(counts.open), '过期或作废的不算', 'accent') +
      kpi('已过期', num(counts.expired), '改有效期就能再用') +
      kpi('已作废', num(counts.void), '可恢复') +
      kpi('领取 / 已用', num(claims) + ' / ' + num(used), '共 ' + num(list.length) + ' 张码') +
      '</div>' +

      '<div class="notice blue">这里是全部折扣码。<b>改码 / 改折扣 / 改有效期</b>直接改这一行的输入框，再点「保存」；' +
      '「作废」只停用不删除，作废后可以再恢复；「删除」会连同领取记录一起抹掉，不可恢复。' +
      '已经超过有效期的码标成「已过期」，把日期改到以后保存就恢复可用。</div>' +

      card('折扣码 <span class="pill">' + num(list.length) + ' 张</span>',
        '<button class="btn ghost" data-act="cd-export">导出 CSV</button>' +
        '<button class="btn danger" data-act="cd-clear-all" ' +
        'title="删除全部折扣码与领取记录，不可恢复">一键清除折扣码</button>',
        '<div class="row" data-layout="gap-8px-flex-wrap-wrap-margin-bottom-12px">' +
        '<input class="inp" id="code-search" placeholder="搜折扣码 / 场次" value="' + esc(S.codeSearch || '') +
        '" data-layout="max-width-220px">' +
        '<button class="btn" data-act="code-search">搜索</button>' +
        '<select class="sel" id="code-filter" data-layout="max-width-160px">' +
        [['open', '只看可用'], ['expired', '只看已过期'], ['void', '只看已作废'], ['all', '全部']]
          .map(function (o) {
            return '<option value="' + o[0] + '"' + (f === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('') + '</select>' +
        '<span class="hint" data-layout="align-self-center">可用 ' + num(counts.open) + ' · 过期 ' +
        num(counts.expired) + ' · 作废 ' + num(counts.void) + '</span>' +
        '</div>' +
        (rows.length
          ? pager + '<div class="tbl-wrap"><table class="tbl codes-tbl"><thead><tr>' +
            '<th class="cc">折扣码</th><th class="cfx">场次</th><th class="cp">折扣</th>' +
            '<th>状态 / 领取</th><th class="ce">有效期</th><th class="ah"></th>' +
            '</tr></thead><tbody>' + trs + '</tbody></table></div>'
          : empty(f === 'all' ? '还没有任何折扣码。<br>在「结算与发码」里结算一场，或给某场预先建码。'
            : '这个状态下没有折扣码。')), true));
  }

  /* =========================================================
   *  用户
   * ========================================================= */
  async function vUsers(box) {
    var q = S.userSearch || '';
    var list = (await A.users(q)) || [];
    S.users = list;

    var today = list.filter(function (u) {
      return u.joined_at && new Date(u.joined_at).toDateString() === new Date().toDateString();
    }).length;
    var preds = list.reduce(function (n, u) { return n + Number(u.predictions || 0); }, 0);
    var hits = list.reduce(function (n, u) { return n + Number(u.hits || 0); }, 0);

    var trs = list.map(function (u) {
      return '<tr>' +
        '<td><b>' + esc(u.email || u.username || '—') + '</b>' +
        '<div class="sub mono">' + esc(String(u.user_id).slice(0, 8)) + '…</div></td>' +
        '<td>' + esc(fmt(u.joined_at)) + '</td>' +
        '<td>' + num(u.predictions) + '</td>' +
        '<td>' + num(u.hits) + '</td>' +
        '<td>' + (u.banned ? '<span class="pill bad">已封禁</span>' : '<span class="pill ok">正常</span>') + '</td>' +
        '<td><div class="acts">' +
        (u.banned
          ? '<button class="btn sm" data-act="unban-user" data-uid="' + esc(u.user_id) + '">解封</button>'
          : '<button class="btn danger sm" data-act="ban-user" data-uid="' + esc(u.user_id) + '">封禁</button>') +
        '</div></td></tr>';
    }).join('');

    box.innerHTML =
      window.mcMarkup('<div class="row" data-layout="gap-8px-margin-bottom-14px-flex-wrap-wrap">' +
      '<input class="inp" id="user-search" placeholder="搜索邮箱" value="' + esc(q) + '" data-layout="max-width-240px">' +
      '<button class="btn" data-act="user-search">搜索</button>' +
      '<button class="btn ghost" data-act="user-export">导出 CSV</button>' +
      '<span class="hint" data-layout="align-self-center">共 ' + num(list.length) + ' 位 · 今日新增 ' + num(today) +
      ' · 预测 ' + num(preds) + ' 次 · 命中 ' + num(hits) + ' 次</span>' +
      '</div>' +
      card('注册用户 <span class="pill">' + num(list.length) + '</span>', '', list.length
        ? '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
        '<th>邮箱</th><th>注册时间</th><th>预测</th><th>命中</th>' +
        '<th>状态</th><th></th>' +
        '</tr></thead><tbody>' + trs + '</tbody></table></div>'
        : empty('还没有注册用户。<br>前台完成注册并验证邮箱后，账号会出现在这里。'), true));
  }

  /* =========================================================
   *  投票
   * ========================================================= */
  async function vVotes(box) {
    var res = await Promise.all([A.report(7), A.topVoters(30), A.bans()]);
    var report = res[0] || [];
    var topv = res[1] || [];
    var bans = res[2] || [];
    S.summary = report; S.topv = topv; S.bans = bans;

    var rRows = report.map(function (r, i) {
      return '<tr>' +
        '<td><div class="row tight">' + lgBadge(r.league) +
        '<span data-layout="font-size-12px">' + esc(lgMeta(r.league).cn) + '</span></div></td>' +
        '<td><div class="vote-match-name" data-vote-match-label="' + i + '" data-layout="font-weight-700">—</div>' +
        '<div class="sub mono">ID: ' + esc(String(r.match_id)) + '</div></td>' +
        '<td class="num" data-layout="white-space-nowrap">' + esc(fmt(r.kickoff)) + '</td>' +
        '<td data-layout="min-width-150px">' + distHTML(r.h, r.d, r.a) + '</td>' +
        '<td class="num">' + (r.total || 0) + '</td>' +
        '<td><div class="acts"><button class="btn sm" data-act="open-ballots" data-id="' +
        esc(r.match_id) + '">明细</button></div></td>' +
        '</tr>';
    }).join('');

    var tRows = topv.map(function (v) {
      var suspicious = Number(v.ballots) > 30;
      return '<tr>' +
        '<td class="mono" title="' + esc(v.voter_id) + '">' + esc(voter(v.voter_id)) + '</td>' +
        '<td class="num">' + v.ballots + '</td>' +
        '<td class="num" data-layout="color-var-txt-3">' + v.matches + '</td>' +
        '<td class="num" data-layout="color-var-txt-3-white-space-nowrap">' + esc(fmt(v.last_at)) + '</td>' +
        '<td>' + (v.banned ? '<span class="pill bad">已封禁</span>'
          : suspicious ? '<span class="pill warn">可疑</span>' : '<span class="pill">正常</span>') + '</td>' +
        '<td><div class="acts">' + (v.banned
          ? '<button class="btn sm" data-act="unban" data-voter="' + esc(v.voter_id) + '">解封</button>'
          : '<button class="btn danger sm" data-act="ban" data-voter="' + esc(v.voter_id) + '">封禁</button>') +
        '</div></td>' +
        '</tr>';
    }).join('');

    var bRows = bans.map(function (b) {
      return '<tr>' +
        '<td class="mono" title="' + esc(b.voter_id) + '">' + esc(voter(b.voter_id)) + '</td>' +
        '<td data-layout="color-var-txt-3">' + esc(b.reason || '—') + '</td>' +
        '<td class="num" data-layout="color-var-txt-3-white-space-nowrap">' + esc(fmt(b.created_at)) + '</td>' +
        '<td><div class="acts"><button class="btn sm" data-act="unban" data-voter="' +
        esc(b.voter_id) + '">解封</button></div></td>' +
        '</tr>';
    }).join('');

    box.innerHTML =
      window.mcMarkup('<div class="notice">封禁会同时删掉这个访客的全部投票记录，重算命中；解封不会把票补回来。' +
      '同一访客短时间投几十场，基本就是刷票。</div>' +

      card('场次汇总 <span class="pill">近 7 天</span>',
        '<button class="btn danger sm" data-act="clear-all-votes"' +
        (report.length ? '' : ' disabled') +
        ' title="删除全部投票、结算结果与积分台账；已发出去的折扣码不受影响"' +
        '>一键清空所有票</button>',
        report.length
          ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>联赛</th><th>比赛 / 赛事 ID</th><th>开赛</th>' +
            '<th>主 / 平 / 客</th><th>票数</th><th></th></tr></thead><tbody>' + rRows + '</tbody></table></div>'
          : empty('近 7 天没有投票。'), true) +

      '<div class="grid two">' +
      card('最活跃访客', '',
        topv.length
          ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>访客</th><th>票数</th><th>场次</th>' +
            '<th>最近</th><th>判定</th><th></th></tr></thead><tbody>' + tRows + '</tbody></table></div>'
          : empty('暂无'), true) +
      card('封禁名单', '',
        bans.length
          ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>访客</th><th>原因</th><th>时间</th><th></th>' +
            '</tr></thead><tbody>' + bRows + '</tbody></table></div>'
          : empty('没有被封禁的访客。'), true) +
      '</div>');

    /* Old ballots contain the ESPN event ID but not team labels. Reuse the
       console's cached monthly fixture feed to fill names in after the table
       paints, keeping non-team games identified by their league and ID. */
    var labelRows = report.filter(function (r) {
      return r && r.match_id && r.kickoff && A.meta(r.league);
    });
    if (labelRows.length) {
      var fromKey = labelRows.map(function (r) { return A.dayKey(r.kickoff); }).filter(Boolean).sort()[0];
      var toKey = labelRows.map(function (r) { return A.dayKey(r.kickoff); }).filter(Boolean).sort().slice(-1)[0];
      var leagues = Array.from(new Set(labelRows.map(function (r) { return r.league; })));
      var labelRequest = S.voteLabelRequest = (S.voteLabelRequest || 0) + 1;
      A.fixturesRange(leagues, fromKey, toKey).then(function (fixtures) {
        if (S.view !== 'votes' || S.voteLabelRequest !== labelRequest) return;
        var byId = Object.create(null);
        (fixtures || []).forEach(function (f) {
          if (!f || !f.id || !f.home || !f.away) return;
          var home = String(f.home.name || '').trim();
          var away = String(f.away.name || '').trim();
          if (!home || !away || /^(home|away)$/i.test(home) || /^(home|away)$/i.test(away)) return;
          byId[String(f.id)] = A.cnTeam(home) + ' vs ' + A.cnTeam(away);
        });
        labelRows.forEach(function (r) {
          var label = byId[String(r.match_id)];
          if (!label) return;
          S.fixtureLabels = S.fixtureLabels || Object.create(null);
          S.fixtureLabels[String(r.match_id)] = label;
          var index = report.indexOf(r);
          var node = box.querySelector('[data-vote-match-label="' + index + '"]');
          if (node) node.textContent = label;
        });
      }).catch(function () {
        if (S.view !== 'votes' || S.voteLabelRequest !== labelRequest) return;
        report.forEach(function (r, i) {
          var node = box.querySelector('[data-vote-match-label="' + i + '"]');
          if (node) node.textContent = '比赛名称暂不可用';
        });
      });
    }
  }

  /* =========================================================
   *  管理员
   * ========================================================= */
  var ROLE_CN = { owner: '站长', admin: '管理员' };

  /* the console is opened with a key, and every key belongs to one row in
     admin_accounts — so the sidebar can always say who is signed in */
  function paintMe(me) {
    S.me = me || null;
    var el = $('#me-line');
    if (!el) return;
    el.innerHTML = window.mcMarkup(me && me.name
      ? '当前管理员：<b>' + esc(me.name) + '</b> · ' + esc(ROLE_CN[me.role] || me.role || '')
      : '当前管理员：—');
  }

  async function vAdmins(box){
    const me=await A.me();
    if(me.role!=='owner'){box.textContent='Owner access required.';return;}
    const accounts=await A.admins();
    box.replaceChildren();
    function editor(account){
      const form=document.createElement('form');
      form.className='card';
      const id=account.id||'new';
      form.innerHTML=window.mcMarkup('<label for="admin-name-'+id+'">Username</label><input class="inp" id="admin-name-'+id+'" name="username" required spellcheck="false" autocomplete="username">'+
       '<label for="admin-password-'+id+'">New password</label><input class="inp" id="admin-password-'+id+'" name="password" type="password" minlength="12" autocomplete="new-password" '+(!account.id?'required':'')+'>'+
       '<label>Role <select name="adminRole"><option value="operator">Operator</option><option value="owner">Owner</option></select></label>'+
       '<label><input type="checkbox" name="active"> Active</label><button type="submit" class="btn">Save</button><p role="status"></p>');
      form.elements.username.value=account.username||'';
      form.elements.adminRole.value=account.role||'operator';
      form.elements.active.checked=account.active??true;
      form.onsubmit=async(event)=>{
       event.preventDefault();const button=form.querySelector('button'),status=form.querySelector('[role=status]');
       button.disabled=true;
       try{
        const fields=form.elements;
        await A.saveAdmin({id:account.id,expectedVersion:account.authVersion,username:fields.username.value,role:fields.adminRole.value,
          active:fields.active.checked,password:fields.password.value||undefined});
        if(account.id===me.id){await AdminAuth.verify();}else await vAdmins(box);
       }catch(error){status.textContent=error.message;}
       finally{form.elements.password.value='';button.disabled=false;}
      };
      box.append(form);
    }
    accounts.forEach(editor);editor({});
  }

  async function vAds(box) {
    await loadConfig();
    var current = (S.cfg && S.cfg.data && S.cfg.data.ads) || {};
    if (Array.isArray(current)) current = Object.fromEntries(current.map(function(x) { return [x.id, x]; }));
    var defaults = {
      fc: { title: 'FC 27 Coins', href: 'https://www.mmoexp.com/Fc-27/Coins.html', image: 'https://assets.mmoexp.com/images/202609/16eef8c532e9bf0d3c2825538b8c6906d9652432.svg' },
      nba: { title: 'NBA 2K27 VC', href: 'https://www.mmoexp.com/Nba-2k27/Vc.html', image: 'https://www.mmoexp.com/mmoexp-v250528/images/ball/1329.jpg' },
      ncaaf: { title: 'NCAA Football', href: 'https://www.mmoexp.com/', image: 'assets/ad-ncaaf.png' },
      nfl: { title: 'NFL', href: 'https://www.mmoexp.com/', image: 'assets/ad-nfl.png' }
    };
    function validURL(v, optional) {
      if (!v && optional) return true;
      try { var url = new URL(v.replace(/^\/assets\//,'assets/'),location.href); return v.length <= 2048 && /^https?:$/.test(url.protocol) && !url.username && !url.password; } catch(e) { return false; }
    }
    function imageSource(value, fallback) {
      var candidate = String(value || '').trim();
      return validURL(candidate, false) ? candidate : String(fallback || '');
    }
    var ids = ['fc', 'nba', 'ncaaf', 'nfl'];
    var removed = new Set(ids.filter(function(id) { return current[id] && current[id].deleted === true; }));
    box.innerHTML = window.mcMarkup('<div class="notice blue">管理赛事预测各页面的四个广告位。选择图片文件即可上传并预览；填写点击跳转链接。删除后可恢复默认，停用则暂不展示。保存后刷新前台生效。</div>' +
      '<div class="ads-editor-grid">' + ids.map(function(id, i) {
        var d = defaults[id], saved = current[id] || {}, item = Object.assign({ enabled: true, imageUrl: d.image, mobileImageUrl: '', deleted: false }, d, saved);
        item.imageUrl = imageSource(item.imageUrl, d.image);
        item.mobileImageUrl = imageSource(item.mobileImageUrl, '');
        var mobilePreviewSrc = imageSource(item.mobileImageUrl, imageSource(item.imageUrl, d.image));
        return card('广告位 ' + (i + 1), '',
          '<div class="ad-editor"><div class="ad-preview-column"><div class="ad-editor-preview">' + (d.image ? '<img id="ad-preview-' + id + '" src="' + esc(imageSource(item.imageUrl, d.image)) + '" alt="">' : '<div class="ad-preview-placeholder" id="ad-preview-' + id + '">' + esc(label) + '</div>') + '</div><div class="hint" id="ad-preview-state-' + id + '">' + (item.imageUrl ? '自定义广告图' : '默认文字版 · 可填写图片地址替换') + '</div></div>' +
          '<div class="ad-editor-fields"><div class="field"><label class="sw"><input id="ad-enabled-' + id + '" type="checkbox"' + (item.enabled !== false && !item.deleted ? ' checked' : '') + '><i></i><span>启用这个广告位</span></label></div>' +
          '<div class="field"><label class="lbl" for="ad-title-' + id + '">广告名称</label><input class="inp" id="ad-title-' + id + '" maxlength="100" value="' + esc(item.title) + '"><div class="hint">用于识别广告和图片说明。</div></div>' +
          '<div class="field"><label class="sw"><input type="checkbox" id="ad-copy-pc-' + id + '" ' + (item.showTextPC === true ? 'checked' : '') + '><i></i><span>PC 端显示叠加文字</span></label><label class="sw"><input type="checkbox" id="ad-copy-mobile-' + id + '" ' + (item.showTextMobile !== false ? 'checked' : '') + '><i></i><span>手机端显示叠加文字</span></label><div class="hint">用于上传的广告图片。图片自带标题或按钮时可关闭。</div></div>' +
          '<div class="field"><label class="lbl">上方短文案</label><input class="inp" id="ad-kicker-' + id + '" maxlength="80" value="' + esc(item.kicker == null ? 'MMOEXP · GAME STORE' : item.kicker) + '"></div><div class="field"><label class="lbl">按钮文字</label><input class="inp" id="ad-button-' + id + '" maxlength="40" value="' + esc(item.buttonText == null ? 'SHOP NOW' : item.buttonText) + '"><div class="hint">广告名称作为叠加标题，点击跳转使用下方广告链接。</div></div>' +
          '<input id="ad-image-' + id + '" type="hidden" value="' + esc(item.imageUrl) + '"><div class="field"><label class="lbl" for="ad-file-' + id + '">上传 PC 版广告图片</label><div class="ad-image-dimensions"><strong>建议上传 600 × 1600 像素</strong><span>竖版 · 3:8</span></div><input class="inp" id="ad-file-' + id + '" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><div class="hint">单张最大 5 MB。桌面侧栏按比例完整展示。</div></div>' +
          '<input id="ad-mobile-image-' + id + '" type="hidden" value="' + esc(item.mobileImageUrl) + '"><div class="field ad-mobile-field"><label class="lbl" for="ad-mobile-file-' + id + '">上传移动端横版图片</label><div class="ad-image-dimensions"><strong>建议上传 1200 × 400 像素</strong><span>横版 · 3:1</span></div><input class="inp" id="ad-mobile-file-' + id + '" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><div class="ad-mobile-preview-caption"><strong>手机端预览</strong><span>按 3:1 比例展示</span></div><div class="ad-mobile-preview"><img id="ad-mobile-preview-' + id + '" src="' + esc(mobilePreviewSrc) + '" alt=""></div><div class="hint" id="ad-mobile-state-' + id + '">' + (item.mobileImageUrl ? '已设置移动端专用图片。' : '未设置专用横图时，手机端使用 PC 图。') + ' 单张最大 5 MB。上传后点击“保存广告配置”生效。</div></div>' +
          '<div class="field"><label class="lbl" for="ad-link-' + id + '">点击跳转链接</label><input class="inp" id="ad-link-' + id + '" type="url" maxlength="2048" value="' + esc(item.href) + '"><div class="hint">用户点击广告后在新窗口打开的商品或活动地址。</div></div>' +
          '<div class="row tight"><button class="btn ghost" type="button" id="ad-default-' + id + '">恢复默认设置</button><button class="btn danger" type="button" id="ad-delete-' + id + '">删除广告位</button></div></div></div>');
      }).join('') + '</div><div class="ads-savebar"><button class="btn primary" id="ads-save" type="button">保存广告配置</button><button class="btn ghost" id="ads-reload" type="button">放弃修改</button><a class="btn ghost" href="/" target="_blank" rel="noopener">查看前台 ↗</a><span class="hint" id="ads-message" role="status" aria-live="polite"></span></div>');
    var savebar = box.querySelector('.ads-savebar');
    var notice = box.querySelector('.notice');
    if (savebar && notice) {
      notice.after(savebar);
      savebar.style.cssText = 'position:static;display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:0 0 20px;padding:14px 16px;background:var(--panel);border:1px solid var(--line);border-radius:6px';
    }
    ids.forEach(function(id) {
      var image = $('#ad-preview-' + id), state = $('#ad-preview-state-' + id);
      var mobileImage = $('#ad-mobile-preview-' + id), mobileState = $('#ad-mobile-state-' + id);
      function bindImageStatus(img, status, failureText, successText) {
        function failed() {
          if (img === mobileImage && img.dataset.usingMobileImage === 'true' && img.dataset.fallbackUrl) {
            img.dataset.usingMobileImage = 'false';
            status.textContent = '移动端专用图无法加载，预览暂用 PC 图；请重新上传移动端图片。';
            status.classList.add('ad-preview-error');
            img.src = img.dataset.fallbackUrl;
            return;
          }
          img.parentNode.classList.add('is-empty'); status.textContent = failureText; status.classList.add('ad-preview-error');
        }
        function loaded() {
          img.parentNode.classList.remove('is-empty');
          if (img === mobileImage && img.dataset.mobileImageRequested === 'true' && img.dataset.usingMobileImage !== 'true') {
            status.textContent = '移动端专用图未能预览，当前回退到 PC 图。'; status.classList.add('ad-preview-error');
          } else { status.textContent = successText; status.classList.remove('ad-preview-error'); }
        }
        img.addEventListener('error', failed);
        img.addEventListener('load', loaded);
        if (img.complete) { if (img.naturalWidth) loaded(); else failed(); }
      }
      if (image.tagName === 'IMG') bindImageStatus(image, state, 'PC 图片暂时无法显示，请重新上传或检查图片。', 'PC 广告图预览正常');
      bindImageStatus(mobileImage, mobileState, '移动端图片暂时无法显示，请重新上传或检查图片。', '移动端横图预览正常');
      function preview() {
        var url = $('#ad-image-' + id).value.trim();
        if (!validURL(url, true)) { state.textContent = '请填写完整的 http 或 https 图片地址。'; state.classList.add('ad-preview-error'); return; }
        if (image.tagName === 'IMG') image.src = url || defaults[id].image;
        else if (url) { var previewImage = document.createElement('img'); previewImage.id = image.id; previewImage.alt = '广告图片预览'; previewImage.src = url; image.replaceWith(previewImage); } else state.textContent = '默认文字版 · 可填写图片地址替换';
        previewMobile();
      }
      function previewMobile() {
        var mobileUrl = $('#ad-mobile-image-' + id).value.trim();
        var pcUrl = $('#ad-image-' + id).value.trim();
        var pcPreviewSrc = imageSource(pcUrl, defaults[id].image);
        var mobilePreviewSrc = imageSource(mobileUrl, pcPreviewSrc);
        mobileImage.dataset.fallbackUrl = pcPreviewSrc;
        var hasSeparateMobileImage = !!mobileUrl && mobilePreviewSrc !== pcPreviewSrc;
        mobileImage.dataset.mobileImageRequested = hasSeparateMobileImage ? 'true' : 'false';
        mobileImage.dataset.usingMobileImage = hasSeparateMobileImage ? 'true' : 'false';
        mobileImage.src = mobilePreviewSrc;
        if (mobileUrl) { mobileState.textContent = '已选择移动端专用图，保存配置后生效。'; mobileState.classList.remove('ad-preview-error'); }
        else { mobileState.textContent = '尚未单独上传横图；预览使用 PC 图。建议 1200 × 400 像素（3:1），最大 5 MB。'; mobileState.classList.remove('ad-preview-error'); }
      }
      function bindUpload(fileId, imageId, uploadState, afterUpload) {
      $('#' + fileId + '-' + id).addEventListener('change', async function() {
        var file = this.files && this.files[0];
        if (!file) return;
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
          uploadState.textContent = '图片格式不支持或超过 5 MB。'; uploadState.classList.add('ad-preview-error'); this.value = ''; return;
        }
        uploadState.textContent = '正在上传图片…'; uploadState.classList.remove('ad-preview-error');
        try {
          var dataUrl = await new Promise(function(resolve, reject) {
            var reader = new FileReader(); reader.onload = function() { resolve(String(reader.result || '').split(',')[1] || ''); };
            reader.onerror = function() { reject(new Error('无法读取图片文件')); }; reader.readAsDataURL(file);
          });
          var uploaded = await A.rpc('admin_upload_ad', { p_mime: file.type, p_data: dataUrl });
          $('#' + imageId + '-' + id).value = uploaded.url;
          afterUpload(); uploadState.textContent = '上传成功，点击“保存广告配置”后生效。';
        } catch(e) { uploadState.textContent = '上传失败：' + humanError(e.message || String(e)); uploadState.classList.add('ad-preview-error'); }
        this.value = '';
      });
      }
      bindUpload('ad-file', 'ad-image', state, preview);
      bindUpload('ad-mobile-file', 'ad-mobile-image', mobileState, previewMobile);
      previewMobile();
      $('#ad-default-' + id).addEventListener('click', function() {
        removed.delete(id);
        $('#ad-enabled-' + id).checked = true; $('#ad-title-' + id).value = defaults[id].title;
        $('#ad-image-' + id).value = defaults[id].image; $('#ad-mobile-image-' + id).value = ''; $('#ad-link-' + id).value = defaults[id].href; preview();
        $('#ads-message').textContent = '已恢复表单默认值，点击保存后生效。';
      });
      $('#ad-delete-' + id).addEventListener('click', function() {
        removed.add(id);
        $('#ad-enabled-' + id).checked = false;
        $('#ad-title-' + id).value = defaults[id].title;
        $('#ad-image-' + id).value = defaults[id].image;
        $('#ad-mobile-image-' + id).value = '';
        $('#ad-link-' + id).value = defaults[id].href;
        preview();
        $('#ads-message').textContent = '该广告位将在保存后删除；需要时可恢复默认设置。';
      });
    });
    $('#ads-reload').addEventListener('click', function() { render(); });
    $('#ads-save').addEventListener('click', async function() {
      var button = this, message = $('#ads-message'), ads = {};
      for (var id of ids) {
        var title = $('#ad-title-' + id).value.trim(), imageUrl = $('#ad-image-' + id).value.trim(), mobileImageUrl = $('#ad-mobile-image-' + id).value.trim(), href = $('#ad-link-' + id).value.trim();
        if (!title || !validURL(imageUrl, true) || !validURL(mobileImageUrl, true) || !validURL(href, false)) {
          message.textContent = '保存失败：请填写广告名称及完整的 http / https 链接。';
          message.classList.add('ad-preview-error'); return;
        }
        ads[id] = { enabled: $('#ad-enabled-' + id).checked, deleted: removed.has(id), showTextPC: $('#ad-copy-pc-' + id).checked, showTextMobile: $('#ad-copy-mobile-' + id).checked, kicker: $('#ad-kicker-' + id).value.trim(), buttonText: $('#ad-button-' + id).value.trim(), title: title, imageUrl: imageUrl, mobileImageUrl: mobileImageUrl, href: href };
      }
      button.disabled = true; message.classList.remove('ad-preview-error'); message.textContent = '正在保存…';
      try {
        S.cfg = await A.rpc('admin_save_ads', { p_ads: ads });
        $('#cfg-ver').textContent = '配置版本 v' + S.cfg.version;
        message.textContent = '广告配置已保存。刷新前台即可查看。'; toast('广告配置已保存');
      } catch(e) { message.textContent = '保存失败：' + humanError(e.message || String(e)); message.classList.add('ad-preview-error'); }
      finally { button.disabled = false; }
    });
  }

  async function vSettings(box) {
    if (!S.cfg) await loadConfig();
    var d = (S.cfg && S.cfg.data) || {};
    var cur = d.leagues && d.leagues.length ? d.leagues.slice() : A.LEAGUE_ORDER.slice();
    var edit = {
      announce: Object.assign({ on: true, text: '', level: 'info' }, d.announce || {}),
      vote: Object.assign({ open: true, guest: true }, d.vote || {}),
      theme: d.theme === 'light' ? 'light' : 'dark',
      pollSec: Number(d.pollSec) || 5,
      leagues: cur,
      featuredLeagues: Array.isArray(d.featuredLeagues) ? d.featuredLeagues.slice() : ['eng-1','esp-1','uefa-champions','uefa-europa','usa-1','nba']
    };
    S.cfgEdit = edit;

    box.innerHTML =
      window.mcMarkup('<div class="notice">保存后版本号 +1，前台页面下次加载就会拾取新配置（已打开的页面刷新一次即可）。</div>' +

      '<div class="grid two">' +
      card('顶部公告条', '',
        '<div class="field"><label class="sw"><input type="checkbox" data-cfg="announce.on"' + (edit.announce.on ? ' checked' : '') + '>' +
        '<i></i><span>在页面顶部显示公告</span></label></div>' +
        '<div class="field"><div class="lbl">文案</div>' +
        '<textarea class="inp" data-cfg="announce.text" maxlength="160" placeholder="例如：本轮预测截止到开赛前 30 分钟">' +
        esc(edit.announce.text) + '</textarea></div>' +
        '<div class="field"><div class="lbl">样式</div>' +
        '<select class="sel" data-cfg="announce.level">' +
        [['info', '信息（蓝）'], ['warn', '提醒（黄）'], ['promo', '活动（绿）']].map(function (o) {
          return '<option value="' + o[0] + '"' + (edit.announce.level === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>') +

      card('预测与刷新', '',
        '<div class="field"><label class="sw"><input type="checkbox" data-cfg="vote.open"' + (edit.vote.open ? ' checked' : '') + '>' +
        '<i></i><span>开放全站预测投票</span></label>' +
        '<div class="hint">关掉后所有投票按钮变灰，服务端同样拒绝写入，不影响已有票数。</div></div>' +
        '<div class="field"><div class="lbl">默认主题（新访客）</div>' +
        '<select class="sel" data-cfg="theme">' +
        [['dark', '夜间（深色）'], ['light', '白天（浅色）']].map(function (o) {
          return '<option value="' + o[0] + '"' + (edit.theme === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div class="field"><div class="lbl">前台比分刷新间隔（秒，5–60）</div>' +
        '<input class="inp num" type="number" min="5" max="60" data-cfg="pollSec" value="' + esc(edit.pollSec) + '" data-layout="width-100px">' +
        '<div class="hint">首页、赛事列表和详情页统一生效，优先刷新屏幕内可见比赛。默认 5 秒；数据源可能存在延迟。' +
        '本控制台不自动刷新，看完点顶部「刷新」。</div></div>') +
      '</div>' +

      card('联赛管理',
        '<button class="btn ghost" data-act="lg-reset">恢复默认</button>',
        '<div class="hint" data-layout="margin-bottom-10px">控制各运动分类下的联赛显示；点击星标设置前台 Featured 精选名单（只对已显示赛事生效）。修改后请保存配置。</div>' +
        '<div class="ord" id="lg-ord">' + renderOrd(edit.leagues) + '</div>') +

      '<div class="row"><button class="btn primary" data-act="save-cfg">保存配置</button>' +
      '<button class="btn ghost" data-act="reload-cfg">放弃修改</button>' +
      '<span class="hint" id="cfg-save-msg"></span></div>');
  }

  function renderOrd(list) {
    var all = A.LEAGUE_ORDER;
    var directory = window.LeagueDirectory;
    return '<div class="league-directory"><div class="admin-league-toolbar"><input type="search" class="inp" data-league-search placeholder="搜索赛事名称 / 英文名" aria-label="搜索赛事"><span class="hint">' + list.filter(function(id){return all.indexOf(id)>=0;}).length + ' / ' + all.length + ' 项已显示</span></div><div class="admin-league-groups">' + directory.groups.map(function(group){
      var ids = all.filter(function(id){return directory.group(id)===group.id;});
      if(!ids.length)return '';
      return '<section class="admin-league-group" data-league-group><h4>'+esc(group.cn)+'<span>'+ids.length+'</span></h4><div>'+ids.map(function(id){
        var on=list.indexOf(id)>=0,m=lgMeta(id);
        return '<div class="ord-row'+(on?'':' off')+'" data-lg="'+esc(id)+'" data-league-label="'+esc((m.cn||'')+' '+m.name)+'"><img src="'+esc(m.logo||'assets/competition-generic.svg')+'" alt="" data-image-hide><span class="league-admin-name"><b>'+esc(m.cn||m.name)+'</b><small>'+esc(m.name)+'</small></span><button class="btn sm" data-act="lg-featured" data-lg="'+esc(id)+'" aria-pressed="'+(S.cfgEdit.featuredLeagues.indexOf(id)>=0)+'">'+(S.cfgEdit.featuredLeagues.indexOf(id)>=0?'★ 已精选':'☆ 精选')+'</button><span class="pill">'+(on?'显示':'隐藏')+'</span><button class="btn sm" data-act="lg-toggle" data-lg="'+esc(id)+'">'+(on?'隐藏':'显示')+'</button></div>';
      }).join('')+'</div></section>';
    }).join('')+'</div><p class="workspace-empty" data-league-empty hidden>没有匹配的赛事</p></div>';
  }

  /* =========================================================
   *  日志
   * ========================================================= */
  async function vLog(box) {
    await window.AuditLog.render(box,{action:logAction,summary:logSummary,detail:logDetail});
  }

  /* the audit table stores machine names; the console reads like Chinese */
  var LOG_ACTION_CN = {
    settle: '结算比赛', unsettle: '撤销结算', 'config.save': '保存站点配置', 'ads.save': '保存广告配置',
    settle_issue: '结算并发码', code_issue_match: '按场发码', code_edit: '改折扣码',
    code_status: '折扣码状态', 'code.delete': '删除折扣码', 'code.issue': '发放兑换码',
    'code.bulk': '批量发码', 'code.status': '兑换码状态', claim_status: '核销状态',
    'voter.ban': '封禁访客', 'voter.unban': '解封访客',
    'admin.save': '保存管理员', 'admin.active': '启用/停用管理员', 'admin.delete': '删除管理员',
    'arena.rules.save':'保存奖励配置','ads.image.upload':'上传图片','arena.order.approved':'审核兑换','arena.order.completed':'发放奖品','arena.order.cancelled':'取消兑换','arena.order.auto_completed':'自动发放奖品','arena.order.notification':'发送奖励通知','arena.automation.retry':'重试自动任务','arena.account.ban':'更改用户状态',
    'arena.browser_delivery.reserved':'预留浏览器发放任务','arena.browser_delivery.confirmed':'确认浏览器发放结果','arena.test.credit':'测试奖励币调整','arena.test.cooldown_exemption':'测试兑换间隔豁免','inventory.adjust':'调整商品库存','leagues.add':'新增赛事目录',
    'audit.clear': '清除日志'
  };
  var LOG_FIELD_CN = {
    products:'商品数量',url:'图片路径',bytes:'文件大小',mime:'图片格式',orderId:'兑换订单',reference:'发放凭证',banned:'封禁',
    match_id: '场次', code: '折扣码', pct: '折扣', expires_at: '有效期', manual: '手填',
    new_claims: '新增领码', claims_removed: '删除领取', template: '码模板', score: '比分',
    outcome: '结果', winners: '命中', losers: '未中', points: '积分', multiplier: '倍数',
    reused: '沿用原码', issued: '发放', total_claims: '领码总数', send_email: '发邮件',
    name: '名字', role: '角色', active: '启用', key: '密钥', changed: '变更',
    email: '邮箱', status: '状态', from: '原值', to: '新值', reason: '原因', theme: '主题',
    leagues: '联赛', voteOpen: '预测开关', pollSec: '刷新间隔', version: '配置版本',
    announce: '公告', amount: '数量', min: '门槛', per: '每次', yuan: '元', mult: '倍数',
    voter: '访客', voters: '访客数', removed: '删除票数', count: '数量', day: '日期',
    admin_id: '管理员', deleted: '删除条数', keep_days: '保留天数', type: '类型', id: '编号',
    key_changed: '密钥已改', per_yuan: '每元兑换', min_points: '最低积分', days: '天数',
    expires_days: '有效天数', template_old: '原模板', template_new: '新模板'
  };
  var LOG_VALUE_CN = {
    h: '主胜', d: '平', a: '客胜', light: '浅色', dark: '深色',
    open: '可用', void: '已作废', used: '已核销', sent: '已发', pending: '待发',
    skipped: '不发', failed: '失败', owner: '站长', admin: '管理员'
  };
  function logAction(a) { return LOG_ACTION_CN[a] || LOG_ACTION_CN[String(a).replace(/\./g, '_')] || a; }
  function logValue(k, v) {
    if (v == null) return '—';
    if (typeof v === 'boolean') {
      return /open|announce|active|manual|reused|send_email/i.test(k) ? (v ? '开' : '关') : (v ? '是' : '否');
    }
    if (Array.isArray(v)) {
      if (k === 'leagues') return v.length + ' 个联赛';
      return v.length ? v.map(function (x) { return lgMeta(x).cn || String(x); }).join('、') : '无';
    }
    if (typeof v === 'object') return Object.keys(v).length ? JSON.stringify(v) : '无';
    var s = String(v);
    if (/_at$/.test(k) && /^\d{4}-\d{2}-\d{2}T/.test(s)) return fmt(s);
    return LOG_VALUE_CN[s] || s;
  }
  function logSummary(action,d){
    d=d||{};
    if(action==='ads.image.upload')return '已上传一张图片'+(d.bytes?' · '+(Number(d.bytes)/1024/1024).toFixed(1)+' MB':'');
    if(action==='arena.rules.save')return '已更新奖励规则与商品'+(d.products!=null?' · '+d.products+' 件商品':'');
    if(action==='config.save')return '站点配置已更新'+(d.version!=null?' · 版本 '+d.version:'');
    if(d.orderId)return '订单 '+d.orderId+(d.status?' · '+logValue('status',d.status):'');
    var text=logDetail(action,d);return text.length>72?text.slice(0,72)+'…':text;
  }
  function logDetail(action, d) {
    if (!d || typeof d !== 'object') return '—';
    var keys = Object.keys(d);
    if (!keys.length) return '—';
    return keys.map(function (k) {
      return (LOG_FIELD_CN[k] || k) + ' ' + logValue(k, d[k]);
    }).join(' · ');
  }

  /* =========================================================
   *  drawer (ballot detail / issue code)
   * ========================================================= */
  function closeDrawer() {
    var m = $('#drawer-mask');
    if (m) m.remove();
  }

  function drawer(title, bodyHTML) {
    closeDrawer();
    var mask = document.createElement('div');
    mask.className = 'drawer-mask';
    mask.id = 'drawer-mask';
    mask.innerHTML = window.mcMarkup('<div class="drawer"><header><h3>' + title + '</h3><div class="grow"></div>' +
      '<button class="btn ghost sm" data-act="close-drawer">关闭</button></header>' +
      '<div class="body">' + bodyHTML + '</div></div>');
    mask.addEventListener('click', function (e) { if (e.target === mask) closeDrawer(); });
    document.body.appendChild(mask);
  }

  async function openBallots(matchId) {
    var fixtureLabel = S.fixtureLabels && S.fixtureLabels[String(matchId)];
    drawer('投票明细 · ' + esc(fixtureLabel || String(matchId)),
      '<div class="hint" id="drawer-body">加载中…</div>');
    try {
      var rows = await A.ballots(matchId, 500) || [];
      var t = rows.map(function (b) {
        var pick = b.pick === 'h' ? '<span class="pill ok">主胜</span>' : b.pick === 'a' ? '<span class="pill warn">客胜</span>' : '<span class="pill">平</span>';
        var hit = b.hit == null ? '<span class="pill">未结算</span>'
          : b.hit ? '<span class="pill ok">中</span>' : '<span class="pill bad">未中</span>';
        return '<tr><td class="mono" title="' + esc(b.voter_id) + '">' + esc(voter(b.voter_id)) + '</td>' +
          '<td>' + pick + '</td><td>' + hit + '</td>' +
          '<td class="num" data-layout="color-var-txt-3-white-space-nowrap">' + esc(fmt(b.updated_at)) + '</td>' +
          '<td><div class="acts"><button class="btn danger sm" data-act="del-ballot" data-bid="' + esc(b.id) + '" data-id="' +
          esc(matchId) + '">删除</button></div></td></tr>';
      }).join('');
      var box = $('#drawer-body');
      if (!box) return;
      box.outerHTML = window.mcMarkup(rows.length
        ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>访客</th><th>选择</th><th>结果</th>' +
          '<th>时间</th><th></th></tr></thead><tbody>' + t + '</tbody></table></div>' +
          '<div class="hint" data-layout="margin-top-12px">共 ' + rows.length + ' 条。删除单条会立刻降低该场票数，已结算的场次删票后需要重新结算。</div>'
        : empty('这一场没有投票。'));
    } catch (e) {
      var b2 = $('#drawer-body');
      if (b2) b2.innerHTML = window.mcMarkup('<div class="notice">读取失败：' + esc(String(e.message || e)) + '</div>');
    }
  }

  /* =========================================================
   *  actions
   * ========================================================= */
  /* the score is read from the feed, never typed — a fixture that ESPN
     has not closed cannot be settled at all */
  function finalScore(matchId) {
    var row = findRow(matchId);
    var f = row && row.feed;
    if (!f || f.state !== 'post' || f.home.score == null || f.away.score == null) return null;
    return { h: Number(f.home.score), a: Number(f.away.score), row: row, feed: f };
  }

  /* one row of the settlement table, from the full card: the queue alone
     only holds fixtures somebody voted on, and the ones that never got a
     vote are exactly the ones whose score the server cannot find by
     itself */
  function findRow(matchId) {
    var list = S.all || S.queue || [];
    return list.filter(function (r) { return String(r.match_id) === String(matchId); })[0] || null;
  }

  /* what the server needs to mint the right code for one fixture: the
     final score decides the winner, and the kickoff / league decide the
     date and league part of the template. A fixture nobody voted on has
     no row in match_votes, so the server cannot work any of this out on
     its own — without it the code names the losing side. */
  function rowCtx(matchId) {
    var row = findRow(matchId);
    if (!row) return null;
    var f = row.feed;
    var ctx = {
      h: null, a: null,
      home: f ? f.home.name : null,
      away: f ? f.away.name : null,
      kickoff: row.kickoff || null,
      league: row.league || null
    };
    /* only a closed fixture has a score worth sending */
    if (f && f.state === 'post' && f.home.score != null && f.away.score != null) {
      ctx.h = Number(f.home.score);
      ctx.a = Number(f.away.score);
    }
    return ctx;
  }

  /* What the operator actually typed in a code box.
   *
   * The box is never empty: it is prefilled with the string the template
   * would mint right now. Before the whistle that guess names the home
   * side, because nobody knows the winner yet — so an untouched box must
   * NOT be sent as a manual code. A manual code is frozen: the server
   * keeps it exactly as typed, and will not rename it once the final
   * score arrives. Left alone, the server mints the code from the score
   * and still marks it as a template code, so settlement can correct it.
   *
   * Returns null when the box was not touched (nothing to send) and the
   * typed text when it was. */
  function typedCode(inp) {
    if (!inp) return null;
    var v = (inp.value || '').trim();
    var auto = inp.getAttribute('data-auto') || '';
    if (!v || v === auto) return null;
    return CODE_RE.test(v) ? v : null;
  }

  /* the code shown in the row is the code that gets created: if the operator
     left the prefilled template value alone, pass it through so settlement
     mints exactly that string instead of a freshly computed one */
  function rowCode(matchId) {
    var tr = document.querySelector('tr[data-row="' + String(matchId) + '"]');
    if (!tr) return null;
    var has = (tr.querySelector('[data-f="code"]') || {}).value;
    if (has) return null;               /* already has a code — settle reuses it */
    return typedCode(tr.querySelector('[data-f="new-code"]'));
  }

  async function actSettle(matchId) {
    var sc = finalScore(matchId);
    if (!sc) { toast('ESPN 还没给这场终场比分，等它更新后再结算', true); return; }
    try {
      var r = await A.settleIssue(matchId, sc.h, sc.a, null, sc.feed.home.name, sc.feed.away.name,
        rowCode(matchId));
      toast('已结算 ' + sc.h + '-' + sc.a + '（ESPN 终场）· 中 ' + r.winners + ' 人 · 折扣码 ' + r.code +
        (r.reused ? '（沿用本场已有的码）' : '') + ' · 减 ' + (r.pct || 10) + '%');
      render();
    } catch (e) { toast('结算失败：' + (e.code || e.message), true); }
  }

  async function actBulkSettle() {
    /* the settle table shows the whole card (S.all = voted rows + every
       fixture from ESPN's schedule, even ones nobody voted on). Settling
       must scan that same list — S.queue only holds the voted-on subset,
       which is empty right after a data reset, so it used to claim "no final
       score yet" forever despite the table showing finished matches. */
    var pool = (Array.isArray(S.all) && S.all.length) ? S.all : (S.queue || []);
    var ready = pool.filter(function (r) {
      var f = r.feed;
      return !r.settled_at && f && f.state === 'post' && f.home.score != null && f.away.score != null;
    });
    if (!ready.length) { toast('ESPN 还没有带回终场比分，点「重新获取赛果」再试', true); return; }
    if (!confirm('将结算 ' + ready.length + ' 场已终场的比赛（比分取自 ESPN），确认？')) return;
    var ok = 0, win = 0, mine = [];
    for (var i = 0; i < ready.length; i++) {
      var r = ready[i], f = r.feed;
      try {
        var res = await A.settleIssue(r.match_id, Number(f.home.score), Number(f.away.score),
          null, f.home.name, f.away.name,
          rowCode(r.match_id));
        ok++; win += Number(res.winners || 0);
        if (res.code) mine.push(res.code);
      } catch (e) { /* keep going, report at the end */ }
    }
    toast('结算 ' + ok + '/' + ready.length + ' 场 · 命中 ' + win + ' 人 · 每场一张码' +
      (mine.length ? '（' + mine.slice(0, 3).join('、') + (mine.length > 3 ? '…' : '') + '）' : ''));
    render();
  }

  /* wipe the whole ballot pool — votes, settle results and the points
     ledger that is derived from them. This cannot be undone, so it asks
     twice: once for the go-ahead, then again with the exact numbers so a
     misclick on a busy screen cannot wipe a live round. Discount codes are
     deliberately left alone — a code already sent to a user stays valid
     until it is voided in 折扣码管理. */
  async function actClearAllVotes() {
    if (!confirm('将清除「所有」的投票记录。\n\n' +
      '删除内容：全部投票、全部结算结果、积分台账。\n' +
      '不受影响：已经发出去的折扣码（要停用请去「折扣码管理」）。\n\n' +
      '此操作不可撤销，确认继续？')) return;

    try {
      var r = await A.clearAllVotes();
      toast('已清除全部投票：' + (r && r.votes ? r.votes : 0) + ' 票 · ' +
        (r && r.results ? r.results : 0) + ' 条结算结果 · ' +
        (r && r.rewards ? r.rewards : 0) + ' 条积分');
    } catch (e) {
      toast('清除失败：' + (e.code || e.message), true);
    }
    render();
  }

  /* send the pending discount-code mails through the local mail relay —
     the provider key never leaves this machine */
  /* The mail channel only exists inside serve.js, because that is where the
     provider key lives; a console opened from the published link has no
     /api/mail/send to call. Saying so up front beats a dozen red failures
     that look like a Resend outage. */
  function mailRelayHere() {
    return /^https?:$/.test(location.protocol);
  }

  async function actSendMail() { toast('活动邮件通知已移除，请在站内查看订单状态。');
  }

  /* drop the local score cache and ask the feed again — the only "manual"
     lever here, and it still returns ESPN's own numbers */
  async function actRefreshFeed() {
    A.purgeScores();          /* every cached month, then read the feed again */
    toast('正在向 ESPN 重新取赛果…');
    render();
  }

  function csv(rows, cols, name) {
    var head = cols.map(function (c) { return c[0]; }).join(',');
    var body = rows.map(function (r) {
      return cols.map(function (c) {
        var v = typeof c[1] === 'function' ? c[1](r) : r[c[1]];
        v = v == null ? '' : String(v);
        return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    }).join('\n');
    var blob = new Blob(['\ufeff' + head + '\n' + body], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    toast('已导出 ' + rows.length + ' 行');
  }

  async function actSaveConfig() {
    var e = S.cfgEdit;
    if (!e) return;
    var msg = $('#cfg-save-msg');
    if (msg) msg.textContent = '保存中…';
    try {
      var out = await A.saveConfig({
        announce: { on: !!e.announce.on, text: String(e.announce.text || '').slice(0, 160), level: e.announce.level },
        vote: { open: !!e.vote.open, guest: e.vote.guest !== false },
        leagues: e.leagues,
        featuredLeagues: e.featuredLeagues,
        theme: e.theme,
        pollSec: Math.max(5, Math.min(60, Number(e.pollSec) || 5)),
        hero: (S.cfg && S.cfg.data && S.cfg.data.hero) || {},
        footer: (S.cfg && S.cfg.data && S.cfg.data.footer) || {}
      });
      S.cfg = { version: out.version, data: out.data };
      $('#cfg-ver').textContent = '配置版本 v' + out.version;
      toast('已保存，配置版本 v' + out.version);
    } catch (err) {
      toast('保存失败：' + (err.code || err.message), true);
    }
  }

  /* ---------------- delegated events ---------------- */
  function bind() {
    document.addEventListener('click', async function (ev) {
      var t = ev.target.closest('[data-act]');
      if (!t) return;
      var act = t.dataset.act;
      var id = t.dataset.id;
      var lg = t.dataset.lg;

      if (act === 'copy') { copy(t.dataset.text); return; }
      if (act === 'close-drawer') { closeDrawer(); return; }

      if (act === 'settle') { await actSettle(id); return; }
      if (act === 'unsettle') {
        if (!confirm('撤销这场结算？本场已发的折扣码会一并回滚。')) return;
        try { await A.unsettle(id); toast('已撤销'); render(); }
        catch (e) { toast('撤销失败：' + (e.code || e.message), true); }
        return;
      }
      if (act === 'clear-match') {
        if (!confirm('清空这场的全部投票？不可恢复。')) return;
        try { var n = await A.clearMatch(id); toast('已删除 ' + n + ' 条投票'); render(); }
        catch (e) { toast('清空失败：' + (e.code || e.message), true); }
        return;
      }
      if (act === 'bulk-settle') { await actBulkSettle(); return; }
      if (act === 'clear-all-votes') { await actClearAllVotes(); return; }
      if (act === 'fill-feed') { await actRefreshFeed(); return; }
      if (act === 'q-prev') { S.qPage = Math.max(1, (S.qPage || 1) - 1); render(); return; }
      if (act === 'q-next') { S.qPage = (S.qPage || 1) + 1; render(); return; }

      /* ---- settlement schedule: one day + competition filter ---- */
      if (act === 'fx-day') { S.fxAnchor = t.dataset.day; S.qPage = 1; render(); return; }
      if (act === 'fx-prev') { stepWindow(-1); render(); return; }
      if (act === 'fx-next') { stepWindow(1); render(); return; }
      if (act === 'lg-pick') {
        var curSel = selLeagues();
        var pickId = t.dataset.lg;
        var pi = curSel.indexOf(pickId);
        if (pi >= 0) curSel.splice(pi, 1); else curSel.push(pickId);
        /* keep the canonical order; "all ticked" collapses back to null so a
           competition added to the site later shows up by default */
        var keep = A.LEAGUE_ORDER.filter(function (x) { return curSel.indexOf(x) >= 0; });
        S.lgSel = keep.length === A.LEAGUE_ORDER.length ? null : keep;
        S.qPage = 1;
        render();
        return;
      }
      if (act === 'lg-all') { S.lgSel = null; S.qPage = 1; render(); return; }
      if (act === 'lg-none') { S.lgSel = []; S.qPage = 1; render(); return; }

      /* ---- accounts ---- */
      if (act === 'user-search') {
        var qEl = $('#user-search');
        S.userSearch = qEl ? qEl.value.trim() : '';
        render();
        return;
      }
      if (act === 'user-export') {
        csv(S.users || [], [['username', 'username'], ['email', 'email'], ['joined_at', 'joined_at'],
          ['predictions', 'predictions'], ['hits', 'hits'], ['codes', 'codes'], ['open_codes', 'open_codes']],
          'p2-users.csv');
        return;
      }
      if (act === 'ban-user') {
        var why = prompt('封禁原因（可留空）', '刷票 / 违规');
        if (why === null) return;
        try { await A.banUser(t.dataset.uid, why, true); toast('已封禁'); render(); }
        catch (e) { toast('封禁失败：' + (e.code || e.message), true); }
        return;
      }
      if (act === 'unban-user') {
        try { await A.banUser(t.dataset.uid, null, false); toast('已解封'); render(); }
        catch (e) { toast('解封失败：' + (e.code || e.message), true); }
        return;
      }

      /* ---- discount codes ---- */
      if (act === 'save-code-rules') {
        var pct = Number(($('#rule-pct') || {}).value);
        var tplSoc = (($('#rule-tpl-soccer') || {}).value || '').trim();
        var tplHoop = (($('#rule-tpl-hoops') || {}).value || '').trim();
        var days = Number(($('#rule-days') || {}).value);
        var mail = false;
        if (!tplSoc) { toast('足球码模板不能为空', true); return; }
        if (!tplHoop) { toast('除足球外码模板不能为空', true); return; }
        try {
          await A.saveCodeRules(pct, tplSoc, days, mail, tplHoop);
          toast('规则已保存：减 ' + pct + '% · 足球 ' + tplSoc + ' · 篮球 ' + tplHoop);
          render();
        } catch (e) { toast('保存失败：' + (e.code || e.message), true); }
        return;
      }
      if (act === 'send-mail') { await actSendMail(); return; }
      if (act === 'dc-users') {
        var km = String(t.dataset.id);
        S.dcOpen[km] = !S.dcOpen[km];
        render();
        return;
      }
      if (act === 'dc-save') {
        var rowEl = t.closest('tr');
        var oldCode = t.dataset.code;
        if (!rowEl) return;
        var nCode = (rowEl.querySelector('[data-f="code"]') || {}).value || '';
        var nPct = (rowEl.querySelector('[data-f="pct"]') || {}).value;
        var nExp = (rowEl.querySelector('[data-f="exp"]') || {}).value || '';
        if (!nCode.trim()) { toast('折扣码不能为空', true); return; }
        if (!(Number(nPct) >= 1 && Number(nPct) <= 100)) { toast('折扣要填 1–100 之间的数字', true); return; }
        try {
          var saved = await A.updateDiscountCode(oldCode, {
            code: nCode, pct: nPct,
            expiresAt: nExp ? new Date(nExp + 'T23:59:59').toISOString() : null
          });
          toast('已保存 · ' + saved.code + ' · 减 ' + saved.pct + '%');
          render();
        } catch (e) { toast('保存失败：' + codeErr(e), true); }
        return;
      }
      /* create the one code a settled-but-codeless fixture is missing:
         empty code input = template, otherwise the typed text is used */
      if (act === 'dc-create') {
        var mk = String(t.dataset.id);
        var mkRow = t.closest('tr');
        if (!mkRow) return;
        var mkInp = mkRow.querySelector('[data-f="new-code"]');
        var mkRaw = ((mkInp || {}).value || '').trim();
        /* An untouched box still holds the template's guess. Sending it
           would freeze the wrong club into the code and mark it manual, so
           it never gets corrected when the whistle goes. Only what the
           operator really typed travels with the request. */
        var mkCode = typedCode(mkInp);
        var mkPct = (mkRow.querySelector('[data-f="new-pct"]') || {}).value;
        var mkExp = (mkRow.querySelector('[data-f="new-exp"]') || {}).value || '';
        if (mkRaw && !CODE_RE.test(mkRaw)) {
          toast('码只能用字母、数字、汉字和短横，3–40 位', true); return;
        }
        if (!(Number(mkPct) >= 1 && Number(mkPct) <= 100)) {
          toast('折扣要填 1–100 之间的数字', true); return;
        }
        try {
          var made = await A.issueCodeForMatch(mk, mkPct, mkCode,
            mkExp ? new Date(mkExp + 'T23:59:59').toISOString() : null,
            t.dataset.home || null, t.dataset.away || null, rowCtx(mk));
          toast((made.reused ? '这场已有码：' : '已创建 ') + made.code + ' · 减 ' + made.pct + '%');
          S.dcOpen[mk] = true;
          render();
        } catch (e) { toast('创建失败：' + codeErr(e), true); }
        return;
      }
      if (act === 'dc-regen') {
        var rgKey = String(t.dataset.id);
        var tplEl = document.getElementById('tpl-' + rgKey);
        try {
          var rg = await A.regenDiscountCode(t.dataset.code, tplEl ? tplEl.value : '', rowCtx(rgKey));
          S.dcOpen[rgKey] = true;
          toast('已按模板重写为 ' + rg.code);
          render();
        } catch (e) { toast('重写失败：' + codeErr(e), true); }
        return;
      }
      if (act === 'dc-claim' || act === 'dc-unclaim') {
        var cs = act === 'dc-claim' ? 'used' : 'open';
        try { await A.claimStatus(t.dataset.code, t.dataset.email, cs); toast('已更新'); render(); }
        catch (e) { toast('操作失败：' + (e.code || e.message), true); }
        return;
      }

      /* ---- 折扣码管理页 ---- */
      if (act === 'cd-prev') { S.cPage = Math.max(1, (S.cPage || 1) - 1); render(); return; }
      if (act === 'cd-next') { S.cPage = (S.cPage || 1) + 1; render(); return; }
      if (act === 'cd-users') {
        S.cOpen[t.dataset.code] = !S.cOpen[t.dataset.code];
        render(); return;
      }
      if (act === 'cd-save') {
        var cdRow = t.closest('tr');
        if (!cdRow) return;
        var nCode = ((cdRow.querySelector('[data-f="ccode"]') || {}).value || '').trim();
        var nPct = (cdRow.querySelector('[data-f="cpct"]') || {}).value;
        var nExp = ((cdRow.querySelector('[data-f="cexp"]') || {}).value || '').trim();
        if (!CODE_RE.test(nCode)) {
          toast('码只能用字母、数字、汉字和短横，3–40 位', true); return;
        }
        if (!(Number(nPct) >= 1 && Number(nPct) <= 100)) {
          toast('折扣要填 1–100 之间的数字', true); return;
        }
        try {
          var saved2 = await A.updateDiscountCode(t.dataset.code, {
            code: nCode, pct: nPct,
            expiresAt: nExp ? new Date(nExp + 'T23:59:59').toISOString() : null
          });
          S.cOpen[saved2.code] = S.cOpen[t.dataset.code];
          toast('已保存 · ' + saved2.code + ' · 减 ' + saved2.pct + '%');
          render();
        } catch (e) { toast('保存失败：' + codeErr(e), true); }
        return;
      }
      if (act === 'cd-del') {
        if (!confirm('彻底删除「' + (t.dataset.code || '') + '」？领取记录会一起删掉，不可恢复。' +
          '只想停用请用「作废」。')) return;
        try {
          var del = await A.deleteDiscountCode(t.dataset.code);
          toast('已删除 ' + del.code +
            (del.claims_removed ? '（含 ' + del.claims_removed + ' 条领取记录）' : ''));
          render();
        } catch (e) { toast('删除失败：' + codeErr(e), true); }
        return;
      }
      if (act === 'code-search') {
        S.codeSearch = ((($('#code-search') || {}).value) || '').trim();
        S.cPage = 1; render(); return;
      }
      if (act === 'cd-export') {
        var pool = S.codes || [];
        if (!pool.length) { toast('没有可导出的折扣码', true); return; }
        csv(pool, [['折扣码', 'code'], ['场次', 'match_label'], ['联赛', 'league'], ['折扣%', 'pct'],
          ['状态', function (c) { return CODE_STATE_CN[codeState(c)]; }],
          ['领取', 'user_count'], ['未核销', 'open_count'],
          ['发放', function (c) { return fmt(c.issued_at); }],
          ['有效期', function (c) { return dateVal(c.expires_at); }]],
          '折扣码-' + dateVal(new Date().toISOString()) + '.csv');
        return;
      }
      if (act === 'cd-clear-all') {
        var total = (S.codes || []).length;
        if (!total) { toast('当前没有任何折扣码', true); return; }
        if (!confirm('将删除全部 ' + total + ' 张折扣码，连同所有领取记录一起抹掉，不可恢复。\n\n' +
          '已经发给买家的码也会失效，确认继续？')) return;
        try {
          var cc = await A.clearAllCodes();
          toast('已清除全部折扣码：' + cc.codes + ' 张' +
            (cc.claims_removed ? '（含 ' + cc.claims_removed + ' 条领取记录）' : ''));
          render();
        } catch (e) { toast('清除失败：' + codeErr(e), true); }
        return;
      }

      if (act === 'dcode-void' || act === 'dcode-open') {
        var st2 = act === 'dcode-void' ? 'void' : 'open';
        if (st2 === 'void' && !confirm('作废这张折扣码？所有命中用户都将无法再使用。')) return;
        try { await A.codeStatus(t.dataset.code, st2); toast('已更新'); render(); }
        catch (e) { toast('操作失败：' + (e.code || e.message), true); }
        return;
      }

      if (act === 'open-ballots') { await openBallots(id); return; }
      if (act === 'del-ballot') {
        if (!confirm('删除这条投票？')) return;
        try { await A.deleteBallot(Number(t.dataset.bid)); toast('已删除'); closeDrawer(); await openBallots(id); render(); }
        catch (e) { toast('删除失败：' + (e.code || e.message), true); }
        return;
      }
      if (act === 'ban') {
        var why = prompt('封禁原因（可留空）', '批量刷票');
        if (why === null) return;
        try { var r = await A.banVoter(t.dataset.voter, why); toast('已封禁，删除 ' + r.removed + ' 条投票'); render(); }
        catch (e) { toast('封禁失败：' + (e.code || e.message), true); }
        return;
      }
      if (act === 'unban') {
        try { await A.unbanVoter(t.dataset.voter); toast('已解封'); render(); }
        catch (e) { toast('解封失败：' + (e.code || e.message), true); }
        return;
      }

      if (act === 'lg-up' || act === 'lg-down') {
        var arr = S.cfgEdit.leagues;
        var i = arr.indexOf(lg);
        if (i < 0) return;
        var j = act === 'lg-up' ? i - 1 : i + 1;
        if (j < 0 || j >= arr.length) return;
        arr.splice(j, 0, arr.splice(i, 1)[0]);
        $('#lg-ord').innerHTML = window.mcMarkup(renderOrd(arr));
        return;
      }
      if (act === 'lg-featured') {
        var picks=S.cfgEdit.featuredLeagues, pos=picks.indexOf(lg);
        if(pos>=0)picks.splice(pos,1);else picks.push(lg);
        $('#lg-ord').innerHTML=window.mcMarkup(renderOrd(S.cfgEdit.leagues));return;
      }
      if (act === 'lg-toggle') {
        var arr2 = S.cfgEdit.leagues;
        var k = arr2.indexOf(lg);
        if (k >= 0) arr2.splice(k, 1); else arr2.push(lg);
        $('#lg-ord').innerHTML = window.mcMarkup(renderOrd(arr2));
        return;
      }
      if (act === 'lg-reset') {
        S.cfgEdit.leagues = A.LEAGUE_ORDER.slice();
        $('#lg-ord').innerHTML = window.mcMarkup(renderOrd(S.cfgEdit.leagues));
        return;
      }
      if (act === 'save-cfg') { await actSaveConfig(); return; }
      if (act === 'reload-cfg') { S.cfg = null; await loadConfig(); render(); return; }
    });

    /* live-edited inputs — bound by delegation, no re-render needed */
    document.addEventListener('input', function (ev) {
      var el = ev.target;
      if (el.dataset && el.dataset.cfg) {
        var path = el.dataset.cfg.split('.');
        var box = S.cfgEdit;
        if (path.length === 2) box[path[0]][path[1]] = el.type === 'checkbox' ? el.checked : el.value;
        else box[path[0]] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
      }
    });

    document.addEventListener('change', function (ev) {
      var el = ev.target;
      if (el.id === 'queue-days') { S.qDays = Number(el.value); S.qPage = 1; render(); return; }
      if (el.id === 'fx-pick') {
        if (el.value) { S.fxAnchor = el.value; S.qPage = 1; render(); }
        return;
      }
      if (el.id === 'code-filter') { S.codeFilter = el.value; S.cPage = 1; render(); return; }
      if (el.dataset && el.dataset.cfg) {
        var path = el.dataset.cfg.split('.');
        var box = S.cfgEdit;
        if (path.length === 2) box[path[0]][path[1]] = el.type === 'checkbox' ? el.checked : el.value;
        else box[path[0]] = el.type === 'checkbox' ? el.checked : el.value;
      }
    });

    /* a manual refresh must really re-read the feed, not redraw from cache */
    $('#refresh-btn').onclick = function () { A.purgeScores(); render(); };
    $('#logout').onclick = function (e) {
      e.preventDefault();
      AdminAuth.logout().catch(e=>toast(e.message,true));
    };
    window.addEventListener('hashchange', function () { route(); });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    Theme.paint();
    bind();

    $('#login-form').addEventListener('submit',async event=>{
      event.preventDefault();
      const button=$('#login-btn'),field=$('#password-input');
      button.disabled=true;
      try{await enter(await AdminAuth.login($('#username-input').value,field.value));}
      catch{$('#login-msg').textContent='无法登录，请核对用户名和密码后再试。';}
      finally{field.value='';button.disabled=false;}
    });
    AdminAuth.verify().then(enter).catch(()=>showAuth(''));
    window.addEventListener('focus',()=>{if(A.session)AdminAuth.verify().catch(()=>{});});
  }
  window.addEventListener('admin:auth-lost',()=>{
    S.me=null;S.cfg=null;$('#view').replaceChildren();showAuth('');
  });
  boot();

  var menuToggle = document.getElementById('menu-toggle');
  if (menuToggle) menuToggle.addEventListener('click', function () {
    var compact = document.getElementById('shell').classList.toggle('nav-compact');
    menuToggle.setAttribute('aria-expanded', String(!compact));
  });
})();
