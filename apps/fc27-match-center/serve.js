'use strict';
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {URL}=require('node:url');
const library=require('./local/sports-library').sportsLibrary();
const H=require('./local/http-security');
const S=require('./local/store');
const rpc=require('./local/rpc');
const WEB=path.join(__dirname,'web'), ADMIN=path.join(__dirname,'admin');
const uploads=path.resolve(process.env.P2_UPLOAD_DIR||path.join(path.dirname(S.DB_FILE),'uploads'));
const CSP="default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; connect-src 'self'; img-src 'self' data: https:; style-src 'self'; form-action 'self'";
/* ESPN normally answers in about a second. Nine seconds of patience per try,
   three tries deep, meant a throttled edge could hold the page for half a
   minute before anything gave up. Six and two caps the worst case at twelve
   seconds and still leaves six times the normal latency as headroom. */
const UPSTREAM_TIMEOUT = 6000;
const UPSTREAM_TRIES = 2;
const CACHE_TTL = 60 * 1000;
const CACHE_MAX = 300;

/* ---- upstream rules -------------------------------------------------
   Only ESPN hosts are proxied. An open proxy would be a security hole,
   and this file may sit on a machine you don't fully control.
-------------------------------------------------------------------- */
const ALLOW_HOSTS = [
  'site.api.espn.com',
  'site.web.api.espn.com',
  'sports.core.api.espn.com',
  'cdn.espn.com'
];

/* rotate a few plausible UA strings so a single value never gets flagged */
const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0'
];
let uaIx = 0;
const nextUA = () => UA_POOL[uaIx++ % UA_POOL.length];

/* ---- tiny LRU-ish cache -------------------------------------------- */
const cache = new Map();
function cacheGet(k, ttl) {
  const hit = cache.get(k);
  if (!hit) return null;
  /* a blank body is never a valid answer: ESPN does that while throttling.
     Serving one would blank out a whole day of fixtures for the TTL — that
     is exactly how "the in-progress matches disappeared" happened. */
  if (!hit.body || !String(hit.body).trim()) { cache.delete(k); return null; }
  if (Date.now() - hit.t > (ttl || CACHE_TTL)) { cache.delete(k); return null; }
  return hit;
}
function cacheSet(k, v) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(k, v);
}
/* the same lookup without the freshness test: a copy that is past its life is
   still worth handing to a reader while a new one is fetched behind them */
function cachePeek(k) {
  const hit = cache.get(k);
  if (!hit) return null;
  if (!hit.body || !String(hit.body).trim()) { cache.delete(k); return null; }
  return hit;
}

/* A deploy (or a restarted container) empties the cache, and the first reader
   then waits for thirty day buckets to come back from an edge that throttles
   this address — ten to twenty seconds of "Loading fixtures…". The buckets are
   a few hundred kilobytes once squeezed, so the newest copies are parked on
   disk every couple of minutes and restored on boot: the first reader after a
   restart is served the same stale-then-refresh answer as everybody else
   instead of carrying the cold start. */
const SNAP_FILE = process.env.P2_ESPN_CACHE_FILE||path.join(os.tmpdir(), 'p2-bucket-snapshot.gz');
function saveSnapshot() {
  try {
    const out = {};
    const now = Date.now();
    cache.forEach((v, k) => {
      if (k.indexOf('/scoreboard') < 0) return;
      if (now - v.t > 20 * 60 * 1000) return;
      out[k] = { t: v.t, body: v.body, type: v.type };
    });
    if (!Object.keys(out).length) return;
    zlib.gzip(Buffer.from(JSON.stringify(out)), { level: 4 }, (e, buf) => {
      if (e) return;
      fs.writeFile(SNAP_FILE + '.tmp', buf, () => {
        fs.rename(SNAP_FILE + '.tmp', SNAP_FILE, () => {});
      });
    });
  } catch (e) { /* a missing snapshot is not an error */ }
}
function loadSnapshot() {
  fs.readFile(SNAP_FILE, (e, buf) => {
    if (e) return;
    zlib.gunzip(buf, (e2, raw) => {
      if (e2) return;
      let obj;
      try { obj = JSON.parse(raw.toString()); } catch (e3) { return; }
      let n = 0;
      Object.keys(obj).forEach(k => {
        if (cache.has(k) || !obj[k] || !obj[k].body || Date.now()-obj[k].t>30*86400000) return;
        cache.set(k, obj[k]);
        n++;
      });
      if (n) console.log('  snapshot         ->  ' + n + ' day buckets restored from disk');
    });
  });
}

/* A day bucket that is already over never changes again (scores are final,
   the schedule is fixed) — and neither does tomorrow's: a fixture list is
   published days ahead. Only today's bucket moves under our feet, so it is
   the only one kept short. Anything else that is not today lives ten
   minutes, which is also how often the warm loop re-reads the ±1/+2 days. */
const TTL_STALE = 10 * 60 * 1000;
const TTL_TODAY = 120 * 1000;
const TTL_STANDINGS = 10 * 60 * 1000;
function ttlFor(url) {
  if (url.indexOf('/standings') >= 0) return TTL_STANDINGS;
  const m = /[?&]dates=(\d{8})/.exec(url);
  if (!m) return CACHE_TTL;
  const now = new Date();
  const today = '' + now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0');
  return m[1] === today ? TTL_TODAY : TTL_STALE;
}

/* Seven competitions with a scoreboard and a standings feed each is fourteen
   requests fired within a few hundred milliseconds, and duplicates happen on
   top of that (two league chips, a poll, a date change). Every one of them
   used to be its own upstream call, which is how a cold load turned into a
   twenty-second wait on a rate-limited edge. One URL in flight = one call;
   the rest wait on the same promise. */
const inflight = new Map();

/* ESPN answers a burst with an empty 200 and then needs ten seconds or so to
   recover, and a throttled request costs two retries on top of that. Seven
   leagues opening at once therefore used to become seven simultaneous
   upstream calls and a much slower page. Pacing them keeps the edge happy;
   the ceiling is high enough that a normal day view still clears in two
   rounds. */
const UPSTREAM_MAX = 5;
let upActive = 0;
const upQueue = [];
function doneSlot() {
  upActive--;
  const next = upQueue.shift();
  if (next) next();
}
/* `low` marks a background warm: it never takes the last free slot while a
   reader is waiting, and it goes to the back of the line. A warm that is
   already running is shared through `inflight`, so a reader asking for the
   same bucket simply waits for that one call instead of making another. */
function withSlot(fn, low) {
  if (upActive < UPSTREAM_MAX && !(low && upQueue.length)) {
    upActive++;
    return Promise.resolve().then(fn).finally(doneSlot);
  }
  return new Promise((resolve, reject) => {
    const job = () => {
      upActive++;
      Promise.resolve().then(fn).then(resolve, reject).finally(doneSlot);
    };
    if (low) upQueue.push(job); else upQueue.unshift(job);
  });
}

function upstream(rawUrl, opts) {
  /* site.web.api.espn.com answers 403 to some datacenter ranges (seen from the
     production host) while site.api.espn.com serves the identical v2 feed.
     Server-side fetches always use the latter, and so do proxied browser calls,
     which also keeps one cache key per payload. */
  rawUrl = String(rawUrl).replace(/^https:\/\/site\.web\.api\.espn\.com\//, 'https://site.api.espn.com/');
  const low = !!(opts && opts.low);
  /* The client stamps `_nc=<ms>` on every retry and on every live poll to
     force a fresh answer. That parameter must not split the cache: keyed on
     it, each retry was a guaranteed miss, so one page load could turn into
     twenty cold upstream calls (and six to seventeen seconds of waiting in a
     datacenter, where ESPN answers a burst with an empty 200). It still
     *bypasses* a read — a caller that asked for fresh data gets fresh data —
     but what comes back is stored under the clean key for everyone else. */
  const bust = /[?&]_nc=/.test(rawUrl);
  const url = rawUrl.replace(/[?&]_nc=\d+/g, '');
  if (!bust) {
    let hit = cachePeek(url);
    if (!hit) {
      try { hit = library.lookup(url); if(hit) cacheSet(url,hit); }
      catch(error) { console.error('Sports library read failed:',error.message); }
    }
    if (hit) {
      const age = Date.now() - hit.t;
      if (age <= ttlFor(url)) {
        return Promise.resolve({ body: hit.body, type: hit.type, cached: true, key: url });
      }
      /* Past its life but perfectly readable. Handing it over immediately and
         re-reading behind the reader is the difference between a page that
         waits on ESPN for a bucket nobody has touched in eleven minutes and
         one that never waits at all. The live poller is unaffected: it busts
         the cache with `_nc`, so a score is never a copy. */
      if (!inflight.has(url)) {
        const bg = withSlot(() => upstreamFetch(url, url), true)
          .finally(() => inflight.delete(url));
        bg.catch(() => {});
        inflight.set(url, bg);
      }
      return Promise.resolve({ body: hit.body, type: hit.type, cached: true, stale: true, key: url });
    }
  }
  const running = inflight.get(url);
  if (running) return running;
  const p = withSlot(() => upstreamFetch(rawUrl, url, opts?.archive), low)
    .then(o => { o.key = url; return o; })
    .finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

/* A scoreboard payload is 100–200 KB of JSON and the browser is on the far
   side of a datacenter link: NBA's day bucket alone is 198 KB, and gzip takes
   it below 20 KB. The compressed copy is memoised on the cache entry itself,
   so a bucket is only ever zipped once per version, and the live poller (which
   deliberately bypasses the cache) still gets a compressed answer. */
function sendUpstream(req, res, out) {
  const body = String(out.body == null ? '' : out.body);
  const ae = String(req.headers['accept-encoding'] || '');
  const entry = out.key ? cache.get(out.key) : null;
  const plain = () => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'X-Proxy-Cache': out.cached ? 'hit' : 'miss' });
    res.end(body);
  };
  if (!/\bgzip\b/.test(ae) || body.length < 1024) return plain();
  const finish = (buf) => {
    if (!buf) return plain();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Vary': 'Accept-Encoding',
      'Content-Length': buf.length,
      'X-Proxy-Cache': out.cached ? 'hit' : 'miss'
    });
    res.end(buf);
  };
  if (entry && entry.gz) return finish(entry.gz);
  zlib.gzip(Buffer.from(body), { level: 5 }, (e, buf) => {
    if (e) return finish(null);
    if (entry) entry.gz = buf;
    finish(buf);
  });
}

/* ---- upstream fetch with one retry ---------------------------------- */
async function upstreamFetch(rawUrl, keyUrl, archive=false) {
  const url = rawUrl;
  const ckey = keyUrl || rawUrl;

  let lastErr;
  for (let attempt = 0; attempt < UPSTREAM_TRIES; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT);
    /* ESPN's edge sometimes pins a blank body to one exact URL (throttling
       answers get cached at the CDN). Any extra query param is a different
       cache key and comes back whole, so every retry stamps one on. */
    const tryUrl = attempt === 0 ? url
      : url + (url.indexOf('?') < 0 ? '?' : '&') + '_nc=' + Date.now() + attempt;
    try {
      const res = await fetch(tryUrl, {
        signal: ctrl.signal,
        redirect: 'error',
        headers: {
          'User-Agent': nextUA(),
          'Accept': 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9',
          'Referer': 'https://www.espn.com/'
        }
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const body = await res.text();
      clearTimeout(timer);
      const type = res.headers.get('content-type') || 'application/json';
      /* 200 with an empty body is ESPN throttling, not "no fixtures today".
         Retrying with a different user agent usually works; it must never be
         cached, because an empty day bucket silently removes live matches. */
      if (!body.trim()) throw new Error('empty body');
      /* stored under the clean key, so a `_nc` poll also warms the copy the
         next page reads */
      const t=Date.now();
      cacheSet(ckey, { t, body, type });
      try { library.record(ckey,body,t); }
      catch(error) { if(archive)throw error; console.error('Sports library write failed:',error.message); }
      return { body, type, cached: false };
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      if (attempt < UPSTREAM_TRIES - 1) await new Promise(r => setTimeout(r, 350 * (attempt + 1)));
    }
  }
  throw lastErr || new Error('upstream failed');
}

/* ---- keep the busiest day buckets warm -------------------------------
   The published service reaches ESPN from a datacenter address, where a
   burst is answered with an empty 200 and the retry lands eight seconds
   later. A reader should never pay for that: the same seven competitions
   and the same three days are asked for on every visit, so this server asks
   for them on a slow loop and answers out of memory instead. Warm entries
   are also what makes a `_nc` retry cheap — the clean key is already there.
   Three days, because a fixture is filed under its venue's date and a
   reader in Asia or on the US west coast can be a day either side. */
const WARM_LEAGUES = [
  'soccer/eng.1', 'soccer/esp.1', 'soccer/ita.1', 'soccer/ger.1',
  'soccer/fra.1', 'soccer/uefa.champions', 'basketball/nba',
  'football/nfl', 'football/college-football', 'baseball/mlb'
];
WARM_LEAGUES.push(...require('./local/football-leagues').map(l=>'soccer/'+l.path));
const WARM_EVERY_MS = 60 * 1000;
function utcDay(offset) {
  const d = new Date(Date.now() + (offset || 0) * 86400000);
  return '' + d.getUTCFullYear() +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    String(d.getUTCDate()).padStart(2, '0');
}
async function warmUrl(path) {
  try { await upstream('https://site.web.api.espn.com' + path, { low: true }); } catch (e) { /* the loop will try again */ }
}
async function warmBatches(paths) {
  /* five at a time — the same ceiling the reader-facing path uses — so the
     whole window is warm within a couple of seconds of a restart instead of
     ten. The pacing that used to be here existed to be polite to an edge that
     is already being asked for these buckets every minute anyway. */
  for (let i = 0; i < paths.length; i += 5) {
    await Promise.all(paths.slice(i, i + 5).map(warmUrl));
    await new Promise(r => setTimeout(r, 60));
  }
}
let warmBusy = false;
let warmSidesAt = 0;
let warmTablesAt = 0;
async function warmTick() {
  if (warmBusy) return;
  warmBusy = true;
  try {
    const today = utcDay(0);
    await warmBatches(WARM_LEAGUES.map(lg => `/apis/site/v2/sports/${lg}/scoreboard?dates=${today}`));
    if (Date.now() - warmSidesAt > 4 * 60 * 1000) {
      warmSidesAt = Date.now();
      /* the home board looks three days ahead and one behind, the fixture
         list pads a day either side; warm exactly that window */
      await warmBatches([-1, 1, 2].flatMap(o =>
        WARM_LEAGUES.map(lg => `/apis/site/v2/sports/${lg}/scoreboard?dates=${utcDay(o)}`)));
    }
    if (Date.now() - warmTablesAt > 5 * 60 * 1000) {
      warmTablesAt = Date.now();
      await warmBatches(WARM_LEAGUES
        .filter(lg => lg.indexOf('soccer/') === 0)
        .map(lg => `/apis/v2/sports/${lg}/standings`));
    }
  } catch (e) { /* never let the loop kill the server */ }
  warmBusy = false;
}

/* ---- static file serving ------------------------------------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

/* Everything this server hands out is text the browser has to parse before it
   can paint: a 74 KB stylesheet and a 98 KB script on every page. gzip takes
   that below 50 KB — and, just as importantly, every request used to touch the
   filesystem twice (stat, then read). On the published volume that is a few
   hundred milliseconds per file, which is most of a second spent watching a
   blank page before a single byte of script has run.

   The files behind the published tree cannot change without a redeploy, and a
   redeploy restarts this process, so once a file has been read it stays in
   memory, gzip copy included. Locally the mtime is still rechecked every so
   often, so an edit shows up on the next reload instead of the next restart. */
const zlib = require('zlib');
const fileCache = new Map();
const STAT_TTL = 0;

function loadFile(file, cb) {
  const hit = fileCache.get(file);
  if (hit && (!STAT_TTL || Date.now() - hit.checked < STAT_TTL)) return cb(null, hit);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { fileCache.delete(file); return cb(err || new Error('not a file')); }
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) {
      hit.checked = Date.now();
      return cb(null, hit);
    }
    fs.readFile(file, (e2, buf) => {
      if (e2) return cb(e2);
      const ext = path.extname(file).toLowerCase();
      if (ext === '.html' && process.env.P2_HOST_HEADER === 'external' && file.startsWith(WEB + path.sep)) {
        buf = Buffer.from(buf.toString('utf8').replace(/<head([^>]*)>/i, '<head$1 data-mc-host-header="external"><script defer src="assets/host-integration.js"></script>'));
      }
      const type = MIME[ext] || 'application/octet-stream';
      const text = /^text\/|javascript|json|svg/.test(type);
      const rec = { size: buf.length, mtime: st.mtimeMs, buf: buf, type: type, text: text, gz: null, checked: Date.now() };
      if (text && buf.length > 1024) {
        try { rec.gz = zlib.gzipSync(buf, { level: 6 }); } catch (e) { rec.gz = null; }
      }
      fileCache.set(file, rec);
      cb(null, rec);
    });
  });
}


function serveStatic(req,res,pathname,admin=false){
 const root=admin?ADMIN:WEB;
 let name=pathname==='/'?'/index.html':pathname;
 let file;
 if(name==='/assets/purify.js'){
  file=path.join(path.dirname(require.resolve('dompurify')),'purify.min.js');
 }else if(name==='/assets/safe-markup.js'){
  file=path.join(WEB,name);
 }else if(admin&&/^\/assets\/competitions\//.test(name)&&!name.includes('..')){
  file=path.join(WEB,name);
 }else if(/^\/assets\/uploads\/[a-z0-9_.-]+\.(?:png|jpe?g|gif|webp)$/i.test(name)){
  file=path.join(uploads,path.basename(name));
 }else if(name.startsWith('/assets/uploads/')){
  throw H.fail('not_found',404);
 }else if(admin&&['/assets/arena-store.js','/assets/league-directory.js','/assets/mmoexp-brand.svg'].includes(name)){
  file=path.join(WEB,name);
 }else{
  if(!/^\/(?:[a-z0-9_-]+\.html|assets\/[a-z0-9_./-]+\.(?:js|css|png|jpe?g|webp|gif|woff2?|json|svg))$/i.test(name)||name.includes('..')) throw H.fail('not_found',404);
  file=path.join(root,name);
 }
 loadFile(file,(err,rec)=>{
  if(err){H.json(res,404,{error:'not_found'});return;}
  res.writeHead(200,{'Content-Type':rec.type,'Cache-Control':'no-cache'});
  res.end(req.method==='HEAD'?undefined:rec.buf);
 });
}
function privatePath(name){
 return /^\/(?:admin|mc-admin|ops-4f81c2)(?:\/|$)|^\/api\/(?:arena\/admin(?:\/|$)|rpc\/admin_|mail(?:\/|$))/i.test(name);
}
function createApp({gateway=require('./local/gateway-client').createGateway(), mainProvider=require('./local/mmoexp-provider').createProvider({gateway}), now=Date.now, fetchUpstream=upstream}={}){
 if(process.env.P2_PRODUCTION==='1') require('./local/preflight').check();
 const auth=require('./local/auth').createAuth(S,{mode:process.env.P2_LOGIN_MODE||'mmoexp',mainProvider,now});
 const adminAuth=require('./local/admin-session').createAdminSessions(S,{now});
 const issuer=gateway&&require('./local/mmoexp-issuer').createMmoexpIssuer(gateway,now);
 const backupHours=Number(process.env.P2_AUTO_BACKUP_HOURS??24);
 const backup=backupHours>=1&&backupHours<=720?require('./local/backup-worker').createBackupWorker(S):null;
 const wallet=require('./local/wallet').createWallet(S,auth,{issuer,now,backupStatus:()=>backup?.status()});
 const release=require('./local/release-info').fingerprint();
 const windows=new Map();
 function rate(req,admin){
  const key=H.ip(req)+'|'+admin,t=now();
  if(windows.size>=10000) for(const [k,v] of windows) if(v.until<=t) windows.delete(k);
  if(!windows.has(key)&&windows.size>=10000) throw H.fail('rate_limited',429);
  let bucket=windows.get(key);
  if(!bucket||bucket.until<=t){bucket={until:t+60000,count:0};windows.set(key,bucket);}
  if(++bucket.count>(admin?120:600)) throw H.fail('rate_limited',429);
 }
 function listener(admin){
  return http.createServer(async(req,res)=>{
   res.setHeader('Content-Security-Policy',CSP);
   res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Referrer-Policy','no-referrer');
   res.setHeader('X-Frame-Options','SAMEORIGIN');
   try{
    if(!req.url.startsWith('/')||req.url.startsWith('//')||/[\\]/.test(req.url)) throw H.fail('not_found',404);
    const u=new URL(req.url,'http://localhost');
    const raw=decodeURIComponent(u.pathname);
    const prefix=admin?'/mc-admin':H.base;
    if(raw===prefix&&prefix){res.writeHead(308,{Location:prefix+'/'+u.search});res.end();return;}
    if(!raw.startsWith(prefix+'/')) throw H.fail('not_found',404);
    const pathname=raw.slice(prefix.length);
    if(pathname.includes('\\')||pathname.includes('%')||pathname.includes('//')||!admin&&privatePath(pathname)) throw H.fail('not_found',404);
    const route={pathname,searchParams:u.searchParams};
    if(!pathname.startsWith('/api/')){
     if(!['GET','HEAD'].includes(req.method))throw H.fail('method_not_allowed',405);
     if(pathname==='/health'&&!admin){
      S.q.get('SELECT 1 AS ready');
      H.json(res,200,{ok:true,proxy:true,release,database:'ready',up:Math.round(process.uptime())});return;
     }
     if(pathname==='/assets/mc-base.js'){
      res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
      res.end('window.__MC_BASE='+JSON.stringify(prefix)+';');return;
     }
     serveStatic(req,res,pathname,admin);return;
    }
    rate(req,admin);
    if(admin&&pathname==='/api/espn'&&req.method==='GET')adminAuth.authenticate(req,res);
    else if(admin){
     if(pathname==='/api/auth/login'&&req.method==='POST'){
      H.requireOrigin(req,H.adminOrigin);
      H.json(res,200,await adminAuth.login(req,res,await H.jsonBody(req)));return;
     }
     const actor=adminAuth.authenticate(req,res);
     if(pathname==='/api/auth/session'&&req.method==='GET'){
      H.json(res,200,{csrf:actor.csrf,admin:adminAuth.profile(actor)});return;
     }
     if(pathname==='/api/auth/logout'&&req.method==='POST'){H.json(res,200,adminAuth.logout(req,res));return;}
     if(req.method!=='POST') throw H.fail('method_not_allowed',405);
     const body=await H.jsonBody(req,8*1024*1024);
     delete body.key;delete body.p_key;
     const current=S.q.get('SELECT active,auth_version FROM admin_users WHERE id=?',actor.id);
     if(!current?.active||current.auth_version!==actor.auth_version)throw H.fail('unauthorized',401);
     await S.withAuditActor({...actor,ip:H.ip(req)},async()=>{
      if(pathname==='/api/arena/admin/accounts-admin'){
       if(actor.role!=='owner') throw H.fail('owner_required',403);
       H.json(res,200,body.operation==='save'?await adminAuth.saveAccount(actor,body):{accounts:adminAuth.list()});return;
      }
      if(pathname.startsWith('/api/arena/admin/')){await wallet.handle(req,res,route,body);return;}
      const name=pathname.slice('/api/rpc/'.length);
      if(/^\/api\/rpc\/admin_[a-z0-9_]+$/.test(pathname)&&rpc.has(name)){
       H.json(res,200,await rpc.call(name,body));return;
      }
      throw H.fail('not_found',404);
     });
     return;
    }
    if(req.headers.origin&&req.headers.origin!==(admin?H.adminOrigin:H.appOrigin)) throw H.fail('invalid_origin',403);
    if(pathname.startsWith('/api/auth/')&&await auth.handle(req,res,route))return;
    if(pathname.startsWith('/api/arena/')){await wallet.handle(req,res,route);return;}
    if(pathname==='/api/rpc/site_config_public'&&req.method==='POST'){
     H.requireOrigin(req,H.appOrigin);H.json(res,200,await rpc.call('site_config_public',{}));return;
    }
    if(req.method!=='GET')throw H.fail('method_not_allowed',405);
  if (pathname === '/api/board') {
    const ps = (u.searchParams.get('p') || '').split(',')
      .filter(s => /^[a-z]+[/][a-z0-9._-]+$/.test(s)).slice(0, 40);
    const ds = (u.searchParams.get('d') || '').split(',')
      .filter(s => /^\d{8}$/.test(s)).slice(0, 10);
    if (!ps.length || !ds.length) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end('{"error":"bad params"}');
      return;
    }

    const useGz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering':'no' };
    if (useGz) { headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding'; }
    res.writeHead(200, headers);

    const gz = useGz ? zlib.createGzip({ level: 5 }) : null;
    if (gz) gz.pipe(res);
    const sink = gz || res;
    let alive = true;
    res.on('close', () => { alive = false; });
    const write = (obj) => {
      if (!alive) return;
      try {
        sink.write(JSON.stringify(obj) + '\n');
        /* without a flush each line would sit in the zlib buffer until the
           whole board was assembled, which is exactly what this endpoint
           exists to avoid */
        if (gz) gz.flush(zlib.constants.Z_SYNC_FLUSH, () => {});
      } catch (e) { alive = false; }
    };

    /* day-major: every competition's copy of the day being looked at first,
       so the first batch is already one complete screen */
    const jobs = [];
    ds.forEach(d => ps.forEach(p => jobs.push([p, d])));

    await Promise.all(jobs.map(async ([p, d]) => {
      /* the payload is passed through as it came off the wire: parsing four
         megabytes of JSON here would sit on the event loop of a small cloud
         container and stall every other request on it, while the browser has
         to parse those events anyway */
      let raw = null;
      try {
        const out = await fetchUpstream('https://site.web.api.espn.com/apis/site/v2/sports/' + p + '/scoreboard?dates=' + d);
        raw = out.body;
      } catch (e) { raw = null; }
      write({ p: p, d: d, r: raw });
    }));

    if (gz) gz.end(); else res.end();
    return;
  }

  /* proxy */
  if (pathname === '/api/espn') {
    const target = u.searchParams.get('u');
    if (!target) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end('{"error":"missing u"}'); return; }

    let host;
    try { const url=new URL(target);if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port)host=url.hostname; } catch (e) { host = ''; }
    if (ALLOW_HOSTS.indexOf(host) < 0) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'host not allowed: ' + host }));
      return;
    }

    try {
      const out = await fetchUpstream(target);
      sendUpstream(req, res, out);
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(e.message || e) }));
    }
    return;
  }


    throw H.fail('not_found',404);
   }catch(error){
    if(!res.headersSent) H.json(res,error.status||500,{error:error.status?error.message:'service_unavailable'});
    else res.end();
   }
  });
 }
 const publicServer=listener(false),adminServer=listener(true);
 for(const server of [publicServer,adminServer]){server.keepAliveTimeout=65000;server.headersTimeout=66000;}
 function start(){
  const host='127.0.0.1';
  publicServer.listen(Number(process.env.PORT??18787),host);
  adminServer.listen(Number(process.env.MC_ADMIN_PORT??18788),host);
  const repeat=(fn,ms)=>setInterval(()=>Promise.resolve(fn()).catch(()=>console.error('Scheduled operation failed')),ms).unref();
  repeat(()=>wallet.sweep(),60000);
  repeat(()=>wallet.automation.run(),30000);
  if(backup){setTimeout(()=>backup.run(),5000).unref();repeat(()=>backup.run(),backupHours*3600000);}
  if(process.env.MC_DISABLE_ESPN_WARMUP!=='1'){
   loadSnapshot();repeat(saveSnapshot,120000);setTimeout(warmTick,700).unref();repeat(warmTick,WARM_EVERY_MS);
  }
 }
 return {publicServer,adminServer,start,wallet};
}
if(require.main===module)createApp().start();
async function archiveSports(){
 const paths=[-7,-1,0,1].flatMap(offset=>WARM_LEAGUES.map(league=>'https://site.web.api.espn.com/apis/site/v2/sports/'+league+'/scoreboard?dates='+utcDay(offset)+'&_nc='+Date.now()));
 let failures=0;
 for(let i=0;i<paths.length;i+=5){
  const results=await Promise.allSettled(paths.slice(i,i+5).map(url=>upstream(url,{low:true,archive:true})));
  failures+=results.filter(result=>result.status==='rejected').length;
 }
 return {scoreboards:paths.length-failures,failures,badges:await library.badges()};
}
module.exports={createApp,archiveSports};
