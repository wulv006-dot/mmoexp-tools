/* Match Center — day / week / month / season-schedule browsing for results, fixtures and predictions */
(function () {
  const { $, $$, esc, LEAGUES, visibleLeagues, leagueById, leagueIcon, sportById, fetchScoreboard, fetchTeamStats, fetchCalendar,
    stageFor, VoteStore, anyCard, pickLocked, pickVerdict, hydratePickScores, pickHref, fmtDate, fmtDateIn, fmtDateKey, fmtTimeIn, dateKeyIn, tzFor, tzVenue, tzPrefLabel, Tz, tzAbbr, ymd, tzLabel, toast, mapLimit } = P2;

  const qs = new URLSearchParams(location.search);
  const VIEWS = ['day', 'week', 'month', 'upcoming'];
  const SCHED_STEP = 12;             // match days fetched per page of the schedule view

  /* The fixture list is paged: six matches per page keeps the column
     readable and the cards from turning into an endless wall. The page
     resets whenever the reader picks a different date, view or filter. */
  let page = 1;

  /* ---------- filter state ----------
     Two independent filters, both living in the left rail:
       · stateFilter — all / live / pre / post, applied to the rendered list
       · selected    — the ticked competitions, applied at fetch time so an
                       unticked league costs no requests at all
     The old single-league ?league= links still work; ?leagues=a,b is the
     multi-select form used by the rail itself. */
  const ALL_IDS = visibleLeagues().map(l => l.id);
  const normId = x => {
    const l = LEAGUES.find(v => v.id === x || (v.alias && v.alias === x));
    return l ? l.id : null;
  };
  const selIds = () => ALL_IDS.filter(id => selected.has(id));

  let selected = new Set(ALL_IDS);
  {
    const raw = qs.get('leagues') || qs.get('league');
    if (raw) {
      const picked = raw.split(',').map(normId).filter(id => id && ALL_IDS.includes(id));
      if (picked.length) selected = new Set(picked);
    }
  }

  function todayInCalendarZone() {
    const id = selIds()[0] || ALL_IDS[0];
    const key = dateKeyIn(new Date().toISOString(), id ? tzFor(id) : 'UTC');
    if (!/^\d{8}$/.test(key || '')) {
      const d = new Date(); d.setHours(0, 0, 0, 0); return d;
    }
    return new Date(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6, 8));
  }
  let today = todayInCalendarZone();

  const STATES = [
    ['all', 'All'], ['live', 'Live'], ['pre', 'Upcoming'], ['post', 'Finished']
  ];
  const STATE_OF = { live: 'in', pre: 'pre', post: 'post' };
  let stateFilter = ['live', 'pre', 'post'].includes(qs.get('state')) ? qs.get('state') : 'all';

  /* the list actually on screen: matches already come back filtered by the
     ticked competitions, so only the status filter has to be applied here */
  const shownMatches = () => matches.filter(m => (stateFilter === 'all' || m.state === STATE_OF[stateFilter]));

  function lgLabel(n) {
    const ids = selIds();
    if (!ids.length) return 'No competition selected';
    if (ids.length === ALL_IDS.length) return 'All competitions';
    if (ids.length === 1) return leagueById(ids[0]).name;
    return `${ids.length} competitions`;
  }
  /* The header carries one control now — the seven-day rail plus the calendar —
     so the list is always a single day. The week / month / season renderers are
     still in this file (the URL-driven paths and the schedule painters), but
     nothing in the UI can switch to them any more. */
  const view = 'day';
  let anchor = new Date(today);
  if (qs.get('d') && /^\d{8}$/.test(qs.get('d'))) {
    const t = qs.get('d');
    anchor = new Date(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8));
  }

  let matches = [];
  let statsCtx = null;
  let loading = false;
  let slowTimer = 0;
  /* a date picked while a sweep is still running used to be dropped on the
     floor — load() bailed on `loading` and nothing asked again, so the rail
     lit the new day while the list kept the old one. The request is now
     remembered and run as soon as the in-flight one lands. */
  let pendingLoad = false;
  let schedCap = SCHED_STEP;
  let sched = null;                  // { dates, stages, remain, end }
  let monthJump = null;              // YYYYMM the season list should hold, if any
  let schedSpan = null;              // { first, last, days } as actually drawn, in the display zone
  let lastFailed = 0;                // feeds that did not respond on the last load
  let liveTimer = null;              // auto score refresh
  let lastLiveAt = 0;                // timestamp of the last successful poll
  let lastLiveFailed = false;
  let lastLiveFailures = 0;

  /* ---------- date helpers ---------- */
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const strToDate = s => {
    const t = String(s).replace(/-/g, '');
    return new Date(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8));
  };
  const shift = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const shortDate = d => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  const DOW3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];   /* Monday first */
  const shortCompact = s => (s ? shortDate(strToDate(s)) : '');
  /* the month the competition is playing in right now — the season list opens
     there instead of on preseason, and it uses the venue clock because that is
     the one ESPN buckets fixtures by */
  function monthKeyNow(lgId) {
    const k = dateKeyIn(new Date().toISOString(), tzVenue(lgId));
    return String(k || ymd(new Date())).slice(0, 6);
  }
  /* When the reader has picked a zone other than the venue's, the day groups
     are that zone's days — say so next to the range, otherwise a UK reader
     reads "Oct 3 → Apr 11" above a list that opens on Oct 4. */
  function tzNote() {
    const lg = idsToFetch()[0];
    if (!lg) return '';
    const z = tzFor(lg);
    if (z === tzVenue(lg)) return '';
    const ab = tzAbbr(new Date().toISOString(), z);
    return ab ? ` · dates in ${ab}` : '';
  }

  function datesForView() {
    const out = [];
    if (view === 'day') return [new Date(anchor)];
    if (view === 'week') {
      const d0 = new Date(anchor);
      const dow = (d0.getDay() + 6) % 7;           // Monday = 0
      d0.setDate(d0.getDate() - dow);
      for (let i = 0; i < 7; i++) out.push(shift(d0, i));
      return out;
    }
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) out.push(new Date(d));
    return out;
  }

  function step(dir) {
    const d = new Date(anchor);
    if (view === 'day') d.setDate(d.getDate() + dir);
    else if (view === 'week') d.setDate(d.getDate() + dir * 7);
    else if (view === 'upcoming') d.setDate(d.getDate() + dir * 30);
    else d.setMonth(d.getMonth() + dir, 1);
    anchor = d;
    if (view === 'upcoming') schedCap = SCHED_STEP;
    page = 1;
    syncUrl();
    renderDate();
    load();
  }

  function syncUrl() {
    /* the published host gates every path behind ?sharecode=… — rewriting the
       address without it means a refresh lands on a 403 */
    const sc = qs.get('sharecode');
    history.replaceState(null, '',
      `?leagues=${selIds().join(',') || 'none'}&state=${stateFilter}&view=${view}&d=${ymd(anchor)}` +
      (sc ? '&sharecode=' + encodeURIComponent(sc) : ''));
  }

  /* ---------- header / labels ---------- */
  function renderDate() {
    let label, sub;

    if (view === 'day') {
      const same = ymd(anchor) === ymd(today);
      const diff = Math.round((anchor - today) / 86400000);
      const head = same ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : '';
      label = head ? `${head} · ${fmtDateKey(ymd(anchor))}` : fmtDateKey(ymd(anchor));
      sub = tzPrefLabel();
    } else if (view === 'upcoming') {
      /* the badge has to name the days the list actually shows. The calendar
         hands back venue days, and in a zone east of the venue a 19:00 tip-off
         belongs to the next calendar day — the rows below say Oct 4 while a
         venue-day badge still said Oct 3. Paint sets schedSpan from the drawn
         rows, so the header and the list can never disagree. */
      const span = schedSpan;
      const ds = (sched && sched.dates.length) ? sched.dates : [anchor];
      const a = span ? strToDate(span.first) : ds[0];
      const b = span ? strToDate(span.last) : ds[ds.length - 1];
      const n = span ? span.days : ds.length;
      label = n === 1 ? shortDate(a) : `${shortDate(a)} → ${shortDate(b)}`;
      /* the range already names the closing date — no need to repeat it */
      sub = sched
        ? `${n} match day${n === 1 ? '' : 's'}${loading ? ' so far' : ''}${tzNote()}`
        : 'Reading schedule…';
    } else if (view === 'week') {
      const ds = datesForView();
      label = `${shortDate(ds[0])} – ${shortDate(ds[6])}`;
      sub = 'Mon – Sun';
    } else {
      label = `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`;
      sub = `${datesForView().length} days`;
    }

    $('#d-label').innerHTML = window.mcMarkup(`${esc(label)}
      <span data-layout="display-block-font-size-10-5px-color-var-txt-3-font-weight-500-margin-top-1px">${esc(sub)}</span>`);
    $('#d-pick').value = `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, '0')}-${String(anchor.getDate()).padStart(2, '0')}`;

    const lgName = lgLabel();
    $('#list-title').textContent = view === 'day'
      ? (ymd(anchor) === ymd(today) ? "Today's fixtures" : `${fmtDateKey(ymd(anchor))} fixtures`)
      : view === 'upcoming' ? `${lgName} · season schedule`
        : `${lgName} · ${view === 'week' ? 'this week' : 'this month'}`;

    /* On the season schedule the arrows and the calendar have nothing left to
       do: the list already runs to the last fixture of the season, and stepping
       the anchor only moved where the season *starts*, silently dropping the
       earlier months. They stay on Day / Week / Month, where a date is exactly
       what the reader is choosing. */
    const dctrl = $('.mc-date');
    /* Day and Week share one control: seven cells for the visible week. Month
       keeps the range label (a month is not a day), and the season schedule
       hides the whole thing. */
    const railMode = view === 'day' || view === 'week';
    if (dctrl) {
      dctrl.classList.toggle('sched', view === 'upcoming');
      dctrl.classList.toggle('strip-mode', railMode);
    }
    if (railMode) paintDayRail();
  }

  /* the rail is rebuilt on every navigation rather than patched in place:
     seven cells are cheaper to redraw than to reconcile, and the selected
     state then lives in exactly one place (renderDate) */
  function paintDayRail() {
    const strip = $('#d-strip');
    if (!strip) return;
    const mon = shift(anchor, -((anchor.getDay() + 6) % 7));   /* Monday of this week */
    const todayK = ymd(today), selK = ymd(anchor);
    let html = '', selIdx = -1;
    for (let i = 0; i < 7; i++) {
      const d = shift(mon, i);
      const k = ymd(d);
      const on = k === selK;
      if (on) selIdx = i;
      html += `<button type="button" class="dcell${on ? ' on' : ''}${k === todayK ? ' today' : ''}" ` +
        `data-day="${k}" role="tab" aria-selected="${on}" ` +
        `aria-label="${esc(fmtDateKey(ymd(d)))}">` +
        `<span class="dc-dow">${DOW3[(d.getDay() + 6) % 7]}</span>` +
        `<span class="dc-num">${shortDate(d)}</span></button>`;
    }
    strip.innerHTML = window.mcMarkup(html);
    $$('[data-day]', strip).forEach(b => { b.onclick = () => pickRailDay(b.dataset.day); });
    /* On a phone the strip scrolls, so the selected cell has to be brought into
       view — scrollLeft by hand rather than scrollIntoView, which would drag the
       whole page down as well. Two details matter here:
         · the offset is taken from the index, not from offsetLeft, because
           offsetLeft is measured from the offset parent and carries the strip's
           own page position — using it shifted the window by exactly one cell
           and cut the leading weekday in half;
         · the result is snapped to a cell boundary, so the edges never show a
           half-cut label ("…ct 28" / "Su…"), which reads as broken rather than
           scrollable. */
    /* On a phone the rail scrolls, and a scroll container whose width is not a
       whole number of cells always clips the last one — "…ct 28" on the left,
       "Oct 3" on the right, which reads as broken rather than scrollable. So the
       visible width is divided into whole cells here (four on a 390px phone,
       three on a 320px one) and the selection is then snapped to a cell edge.
       Desktop shows all seven and never reaches this branch. */
    const cw = strip.clientWidth;
    const per = cw >= 7 * 50 ? 7 : Math.max(3, Math.floor(cw / 50));
    if (per < 7) {
      /* the 2px flex gaps count against the width too, otherwise the last of
         the four cells is short by exactly the gaps and gets clipped anyway */
      const w = Math.floor((cw - (per - 1) * 2) / per);
      Array.prototype.forEach.call(strip.children, b => {
        b.style.minWidth = w + 'px';
        b.style.width = w + 'px';
      });
    }
    if (selIdx >= 0 && strip.scrollWidth > cw + 4) {
      const cell = strip.children[selIdx];
      const c0 = strip.children[0], c1 = strip.children[1];
      const step = (c0 && c1) ? (c1.offsetLeft - c0.offsetLeft) : (cell.offsetWidth + 2);
      const centred = selIdx * step - (cw - cell.offsetWidth) / 2;
      const snapped = Math.round(centred / step) * step;
      strip.scrollLeft = Math.max(0, Math.min(snapped, strip.scrollWidth - cw));
    }
  }

  function pickRailDay(k) {
    anchor = strToDate(k);
    page = 1;
    syncUrl(); renderDate(); load();
  }

  /* ---------- own calendar popover ----------
     The native <input type="date"> renders its field and its picker in the
     browser's own UI language, so on a Chinese browser the picker shows
     十月 / 星期一 / 选择日期 inside an otherwise English page. The native
     input stays as a hidden value holder; this popover is the control the
     reader actually sees, and every label in it is ours. */
  const CAL_DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const calPop = $('#cal-pop');
  let calMonth = null;               // the month the popover is showing

  function calRender() {
    if (!calPop) return;
    const base = calMonth || new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const y = base.getFullYear(), m = base.getMonth();
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7;          // Monday = 0
    const start = new Date(y, m, 1 - lead);
    const todayK = ymd(today);
    const selK = ymd(anchor);

    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const k = ymd(d);
      const cls = ['cal-cell'];
      if (d.getMonth() !== m) cls.push('out');
      if (k === todayK) cls.push('today');
      if (k === selK) cls.push('on');
      cells += `<button type="button" class="${cls.join(' ')}" data-cal-d="${k}" ` +
        `aria-label="${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}">${d.getDate()}</button>`;
    }

    calPop.innerHTML =
      window.mcMarkup(`<div class="cal-head">
         <button type="button" class="cal-nav" data-cal-nav="-1" aria-label="Previous month">‹</button>
         <div class="cal-title">${MONTHS[m]} ${y}</div>
         <button type="button" class="cal-nav" data-cal-nav="1" aria-label="Next month">›</button>
       </div>
       <div class="cal-dow">${CAL_DOW.map(d => `<span>${d}</span>`).join('')}</div>
       <div class="cal-grid">${cells}</div>
       <div class="cal-foot"><button type="button" class="cal-today-btn" data-cal-today>Today</button></div>`);

    $$('[data-cal-d]', calPop).forEach(b => b.onclick = () => {
      anchor = strToDate(b.dataset.calD);
      if (view === 'upcoming') schedCap = SCHED_STEP;
      page = 1;
      closeCal();
      syncUrl(); renderDate(); load();
    });
    $$('[data-cal-nav]', calPop).forEach(b => b.onclick = () => {
      const n = Number(b.dataset.calNav);
      const d = new Date(y, m + n, 1);
      calMonth = d;
      calRender();
    });
    const tBtn = $('[data-cal-today]', calPop);
    if (tBtn) tBtn.onclick = () => {
      anchor = new Date(today);
      if (view === 'upcoming') schedCap = SCHED_STEP;
      page = 1;
      closeCal();
      syncUrl(); renderDate(); load();
    };
  }

  function openCal() {
    if (!calPop) return;
    calMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    calRender();
    calPop.hidden = false;
  }
  function closeCal() { if (calPop) calPop.hidden = true; }

  $('#d-prev').onclick = () => step(-1);
  $('#d-next').onclick = () => step(1);
  $('#d-pick').onchange = e => {
    const v = e.target.value;
    if (!v) return;
    anchor = strToDate(v);
    if (view === 'upcoming') schedCap = SCHED_STEP;
    page = 1;
    syncUrl(); renderDate(); load();
  };
  /* the calendar icon opens our own popover — the native picker is never
     shown, because it would speak the browser's language, not the page's */
  const calBtn = $('#d-open');
  if (calBtn) calBtn.onclick = e => {
    e.stopPropagation();
    if (calPop && !calPop.hidden) { closeCal(); return; }
    openCal();
  };
  if (calPop) {
    calPop.onclick = e => e.stopPropagation();
    document.addEventListener('click', () => closeCal());
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeCal();
    });
  }
  /* The Day / Week / Month / Schedule switch is gone: the seven-day rail and
     the calendar are the only navigation the header carries now, and the list
     is a single day. A `?view=` in an old bookmark (or the home page's "Full
     schedule" link) still resolves — it simply has no button up here. */
  /* the manual Refresh button is gone: every page load starts with a forced
     fetch (bypassing the local scoreboard cache) and the live poller keeps
     scores moving, so there is no stale state a visitor could get stuck in */

  /* ---------- filter rail ---------- */
  function renderFilters() {
    const box = $('#f-leagues');
    if (!box) return;

    /* Competitions are grouped by sport (Soccer, Basketball, Football,
       Baseball) so a visitor can find a league by its family first. Each
       group is a collapsible block; the sport's own icon and the number of
       leagues sit in the header. */
    const vis = visibleLeagues();
    const sportOrder = ['soccer', 'basketball', 'football', 'baseball'];
    const groups = [];
    sportOrder.forEach(sp => {
      const list = vis.filter(l => l.sport === sp);
      if (sp === 'soccer') list.sort((a,b)=>window.LeagueDirectory.groups.findIndex(g=>g.id===window.LeagueDirectory.group(a.id))-window.LeagueDirectory.groups.findIndex(g=>g.id===window.LeagueDirectory.group(b.id)));
      if (!list.length) return;
      const s = sportById(sp) || { name: sp, icon: '' };
      groups.push({ sport: sp, name: s.name, icon: s.icon, list });
    });
    /* anything the catalogue labels a sport we did not list above still shows,
       appended as its own group rather than vanishing */
    const seen = new Set(sportOrder);
    vis.forEach(l => {
      if (seen.has(l.sport)) return;
      seen.add(l.sport);
      const s = sportById(l.sport) || { name: l.sport, icon: '' };
      groups.push({ sport: l.sport, name: s.name, icon: s.icon, list: [l] });
    });

    box.classList.add('league-directory');
    box.innerHTML = window.mcMarkup('<div class="league-search-head"><input type="search" class="league-search" data-league-search placeholder="Search competitions" aria-label="Search competitions" autocomplete="off"></div>' + groups.map(g =>
      `<details class="f-sport" data-league-group data-sport="${esc(g.sport)}" open>
        <summary class="f-sport-head">
          <span class="f-sport-ico">${g.icon}</span>
          <span class="f-sport-nm">${esc(g.name)}</span>
          <span class="f-sport-cnt">${g.list.length}</span>
          <button class="f-sport-all" type="button" role="checkbox" aria-checked="true"
                  data-st="all" aria-label="Show every ${esc(g.name)} competition"
                  title="Show every ${esc(g.name)} competition"><span class="f-sw-knob"></span></button>
          <span class="f-sport-arrow"></span>
        </summary>
        <div class="f-sport-body">
          ${g.list.map((l, i) => {
            const on = selected.has(l.id);
            const group = window.LeagueDirectory.group(l.id);
            const previous = i ? window.LeagueDirectory.group(g.list[i - 1].id) : null;
            const label = window.LeagueDirectory.groups.find(x => x.id === group).en;
            const band = g.sport === 'soccer' && group !== previous ? '<div class="league-band">' + esc(label) + '</div>' : '';
            return band + `<button type="button" data-league-label="${esc(l.name)}" class="f-item${on ? ' on' : ''}" data-lg="${esc(l.id)}" aria-pressed="${on}">
              <span class="f-box">✓</span>${leagueIcon(l, 'f-ico')}
              <span class="f-nm">${esc(l.name)}</span>
            </button>`;
          }).join('')}
        </div>
      </details>`
    ).join('') + '<p data-league-empty hidden role="status" class="league-search-empty">No competitions found.</p>');

    $$('.f-item[data-lg]', box).forEach(b => b.onclick = () => {
      const id = b.dataset.lg;
      if (selected.has(id)) {
        if (selected.size === 1) { toast('Keep at least one competition'); return; }
        selected.delete(id);
      } else selected.add(id);
      applyFilters();
    });

    /* the switch in a group header turns its whole family on or off at once.
       It lives inside <summary>, so the click has to be swallowed here or the
       details block would collapse at the same time. */
    $$('.f-sport', box).forEach(d => {
      const sw = d.querySelector('.f-sport-all');
      if (!sw) return;
      const ids = [...d.querySelectorAll('.f-item[data-lg]')].map(b => b.dataset.lg);
      sw.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        toggleSportGroup(ids);
      };
      /* Space would otherwise scroll the rail after the button has fired */
      sw.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); };
    });

    $$('#f-states .f-state').forEach(b => b.onclick = () => {
      stateFilter = b.dataset.state;
      applyFilters();
      /* picking a status is a one-shot choice on a phone — close the panel so
         the result is visible without scrolling past it */
      if (isNarrow()) closeRail();
    });
    $('#f-all').onclick = () => { selected = new Set(ALL_IDS); applyFilters(); };
    $('#f-none').onclick = () => {
      selected = new Set([selIds()[0] || ALL_IDS[0]]);
      applyFilters();
    };
    $('#f-reset').onclick = () => {
      selected = new Set(ALL_IDS);
      stateFilter = 'all';
      applyFilters();
    };

    paintFilterState();
    paintFilterCounts();
  }

  /* which chip / row is active — cheap enough to run on every repaint */
  function paintFilterState() {
    $$('#f-states .f-state').forEach(b =>
      b.classList.toggle('on', b.dataset.state === stateFilter));
    $$('.f-item[data-lg]').forEach(b => {
      const on = selected.has(b.dataset.lg);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    /* group switches read the rows they govern: all on, all off, or a mix */
    $$('.f-sport').forEach(d => {
      const sw = d.querySelector('.f-sport-all');
      if (!sw) return;
      const ids = [...d.querySelectorAll('.f-item[data-lg]')].map(b => b.dataset.lg);
      if (!ids.length) return;
      const on = ids.filter(id => selected.has(id)).length;
      const st = on === 0 ? 'off' : (on === ids.length ? 'all' : 'some');
      sw.dataset.st = st;
      sw.setAttribute('aria-checked', st === 'all' ? 'true' : st === 'off' ? 'false' : 'mixed');
      const nm = (d.querySelector('.f-sport-nm') || {}).textContent || 'this group';
      const verb = st === 'all' ? 'Hide' : 'Show';
      sw.title = `${verb} every ${nm.trim()} competition`;
      sw.setAttribute('aria-label', sw.title);
    });
  }

  /* One switch per sport. Switching a whole family off is refused only when it
     would leave the page with no competition at all — the same rule a single
     row follows. */
  function toggleSportGroup(ids) {
    const allOn = ids.length > 0 && ids.every(id => selected.has(id));
    if (allOn) {
      const rest = [...selected].filter(id => ids.indexOf(id) < 0);
      if (!rest.length) { toast('Keep at least one competition'); return; }
      selected = new Set(rest);
    } else {
      selected = new Set([...selected, ...ids]);
    }
    applyFilters();
  }

  /* status counts come from whatever the last fetch returned, so they cost
     nothing until the feed has answered */
  function paintFilterCounts() {
    const n = { all: matches.length, live: 0, pre: 0, post: 0 };
    matches.forEach(m => {
      if (m.state === 'in') n.live++;
      else if (m.state === 'pre') n.pre++;
      else n.post++;
    });
    const put = (id, v) => { const el = $(id); if (el) el.textContent = v ? String(v) : ''; };
    put('#c-all', n.all); put('#c-live', n.live); put('#c-pre', n.pre); put('#c-post', n.post);
  }

  /* changing a competition refetches; changing only the status repaints from
     the cache, so flipping Live ↔ Finished is instant */
  let lastFetchKey = '';
  const fetchKey = () => selIds().join(',') + '|' + view + '|' + ymd(anchor);

  function applyFilters() {
    const wasToday = ymd(anchor) === ymd(today);
    today = todayInCalendarZone();
    if (wasToday) anchor = new Date(today);
    paintFilterState();
    syncUrl();
    renderDate();
    page = 1;                                   // a new filter starts at page one
    if (fetchKey() === lastFetchKey) { render(); return; }
    sched = null;
    schedCap = SCHED_STEP;
    load();
  }

  /* phones hide the rail behind the ☰ in the list head */
  const isNarrow = () => window.matchMedia('(max-width:900px)').matches;
  const fOpen = $('#f-open'),fDone = $('#f-done');
  const closeRail = () => { const r=$('#filters'),restore=r?.contains(document.activeElement)&&isNarrow();if(r)r.classList.remove('open');fOpen?.setAttribute('aria-expanded','false');if(restore)fOpen?.focus(); };
  if(fOpen){fOpen.setAttribute('aria-controls','filters');fOpen.setAttribute('aria-expanded','false');fOpen.onclick=()=>{const rail=$('#filters');if(!rail)return;if(rail.classList.contains('open')){closeRail();return;}rail.classList.add('open');fOpen.setAttribute('aria-expanded','true');requestAnimationFrame(()=>{const heading=rail.querySelector('.f-head'),b=heading?.getBoundingClientRect(),header=document.querySelector('.topbar')?.getBoundingClientRect();if(b&&(b.top<0||b.bottom>innerHeight)){rail.style.scrollMarginTop=((header?.height||0)+12)+'px';rail.scrollIntoView({block:'start',behavior:'instant'});}fDone?.focus({preventScroll:true});});};}
  if(fDone)fDone.onclick=closeRail;
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&isNarrow()&&$('#filters')?.classList.contains('open')){e.preventDefault();closeRail();}});
  window.addEventListener('resize',()=>{if(!isNarrow())closeRail();});

  /* ---------- data ---------- */
  function idsToFetch() {
    return selIds();
  }

  /* The schedule view shows the whole remaining season, not a slice of it:
     the calendar already carries every match day, so the only thing that used
     to hide fixtures was the schedCap / "Load more" paging. That is gone —
     `remain` stays 0 and nothing below ever asks for a second batch. */
  async function scheduleDates(leagueIdOne) {
    const cal = await fetchCalendar(leagueIdOne).catch(() => null);
    if (cal && cal.dates.length) {
      /* The schedule is the season's own calendar, start to finish — not "from
         today". It is the archive the reader scrolls back through, so the first
         of October and the last of April both belong on it. (The old version
         filtered from the visitor's date, which silently dropped whole nights
         for a reader in Asia: ESPN files a 19:30 tip-off under the ET date.) */
      const dates = cal.dates.map(strToDate);
      if (dates.length) {
        return { dates, stages: cal.stages, remain: 0, end: cal.end };
      }
    }
    /* No calendar at all (a throttled response): sweep 30 days from today —
       one day back, so tonight's slate is never the thing that goes missing. */
    const start = shift(today, -1);
    const dates = [];
    for (let i = 0; i < 30; i++) dates.push(shift(start, i));
    return { dates, stages: [], remain: 0, end: '' };
  }

  async function load(force) {
    if (loading) { pendingLoad = true; return; }
    const box = $('#matches');
    const ids = idsToFetch();
    lastFetchKey = fetchKey();

    if (!ids.length) {
      box.innerHTML = window.mcMarkup(`<div class="empty">
        <div>No competition selected.</div>
        <div data-layout="font-size-12px-margin-top-6px">Tick at least one competition in the filters on the left.</div>
      </div>`);
      return;
    }

    if ((view === 'month' || view === 'upcoming') && ids.length > 1) {
      box.innerHTML = window.mcMarkup(`<div class="empty">${view === 'upcoming' ? 'Schedule' : 'Month view'} shows one competition at a time.<br>
        <span data-layout="font-size-12px-color-var-txt-3">Tick a single competition on the left, or switch to Day / Week.</span></div>`);
      return;
    }

    loading = true;
    let dates = [];
    let from = null, to = null;
    try {
      if (view === 'upcoming') {
        box.innerHTML = window.mcMarkup(`<div class="loading"><span class="spin"></span>Reading season schedule…</div>`);
        /* a fresh season list lands on the month the competition is playing
           in; every other month is one chip away */
        monthJump = monthKeyNow(ids[0]);
        schedSpan = null;                // never quote the previous league's range
        sched = await scheduleDates(ids[0]);
        dates = sched.dates;
        renderDate();
      } else {
        const range = datesForView();
        from = range[0];
        to = range[range.length - 1];
        /* ESPN files a fixture under the league's local date, so a 7pm ET
           tip-off sits on the previous day for a visitor in Asia. Widen the
           fetch by a day on each side and keep only the events that land on
           the requested local days — otherwise "Today" misses every match
           that is still being played right now. */
        dates = [shift(from, -1), ...range, shift(to, 1)];
        // prune to real match days so a month view costs ~8 feeds instead of 31
        if (ids.length === 1 && range.length > 1) {
          const cal = await fetchCalendar(ids[0]).catch(() => null);
          if (cal && cal.dates.length) {
            const have = new Set(cal.dates);
            const near = d => {
              const k = ymd(d);
              return have.has(k) || have.has(ymd(shift(d, -1))) || have.has(ymd(shift(d, 1)));
            };
            const hit = dates.filter(near);
            if (hit.length) dates = hit;
          }
        }
      }

      /* The day the reader is looking at comes first, for every competition;
         the ±1 padding days follow. League-major order meant the first cards
         could not appear until two competitions' worth of requests had
         cleared, because each league queued its padding days ahead of the
         next league's real day. Only the range days can produce a visible
         card, so they are what the first wave asks for. */
      const lead = from ? ymd(from) : '';
      const dayOrder = (lead ? [lead] : []).concat(
        dates.map(d => ymd(d)).filter(k => k !== lead));
      const pairs = [];
      dayOrder.forEach(d => ids.forEach(id => pairs.push([id, d])));
      const pathOf = id => {
        const l = leagueById(id);
        return l.sport + '/' + l.path;
      };

      box.innerHTML = window.mcMarkup(FixtureFeedback.loading('Loading fixtures…'));
      $('#list-count').textContent = '';

      /* Nine seconds of spinner is where a reader decides the site is broken.
         Offer a retry without cancelling the requests already in flight —
         when they land the cards replace this line on their own. */
      if (slowTimer) clearTimeout(slowTimer);
      slowTimer = setTimeout(() => {
        const sp = box.querySelector('.loading');
        if (!sp || matches.length) return;
        sp.innerHTML = window.mcMarkup('<span class="spin"></span>Fixtures are taking longer than usual.' +
          '<div data-layout="margin-top-12px"><button class="btn" id="slow-retry" type="button">Retry</button></div>');
        const rb = $('#slow-retry');
        if (rb) rb.onclick = () => load(true);
      }, 9000);

      /* Standings feed the win model on every card, and they are per
         competition — not per day. With seven competitions ticked that is
         half a megabyte of JSON, and firing it alongside the scoreboards put
         it ahead of them in the browser's six-connection queue: the cards
         that actually fill the page were waiting behind tables the reader
         cannot even see yet. Scoreboards go first, standings follow a beat
         later; the cards repaint with the real model when they land. */
      let statsPromise = null;
      const statsFor = () => {
        if (!statsPromise) {
          statsPromise = mapLimit(
            ids.filter(id => leagueById(id).sport === 'soccer'),
            4, id => fetchTeamStats(id), 100
          ).catch(() => []);
        }
        return statsPromise;
      };
      setTimeout(statsFor, 2000);

      /* trim the padding: keep the requested local days, plus anything that is
         on the pitch / court right now whatever day it was filed under. In the
         schedule view the whole month payloads have to be clipped back to the
         remaining season, or the current month would drag in its past days. */
      const schedLo = (view === 'upcoming' && sched && sched.dates.length) ? ymd(sched.dates[0]) : null;
      /* one day of slack at the far end: a 19:30 tip-off on the last match day
         is already tomorrow in any zone east of the venue, and comparing it to
         the venue's last day would drop the season finale */
      const schedHi = (view === 'upcoming' && sched && sched.end)
        ? ymd(shift(strToDate(sched.end), 1)) : null;
      const lo = from ? ymd(from) : schedLo, hi = to ? ymd(to) : schedHi;
      /* Browsing a past day is a results archive — every score has to stay.
         The half-hour exit rule belongs to the home page's live board
         (index-page.js): a date view is a fixture list, so applying it here
         made "Today" quietly lose the afternoon's two finished games while
         still counting them as zero. */
      const isToday = ymd(anchor) === ymd(today);
      const keepEvent = m => {
        if (!lo || !hi) return true;
        const k = dayKey(m);
        /* A match in play stays visible whatever day it was filed under, but
           only while the reader is on today — otherwise the same game showed
           up twice, once under yesterday and once under today. */
        return (k >= lo && k <= hi) || (m.state === 'in' && isToday);
      };

      const seen = new Set();
      const list = [];
      let failed = 0, lastPaint = 0;

      /* Paint whatever has landed so far. With seven competitions ticked a
         cold sweep is ~20 requests; showing cards after the first two beats
         holding a spinner for the whole lot. The final pass replaces the
         array wholesale and drops the provisional probabilities, so nothing
         stale survives. */
      const commit = () => {
        if (!list.length) return;
        matches = sortMatches(list);
        matches.forEach(m => { m._vsKey = P2.voteState(m).key; P2.syncClock(m, null); });
        orderSig = orderKey(matches);
        paint();
      };

      /* A season schedule is ~150 match days for the NBA and every one of them
         is its own request, so the sweep runs wider and without the pause that
         the day/week views use to stay polite — otherwise the reader waits a
         minute for the first month to appear. Batches are painted as they land
         (see commit below), so the page fills top-down. */
      const wide = view === 'upcoming';
      /* One pass over the match days. The season sweep fires eight at a time;
         ESPN answers a burst like that with an empty 200 for a few buckets,
         and an empty bucket is a whole night of games missing from an archive
         that is supposed to be complete — so the misses are collected and
         asked again, twice, at a walking pace. */
      const sweep = async (ps, conc, gap) => {
        const miss = [];
        await mapLimit(ps, conc, async p => {
          const b = await fetchScoreboard(p[0], p[1], force ? { fresh: true } : null);
          if (!b) { miss.push(p); return null; }
          b.forEach(m => {
            if (seen.has(m.id)) return;
            seen.add(m.id);
            m.bucket = p[1];                 // live polling has to re-read the same bucket
            if (keepEvent(m)) list.push(m);
          });
          /* the schedule view repaints a thousand rows, so it refreshes on a
             slower beat than a six-card grid would */
          if (Date.now() - lastPaint > (wide ? 1500 : 400)) { lastPaint = Date.now(); commit(); }
          return b;
        }, gap);
        return miss;
      };

      let missed = null;
      /* Twenty-one competitions and days used to mean twenty-one separate
         handshakes, and the first card had to wait for the first batch of
         four. The server can answer the whole sweep as one streamed response
         (see /api/board), so the cards start landing after the first bucket.
         A forced reload keeps the old path: it wants every bucket re-read
         from ESPN, not served from the warm copy. */
      const canStream = !wide && !force && new Set(pairs.map(p => p[1])).size <= 10;
      const received = new Set();
      if (canStream) {
        const idsByPath = {};
        pairs.forEach(p => { idsByPath[pathOf(p[0])] = p[0]; });
        try {
          await P2.boardFetch(
            pairs.map(p => ({ id: p[0], day: p[1], path: pathOf(p[0]) })),
            o => {
              const id = idsByPath[o.p];
              if (!id) return;
              if (!o.e) return;
              received.add(id + '|' + o.d);
              P2.eventsOf(id, o.e).forEach(m => {
                if (seen.has(m.id)) return;
                seen.add(m.id);
                m.bucket = o.d;
                if (keepEvent(m)) list.push(m);
              });
              /* the very first cards must not wait for the throttle:/n                 by the time the timer allows a repaint the whole board has
                 usually arrived, which is exactly the wait being removed */
              if (!matches.length || Date.now() - lastPaint > 120) { lastPaint = Date.now(); commit(); }
            });
          missed = pairs.filter(p => !received.has(p[0] + '|' + p[1]));
        } catch (e) {
          missed = /board (404|405)\b/.test(e.message) ? null
            : pairs.filter(p => !received.has(p[0] + '|' + p[1]));
        }
      }
      const usedStream = missed !== null;
      if (!missed) missed = await sweep(pairs, wide ? 8 : 4, wide ? 0 : 110);
      for (let round = 0; !usedStream && round < 2 && missed.length; round++) {
        await new Promise(r => setTimeout(r, 700 * (round + 1)));
        missed = await sweep(missed, 2, 260);
      }
      failed = missed.length;

      if (failed && !list.length) {
        box.innerHTML = window.mcMarkup(`<div class="empty">
          <div>The fixtures feed did not respond (${failed} request${failed > 1 ? 's' : ''} failed).</div>
          <div data-layout="font-size-12px-margin-top-6px">ESPN rate-limits bursts — wait a few seconds and try again.</div>
          <div data-layout="margin-top-14px"><button class="btn btn-primary" id="retry-load">Retry</button></div>
        </div>`);
        const rb = $('#retry-load');
        if (rb) rb.onclick = () => load();
        loading = false;
        if (pendingLoad) { pendingLoad = false; load(); }
        return;
      }

      /* The tables only sharpen the percentages on cards that are already on
         screen. Awaiting them here held the finished list back by half a
         megabyte of JSON, so they are applied whenever they land. */
      const myKey = lastFetchKey;
      statsFor().then(stArr => {
        if (lastFetchKey !== myKey) return;
        statsCtx = { stats: Object.assign({}, ...(stArr || []).filter(Boolean)) };
        matches.forEach(m => { delete m._pred; });
        paint();
      }).catch(() => {});

      lastFailed = failed;
      matches = sortMatches(list);
      /* provisional cards were built before the standings arrived and cached a
         neutral model — drop it so the final numbers are the real ones */
      matches.forEach(m => { delete m._pred; m._vsKey = P2.voteState(m).key; P2.syncClock(m, null); });
      orderSig = orderKey(matches);
      lastLiveAt = Date.now();
      render();
      /* the real final-whistle time of a result decides whether it still
         belongs at the front of the list — one extra request per match */
      P2.hydrateEndTimes(matches).then(() => { if (resort()) paint(); }).catch(() => {});
      loadTallies();
    } catch (e) {
      box.innerHTML = window.mcMarkup('<div class="empty" role="alert">Unable to load fixtures. Please check your connection.<br><button class="btn fixture-retry" id="fixture-error-retry" type="button">Try again</button></div>');
      document.getElementById('fixture-error-retry').onclick = () => load(true);
    }
    loading = false;
    clearTimeout(slowTimer);
    /* the last paint happened while the sweep was still running, so the range
       badge is still tagged "so far" — refresh it now that it is complete */
    if (view === 'upcoming') renderDate();
    /* a date picked mid-load finally gets its turn */
    if (pendingLoad) { pendingLoad = false; load(); }
  }

  /* ---------- render ---------- */
  /* A fixture belongs to the calendar day of the place it is played in —
     a 19:00 London kick-off is the 19th in London even though it is already
     the 20th in Shanghai. The day groups therefore use the league's own
     zone, which is also the zone the card prints its kick-off time in. */
  const dayKey = m => dateKeyIn(m.date, tzFor(m.league));

  function sortDay(list) {
    const rank = m => P2.rankMatch(m);
    return list.slice().sort((a, b) => rank(a) - rank(b) || new Date(a.date) - new Date(b.date));
  }

  /* The season schedule is an archive, so a day inside it reads straight down
     the clock: 07:00, 07:30, 08:00 … A "just finished goes first" rule makes
     sense on the live board, but here it shook a twelve-game evening into
     FT / Live / FT blocks. */
  const sortClock = list => list.slice().sort((a, b) => new Date(a.date) - new Date(b.date));

  /* The order of the whole list, not just of one page: a result that has
     just landed sits at the very front, live matches follow, the fixtures
     wait and everything already finished queues up at the back. Only the
     day view is a live list — the wider views are an archive of dates and
     stay in calendar order. */
  function sortMatches(list) {
    if (view !== 'day') return list.slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    return list.slice().sort((a, b) =>
      P2.rankMatch(a) - P2.rankMatch(b) || new Date(a.date) - new Date(b.date));
  }

  /* The list re-orders itself while it is on screen: a match that ends
     jumps to the very front, and a quarter of an hour later it drops back
     to the later pages. The order is therefore re-checked on a timer as
     well as on every poll — otherwise a finished result would sit in
     front of the list for good. */
  let orderSig = '';
  const orderKey = list => list.map(m => m.id).join(',');

  /** true when the order actually changed, so the page knows to redraw */
  function resort() {
    const sorted = sortMatches(matches);
    const sig = orderKey(sorted);
    if (sig === orderSig) return false;
    orderSig = sig;
    matches = sorted;
    return true;
  }

  function dayGroup(k, items, tag) {
    /* "today" is judged in each fixture's own zone, so a group can mix
       competitions but still knows which day it shows */
    const isToday = items.some(m => k === dateKeyIn(new Date(), tzFor(m.league)));
    return `<div class="day-group">
      <div class="day-head">
        <span class="dot-live" data-layout="${isToday ? 'background-var-blue' : 'background-var-txt-3'}" ></span>
        <span data-layout="${isToday ? 'font-weight-800-color-var-blue-2' : 'font-weight-800-color-var-txt'}" >${esc(fmtDateKey(k))}</span>
        <span data-layout="font-size-11-5px-color-var-txt-3">${items.length} match${items.length === 1 ? '' : 'es'}</span>
        ${isToday ? '<span class="m-state st-pre" data-layout="margin-left-4px">Today</span>' : ''}
        ${tag ? `<span class="m-stage" data-layout="margin-left-auto">${esc(tag)}</span>` : ''}
      </div>
      <div class="match-grid">${items.map(m => anyCard(m, statsCtx)).join('')}</div>
    </div>`;
  }

  /* ---------- season schedule ----------
     A whole season does not fit in cards: the NBA alone schedules ~1,100 games
     between October and April, and every card carries a prediction bar and
     three vote buttons. The schedule view therefore draws one compact row per
     fixture — tip-off, the two sides, the pick chips — grouped by month and by
     day. Nothing is capped: if the calendar says the season runs to April,
     every fixture up to April is in the list. The list is paged, though, so the
     reader gets a screenful and a "Next" instead of one endless scroll; a page
     boundary only ever falls between two match days, never inside one. */
  const MONTHN = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const SCHED_PAGE_ROWS = 30;       // target rows per page of the season list

  function schedRow(m) {
    if (!m.versus) return anyCard(m, statsCtx);
    const zone = tzFor(m.league);
    const vs = P2.voteState(m);
    const v = VoteStore.get(m.id);
    const dis = vs.canVote ? '' : ' disabled';
    const lg = leagueById(m.league);
    const draw = !!lg && lg.sport === 'soccer';
    const chip = (k, label) => {
      const p = P2.votePct(v, k);
      return `<button class="vbtn${v.mine === k ? ' on' : ''}" data-pick="${k}"${dis}>${esc(label)}<span class="vpc" data-vpct="${k}">${p == null ? '' : p + '%'}</span></button>`;
    };
    const mark = t => window.TeamBadges.html(t,m.sport);
    const locked = vs.key === 'late';
    return `<div class="srow" data-id="${esc(m.id)}">
      <span class="srow-t"><b>${esc(fmtTimeIn(m.date, zone))}</b><i>${esc(tzAbbr(m.date, zone))}</i></span>
      <span class="srow-tm">
        <span class="th">${mark(m.home)}<span class="nmh" title="${esc(m.home.nm)}">${esc(m.home.nm)}</span></span>
        <i class="srow-v">v</i>
        <span class="ta">${mark(m.away)}<span class="nma" title="${esc(m.away.nm)}">${esc(m.away.nm)}</span></span>
      </span>
      ${(m.state === 'post' || m.state === 'in')
        ? `<span class="srow-res${m.state === 'in' ? ' live' : ''}">
             <b>${esc(m.home.score ?? '-')}<i>–</i>${esc(m.away.score ?? '-')}</b>
             <em>${m.state === 'in' ? 'Live' : 'FT'}</em>
           </span>`
        : locked
        ? `<span class="srow-lock">🔒 Closed</span>`
        : `<span class="vote srow-vote" data-vote="${esc(m.id)}">
             ${chip('h', 'Home')}${draw ? chip('d', 'Draw') : ''}${chip('a', 'Away')}
           </span>`}
      <a class="srow-go" href="match.html?league=${esc(m.league)}&id=${esc(m.id)}&d=${esc(m.bucket || ymd(new Date(m.date)))}" aria-label="Match details">›</a>
    </div>`;
  }

  /* A new page should read from its own first row. On desktop the list is a
     scroll box of its own (its height is pinned to the filter rail), so the
     window is no longer the thing to scroll back. */
  function toListTop() {
    const box = $('#matches');
    if (box && box.scrollHeight > box.clientHeight + 4) { box.scrollTop = 0; return; }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function paintSchedule(all, warn) {
    const box = $('#matches');

    /* flatten the calendar into ordered day groups — the unit a page is allowed
       to break between. Month totals stay whole-month, so a header still tells
       the reader how big the month is rather than how much of it is on screen */
    const byMonth = new Map();
    all.forEach(m => {
      const k = dayKey(m);
      const mo = k.slice(0, 6);
      if (!byMonth.has(mo)) byMonth.set(mo, new Map());
      const days = byMonth.get(mo);
      if (!days.has(k)) days.set(k, []);
      days.get(k).push(m);
    });

    const dayList = [];
    const monthTotal = new Map();
    [...byMonth.keys()].sort().forEach(mo => {
      const days = byMonth.get(mo);
      const dayKeys = [...days.keys()].sort();
      let total = 0;
      dayKeys.forEach(k => {
        const items = sortClock(days.get(k));
        total += items.length;
        dayList.push({ mo, k, items });
      });
      monthTotal.set(mo, { total, dayCount: dayKeys.length });
    });

    /* the span this list really covers, in the zone the clock is drawn in */
    schedSpan = dayList.length
      ? { first: dayList[0].k, last: dayList[dayList.length - 1].k, days: dayList.length }
      : null;

    /* chunk into pages, aiming for SCHED_PAGE_ROWS rows but never splitting a
       match day, and never letting a page straddle two months — a month chip
       has to land on a page that actually opens with that month, not on the
       tail of the one before it */
    const chunks = [];
    let bucket = [], rows = 0;
    dayList.forEach(d => {
      if (bucket.length && d.mo !== bucket[0].mo) {
        chunks.push(bucket); bucket = []; rows = 0;
      }
      bucket.push(d);
      rows += d.items.length;
      if (rows >= SCHED_PAGE_ROWS) { chunks.push(bucket); bucket = []; rows = 0; }
    });
    if (bucket.length) chunks.push(bucket);
    if (!chunks.length) chunks.push([]);

    const pages = chunks.length;

    /* which page each month begins on — the month strip is the schedule's only
       navigation now, and one click replaces a dozen "next"s */
    const monthStart = new Map();
    chunks.forEach((chunk, i) => chunk.forEach(d => {
      if (!monthStart.has(d.mo)) monthStart.set(d.mo, i + 1);
    }));
    /* keep the reader's month while the season trickles in: page numbers shift
       as later match days arrive, a month key does not */
    if (monthJump && monthStart.has(monthJump)) page = monthStart.get(monthJump);

    page = Math.min(Math.max(1, page || 1), pages);
    const slice = chunks[page - 1];
    paintMonthStrip(monthStart, slice.length ? slice[0].mo : null);

    const stages = (sched && sched.stages && sched.stages.length > 1) ? sched.stages : null;
    const parts = [];
    let lastStage = null;
    let curMo = null;

    slice.forEach(d => {
      if (d.mo !== curMo) {
        const t = monthTotal.get(d.mo) || { total: 0, dayCount: 0 };
        if (curMo !== null) parts.push('</section>');
        parts.push(`<section class="sched-month">
        <div class="sched-mhead"><b>${MONTHN[+d.mo.slice(4, 6) - 1]} ${d.mo.slice(0, 4)}</b>
          <span>${t.total} match${t.total === 1 ? '' : 'es'} · ${t.dayCount} match day${t.dayCount === 1 ? '' : 's'}</span></div>`);
        curMo = d.mo;
      }
      const st = stages ? stageFor(d.k, stages) : null;
      const tag = st && st.label && st.label !== lastStage
        ? `<span class="srow-stage">${esc(st.label)}</span>` : '';
      if (st && st.label) lastStage = st.label;
      parts.push(`<div class="srow-day"><b>${esc(fmtDateKey(d.k))}</b>${tag}
        <span>${d.items.length} match${d.items.length === 1 ? '' : 'es'}</span></div>`);
      parts.push(d.items.map(schedRow).join(''));
    });
    if (curMo !== null) parts.push('</section>');

    const onLast = page === pages;
    box.innerHTML = window.mcMarkup(warn + parts.join('') +
      (onLast
        ? `<div class="sched-end">End of the ${esc(lgLabel())} schedule · ${all.length} fixture${all.length === 1 ? '' : 's'}${sched && sched.end ? ` through ${esc(shortCompact(sched.end))}` : ''}</div>`
        : '')
      + P2.pagerHTML(page, pages, all.length));
    P2.bindPager(box, p => { monthJump = null; page = p; paint(); toListTop(); });
    renderDate();     // the range badge follows the days that were just drawn
  }

  /* One chip per month the season actually plays in. A season crosses a single
     new year, so the short month name is unique inside one schedule; the full
     month and its fixture count live in the tooltip. */
  function paintMonthStrip(monthStart, activeMo) {
    const strip = $('#sched-mstrip');
    if (!strip) return;
    const keys = [...monthStart.keys()];
    const on = monthJump && monthStart.has(monthJump) ? monthJump : activeMo;
    strip.innerHTML = window.mcMarkup(keys.map(mo => {
      const mi = +mo.slice(4, 6) - 1;
      return `<button type="button" class="mchip${mo === on ? ' on' : ''}" data-mo="${mo}"
        data-mp="${monthStart.get(mo)}" title="${esc(MONTHN[mi])} ${mo.slice(0, 4)}"
        aria-pressed="${mo === on}">${MONTHN[mi].slice(0, 3)}</button>`;
    }).join(''));
    strip.hidden = keys.length < 2;
    /* on a phone the strip scrolls sideways; centre the month we are on so the
       active chip is never parked off-screen (scrollLeft, not scrollIntoView —
       the latter drags the whole page with it) */
    const onEl = strip.querySelector('.mchip.on');
    if (onEl && strip.scrollWidth > strip.clientWidth) {
      const sr = strip.getBoundingClientRect(), cr = onEl.getBoundingClientRect();
      strip.scrollLeft += (cr.left - sr.left) - (sr.width - cr.width) / 2;
    }
    $$('[data-mp]', strip).forEach(b => b.onclick = () => {
      monthJump = b.dataset.mo;
      page = Number(b.dataset.mp) || 1;
      paint();
      toListTop();
    });
  }

  function render() {
    paint();
    scheduleLive();
    scheduleVoteClock();
  }

  function paint() {
    const box = $('#matches');
    const all = shownMatches();
    /* the month strip belongs to the season schedule only */
    if (view !== 'upcoming') {
      const ms = $('#sched-mstrip');
      if (ms) { ms.hidden = true; ms.innerHTML = window.mcMarkup(''); }
    }
    const lgName = lgLabel();
    paintFilterCounts();

    if (!all.length) {
      /* two very different empty states: nothing came back, or the status
         filter hid everything that did */
      if (matches.length) {
        const what = (STATES.find(s => s[0] === stateFilter) || STATES[0])[1].toLowerCase();
        box.innerHTML = window.mcMarkup(`<div class="empty">
          <div>No ${esc(what)} matches in ${esc(lgName)} for this view.</div>
          <div data-layout="font-size-12px-margin-top-6px">${matches.length} event${matches.length === 1 ? '' : 's'} loaded, all filtered out by status.</div>
          <div data-layout="margin-top-12px"><button class="btn btn-ghost" id="clear-state">Show every status</button></div>
        </div>`);
        const cs = $('#clear-state');
        if (cs) cs.onclick = () => { stateFilter = 'all'; applyFilters(); };
        refreshCount();
        renderSide();
        return;
      }

      box.innerHTML = window.mcMarkup(view === 'upcoming'
        ? `<div class="empty">
             <div>No more scheduled dates for ${esc(lgName)} in this season calendar.</div>
             <div data-layout="font-size-12px-margin-top-6px">Knockout ties appear here as soon as the draw is made.</div>
           </div>`
        : `<div class="empty">
             <div>No ${esc(lgName)} fixtures in this view.</div>
             <div data-layout="font-size-12px-margin-top-6px">Try another date range, or tick more competitions on the left.</div>
             <div id="near" data-layout="margin-top-12px"></div>
           </div>`);
      if (view !== 'upcoming') findNearest();
      refreshCount();
      renderSide();
      return;
    }

    refreshCount();

    const warn = lastFailed
      ? `<div class="warn-bar">⚠️ ${lastFailed} feed${lastFailed === 1 ? '' : 's'} did not respond — some events may be missing.
           <button class="btn btn-ghost" id="retry-soft" data-layout="height-24px-font-size-11-5px-margin-left-8px">Retry</button></div>`
      : '';

    if (view === 'upcoming') {
      /* the season schedule pages by match day, not by six cards, so it keeps
         its own numbering — the card slice below would clamp it to the wrong
         range (1,206 fixtures ÷ 6) */
      paintSchedule(all, warn);
      bindVotes();
      renderSide();
      return;
    }

    /* only the page the reader is on is rendered — six cards at a time */
    const sl = P2.pageSlice(all, page);
    page = sl.page;
    const list = sl.items;
    const pages = sl.pages;

    if (view === 'day') {
      box.innerHTML = window.mcMarkup(warn + `<div class="match-grid">${sortDay(list).map(m => anyCard(m, statsCtx)).join('')}</div>`
        + P2.pagerHTML(page, pages, all.length));
      const rs = $('#retry-soft');
      if (rs) rs.onclick = () => load();
      P2.bindPager(box, p => { page = p; paint(); toListTop(); });
      bindVotes(); renderSide();
      return;
    }

    const groups = new Map();
    list.forEach(m => {
      const k = dayKey(m);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(m);
    });
    const keys = Array.from(groups.keys()).sort();
    const maxCards = 150;
    let shown = 0;
    const parts = [];
    // stage sections are only meaningful when the calendar exposes more than one
    const useStages = view === 'upcoming' && sched && sched.stages.length > 1;
    const stageLabelOf = k => {
      const s = useStages ? stageFor(k, sched.stages) : null;
      return s ? s.label : '';
    };
    let curStage = null, opened = false;

    for (const k of keys) {
      if (shown >= maxCards) break;
      const items = sortDay(groups.get(k)).slice(0, maxCards - shown);
      shown += items.length;

      if (useStages) {
        const lbl = stageLabelOf(k) || 'Other rounds';
        if (lbl !== curStage) {
          if (opened) parts.push('</div>');
          const st = stageFor(k, sched.stages);
          const days = keys.filter(x => (stageLabelOf(x) || 'Other rounds') === lbl).length;
          parts.push(`<div class="stage-block">
            <div class="stage-head">
              <span class="stage-name">${esc(lbl)}</span>
              ${st && st.detail ? `<span class="stage-when">${esc(st.detail)}</span>` : ''}
              <span class="stage-days">${days} match day${days === 1 ? '' : 's'}</span>
            </div>`);
          opened = true; curStage = lbl;
        }
      }

      parts.push(dayGroup(k, items, ''));
    }
    if (opened) parts.push('</div>');

    let tail = '';
    if (view === 'upcoming' && sched && sched.remain > 0) {
      tail = `<div data-layout="text-align-center-margin-8px-0-4px">
        <button class="btn btn-ghost" id="sched-more">Load ${Math.min(sched.remain, SCHED_STEP)} more match days →</button>
        <div data-layout="font-size-11-5px-color-var-txt-3-margin-top-8px">${sched.remain} match day${sched.remain === 1 ? '' : 's'} left before ${esc(shortCompact(sched.end) || 'season end')}</div>
      </div>`;
    }

    box.innerHTML = window.mcMarkup(warn + parts.join('') + tail + P2.pagerHTML(page, pages, all.length));
    const rs2 = $('#retry-soft');
    if (rs2) rs2.onclick = () => load();
    const more = $('#sched-more');
    if (more) more.onclick = () => { schedCap += SCHED_STEP; load(); };
    P2.bindPager(box, p => { page = p; paint(); toListTop(); });

    bindVotes();
    renderSide();
  }

  /* ---------- live scores --------------------------------------------------
     ESPN rewrites a scoreboard roughly every 15 seconds while a game is in
     play, so an open tab can follow the match without reloading. Only the
     days that hold a live or imminent fixture are polled, and the affected
     cards are patched in place — a full repaint would jump the scroll
     position and drop the hover state of whatever the visitor is reading.
  ------------------------------------------------------------------------ */
  function stampLive(live) {
    window.__scoreSync={ok:!lastLiveFailed,at:lastLiveAt,pending:false};window.ExperienceSync?.set('scores',window.__scoreSync);
    const el = $('#live-stamp');
    if (!el) return;
    if (lastLiveFailed) {
      el.hidden = false;
      el.className = 'live-stamp warn';
      el.innerHTML = window.mcMarkup(`⚠ Score refresh failed (${lastLiveFailures} feed${lastLiveFailures === 1 ? '' : 's'}). Scores may be out of date. <button id="live-score-retry" type="button" class="btn btn-ghost" data-layout="height-24px-padding-0-8px-font-size-11px-margin-left-6px">Retry</button>`);
      const retry = $('#live-score-retry');
      if (retry) retry.onclick = () => tickLive();
      return;
    }
    el.hidden = true;
    el.replaceChildren();
  }

  function refreshCount() {
    const list = shownMatches();
    const live = list.filter(m => m.state === 'in').length;
    const done = list.filter(m => m.state === 'post').length;
    const pre = list.filter(m => m.state === 'pre').length;
    const open = list.filter(m => m.versus && m.state === 'pre' && P2.voteState(m).canVote).length;
    $('#list-count').textContent =
      `${list.length} match${list.length === 1 ? '' : 'es'} · ` +
      (live ? `${live} live · ` : '') +
      `${done} finished · ${pre} upcoming` +
      (open ? ` · ${open} open for prediction` : '') +
      ` · ${tzPrefLabel()}`;
    stampLive(live);
  }

  /** the days worth polling: live right now, or kicking off within 30 min */
  let liveTargetCursor = 0;
  function liveTargets(advance = false) {
    const now = Date.now();
    const out = [], seen = new Set();
    matches.forEach(m => {
      if (!m.versus) return;
      const t = new Date(m.date).getTime();
      const hot = P2.needsScoreRefresh(m) ||
        (m.state === 'pre' && t - now <= 30 * 60000 && t - now >= -86400000);
      if (!hot) return;
      /* poll the bucket the event was filed under, not its local date */
      const b = m.bucket || dateKeyIn(m.date, tzVenue(m.league));
      const k = m.league + '|' + b;
      if (seen.has(k)) return;
      seen.add(k);
      out.push([m.league, b]);
    });
    if (!out.length) return out;
    const batch = Array.from({ length: Math.min(4, out.length) }, (_, i) => out[(liveTargetCursor + i) % out.length]);
    if (advance) liveTargetCursor = (liveTargetCursor + batch.length) % out.length;
    const visible = P2.visibleScoreTargets(out, matches);
    return visible.concat(batch.filter(p => !visible.some(v => v[0] === p[0] && v[1] === p[1])));
  }

  function repaint(list) {
    list.forEach(m => {
      /* the schedule view draws rows, so a card would break the layout */
      const sel = view === 'upcoming' ? `.srow[data-id="${m.id}"]` : `.match[data-id="${m.id}"]`;
      const el = $(sel);
      if (!el) return;
      const tmp = document.createElement('div');
      tmp.innerHTML = window.mcMarkup(view === 'upcoming' ? schedRow(m) : anyCard(m, statsCtx));
      const node = tmp.firstElementChild;
      if (node) el.replaceWith(node);
      m._vsKey = P2.voteState(m).key;
    });
    bindVotes();
    refreshCount();
    renderSide();
  }

  /* ------------------------------------------------------------------
     the 60-minute prediction window is driven by wall-clock time, not by
     scoreboard data. A light local timer keeps the cards in sync so a pick
     unlocks the minute it opens, even when nothing else is being polled.
     ------------------------------------------------------------------ */
  let voteClock = null;

  function nearWindow() {
    const now = Date.now();
    return matches.some(m => {
      if (!m.versus || m.state !== 'pre') return false;
      const t = new Date(m.date).getTime() - now;
      return t > -2 * 60000 && t <= (70 * 60000);
    });
  }

  function syncVoteWindow() {
    const dirty = [];
    matches.forEach(m => {
      if (!m.versus) return;
      const vs = P2.voteState(m);
      if (m._vsKey !== vs.key) { m._vsKey = vs.key; dirty.push(m); }
      else if (vs.key === 'open') {
        const sp = $(`[data-vsclock="${m.id}"]`);
        if (sp) sp.textContent = vs.msg;
      }
    });
    if (dirty.length) repaint(Array.from(new Set(dirty)));
  }

  function scheduleVoteClock() {
    clearTimeout(voteClock);
    if (P2.OFFLINE || document.hidden) return;
    if (!nearWindow()) return;
    voteClock = setTimeout(() => {
      if (document.hidden) return;
      syncVoteWindow();
      refreshCount();                              // pick count in the toolbar
      scheduleVoteClock();
    }, 15000);
  }

  async function tickLive() {
    clearTimeout(liveTimer);
    if (P2.OFFLINE || loading || document.hidden || !matches.length) { scheduleLive(); return; }

    syncVoteWindow();                              // may unlock cards before any fetch
    scheduleVoteClock();

    /* A date view keeps every fixture filed under that day. The half-hour
       exit rule only guarded the live board, and here it was steadily
       deleting the day's results one by one while the reader watched. */

    const targets = liveTargets(true);
    if (!targets.length) { refreshCount(); scheduleLive(); return; }

    const boards = await mapLimit(targets, 2,
      p => fetchScoreboard(p[0], p[1], { fresh: true }).catch(() => null), 150);
    const byId = new Map();
    boards.forEach(b => (b || []).forEach(x => byId.set(String(x.id), x)));

    /* the "1-0" under a team name is a season record, and it moves when
       that team wins somewhere else — so the whole league's current match
       day is read as well, not just the fixtures on screen */
    boards.forEach(b => { if (b) P2.absorbRecords(b); });
    P2.refreshTeamRecords(matches).catch(() => {});

    const dirty = [];
    let stateFilterChanged = false;
    const flashes = [];
    matches.forEach(m => {
      const n = byId.get(String(m.id));
      if (!n) return;

      /* remember the state before the update — the pause test needs both
         the old reading and the new one */
      const wasPaused = P2.isPaused(m);
      const prevSecs = m.clockSecs;
      const prevState = m.state, prevCompleted = m.completed, prevText = m.statusText, prevName = m.statusName;
      const prevPeriod = m.period, prevHome = m.home.score, prevAway = m.away.score;
      const prevHRec = m.home.record, prevARec = m.away.record;
      const prevHShoot = m.home.shootoutScore, prevAShoot = m.away.shootoutScore;

      const dh = P2.scoreDelta(m.home.score, n.home.score);
      const da = P2.scoreDelta(m.away.score, n.away.score);

      m.state = n.state;
      m.completed = n.completed;
      if (prevState !== m.state && stateFilter !== 'all') stateFilterChanged = true;
      /* the moment it turns Final is what the half hour counts from */
      if (prevState !== 'post' && m.state === 'post') {
        P2.noteFinal(m);
        /* the real final whistle decides how long the result stays at the
           front — one extra request, once per match */
        P2.fetchMatchEnd(m).then(() => { if (resort()) paint(); }).catch(() => {});
      }
      m.statusText = n.statusText;
      m.statusName = n.statusName;
      m.statusDetail = n.statusDetail;
      m.clock = n.clock;
      m.period = n.period;
      /* the clock is re-anchored on every poll, even when nothing else
         moved — a clock that stops ticking is the only trace a timeout
         leaves in the feed */
      P2.syncClock(m, prevSecs);
      m.home.score = n.home.score;
      m.away.score = n.away.score;
      m.home.shootoutScore = n.home.shootoutScore;
      m.away.shootoutScore = n.away.shootoutScore;
      m.home.winner = n.home.winner;
      m.away.winner = n.away.winner;
      /* the season record can change without the score changing */
      const recMoved = P2.refreshMatchRecord(m);
      /* the model reads the record, so a new one means a new probability */
      if (recMoved) m._pred = null;

      const moved = prevState !== m.state || prevCompleted !== m.completed || prevHome !== m.home.score ||
        prevAway !== m.away.score || prevText !== m.statusText ||
        prevName !== m.statusName || prevPeriod !== m.period ||
        prevHShoot !== m.home.shootoutScore || prevAShoot !== m.away.shootoutScore ||
        prevHRec !== m.home.record || prevARec !== m.away.record ||
        wasPaused !== P2.isPaused(m);
      if (!moved) return;

      if (dh > 0) flashes.push({ id: m.id, side: 'home', delta: dh });
      if (da > 0) flashes.push({ id: m.id, side: 'away', delta: da });
      dirty.push(m);
    });

    /* a state flip also moves the prediction window (pre → live closes it) */
    matches.forEach(m => {
      if (!m.versus) return;
      const key = P2.voteState(m).key;
      if (m._vsKey !== key) { m._vsKey = key; dirty.push(m); }
    });

    lastLiveFailures = boards.filter(b => !b).length;
    lastLiveFailed = lastLiveFailures > 0;
    if (boards.some(Boolean)) lastLiveAt = Date.now();
    stampLive(matches.filter(m => m.state === 'in').length);
    /* a result that has just ended jumps to the front of the list, so the
       order is checked before the cards are patched — a changed order
       means the page is redrawn anyway */
    if (resort() || stateFilterChanged) paint();
    else if (dirty.length) repaint(Array.from(new Set(dirty)));
    else refreshCount();

    /* the cards were just rebuilt, so fire the goal effect on the new nodes */
    flashes.forEach(f => P2.scoreFlash($(`.match[data-id="${f.id}"]`), f.side, f.delta));

    scheduleLive();
  }

  function scheduleLive() {
    clearTimeout(liveTimer);
    if (P2.OFFLINE) return;                       // snapshot build: nothing to poll
    const live = matches.some(m => m.state === 'in');
    const soon = liveTargets().length > 0;
    const delay = live || soon ? Math.round(P2.Cfg.pollSec() * 1000) : 90000;
    liveTimer = setTimeout(tickLive, delay);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(liveTimer); return; }
    tickLive();                                   // tab back in focus — score is stale
  });

  /* the game clock walks once a second; polls only re-anchor it */
  let orderTick = 0;
  setInterval(() => {
    if (!matches.length) return;
    P2.tickClockLabels(matches);
    /* the pick countdown drifts by the minute even with nothing fetched */
    P2.tickVoteClocks(matches);
    /* the front window of a finished match runs out on its own, so the
       order is re-checked on a timer — not only when a score arrives */
    if (++orderTick % 5 === 0 && resort()) paint();
  }, 1000);

  async function findNearest() {const near=$('#near');if(!near)return;const ids=idsToFetch(),date=ymd(anchor);near.innerHTML=window.mcMarkup('<span role="status">Looking for the next match day…</span>');try{const next=await FixtureFeedback.nextMatch(ids,date);if(!near.isConnected||ymd(anchor)!==date)return;if(!next){near.innerHTML=window.mcMarkup('<span>No later fixtures have been confirmed in the available calendar. Try another competition.</span>');return;}near.innerHTML=window.mcMarkup('<button class="btn btn-primary" id="goto-near">Next match day: '+esc(fmtDateKey(next.date))+' · '+next.count+' matches</button>');$('#goto-near').onclick=()=>{anchor=new Date(+next.date.slice(0,4),+next.date.slice(4,6)-1,+next.date.slice(6,8));stateFilter='all';page=1;syncUrl();renderDate();load();};}catch{if(near.isConnected)near.textContent='Unable to check the next match day. Please try another date.';}}

  /* ---------- community tallies ----------
     Vote counts come from the cloud database, so they refresh on their own
     beat. One batched RPC covers every card on the page, which makes a
     short interval cheap — 15s keeps the numbers moving without turning
     the page into a polling exercise. Only the numbers are patched in
     place: repainting a whole card would drop the hover state and swallow
     a click that lands while the tally is in flight. Hidden tabs back off. */
  const TALLY_MS = 15000;
  const TALLY_HIDDEN_MS = 60000;
  let tallyTimer = null;
  let tallyBusy = false;

  async function loadTallies(delay) {
    clearTimeout(tallyTimer);
    if (document.hidden || !VoteStore.remote) {
      if (VoteStore.remote) tallyTimer = setTimeout(() => loadTallies(), TALLY_HIDDEN_MS);
      return;
    }
    const list = matches.filter(m => m.versus);
    if (!list.length) return;
    if (tallyBusy) { tallyTimer = setTimeout(() => loadTallies(), TALLY_MS); return; }

    tallyBusy = true;
    const ids = list.map(m => m.id);
    let touched = 0;
    let ok = true;
    /* A season schedule carries ~1,000 fixtures. One RPC with 1,000 ids is a
       payload nobody needs, so the tallies go out in batches and each batch is
       patched into the rows as soon as it lands — the top of the list is
       already live while the tail is still in flight. */
    const CHUNK = 250;
    for (let i = 0; i < ids.length && ok; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      try { ok = await VoteStore.hydrate(part); } catch (e) { ok = false; }
      if (!ok) break;
      part.forEach((id, j) => {
        const m = list[i + j];
        const v = VoteStore.get(id);
        const el = document.querySelector(`[data-id="${id}"]`);
        if (!el) return;
        if (P2.paintVoteNumbers(el, v)) touched++;
        if (m) m._vsKey = P2.voteState(m).key;
      });
    }
    tallyBusy = false;

    if (touched) bindVotes();
    tallyTimer = setTimeout(() => loadTallies(), TALLY_MS);
  }

  function bindVotes() {
    $$('.vote[data-vote]').forEach(g => {
      g.querySelectorAll('.vbtn').forEach(b => {
        if (b.disabled) return;
        b.onclick = async (ev) => {
          ev.stopPropagation();
          if (b.dataset.busy) return;
          const id = g.dataset.vote;
          const m = matches.find(x => String(x.id) === String(id));
          b.dataset.busy = '1';
          /* the hosted relay answers in ~0.4s, so the pick is painted the
             moment it is clicked; a failed write repaints the card from the
             stored ballot, which puts the old selection back */
          g.querySelectorAll('.vbtn').forEach(x => x.classList.toggle('on', x === b));
          const r = await VoteStore.vote(id, b.dataset.pick,
            {
              league: m && m.league, kickoff: m && m.date,
              home: m && m.home && m.home.nm, away: m && m.away && m.away.nm
            });
          delete b.dataset.busy;
          if (!r.ok) {
            if (m) repaint([m]); else render();
            if (!r.silent) toast(P2.voteError(r.reason));
            return;
          }
          toast('Prediction saved');
          if (m) repaint([m]); else render();
          loadMyRecord();
        };
      });
    });
  }

  /* ---------- sidebar ---------- */
  /* the "My predictions" card: one summary line from the cloud record
     (all-time, across every match the voter ever picked) plus a compact
     one-row-per-pick list limited to what is on screen — people predict
     many matches, so the card must stay scannable. No points, no rank:
     the reward is the discount code, nothing is scored here. */
  let serverPicks = [];

  async function loadMyRecord() {
    if (window.ArenaPredictions) { window.ArenaPredictions.paintSidebar(); return; }
    const box = $('#my-record');
    /* Hold the client in a local: the very first call can be answered 501
       ("cloud off") and cloud.js then clears VoteStore.remote while this is
       awaiting — reading it again after the await used to throw on null. */
    const remote = VoteStore.remote;
    if (!box || !remote || !remote.record) return;
    let rec = null;
    try { rec = await remote.record(); }
    catch (e) { /* quiet: the record line never blocks the page */ }
    /* the ballot rows are the real list; the record is only the fallback for
       a build that cannot read them */
    if (remote.myPicks) {
      try { serverPicks = (await remote.myPicks()) || []; }
      catch (e) { serverPicks = []; }
    }
    renderSide(rec);
    /* a finished match is judged from its score right away — waiting for the
       console to settle it would leave every row on "awaited" for days */
    hydratePickScores(serverPicks).then(ok => { if (ok) renderSide(rec); });
  }

  /* ---------- clear my predictions ----------
     Two halves have to agree: the server owns the ballots (and refuses to
     touch a settled match or one inside the 30-minute lock window), while
     localStorage owns the "you voted" marks the cards render. Clearing only
     one of them would leave the reader looking at a card that still counts
     their old pick, so both go together and the tallies are re-read after.
     No confirmation prompt: pressing "Clear all" is the decision. Nothing
     here is destructive in the sense that matters — a match that already
     kicked off or finished keeps its ballot, every other pick can simply be
     made again, and the toast reports how many went. */
  async function clearMyPredictions() {
    const btn = $('#mp-clear');
    const remote = VoteStore.remote;
    const local = VoteStore._read();
    const localCount = Object.keys(local).length;
    if (!localCount && !remote) return;

    if (btn) { btn.disabled = true; btn.textContent = 'Clearing…'; }
    let deleted = 0;
    try {
      if (remote && remote.clear) {
        const r = await remote.clear();
        deleted = Number(r && r.deleted) || 0;
      }
      /* the local marks go regardless of what the server removed — the
         reader asked to be rid of them, and a locked match is listed as
         "kept" in the toast anyway */
      const n = VoteStore.forget();
      const ids = matches.map(m => m.id);
      if (ids.length) { try { await VoteStore.hydrate(ids); } catch (e) {} }
      renderSide();
      loadMyRecord();
      repaint(matches);
      const msg = deleted
        ? `Cleared ${deleted} prediction${deleted === 1 ? '' : 's'}`
        : n
          ? `Cleared ${n} local prediction${n === 1 ? '' : 's'}`
          : `Nothing cleared — picks are locked once the match kicks off`;
      toast(msg);
    } catch (e) {
      toast('Could not clear predictions — please retry');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Clear all'; }
    }
  }

  const mpClear = $('#mp-clear');
  if (mpClear) mpClear.onclick = clearMyPredictions;

  /* the same action sits in the top-bar drop-down on every page. When it is
     used from here the cards and the sidebar have to follow it, otherwise the
     list still shows picks the server just dropped */
  document.addEventListener('p2:cleared', () => {
    if (!matches.length) return;
    const ids = matches.filter(m => m.versus).map(m => m.id);
    loadMyRecord();
    const done = () => repaint(matches);
    if (ids.length) VoteStore.hydrate(ids).then(done, done); else done();
  });

  function renderSide(rec) {
    const onScreen = new Map();
    matches.forEach(m => { if (m.versus) onScreen.set(String(m.id), m); });

    /* Rows come from the server, not from whatever happens to be on screen.
       A pick made two days ago is still this reader's prediction, and the old
       "No predictions for this day — 2 elsewhere" line answered nothing: the
       card exists precisely to say how those picks went. Local marks top the
       list up for a ballot this browser cast that the server has not
       returned yet. */
    const rows = [];
    const seen = new Set();
    serverPicks.forEach(p => {
      const id = String(p.match_id);
      seen.add(id);
      const m = onScreen.get(id) || null;
      rows.push({
        id,
        pick: p.pick,
        league: p.league || (m && m.league) || null,
        kickoff: p.kickoff || (m && m.date) || null,
        home: (m && m.home && m.home.nm) || p.home || null,
        away: (m && m.away && m.away.nm) || p.away || null,
        settled: !!p.settled,
        hit: p.hit,
        onScreen: !!m,
        _sc: m ? { hs: m.home.score, as: m.away.score, state: m.state } : (p._sc || null)
      });
    });
    matches.forEach(m => {
      if (!m.versus) return;
      const v = VoteStore.get(m.id);
      if (!v.mine || seen.has(String(m.id))) return;
      seen.add(String(m.id));
      rows.push({
        id: String(m.id), pick: v.mine, league: m.league, kickoff: m.date,
        home: m.home && m.home.nm, away: m.away && m.away.nm,
        settled: false, hit: null, onScreen: true,
        _sc: { hs: m.home.score, as: m.away.score, state: m.state }
      });
    });

    /* the day being browsed first, everything else newest first */
    const at = r => (r.kickoff ? new Date(r.kickoff).getTime() : 0);
    rows.sort((a, b) => (b.onScreen ? 1 : 0) - (a.onScreen ? 1 : 0) || at(b) - at(a));

    let hit = 0, miss = 0, liveN = 0, waitN = 0, openN = 0;
    rows.forEach(r => {
      r._v = pickVerdict(r);
      if (r._v === 'hit') hit += 1;
      else if (r._v === 'miss') miss += 1;
      else if (r._v === 'live') liveN += 1;
      else if (r._v === 'pending') waitN += 1;
      else openN += 1;
    });

    /* the summary counts exactly what the rows show — the official record is
       only the fallback for a build with no ballot list */
    const recBox = $('#my-record');
    if (recBox) {
      const total = rows.length ||
        ((rec && ((rec.wins || 0) + (rec.losses || 0) + (rec.pending || 0))) || 0);
      const bits = [`<b>${total}</b> pick${total === 1 ? '' : 's'}`];
      if (hit) bits.push(`<b class="side-hit">${hit} hit</b>`);
      if (miss) bits.push(`<b class="side-miss">${miss} miss</b>`);
      if (liveN) bits.push(`${liveN} live`);
      if (waitN) bits.push(`${waitN} awaiting result`);
      if (openN) bits.push(`${openN} open`);
      recBox.innerHTML = window.mcMarkup(total ? bits.join(' · ') : '');
      recBox.title = 'Verdicts follow the final score — the shop settles discount codes separately';
    }

    const mv = $('#my-votes');
    const openPicks = serverPicks.filter(p => !p.settled).length;
    /* a pick inside the 30-minute lock window, or one whose match already
       kicked off, is still "open" but the server will not delete it — counting
       it would light up a button that ends in "Cleared 0 predictions" */
    const clearablePicks = serverPicks.filter(p => !p.settled && !pickLocked(p)).length;

    /* the button has to work whenever there is a ballot to remove — on this
       device or, failing that, on the server for the same voter */
    const cb = $('#mp-clear');
    if (cb) {
      const held = Object.keys(VoteStore._read()).length;
      const n = Math.max(held, clearablePicks);
      cb.disabled = !n;
      cb.title = held
        ? `Remove all ${held} prediction${held === 1 ? '' : 's'} made on this device`
        : clearablePicks
        ? `Remove all ${clearablePicks} open prediction${clearablePicks === 1 ? '' : 's'} saved on the server`
        : openPicks
        ? 'Picks are locked — a match cannot be withdrawn once it has kicked off'
        : 'No predictions yet';
    }

    if (!rows.length) {
      mv.innerHTML = window.mcMarkup(`No predictions yet — open a match to place yours`);
    } else {
      /* Every pick goes in and the card scrolls (.side-picks). The old list
         stopped at six rows and printed "N more in My Predictions", which left
         a reader with a long ballot reading a truncated list in the one place
         that is supposed to show the whole record — and the card still grew
         with the history it declined to print. The count line above the list
         already states the total, so nothing here is hidden. */
      const keepTop = mv.scrollTop;
      mv.innerHTML = window.mcMarkup(rows.map(r => {
        const pick = r.pick === 'h' ? 'Home win' : r.pick === 'a' ? 'Away win' : 'Draw';
        /* the sub-line follows the reader's calendar, like the kick-off time
           beside it — the day in the *link* stays the competition's own, which
           is what the fixture page files it under */
        const zone = tzFor(r.league);
        const day = r.kickoff ? fmtDateIn(r.kickoff, zone).split(',')[0] : '';
        const tail = r._v === 'hit' ? `<span class="w">✓</span>`
          : r._v === 'miss' ? `<span class="l">✗</span>`
          : r._v === 'live' ? `<span class="st-live">LIVE</span>`
          : r._v === 'pending' ? `<span class="st-when">awaiting</span>`
          : `<span class="st-when">${esc(r.kickoff ? fmtTimeIn(r.kickoff, zone) : '')}</span>`;
        /* the row opens the fixture: a reader checking a call wants the score,
           the model's line and their pick on one page, not a dead label */
        const href = pickHref({ league: r.league, match_id: r.id, kickoff: r.kickoff });
        const inner = `<span class="st-body">
            <span class="st-teams"><i class="ha h">H</i> ${esc(r.home || '—')}
              <span class="st-vs">vs</span>
              <i class="ha a">A</i> ${esc(r.away || '—')}</span>
            <span class="st-sub">${esc(day)} · ${pick}</span>
          </span>
          ${tail}`;
        return href ? `<a class="streak" href="${esc(href)}">${inner}</a>`
          : `<div class="streak">${inner}</div>`;
      }).join(''));
      /* a refresh mid-scroll must not throw the reader back to the top */
      mv.scrollTop = keepTop;
    }


  }

  /* ---------- boot ---------- */
  $('#coverage-line').textContent = 'Football, basketball, NFL & NCAA and baseball — fixtures and predictions';
  /* a bookmarked Schedule / Month link has to start on a single competition,
     otherwise the first paint is just the "one at a time" notice */
  if ((view === 'month' || view === 'upcoming') && selIds().length > 1) {
    selected = new Set([selIds().includes('nba') ? 'nba' : selIds()[0]]);
  }
  renderFilters();
  renderDate();
  syncUrl();
  /* The first visit reads what the server already holds. Asking for a forced
     refresh here meant every one of the twenty feeds was a guaranteed cache
     miss — and on the published host, where ESPN throttles a datacenter
     address, that is twenty cold calls answered with empty bodies and
     retried: "Loading fixtures…" for twenty-eight seconds. The scores a
     reader sees are at most a couple of minutes old on arrival, and any match
     in play is re-read by the live poller straight away, so nothing on the
     board stays wrong for longer than one tick. Refresh still forces. */
  load();
  loadMyRecord();
  setInterval(loadMyRecord, 5 * 60 * 1000);

  /* ---------- matching column heights ----------
     The fixture column is clipped to the filter rail (see theme.css). The rail
     is as tall as its content — six soccer leagues folded out is a lot taller
     than one — so the number cannot be written in CSS: it is measured here and
     published as --rail-h. A floor of 520px keeps the list usable when the
     reader has folded every group away, and the viewport ceiling stops the
     column from growing past the sticky rail's own cap. */
  (function feedHeight() {
    const layout = document.querySelector('.sports-layout');
    const rail = document.getElementById('filters');
    if (!layout || !rail) return;
    let last = '';
    const apply = () => {
      if (getComputedStyle(rail).display === 'none') {
        if (last) { layout.style.removeProperty('--rail-h'); last = ''; }
        return;
      }
      const raw = rail.getBoundingClientRect().height;
      if (raw < 40) return;                       // not laid out yet
      const h = Math.round(Math.max(520, Math.min(raw, window.innerHeight - 24)));
      const css = h + 'px';
      if (css !== last) { layout.style.setProperty('--rail-h', css); last = css; }
    };
    apply();
    if (window.ResizeObserver) new ResizeObserver(apply).observe(rail);
    window.addEventListener('resize', apply);
    /* folding a competition group changes the rail without resizing the window */
    const fold = document.getElementById('f-leagues');
    if (fold) fold.addEventListener('click', () => setTimeout(apply, 220));
    const done = document.getElementById('f-done');
    if (done) done.addEventListener('click', () => setTimeout(apply, 260));
  })();

  /* the reader picked a different time zone — the kick-off times, the day
     groups and the counters all have to be redrawn */
  window.addEventListener('p2pah:tz', () => {
    const wasToday = ymd(anchor) === ymd(today);
    today = todayInCalendarZone();
    if (wasToday) { anchor = new Date(today); page = 1; syncUrl(); }
    renderDate();
    if (matches.length) paint();
    renderSide();
    load();
  });

  /* the database behind the ballot is off (first RPC answered 501) — the
     cards and the rail lose their live buttons and say why */
  window.addEventListener('p2pah:votingoff', () => {
    if (matches.length) paint();
    renderSide();
  });

  /* the rail only scrolls when it cannot show all seven cells, so whether the
     selected day needs centring depends on the width — a rotation or a window
     resize has to re-run that measurement */
  window.addEventListener('resize', () => {
    if (view === 'day' || view === 'week') paintDayRail();
  });
})();
