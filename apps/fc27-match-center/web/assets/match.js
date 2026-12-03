/* Match preview / analysis page */
(function () {
  const { $, esc, leagueById, leagueIcon, fetchScoreboard, fetchTeamStats, predict, VoteStore,
    votePct, voteError, fmtTime, fmtDate, tzLabel, toast, ymd, voteState, phaseLabel,
    tzFor, tzAbbr, fmtTimeIn, fmtDateIn, tzPrefLabel, tzSummary, isPaused } = P2;

  const qs = new URLSearchParams(location.search);
  /* the shipped single-file copy has no id in the URL, so it pre-sets a
     featured match to keep the page useful when opened directly */
  const id = qs.get('id') || window.__SHARE_DEFAULT_ID || null;
  const leagueId = leagueById(qs.get('league') || window.__SHARE_DEFAULT_LEAGUE || 'nba').id;
  const dParam = qs.get('d') || window.__SHARE_DEFAULT_DATE || '';
  const lg = leagueById(leagueId);

  /* ---------- back ----------
     The detail page is reached from a card, from the schedule, or from a
     shared link. Going back should return the reader to the list they left,
     filters and scroll intact, so history.back() wins when the previous entry
     is one of our own pages; a link opened in a fresh tab has no such history,
     and then the fallback is this competition's list for the same day. */
  function bindBack() {
    const b = $('#m-back');
    if (!b) return;
    b.onclick = () => {
      let fromUs = false;
      try {
        fromUs = !!document.referrer && new URL(document.referrer).origin === location.origin;
      } catch (e) {}
      if (fromUs && history.length > 1) { history.back(); return; }
      /* the published host gates every path behind ?sharecode=…, so the
         fallback has to carry it or the reader lands on a 403 */
      const sc = qs.get('sharecode');
      location.href = `sports.html?league=${encodeURIComponent(leagueId)}` +
        (dParam ? `&d=${encodeURIComponent(dParam)}` : '') +
        (sc ? `&sharecode=${encodeURIComponent(sc)}` : '');
    };
  }
  bindBack();

  let match = null, pred = null, stats = {};

  /* ---------- hero ---------- */
  function renderHero() {
    const m = match;
    const heroNode=document.getElementById('hero');
    if(heroNode){heroNode.dataset.matchState=m.state;heroNode.classList.toggle('is-live',m.state==='in'&&!P2.matchDisruption(m));}
    if(heroNode){heroNode.dataset.id=String(m.id);heroNode.dataset.kickoff=m.date;heroNode.dataset.league=lg.id;heroNode.dataset.finalResult=m.state==='post'&&!P2.matchDisruption(m)&&m.completed===true&&m.home.score!=null&&m.away.score!=null&&String(m.home.score).trim()!==''&&String(m.away.score).trim()!==''&&Number.isFinite(Number(m.home.score))&&Number.isFinite(Number(m.away.score))?(Number(m.home.score)>Number(m.away.score)?'Home win':Number(m.home.score)<Number(m.away.score)?'Away win':'Draw'):'';}
    /* the kick-off is printed in the match's own zone unless the reader
       picked another one from the dropdown */
    const zone = tzFor(lg.id);
    const tz = tzAbbr(m.date, zone);
    /* one badge for the whole live window — a timeout is not a different
       state for the reader, the phase line under the score already says
       Halftime / End of Q3 when the feed reports a break */
    const stCls = m.state === 'in' ? 'st-live' : m.state === 'post' ? 'st-post' : 'st-pre';
    const stTxt = P2.matchDisruption(m) ? esc(P2.stateText(m)) : m.state === 'in' ? `<span class="live-dot"></span>Live` :
      m.state === 'post' ? (P2.awaitingFinal(m) ? 'Confirming result' : 'Final') : 'Scheduled';
    const mid = m.state === 'pre'
      ? `<div class="mh-vs">VS</div>
         <div class="mh-time"><b data-layout="color-var-txt-font-size-14px">${fmtTimeIn(m.date, zone)}</b> kick-off<br>
         <span data-layout="font-size-10-5px-color-var-txt-3">${esc(tzSummary())} · ${esc(tz)}</span></div>`
      /* the three score parts are separate flex items with inline nowrap:
         even a stale stylesheet can no longer break "127 : 105" in two */
      : `<div class="mh-score" data-layout="display-flex-flex-wrap-nowrap-align-items-baseline-justify-20">
           <span>${esc(m.home.score ?? '-')}</span><span class="sp">:</span><span>${esc(m.away.score ?? '-')}</span>
         </div>
         ${P2.scoreContext(m) ? `<div class="match-score-context" data-layout="font-size-12px-line-height-1-5-margin-6px-0-color-var-txt-2">${esc(P2.scoreContext(m))}</div>` : ''}
         ${m.state === 'in'
           ? `<div class="mh-time is-live" data-clock="${esc(m.id)}">${esc(phaseLabel(m) || m.statusText)}</div>`
           : ''}
         <div class="mh-time" data-layout="font-size-10-5px-color-var-txt-3">${esc(tzSummary())} · ${esc(tz)}</div>`;

    $('#hero').innerHTML = window.mcMarkup(`
      <div class="mh-league">${leagueIcon(lg, 'mh-ico')} ${esc(lg.name)} · ${fmtDateIn(m.date, zone)} ${fmtTimeIn(m.date, zone)} <span data-layout="color-var-txt-3">${esc(tz)}</span></div>
      <div class="mh-body">
        <div class="mh-team">
          ${window.TeamBadges.html(m.home,m.sport)}
          <div class="nm">${esc(m.home.nm)}</div>
          <div class="rec"><i class="ha h">Home</i>${esc(m.home.record || m.home.ab)}</div>
        </div>
        <div class="mh-mid">
          ${mid}
          <div class="mh-state ${stCls}" data-layout="margin-top-8px" data-badge="${esc(m.id)}">${stTxt}</div>
        </div>
        <div class="mh-team">
          ${window.TeamBadges.html(m.away,m.sport)}
          <div class="nm">${esc(m.away.nm)}</div>
          <div class="rec"><i class="ha a">Away</i>${esc(m.away.record || m.away.ab)}</div>
        </div>
      </div>
      ${lg.sport === 'soccer' ? '<p class="prediction-result-rule" data-layout="font-size-12px-line-height-1-6-color-var-txt-2">Win/draw/loss includes extra time. Penalty shootouts are excluded.</p>' : ''}
      ${!pred ? '<div class="ai-box" role="status">Win probability is unavailable until team statistics load.</div>' : `<div class="ai-box">
        <div class="ai-title"><span class="tag">AI</span>Win probability</div>
        <div class="ai-bar">
          <div class="ai-home" data-ui-width="${(pred.home * 100).toFixed(1)}%">Home ${(pred.home * 100).toFixed(0)}%</div>
          ${pred.draw > 0.005 ? `<div class="ai-draw" data-ui-width="${(pred.draw * 100).toFixed(1)}%">Draw ${(pred.draw * 100).toFixed(0)}%</div>` : ''}
          <div class="ai-away" data-ui-width="${(pred.away * 100).toFixed(1)}%">Away ${(pred.away * 100).toFixed(0)}%</div>
        </div>
        <div class="ai-legend"><span>${esc(m.home.nm)}</span><span>${esc(m.away.nm)}</span></div>
        <div class="ai-note">${noteText()}</div>
      </div>`}`);
  }

  function noteText() {
    const m = match;
    if (lg.sport !== 'soccer') {
      if (pred.lowConfidence) return 'Team records are unavailable or insufficient. This preview shows a neutral 50% / 50% estimate until sufficient data is available.';
      const h = pred.home * 100, a = pred.away * 100;
      const edge = { basketball: 3.5, football: 2.8, baseball: 2.0 }[lg.sport] || 0;
      const venue = lg.sport === 'basketball' ? 'home-court' : 'home-field';
      return `The model works from the current records (${esc(m.home.nm)} ${esc(m.home.record || '—')} / ${esc(m.away.nm)} ${esc(m.away.record || '—')}) and adds a ${edge.toFixed(1)}% ${venue} edge. ` +
        `It leans <b data-layout="color-var-txt-2">${esc(h >= a ? m.home.nm : m.away.nm)}</b> at roughly ${Math.max(h, a).toFixed(0)}%. ` +
        `Early-season samples are thin, so treat this as a guide only.`;
    }
    const dt = pred.detail || {};
    return `The model projects expected goals — ${esc(m.home.nm)} λ=${esc(dt.lamH || '—')}, ${esc(m.away.nm)} λ=${esc(dt.lamA || '—')}. ` +
      `Most likely score <b data-layout="color-var-txt-2">${esc(dt.score || '—')}</b> (${esc(dt.scoreP || '—')}%),` +
      `over 2.5 goals ${esc(dt.over25 || '—')}%. League goal data only — no injuries, rotation or insider info.`;
  }

  /* ---------- vote ---------- */
  let voteKey = null;

  function renderVote() {
    if (!match) return;
    const hasD = pred ? pred.draw > 0.005 : lg.sport === 'soccer';
    const v = VoteStore.get(match.id);
    const vs = voteState(match);
    const opts = [
      { k: 'h', label: `${esc(match.home.nm)} win`, pct: votePct(v, 'h'), color: '#2f7bff' },
      { k: 'd', label: 'Draw', pct: votePct(v, 'd'), color: '#4b586b' },
      { k: 'a', label: `${esc(match.away.nm)} win`, pct: votePct(v, 'a'), color: '#c02b22' }
    ].filter(o => o.k !== 'd' || hasD);

    /* the percentage is its own node so a fresher tally can patch just the
       number (see paintTallies) instead of rebuilding the button */
    $('#vote-big').innerHTML = window.mcMarkup(opts.map(o => `
      <button class="vbtn ${v.mine === o.k ? 'on' : ''}" data-pick="${o.k}"
        data-layout="height-46px-font-size-13-5px-flex-1-min-width-120px"${vs.canVote ? '' : ' disabled'}>
        ${o.label}<span data-vpct="${o.k}" data-layout="opacity-8-margin-left-6px">${o.pct == null ? '' : o.pct + '%'}</span>
      </button>`).join(''));

    /* with the database off, the lock line under the buttons already carries
       the sentence — printing it a second time in the 12px caption made the
       block look like it was repeating itself */
    const tail = vs.key === 'off' ? '' : P2.voteCount(v);

    $('#vote-stat').innerHTML = window.mcMarkup(`
      <div class="vote-ratio" data-layout="height-8px">
        ${opts.map(o => `<i data-vbar="${o.k}" data-ui-width="${Number(o.pct)||0}%" data-ui-color="${esc(o.color)}"></i>`).join('')}
      </div>
      <div data-layout="display-flex-gap-16px-margin-top-9px-font-size-12px-color-28">
        ${opts.map(o => `<span>${o.label} <b data-vnum="${o.k}" data-layout="color-var-txt">${o.pct == null ? '—' : o.pct + '%'}</b></span>`).join('')}
        <span data-vcount data-layout="margin-left-auto-color-var-txt-3">${esc(tail)}</span>
      </div>
      ${vs.canVote
        ? `<div class="vote-clock"><span id="vs-clock" data-vsclock="${esc(match.id)}" class="v-open">${esc(vs.msg)}</span></div>`
        : `<div class="vote-lock">🔒 ${esc(vs.msg)}</div>`}`);

    voteKey = vs.key;

    $('#vote-big').querySelectorAll('.vbtn').forEach(b => b.onclick = async () => {
      if (!vs.canVote || b.dataset.busy) return;
      b.dataset.busy = '1';
      /* show the pick at once; renderVote() after the await repaints from the
         stored ballot, so a rejection falls back to the old selection */
      $('#vote-big').querySelectorAll('.vbtn').forEach(x => x.classList.toggle('on', x === b));
      const r = await VoteStore.vote(match.id, b.dataset.pick, {
        league: match.league, kickoff: match.date,
        home: match.home && match.home.nm, away: match.away && match.away.nm
      });
      delete b.dataset.busy;
      if (!r.ok) { renderVote(); if (!r.silent) toast(voteError(r.reason)); return; }
      renderVote();
      toast('Prediction saved');
    });
  }

  /* ---------- live tally ----------
     Ballot counts sit in the cloud, so the only way to see someone else's
     pick is to ask again. A 45-second beat made the number feel frozen;
     ten seconds is close enough to "live" for a vote counter while still
     being one cheap RPC. The repaint is surgical on purpose — replacing
     the buttons would drop the hover state and swallow a click that
     happens to land while the tally is being refreshed. */
  function paintTallies(v) {
    const box = $('#vote-panel') || $('#vote-big');
    if (!box) return false;
    const changed = P2.paintVoteNumbers(box, v, ['h', 'd', 'a']);
    /* a pulse on the bar tells the reader a ballot just arrived from
       somewhere else — without it a 50% → 50% shift goes unnoticed */
    if (changed) P2.bump($('#vote-stat'));
    return changed > 0;
  }

  /* ---------- live score ----------
     The preview page is the one people keep open while watching, so the
     hero follows the scoreboard until the match ends. */
  let liveTimer = null;

  function scheduleLive() {
    clearTimeout(liveTimer);
    if (P2.OFFLINE || !match) return;
    const start = new Date(match.date).getTime();
    const left = start - Date.now();
    const hot = P2.needsScoreRefresh(match) ||
      (match.state === 'pre' && left < 45 * 60000);
    if (hot) { liveTimer = setTimeout(tickLive, P2.Cfg.pollSec() * 1000); return; }
    /* pre-match but still outside the polling window: nothing left to fetch,
       yet the 30-minute pick deadline still has to land on the minute */
    if (match.state === 'pre' && left > 0) liveTimer = setTimeout(voteTick, 20000);
  }

  function voteTick() {
    if (document.hidden) { scheduleLive(); return; }
    if (!match) return;
    const vs = voteState(match);
    if (vs.key !== voteKey) { voteKey = vs.key; renderVote(); renderHero(); }
    else if (vs.key === 'open') {
      const el = $('#vs-clock');
      if (el) el.textContent = vs.msg;
    }
    scheduleLive();
  }

  /* ---------- community tally ----------
     Someone else's ballot only shows up when we ask again. The cloud call
     is one batched RPC no matter how many ids it carries, so the beat is
     kept short: 10s reads as "live" on a vote counter, and a page left
     open all evening costs a few hundred tiny requests. Hidden tabs back
     off to a minute to stay polite. */
  const TALLY_MS = 10000;
  const TALLY_HIDDEN_MS = 60000;
  let tallyTimer = null;
  let tallyBusy = false;

  function scheduleTally(delay) {
    clearTimeout(tallyTimer);
    if (P2.OFFLINE || !match || !VoteStore.remote) return;
    tallyTimer = setTimeout(async () => {
      /* a tab nobody is looking at has no reason to poll this often */
      if (document.hidden) { scheduleTally(TALLY_HIDDEN_MS); return; }
      if (tallyBusy) { scheduleTally(); return; }
      tallyBusy = true;
      const before = VoteStore.get(match.id);
      const ok = await VoteStore.hydrate([match.id]).catch(() => false);
      tallyBusy = false;
      if (ok) {
        const now = VoteStore.get(match.id);
        if (!before.ready) {
          renderVote();                     // first tally: build the whole block
        } else if (!P2.sameTally(before, now)) {
          paintTallies(now);                // only the numbers move
        }
      }
      scheduleTally();
    }, delay || TALLY_MS);
  }

  function showLivePollWarning(failed) {
    window.__scoreSync={ok:!failed,at:failed?(window.__scoreSync?.at||0):Date.now(),pending:false};window.ExperienceSync?.set('scores',window.__scoreSync);
    let el = $('#match-live-warning');
    const hero = $('#hero');
    if (!failed) { if (el) el.remove(); return; }
    if (!hero || !hero.parentNode) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'match-live-warning';
      el.className = 'warn-bar';
      el.setAttribute('role', 'status');
      hero.parentNode.insertBefore(el, hero);
    }
    el.innerHTML = window.mcMarkup(`⚠ Live score refresh failed — the score may be out of date. <button id="match-live-retry" type="button" class="btn btn-ghost" data-layout="height-24px-font-size-11-5px-margin-left-8px">Retry</button>`);
    const retry = $('#match-live-retry');
    if (retry) retry.onclick = () => tickLive();
  }

  async function tickLive() {
    if (document.hidden || !match) { scheduleLive(); return; }
    try {
      const day = dParam || P2.dateKeyIn(match.date, P2.tzVenue(leagueId));
      const list = await fetchScoreboard(leagueId, day, { fresh: true });
      const n = list.find(x => String(x.id) === String(match.id));
      showLivePollWarning(!n);
      const wasPaused = P2.isPaused(match);
      const prevSecs = match.clockSecs;
      const prevState = match.state, prevCompleted = match.completed, prevText = match.statusText, prevName = match.statusName;
      const prevPeriod = match.period, prevHome = match.home.score, prevAway = match.away.score;
      const prevHRec = match.home.record, prevARec = match.away.record;
      const prevHShoot = match.home.shootoutScore, prevAShoot = match.away.shootoutScore;
      /* the "1-0" under a team name is a season record — it moves when
         that team wins somewhere else, so the league's current match day
         is read as well */
      P2.absorbRecords(list);
      P2.refreshTeamRecords([match]).catch(() => {});
      const recOnly = P2.refreshMatchRecord(match);
      if (recOnly) pred = predict(leagueId, match.home, match.away, { stats });
      if (n) {
        const dh = P2.scoreDelta(match.home.score, n.home.score);
        const da = P2.scoreDelta(match.away.score, n.away.score);
        match.state = n.state;
        match.completed = n.completed;
        match.statusText = n.statusText;
        match.statusName = n.statusName;
        match.statusDetail = n.statusDetail;
        match.clock = n.clock;
        match.period = n.period;
        /* the clock is re-anchored on every poll, even when nothing else
           moved — a clock that stops ticking is the only trace a timeout
           leaves in the feed */
        P2.syncClock(match, prevSecs);
        match.home.score = n.home.score;
        match.away.score = n.away.score;
      match.home.shootoutScore = n.home.shootoutScore;
      match.away.shootoutScore = n.away.shootoutScore;
        match.home.winner = n.home.winner;
        match.away.winner = n.away.winner;
        /* the season record can change without the score changing */
        P2.refreshMatchRecord(match);
        const moved = prevState !== match.state || prevCompleted !== match.completed || prevHome !== match.home.score ||
          prevAway !== match.away.score || prevText !== match.statusText ||
          prevName !== match.statusName || prevPeriod !== match.period ||
        prevHShoot !== match.home.shootoutScore || prevAShoot !== match.away.shootoutScore ||
          prevHRec !== match.home.record || prevARec !== match.away.record ||
          wasPaused !== P2.isPaused(match);
        if (moved) {
          pred = predict(leagueId, match.home, match.away, { stats });
          renderHero();
          renderVote();
          renderAISide();
          if (dh > 0) P2.scoreFlash($('#hero'), 'home', dh);
          if (da > 0) P2.scoreFlash($('#hero'), 'away', da);
        }
      } else if (recOnly) {
        /* no scoreboard entry for this fixture any more, but the season
           record still moved — the hero has to show the new number */
        renderHero();
        renderAISide();
      }
      if (!n && voteState(match).key !== voteKey) {
        renderVote();                              // 30-minute deadline crossed
      }
    } catch (e) { showLivePollWarning(true); }
    scheduleLive();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      const left = match ? new Date(match.date).getTime() - Date.now() : 0;
      if (match && (P2.needsScoreRefresh(match) || (match.state === 'pre' && left < 45 * 60000))) tickLive();
      else voteTick();
    }
  });

  /* game clock walks every second, polls only re-anchor it */
  setInterval(() => { if (match && match.state === 'in') P2.tickClockLabels([match]); }, 1000);

  /* "Closes in 15h 28m" drifts by the minute even when nothing is fetched,
     so the countdown walks with the clock instead of waiting for a poll */
  setInterval(() => { if (match) P2.tickVoteClocks([match]); }, 1000);

  /* the reader changed the time zone — the kick-off time on this page has
     to be printed in the new zone as well */
  window.addEventListener('p2pah:tz', () => { if (match) renderHero(); });

  /* the database behind the ballot turned out to be switched off (the first
     RPC came back 501) — the panel has to redraw so the pick buttons and the
     "picks open" clock give way to the lock line */
  window.addEventListener('p2pah:votingoff', () => { if (match) renderVote(); });

  /* "Clear all" in the top-bar drop-down withdrew this device's ballot, so
     the big buttons drop their highlight and the tally is read again */
  document.addEventListener('p2:cleared', () => {
    if (!match) return;
    renderVote();
    VoteStore.hydrate([match.id]).then(() => renderVote()).catch(() => {});
  });

  function renderAISide() {
    if (!pred) {
      $('#ai-side').innerHTML = window.mcMarkup('<h4>AI prediction</h4><p>Team statistics are unavailable. Match details and predictions remain available.</p>');
      return;
    }
    if (pred.lowConfidence) {
      $('#ai-side').innerHTML = window.mcMarkup('<h4>AI prediction</h4><p>Insufficient team records. Neutral estimate: Home 50% / Away 50%. No team is favoured.</p>');
      return;
    }
    const m = match;
    const fav = pred.home >= pred.away ? m.home : m.away;
    const p = Math.max(pred.home, pred.away) * 100;
    $('#ai-side').innerHTML = window.mcMarkup(`<h4><span class="ico">🤖</span>AI prediction</h4>
      <div data-layout="font-size-12-5px-line-height-1-9-color-var-txt-2">
        Model leans <b class="hl">${esc(fav.nm)}</b><br>
        Win probability: <b data-layout="color-var-blue-2">${p.toFixed(0)}%</b><br>
        ${pred.draw > 0.005 ? `Draw: <b class="hl">${(pred.draw * 100).toFixed(0)}%</b><br>` : ''}
        ${lg.sport === 'soccer' && pred.detail ? `Most likely score: <b class="hl">${esc(pred.detail.score)}</b><br>` : ''}
      </div>
      <div data-layout="margin-top-12px-font-size-11px-color-var-txt-3-line-height-1-7">Pure statistical model. No injuries, rotation or insider info — reference only.</div>`);
  }

  /* ---------- boot ---------- */
  let bootBusy = false;
  async function boot() {
    if (bootBusy) return;
    bootBusy = true;
    $('#hero').innerHTML = window.mcMarkup(`<div class="empty" role="status">Loading match details…</div>`);
    try {
      if (!id) throw new Error('Missing match id');
      let list;
      // The single-event feed can still respond when a scoreboard request fails.
      try { list = dParam ? await fetchScoreboard(leagueId, dParam) : await fetchScoreboard(leagueId); }
      catch (_) { list = null; }
      match = (list || []).find(x => String(x.id) === String(id));
      // Shared links can carry a UTC date while the feed groups this event by venue date.
      if (!match) match = await P2.fetchMatchDetails(leagueId, id);
      if (!match) throw new Error(!list ? 'The match feed did not respond. Please retry.' : 'Match not found — it may have expired');
      P2.syncClock(match, null);showLivePollWarning(false);
      stats = {};
      pred = predict(leagueId, match.home, match.away, { stats });

      $('#crumb').innerHTML = window.mcMarkup(`<a href="sports.html" data-layout="color-var-blue-2">Match Center</a> /
        <a href="sports.html?league=${esc(leagueId)}" data-layout="color-var-blue-2">${esc(lg.name)}</a> /
        ${esc(match.home.nm)} vs ${esc(match.away.nm)}`);
      document.title = `${match.home.nm} vs ${match.away.nm} · Preview`;

      renderHero(); renderVote(); renderAISide();
      scheduleLive();
      scheduleTally();
      // Standings enrich the preview after the match itself is readable.
      fetchTeamStats(leagueId).then(value => {
        stats = value || {};
        pred = predict(leagueId, match.home, match.away, { stats });
        renderHero(); renderAISide();
      }).catch(() => {});
      /* real tally for this fixture — the first paint intentionally shows
         "syncing…" rather than a placeholder percentage */
      VoteStore.hydrate([match.id]).then(ok => { if (ok) renderVote(); }).catch(() => {});
    } catch (e) {
      $('#hero').innerHTML = window.mcMarkup(`<div class="empty" role="alert"><strong>Could not load this match right now.</strong><br>
        <span data-layout="font-size-11px-color-var-txt-3">${esc(/HTTP 429/.test(e.message) ? 'Match updates are temporarily busy. Please try again shortly.' : e.message)}</span><br>
        <button id="retry-match" type="button" class="btn btn-primary" data-layout="margin-top-14px">Retry</button>
        <a href="sports.html" class="btn btn-ghost" data-layout="margin-14px-0-0-6px">Back to Match Center</a></div>`);
      const retry = $('#retry-match');
      if (retry) retry.onclick = () => boot();
      $('#ai-side').innerHTML = window.mcMarkup('<h4>AI prediction</h4><p>Match details are unavailable. Retry to load this preview.</p>');
      $('#vote-big').innerHTML = window.mcMarkup('');
      $('#vote-stat').innerHTML = window.mcMarkup('');
    } finally {
      bootBusy = false;
    }
  }
  boot();
})();
