'use strict';

const S = require('./store');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');


/* leagues that only ever produce a winner (no draws) — they mint the
   winner+date template instead of the football home/away/score one */
const isHoops = (lg) => /^(nba|wnba|ncaa-?m|ncaa-?w|euroleague|nfl|ncaaf|ncaa-?f|mlb|nhl)$/i.test(String(lg || ''));

/* ---------- name folding, byte-identical to the client's foldName ---------- */
function foldName(name) {
  let s = String(name == null ? '' : name);
  try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* old node */ }
  return s
    .replace(/\u00f8/g, 'o').replace(/\u00d8/g, 'O')
    .replace(/\u0142/g, 'l').replace(/\u0141/g, 'L')
    .replace(/\u0111/g, 'd').replace(/\u0110/g, 'D')
    .replace(/\u00df/g, 'ss')
    .replace(/\u00e6/g, 'ae').replace(/\u00c6/g, 'AE')
    .replace(/\u0153/g, 'oe').replace(/\u0152/g, 'OE')
    .replace(/\u00fe/g, 'th').replace(/\u00de/g, 'Th')
    .replace(/\u00f0/g, 'd').replace(/\u00d0/g, 'D');
}
function teamSlug(name) {
  const parts = foldName(name).trim().split(' ');
  const last = parts[parts.length - 1] || '';
  return last.replace(/[^A-Za-z0-9]/g, '') || 'Team';
}
function teamCode(name) {
  return foldName(name).replace(/[^A-Za-z0-9]/g, '') || teamSlug(name);
}
const CODE_KEEP = /[^-A-Za-z0-9\u4e00-\u9fa5]/g;
const CODE_RE = /^[-A-Za-z0-9\u4e00-\u9fa5]{3,40}$/;
const pad2 = (n) => String(n).padStart(2, '0');

function tplCode(tpl, ctx) {
  let s = String(tpl || '{team}{MMDD}');
  let d = ctx.kickoff ? new Date(ctx.kickoff) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  const sc = (n) => (n == null || n === '' || isNaN(Number(n))) ? '' : String(Number(n));
  s = s.split('{team}').join(teamSlug(ctx.win))
    .split('{home}').join(teamCode(ctx.home))
    .split('{away}').join(teamCode(ctx.away))
    /* a bare score runs into the names and the date ("Monaco13ParisFC1102"
       reads ambiguously), so pin a hyphen after the home score: "Monaco1-3…".
       The hyphen is already allowed by CODE_KEEP, so it survives the final
       scrub. Empty scores (unplayed fixture) drop the dash too. */
    .split('{hs}').join(sc(ctx.hs) ? sc(ctx.hs) + '-' : '')
    .split('{as}').join(sc(ctx.as))
    .split('{MMDD}').join(pad2(d.getMonth() + 1) + pad2(d.getDate()))
    .split('{YY}').join(String(d.getFullYear()).slice(2))
    .split('{YYYY}').join(String(d.getFullYear()))
    .split('{LEAGUE}').join(String(ctx.league || 'MC').replace(/-/g, '').toUpperCase());
  s = s.replace(CODE_KEEP, '');
  return (s || 'P2').slice(0, 40);
}

/* ---------- auth ---------- */
function fail(code) {
  const e = new Error(code);
  e.code = code;
  e.status = 400;
  throw e;
}
function adminOf(){
  const actor=require('./audit-context').auditActor();
  return actor.type==='admin'?actor:null;
}
function need(key) {
  const a = adminOf(key);
  if (!a) fail('unauthorized');
  return a;
}

function needOwner(key) {
  const admin = need(key);
  if (admin.role !== 'owner') fail('owner_required');
  return admin;
}

/* ---------- shared reads ---------- */
function configRow() {
  const r = S.q.get('SELECT data, version FROM site_config WHERE id = 1');
  return { data: JSON.parse(r.data || '{}',(_key,value)=>typeof value==='string'&&value.startsWith('/assets/uploads/')?value.slice(1):value), version: r.version };
}
function rulesRow() {
  const r = S.q.get('SELECT * FROM code_rules WHERE id = 1') || {};
  return {
    default_pct: Number(r.default_pct || 10),
    template_soccer: r.template_soccer || '{home}{hs}{as}{away}{MMDD}',
    template_hoops: r.template_hoops || '{team}{MMDD}',
    expires_days: Number(r.expires_days || 30),
    send_email: false
  };
}
function codeSet() {
  const set = new Set();
  S.q.all('SELECT UPPER(code) AS c FROM discount_codes').forEach((r) => set.add(r.c));
  return set;
}
function mint(tpl, ctx, taken) {
  const base = tplCode(tpl, ctx);
  let code = base, n = 2;
  while (taken.has(code.toUpperCase()) && n <= 40) { code = base + '-' + n; n++; }
  taken.add(code.toUpperCase());
  return code;
}
function claimsFor(code) {
  return S.q.all('SELECT * FROM code_claims WHERE code = ? ORDER BY created_at', code);
}
function decorateCode(row) {
  if (!row) return null;
  const users = claimsFor(row.code).map((c) => ({
    user_id: c.user_id, email: c.email, username: c.username,
    status: c.status, email_status: c.email_status, created_at: c.created_at
  }));
  return {
    code: row.code, match_id: row.match_id, pct: Number(row.pct),
    status: row.status, auto_code: !!row.auto_code,
    expires_at: row.expires_at, created_at: row.created_at, issued_at: row.created_at,
    match_label: row.match_label, league: row.league,
    home_name: row.home_name, away_name: row.away_name, kickoff: row.kickoff,
    users, user_count: users.length,
    pending_count: users.filter((u) => u.email_status === 'pending').length,
    sent_count: users.filter((u) => u.email_status === 'sent').length
  };
}
function winnerNames(rows) {
  const r = rows[0] || {};
  const hn = r.home_name || '', an = r.away_name || '';
  return { hn, an, label: hn && an ? hn + ' vs ' + an : (r.match_label || '') };
}

/* add one claim per winner, guest or registered. The email a visitor typed in
   the ballot rides on match_votes.email, so a correct pick mails them a code
   without an account. */
function claimsFromWinners(matchId, code) {
  const winners = S.q.all(
    'SELECT mv.user_id, mv.email, p.email AS profile_email, p.username FROM match_votes mv ' +
    'LEFT JOIN profiles p ON p.user_id = mv.user_id ' +
    'WHERE mv.match_id = ? AND mv.hit = 1', matchId);
  let added = 0;
  winners.forEach((w) => {
    const email = w.email || w.profile_email || null;
    /* a claim needs a stable unique key; guests have no user_id, so fall back
       to the email (or the voter id when even that is absent) */
    const uid = w.user_id || email || null;
    if (!uid) return;
    const exists = S.q.get('SELECT 1 AS x FROM code_claims WHERE code = ? AND user_id = ?', code, uid);
    if (exists) return;
    S.q.run('INSERT INTO code_claims (code, user_id, email, username, status, email_status, created_at) ' +
      'VALUES (?,?,?,?,?,?,?)', code, uid, email, w.username || null, 'open', 'pending', S.nowISO());
    added++;
  });
  return added;
}

/* =========================================================
 *  the surface
 * ========================================================= */
const RPC = {};

function adsForRead(ads) {
 if(!ads||typeof ads!=='object') return null;
 const normalize=item=>{
  if(!item||typeof item!=='object') return item;
  const image=value=>typeof value==='string'?value.replace(/^\/assets\//,'assets/'):value;
  return {...item,imageUrl:image(item.imageUrl),mobileImageUrl:image(item.mobileImageUrl)};
 };
 return Array.isArray(ads)?ads.map(normalize):Object.fromEntries(Object.entries(ads).map(([id,item])=>[id,normalize(item)]));
}

/* ---------------- public ---------------- */
RPC.site_config_public = () => {
  const c = configRow();
  const d = c.data || {};
  return {
    version: c.version,
    data: {
      announce: d.announce || {}, vote: d.vote || {}, hero: d.hero || {},
      footer: d.footer || {}, leagues: d.leagues || [], featuredLeagues: Array.isArray(d.featuredLeagues) ? d.featuredLeagues : null, ads: adsForRead(d.ads),
      theme: d.theme || 'light', pollSec: d.pollSec == null ? 5 : d.pollSec
    }
  };
};

RPC.admin_login_log = (a) => {
  need(a.p_key);
  const n = Math.min(Math.max(Number(a.p_limit) || 40, 1), 200);
  return S.q.all('SELECT id, name, ok, at FROM admin_login_log ORDER BY id DESC LIMIT ?', n)
    .map((r) => Object.assign({}, r, { ok: !!r.ok }));
};

/* ---------------- admin: overview / reports ---------------- */
RPC.admin_overview = (a) => {
  need(a.p_key);
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const row = S.q.get(
    'SELECT COUNT(*) AS ballots, COUNT(DISTINCT match_id) AS matches, COUNT(DISTINCT voter_id) AS voters, ' +
    'SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS today, MAX(updated_at) AS last_at FROM match_votes',
    d.toISOString());
  return {
    ballots: Number(row.ballots || 0), matches: Number(row.matches || 0),
    voters: Number(row.voters || 0), today: Number(row.today || 0), last_at: row.last_at || null
  };
};

RPC.admin_trend = (a) => {
  need(a.p_key);
  const days = Math.min(Math.max(Number(a.p_days) || 14, 1), 90);
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (days - 1));
  const rows = S.q.all('SELECT created_at, voter_id, match_id FROM match_votes WHERE created_at >= ?', from.toISOString());
  const bucket = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(from); d.setDate(from.getDate() + i);
    bucket[S.ymd(d)] = { day: S.ymd(d), ballots: 0, voters: new Set(), matches: new Set() };
  }
  rows.forEach((r) => {
    const k = S.ymd(new Date(r.created_at));       /* local calendar day */
    const b = bucket[k];
    if (!b) return;
    b.ballots++; b.voters.add(r.voter_id); b.matches.add(r.match_id);
  });
  return Object.keys(bucket).sort().map((k) => ({
    day: bucket[k].day, ballots: bucket[k].ballots,
    voters: bucket[k].voters.size, matches: bucket[k].matches.size
  }));
};

RPC.admin_league_report = (a) => {
  need(a.p_key);
  const days = Math.min(Math.max(Number(a.p_days) || 30, 1), 365);
  return S.q.all(
    'SELECT COALESCE(league, \'-\') AS league, COUNT(*) AS ballots, ' +
    'COUNT(DISTINCT match_id) AS matches, COUNT(DISTINCT voter_id) AS voters ' +
    'FROM match_votes WHERE created_at >= ? GROUP BY 1 ORDER BY 2 DESC', S.daysAgoISO(days));
};

RPC.admin_vote_report = (a) => {
  need(a.p_key);
  const days = Math.min(Math.max(Number(a.p_days) || 30, 1), 365);
  return S.q.all(
    'SELECT match_id, MAX(league) AS league, MAX(kickoff) AS kickoff, ' +
    'SUM(pick=\'h\') AS h, SUM(pick=\'d\') AS d, SUM(pick=\'a\') AS a, COUNT(*) AS total, ' +
    'MIN(created_at) AS first_at, MAX(updated_at) AS last_at ' +
    'FROM match_votes WHERE created_at >= ? GROUP BY match_id ORDER BY total DESC', S.daysAgoISO(days));
};

RPC.admin_settlement_queue = (a) => {
  need(a.p_key);
  const days = Math.min(Math.max(Number(a.p_days) || 30, 1), 365);
  return S.q.all(
    'SELECT match_id, COALESCE(MIN(league), \'-\') AS league, MIN(kickoff) AS kickoff, COUNT(*) AS total, ' +
    'SUM(pick=\'h\') AS h, SUM(pick=\'d\') AS d, SUM(pick=\'a\') AS a, MAX(result) AS result, ' +
    'MAX(settled_at) AS settled_at, SUM(hit = 1) AS winners ' +
    'FROM match_votes WHERE kickoff IS NOT NULL AND kickoff >= ? AND kickoff <= ? ' +
    'GROUP BY match_id ORDER BY MIN(kickoff) DESC',
    S.daysAgoISO(days), new Date(Date.now() + 864e5).toISOString());
};

RPC.admin_list_ballots = (a) => {
  need(a.p_key);
  const n = Math.min(Math.max(Number(a.p_limit) || 200, 1), 2000);
  const mid = a.p_match_id ? String(a.p_match_id) : null;
  const rows = mid
    ? S.q.all('SELECT * FROM match_votes WHERE match_id = ? ORDER BY updated_at DESC LIMIT ?', mid, n)
    : S.q.all('SELECT * FROM match_votes ORDER BY updated_at DESC LIMIT ?', n);
  return rows.map((r) => ({
    id: r.id, match_id: r.match_id, voter_id: r.voter_id, pick: r.pick,
    league: r.league, kickoff: r.kickoff, created_at: r.created_at, updated_at: r.updated_at,
    hit: r.hit == null ? null : !!r.hit, points: Number(r.points || 0), result: r.result
  }));
};

RPC.admin_top_voters = (a) => {
  need(a.p_key);
  const n = Math.min(Math.max(Number(a.p_limit) || 30, 1), 500);
  return S.q.all(
    'SELECT voter_id, COUNT(*) AS ballots, COUNT(DISTINCT match_id) AS matches, ' +
    'MIN(created_at) AS first_at, MAX(updated_at) AS last_at, ' +
    'CASE WHEN voter_id IN (SELECT voter_id FROM blocked_voters) THEN 1 ELSE 0 END AS banned ' +
    'FROM match_votes GROUP BY voter_id ORDER BY 2 DESC LIMIT ?', n)
    .map((r) => Object.assign({}, r, { banned: !!r.banned }));
};

RPC.admin_list_bans = (a) => {
  need(a.p_key);
  return S.q.all('SELECT voter_id, reason, created_at FROM blocked_voters ORDER BY created_at DESC');
};

RPC.admin_audit_list = (a) => {
  need(a.p_key);
  const n = Math.min(Math.max(Number(a.p_limit) || 120, 1), 1000);
  return S.q.all('SELECT id, action, detail, at FROM admin_audit ORDER BY id DESC LIMIT ?', n)
    .map((r) => {
      let d = null;
      try { d = r.detail ? JSON.parse(r.detail) : null; } catch (e) { d = null; }
      const actor=d&&d.__actor||null;
      if(d)delete d.__actor;
      return { id: r.id, action: r.action, detail: d, actor, at: r.at };
    });
};
RPC.admin_audit_query=a=>{need(a.p_key);return require('./operations').queryAudit(S,a);};

/* ---------------- admin: settlement ---------------- */
RPC.admin_settle_match = (a) => {
  need(a.p_key);
  const mid = String(a.p_match_id || '');
  const hs = Number(a.p_home), as = Number(a.p_away);
  if (!isFinite(hs) || !isFinite(as) || hs < 0 || as < 0) fail('bad_score');
  if (!S.q.get('SELECT 1 AS x FROM match_votes WHERE match_id = ? LIMIT 1', mid)) fail('no_ballots');
  const outcome = hs > as ? 'h' : hs < as ? 'a' : 'd';
  const base = Math.min(Math.max(Number(a.p_base) || 10, 1), 1000);

  return S.tx(() => {
    S.q.run('UPDATE match_votes SET result = ?, hit = CASE WHEN pick = ? THEN 1 ELSE 0 END, ' +
      'points = CASE WHEN pick = ? THEN ? ELSE 0 END, settled_at = ? WHERE match_id = ?',
      outcome, outcome, outcome, base, S.nowISO(), mid);
    const meta = S.q.get('SELECT MIN(league) AS league, MIN(kickoff) AS kickoff, ' +
      'MIN(home_name) AS hn, MIN(away_name) AS an FROM match_votes WHERE match_id = ?', mid);
    if (S.q.get('SELECT 1 AS x FROM match_results WHERE match_id = ?', mid)) {
      S.q.run('UPDATE match_results SET home_score = ?, away_score = ?, outcome = ?, base_points = ?, settled_at = ? WHERE match_id = ?',
        hs, as, outcome, base, S.nowISO(), mid);
    } else {
      S.q.run('INSERT INTO match_results (match_id, league, kickoff, home_score, away_score, outcome, base_points, settled_at) ' +
        'VALUES (?,?,?,?,?,?,?,?)', mid, meta.league, meta.kickoff, hs, as, outcome, base, S.nowISO());
    }
    const agg = S.q.get('SELECT COUNT(*) total, SUM(hit=1) winners, SUM(hit=0) losers FROM match_votes WHERE match_id = ?', mid);
    S.audit('settle', { match_id: mid, score: hs + '-' + as, outcome, points: base,
      winners: Number(agg.winners || 0), losers: Number(agg.losers || 0) });
    return {
      match_id: mid, outcome, multiplier: 1, points: base,
      winners: Number(agg.winners || 0), losers: Number(agg.losers || 0), total: Number(agg.total || 0)
    };
  });
};

RPC.admin_unsettle_match = (a) => {
  need(a.p_key);
  const mid = String(a.p_match_id || '');
  return S.tx(() => {
    const voters = S.q.get('SELECT COUNT(DISTINCT voter_id) AS n FROM match_votes WHERE match_id = ?', mid);
    S.q.run('UPDATE match_votes SET result = NULL, hit = NULL, points = 0, settled_at = NULL WHERE match_id = ?', mid);
    S.q.run('DELETE FROM match_results WHERE match_id = ?', mid);
    S.audit('unsettle', { match_id: mid, voters: Number(voters.n || 0) });
    return { match_id: mid, voters: Number(voters.n || 0) };
  });
};

RPC.admin_clear_match = (a) => {
  need(a.p_key);
  const mid = String(a.p_match_id || '');
  if (!mid) fail('match_id_required');
  const n = S.q.run('DELETE FROM match_votes WHERE match_id = ?', mid).changes;
  S.q.run('DELETE FROM match_results WHERE match_id = ?', mid);
  S.audit('votes.clear_match', { match_id: mid, removed: Number(n) });
  return Number(n);
};

RPC.admin_clear_all_votes = (a) => {
  need(a.p_key);
  return S.tx(() => {
    const votes = S.q.run('DELETE FROM match_votes').changes;
    const results = S.q.run('DELETE FROM match_results').changes;
    S.audit('votes.clear_all', { votes: Number(votes), results: Number(results) });
    return { votes: Number(votes), results: Number(results) };
  });
};

RPC.admin_delete_ballot = (a) => {
  need(a.p_key);
  return Number(S.q.run('DELETE FROM match_votes WHERE id = ?', Number(a.p_id)).changes);
};

RPC.admin_ban_voter = (a) => {
  need(a.p_key);
  const voter = String(a.p_voter_id || '');
  if (voter.length < 8) fail('bad_voter_id');
  S.q.run('INSERT INTO blocked_voters (voter_id, reason, created_at) VALUES (?,?,?) ' +
    'ON CONFLICT (voter_id) DO UPDATE SET reason = excluded.reason', voter, a.p_reason || null, S.nowISO());
  const removed = Number(S.q.run('DELETE FROM match_votes WHERE voter_id = ?', voter).changes);
  S.audit('voter.ban', { voter_id: voter, reason: a.p_reason || null, removed });
  return { voter_id: voter, removed };
};

RPC.admin_unban_voter = (a) => {
  need(a.p_key);
  const n = Number(S.q.run('DELETE FROM blocked_voters WHERE voter_id = ?', String(a.p_voter_id || '')).changes);
  S.audit('voter.unban', { voter_id: a.p_voter_id });
  return n;
};

/* ---------------- admin: accounts of the site ---------------- */
RPC.admin_list_users = (a) => {
  need(a.p_key);
  const n = Math.min(Math.max(Number(a.p_limit) || 300, 1), 1000);
  const term = String(a.p_search || '').trim().toLowerCase();
  const rows = term
    ? S.q.all('SELECT * FROM profiles WHERE lower(COALESCE(email,\'\')) LIKE ? ORDER BY created_at DESC LIMIT ?',
      '%' + term + '%', n)
    : S.q.all('SELECT * FROM profiles ORDER BY created_at DESC LIMIT ?', n);
  return rows.map((u) => {
    const agg = S.q.get('SELECT COUNT(*) AS preds, SUM(hit = 1) AS hits FROM match_votes WHERE user_id = ?', u.user_id) || {};
    const codes = S.q.get('SELECT COUNT(*) AS total, SUM(status = \'open\') AS open FROM code_claims WHERE user_id = ?', u.user_id) || {};
    return {
      user_id: u.user_id, username: u.username, email: u.email, joined_at: u.created_at,
      banned: !!u.banned, predictions: Number(agg.preds || 0), hits: Number(agg.hits || 0),
      codes: Number(codes.total || 0), open_codes: Number(codes.open || 0)
    };
  });
};

RPC.admin_ban_user = (a) => {
  need(a.p_key);
  const uid = String(a.p_user_id || '');
  const banned = a.p_banned === false ? 0 : 1;
  S.q.run('UPDATE profiles SET banned = ? WHERE user_id = ?', banned, uid);
  S.audit('user.ban', { user_id: uid, banned, reason: a.p_reason || null });
  return { user_id: uid, banned: !!banned };
};

/* ---------------- site config ---------------- */
RPC.admin_get_config = (a) => { need(a.p_key); return configRow(); };

RPC.admin_save_config = (a) => {
  need(a.p_key);
  const cur = configRow();
  const data = Object.assign({}, cur.data, a.p_data && typeof a.p_data === 'object' ? a.p_data : {});
  if (data.pollSec != null) data.pollSec = Math.min(Math.max(Number(data.pollSec) || 5, 5), 60);
  const version = cur.version + 1;
  S.q.run('UPDATE site_config SET data = ?, version = ?, updated_at = ? WHERE id = 1',
    JSON.stringify(data), version, S.nowISO());
  S.audit('config.save', { version, pollSec: data.pollSec, theme: data.theme, leagues: data.leagues });
  return { version, data };
};


/* Advertising changes merge into the latest site document, preserving other settings. */
RPC.admin_save_ads = (a) => {
  need(a.p_key);
  const raw = a.p_ads;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('bad_ads');
  const webURL = (value, optional, allowAssetPath) => {
    const str = String(value || '').trim();
    if (!str && optional) return '';
    if (str.length > 2048) fail('bad_ad_url');
    if (allowAssetPath && /^\/?assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(str) && !str.split('/').some(part => part === '.' || part === '..')) return str.replace(/^\//,'');
    let parsed; try { parsed = new URL(str); } catch (e) { fail('bad_ad_url'); }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) fail('bad_ad_url');
    return parsed.href;
  };
  const ads = {};
  for (const id of ['fc', 'nba', 'ncaaf', 'nfl']) {
    const item = raw[id];
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail('bad_ads');
    const title = String(item.title || '').trim();
    if (!title || title.length > 100) fail('bad_ad_title');
    if (String(item.kicker || '').length > 80 || String(item.buttonText || '').length > 40) fail('bad_ad_copy');
    ads[id] = { showTextPC: item.showTextPC === true, showTextMobile: item.showTextMobile !== false, kicker: item.kicker == null ? 'MMOEXP · GAME STORE' : String(item.kicker).trim(), buttonText: item.buttonText == null ? 'SHOP NOW' : String(item.buttonText).trim(), enabled: item.enabled !== false, deleted: item.deleted === true, title,
      imageUrl: webURL(item.imageUrl, true, true),
      mobileImageUrl: webURL(item.mobileImageUrl, true, true), href: webURL(item.href, false) };
  }
  const cur = configRow();
  const data = Object.assign({}, cur.data, { ads });
  const version = cur.version + 1;
  S.q.run('UPDATE site_config SET data = ?, version = ?, updated_at = ? WHERE id = 1',
    JSON.stringify(data), version, S.nowISO());
  S.audit('ads.save', { version, count: Object.keys(ads).length });
  return { version, data };
};

RPC.admin_upload_ad = (a) => {
  need(a.p_key);
  const mime = String(a.p_mime || '').toLowerCase();
  const formats = {
    'image/png': { ext: '.png', magic: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
    'image/jpeg': { ext: '.jpg', magic: (b) => b.length > 3 && b[0] === 255 && b[1] === 216 && b[2] === 255 },
    'image/gif': { ext: '.gif', magic: (b) => b.length > 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('ascii')) },
    'image/webp': { ext: '.webp', magic: (b) => b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' }
  };
  const format = formats[mime];
  const encoded = String(a.p_data || '');
  if (!format || !encoded || encoded.length > 7 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) fail('bad_ad_image');
  const data = Buffer.from(encoded, 'base64');
  if (!data.length || data.length > 5 * 1024 * 1024 || !format.magic(data)) fail('bad_ad_image');
  const dir = path.resolve(process.env.P2_UPLOAD_DIR||path.join(path.dirname(S.DB_FILE),'uploads'));
  fs.mkdirSync(dir, { recursive: true });
  const filename = 'ad-' + Date.now().toString(36) + '-' + crypto.randomBytes(6).toString('hex') + format.ext;
  fs.writeFileSync(path.join(dir, filename), data, { flag: 'wx' });
  const url = 'assets/uploads/' + filename;
  S.audit('ads.image_upload', { url, bytes: data.length, mime });
  return { url, bytes: data.length };
};

/* ---------------- discount codes ---------------- */
RPC.admin_get_code_rules = (a) => { need(a.p_key); return rulesRow(); };

RPC.admin_save_code_rules = (a) => {
  need(a.p_key);
  const cur = rulesRow();
  const pct = Math.min(Math.max(Number(a.p_default_pct) || cur.default_pct, 1), 100);
  const soccer = String(a.p_template_soccer || cur.template_soccer).slice(0, 80);
  const hoops = String(a.p_template_hoops || cur.template_hoops).slice(0, 80);
  const days = Math.min(Math.max(Number(a.p_expires_days) || cur.expires_days, 1), 3650);
  S.q.run('UPDATE code_rules SET default_pct = ?, template_soccer = ?, template_hoops = ?, ' +
    'expires_days = ?, send_email = ?, updated_at = ? WHERE id = 1',
    pct, soccer, hoops, days, 0, S.nowISO());
  S.audit('code.rules', { pct, soccer, hoops, days, send_email: false });
  return rulesRow();
};

RPC.admin_list_discount_codes = (a) => {
  need(a.p_key);
  const n = Math.min(Math.max(Number(a.p_limit) || 500, 1), 2000);
  const st = String(a.p_status || '');
  const rows = st
    ? S.q.all('SELECT * FROM discount_codes WHERE status = ? ORDER BY created_at DESC LIMIT ?', st, n)
    : S.q.all('SELECT * FROM discount_codes ORDER BY created_at DESC LIMIT ?', n);
  return rows.map(decorateCode);
};

/* build the code this fixture should carry, from the saved template */
function codeFor(matchId, opts) {
  const o = opts || {};
  const rules = rulesRow();
  const vote = S.q.get('SELECT MIN(league) AS league, MIN(kickoff) AS kickoff, ' +
    'MIN(home_name) AS hn, MIN(away_name) AS an FROM match_votes WHERE match_id = ?', matchId) || {};
  const res = S.q.get('SELECT outcome, home_score, away_score FROM match_results WHERE match_id = ?', matchId) || {};
  const hn = o.home || vote.hn || '';
  const an = o.away || vote.an || '';
  const hs = o.hs != null ? o.hs : (res.home_score != null ? res.home_score : null);
  const as = o.as != null ? o.as : (res.away_score != null ? res.away_score : null);
  const league = o.league || vote.league || '';
  const kick = o.kickoff || vote.kickoff || null;
  const outcome = res.outcome || (hs != null && as != null ? (hs > as ? 'h' : hs < as ? 'a' : 'd') : '');
  const win = outcome === 'a' ? (an || 'Away') : outcome === 'd' ? (hn || 'Draw') : (hn || 'Home');
  const tpl = String(o.template || '').trim() || (isHoops(league) ? rules.template_hoops : rules.template_soccer);
  const created = tplCode(tpl, { kickoff: kick, home: hn, away: an, win, league, hs, as });
  return { hn, an, hs, as, league, kickoff: kick, winner: win, created, template: tpl,
    label: hn && an ? hn + ' vs ' + an : (hn || an || ''), pct: rules.default_pct,
    expires_days: rules.expires_days, send_email: rules.send_email };
}

/* put a code row in place; used by settle_issue / issue_code_for_match */
function storeCode(matchId, wanted, ctx) {
  const taken = codeSet();
  let code = wanted;
  if (code) {
    if (!CODE_RE.test(code)) fail(code.length < 3 ? 'code_too_short' : code.length > 40 ? 'code_too_long' : 'code_bad_chars');
    if (taken.has(code.toUpperCase())) fail('code_taken');
  } else {
    code = mint(String(ctx.template || '').trim() || (isHoops(ctx.league) ? rulesRow().template_hoops : rulesRow().template_soccer),
      { kickoff: ctx.kickoff, home: ctx.hn, away: ctx.an, win: ctx.winner, league: ctx.league, hs: ctx.hs, as: ctx.as }, taken);
  }
  const expires = ctx.expires_at || new Date(Date.now() + ctx.expires_days * 864e5).toISOString();
  S.q.run('INSERT INTO discount_codes (code, match_id, pct, status, auto_code, expires_at, created_at, ' +
    'match_label, league, home_name, away_name, kickoff) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    code, matchId, ctx.pct, 'open', wanted ? 0 : 1, expires, S.nowISO(),
    ctx.label, ctx.league, ctx.hn, ctx.an, ctx.kickoff);
  return code;
}

RPC.admin_issue_code_for_match = (a) => {
  need(a.p_key);
  const mid = String(a.p_match_id || '');
  const existing = S.q.get('SELECT * FROM discount_codes WHERE match_id = ?', mid);
  if (existing) return decorateCode(existing);

  const ctx = codeFor(mid, {
    home: a.p_home_name || null, away: a.p_away_name || null,
    hs: a.p_home_score == null ? null : Number(a.p_home_score),
    as: a.p_away_score == null ? null : Number(a.p_away_score),
    kickoff: a.p_kickoff || null, league: a.p_league || null
  });
  if (!ctx.hn && !ctx.an) fail('no_fixture_data');
  ctx.pct = a.p_pct == null ? ctx.pct : Math.min(Math.max(Number(a.p_pct), 1), 100);
  ctx.expires_at = a.p_expires_at || null;

  return S.tx(() => {
    const code = storeCode(mid, a.p_code ? String(a.p_code).trim() : '', ctx);
    const newClaims = claimsFromWinners(mid, code);
    S.audit('code_issue_match', { match_id: mid, code, pct: ctx.pct, manual: !!a.p_code, new_claims: newClaims });
    const row = decorateCode(S.q.get('SELECT * FROM discount_codes WHERE code = ?', code));
    return Object.assign({ match_id: mid, new_claims: newClaims }, row);
  });
};

RPC.admin_settle_issue = (a) => {
  need(a.p_key);
  const mid = String(a.p_match_id || '');
  const hs = Number(a.p_home), as = Number(a.p_away);
  if (!isFinite(hs) || !isFinite(as) || hs < 0 || as < 0) fail('bad_score');

  return S.tx(() => {
    /* settle first so hit flags exist, then attach the single code */
    let settled = null;
    if (S.q.get('SELECT 1 AS x FROM match_votes WHERE match_id = ? LIMIT 1', mid)) {
      settled = RPC.admin_settle_match({ p_key: a.p_key, p_match_id: mid, p_home: hs, p_away: as });
    }
    const ctx = codeFor(mid, {
      home: a.p_home_name || null, away: a.p_away_name || null, hs, as,
      kickoff: a.p_kickoff || null, league: a.p_league || null
    });
    ctx.pct = a.p_pct == null ? ctx.pct : Math.min(Math.max(Number(a.p_pct), 1), 100);

    const existing = S.q.get('SELECT * FROM discount_codes WHERE match_id = ?', mid);
    let code, reused = false, renamed = false, newClaims = 0;

    if (existing) {
      reused = true;
      code = existing.code;
      /* a template code written before the score existed carries no score:
         rewrite it now that the final result is known. A hand-typed code is
         never touched — the operator chose those characters. */
      if (existing.auto_code) {
        const want = tplCode(String(ctx.template || '').trim() ||
          (isHoops(ctx.league) ? rulesRow().template_hoops : rulesRow().template_soccer),
          { kickoff: ctx.kickoff, home: ctx.hn, away: ctx.an, win: ctx.winner, league: ctx.league, hs, as });
        if (want && want !== existing.code) {
          const taken = codeSet(); taken.delete(existing.code.toUpperCase());
          const next = mint(String(ctx.template || '').trim() ||
            (isHoops(ctx.league) ? rulesRow().template_hoops : rulesRow().template_soccer),
            { kickoff: ctx.kickoff, home: ctx.hn, away: ctx.an, win: ctx.winner, league: ctx.league, hs, as }, taken);
          S.q.run('UPDATE code_claims SET code = ? WHERE code = ?', next, existing.code);
          S.q.run('UPDATE discount_codes SET code = ?, pct = ? WHERE code = ?', next, ctx.pct, existing.code);
          code = next; renamed = true;
        } else if (a.p_pct != null) {
          S.q.run('UPDATE discount_codes SET pct = ? WHERE code = ?', ctx.pct, code);
        }
      } else if (a.p_pct != null) {
        S.q.run('UPDATE discount_codes SET pct = ? WHERE code = ?', ctx.pct, code);
      }
      newClaims = claimsFromWinners(mid, code);
    } else {
      code = storeCode(mid, a.p_code ? String(a.p_code).trim() : '', ctx);
      newClaims = claimsFromWinners(mid, code);
    }

    S.audit('settle_issue', { match_id: mid, code, pct: ctx.pct, score: hs + '-' + as,
      reused, renamed, new_claims: newClaims });
    const row = decorateCode(S.q.get('SELECT * FROM discount_codes WHERE code = ?', code));
    return Object.assign({ match_id: mid, reused, renamed, new_claims: newClaims,
      outcome: settled ? settled.outcome : null, winners: settled ? settled.winners : 0 }, row);
  });
};

RPC.admin_update_discount_code = (a) => {
  need(a.p_key);
  const cur = S.q.get('SELECT * FROM discount_codes WHERE code = ?', String(a.p_code || ''));
  if (!cur) fail('no_such_code');
  const next = String(a.p_new_code || '').trim();
  const pct = a.p_pct == null || a.p_pct === '' ? Number(cur.pct) : Math.min(Math.max(Number(a.p_pct), 1), 100);
  const exp = a.p_expires_at === undefined ? cur.expires_at : (a.p_expires_at || null);

  return S.tx(() => {
    let code = cur.code;
    if (next && next !== cur.code) {
      if (!CODE_RE.test(next)) fail(next.length < 3 ? 'code_too_short' : next.length > 40 ? 'code_too_long' : 'code_bad_chars');
      if (S.q.get('SELECT 1 AS x FROM discount_codes WHERE UPPER(code) = ?', next.toUpperCase())) fail('code_taken');
      /* claims first: they carry the code as their key */
      S.q.run('UPDATE code_claims SET code = ? WHERE code = ?', next, cur.code);
      S.q.run('UPDATE discount_codes SET code = ?, pct = ?, expires_at = ?, auto_code = 0 WHERE code = ?',
        next, pct, exp, cur.code);
      code = next;
    } else {
      S.q.run('UPDATE discount_codes SET pct = ?, expires_at = ? WHERE code = ?', pct, exp, cur.code);
    }
    S.audit('code_edit', { code, from: cur.code, pct, expires_at: exp });
    return decorateCode(S.q.get('SELECT * FROM discount_codes WHERE code = ?', code));
  });
};

RPC.admin_regenerate_code = (a) => {
  need(a.p_key);
  const cur = S.q.get('SELECT * FROM discount_codes WHERE code = ?', String(a.p_code || ''));
  if (!cur) fail('no_such_code');
  const ctx = codeFor(cur.match_id, {
    template: a.p_template || null,
    home: a.p_home_name || cur.home_name || null,
    away: a.p_away_name || cur.away_name || null,
    hs: a.p_home_score == null ? null : Number(a.p_home_score),
    as: a.p_away_score == null ? null : Number(a.p_away_score),
    kickoff: a.p_kickoff || cur.kickoff || null,
    league: a.p_league || cur.league || null
  });
  return S.tx(() => {
    const taken = codeSet(); taken.delete(cur.code.toUpperCase());
    const next = mint(String(a.p_template || '').trim() ||
      (isHoops(ctx.league) ? rulesRow().template_hoops : rulesRow().template_soccer),
      { kickoff: ctx.kickoff, home: ctx.hn, away: ctx.an, win: ctx.winner, league: ctx.league, hs: ctx.hs, as: ctx.as },
      taken);
    S.q.run('UPDATE code_claims SET code = ? WHERE code = ?', next, cur.code);
    S.q.run('UPDATE discount_codes SET code = ?, auto_code = 1 WHERE code = ?', next, cur.code);
    S.audit('code_edit', { code: next, from: cur.code, template: a.p_template || null });
    return decorateCode(S.q.get('SELECT * FROM discount_codes WHERE code = ?', next));
  });
};

RPC.admin_delete_discount_code = (a) => {
  need(a.p_key);
  const code = String(a.p_code || '');
  return S.tx(() => {
    const claims = Number(S.q.run('DELETE FROM code_claims WHERE code = ?', code).changes);
    const n = Number(S.q.run('DELETE FROM discount_codes WHERE code = ?', code).changes);
    S.audit('code.delete', { code, claims_removed: claims });
    return { code, deleted: n, claims_removed: claims };
  });
};

/* wipe every discount code and every claim in one go. Deliberately separate
   from clear-all-votes: a code already emailed to a buyer is money, so this
   gets its own confirmation on the console and its own audit entry. */
RPC.admin_clear_all_codes = (a) => {
  need(a.p_key);
  return S.tx(() => {
    const claims = Number(S.q.run('DELETE FROM code_claims').changes);
    const codes = Number(S.q.run('DELETE FROM discount_codes').changes);
    S.audit('codes.clear_all', { codes, claims_removed: claims });
    return { codes, claims_removed: claims };
  });
};

RPC.admin_set_code_status = (a) => {
  need(a.p_key);
  const code = String(a.p_code || '');
  const st = String(a.p_status || '');
  if (!['open', 'used', 'void'].includes(st)) fail('bad_status');
  const cur = S.q.get('SELECT status FROM discount_codes WHERE code = ?', code);
  if (!cur) fail('code_not_found');
  if (cur.status === st) return { code, status: st, changed: false };
  S.q.run('UPDATE discount_codes SET status = ? WHERE code = ?', st, code);
  S.audit('code_status', { code, from: cur.status, to: st });
  return { code, status: st, changed: true };
};

RPC.admin_set_claim_status = (a) => {
  need(a.p_key);
  const code = String(a.p_code || ''), email = String(a.p_email || '');
  const st = a.p_status === 'used' ? 'used' : 'open';
  const n = Number(S.q.run('UPDATE code_claims SET status = ? WHERE code = ? AND COALESCE(email,\'\') = ?',
    st, code, email).changes);
  S.audit('claim_status', { code, email, status: st });
  return { code, email, status: st, changed: n };
};

RPC.admin_pending_emails = (a) => {
  need(a.p_key);
  return []; // Result and match reminders are disabled by the transactional mail policy.
};

RPC.admin_mark_code_emailed = (a) => {
  need(a.p_key);
  const ok = !!a.p_ok;
  const n = Number(S.q.run('UPDATE code_claims SET email_status = ?, emailed_at = ? WHERE code = ? AND COALESCE(email,\'\') = ?',
    ok ? 'sent' : 'failed', S.nowISO(), String(a.p_code || ''), String(a.p_email || '')).changes);
  if (!ok && a.p_error) S.audit('mail.fail', { code: a.p_code, email: a.p_email, error: String(a.p_error).slice(0, 200) });
  return { changed: n, ok };
};



/* =========================================================
 *  dispatch
 * ========================================================= */
function has(fn) { return Object.prototype.hasOwnProperty.call(RPC, fn); }

async function call(fn, args) {
  const impl = RPC[fn];
  if (!impl) fail('unknown_rpc:' + fn);
  const a=args||{};
  return impl(a);
}

module.exports = { has, call, names: Object.keys(RPC), tplCode, foldName, teamCode, teamSlug, isHoops };
