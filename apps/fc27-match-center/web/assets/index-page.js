/* Home page: fixture highlights (match coverage only — no marketplace) */
(function () {
  const { $, $$, esc, fetchScoreboard, boardFetch, eventsOf, fetchTeamStats, predict, VoteStore, matchCard, toast, mapLimit,
    voteState, voteError, leagueById, leaguesBySport } = P2;

  const ymd = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

  let cur = [];                      // matches currently on screen
  let all = [];                     // every match in the next few days
  const statsByLeague = new Map();
  let liveTimer = null;
  let page = 1;                     // the list is paged, six matches at a time
  let feedFailures = 0;             // buckets that still failed after one retry

  /* ---------- sport category filter ----------
     A row of chips under the section header narrows the board to one sport.
     Football leads the FC 27 focused homepage; other sports remain available.
     Soccer is special: it carries a drop-down so a visitor can drill from
     "Soccer" down to one league (Premier League, LaLiga, …). */
  const CATS = [
    { id: 'soccer',     icon: '⚽', name: 'Football',   test: m => m.sport === 'soccer', dropdown: true },
    { id: 'basketball', icon: '🏀', name: 'Basketball', test: m => m.sport === 'basketball' },
    { id: 'football',   icon: '🏈', name: 'NFL & NCAA', test: m => m.sport === 'football', dropdown: true },
    { id: 'baseball',   icon: '⚾', name: 'Baseball',   test: m => m.sport === 'baseball' }
  ];
  /* The catch-all chip is gone: the row now only names real sports, and tapping
     the sport that is already on clears the filter (see the chip handler), so
     there is still a way back to the whole board. */
  let catFilter = 'soccer';             // "all" means no sport filter at all, no chip for it
  let leagueFilter = null;           // a specific league picked from a chip's drop-down, else null
  let dropOpen = false;              // is a league drop-down open right now

  let statusFilter='all', teamQuery='', mineOnly=false;
  try {
    const v=JSON.parse(localStorage.getItem('p2.home.filters'));
    if(v){
      if(CATS.some(c=>c.id===v.cat)||v.cat==='all')catFilter=v.cat;
      if(v.league&&leagueById(v.league)?.sport===catFilter)leagueFilter=v.league;
      if(['all','in','pre','post'].includes(v.status))statusFilter=v.status;
      teamQuery=typeof v.query==='string'?v.query.slice(0,100):'';
      mineOnly=v.mine===true;
    }
  }catch{}
  const searchText=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]+/g,' ').trim();
  function matchingTeam(m){const words=searchText(teamQuery).split(/\s+/).filter(Boolean),text=searchText([m.home.nm,m.away.nm,m.home.ab,m.away.ab].join(' '));return words.every(word=>text.includes(word));}
  function myPickKeys(){const state=window.ArenaStore?.read();return new Set(state?.verified?(state.picks||[]).map(p=>p.league+'|'+String(p.id)):[]);}
  function syncFilterControls(){
    const pop=document.querySelector('.fixture-filter-popover');if(!pop)return;
    pop.querySelectorAll('[data-state]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.state===statusFilter)));
    const input=pop.querySelector('[type=search]');if(input.value!==teamQuery)input.value=teamQuery;
    pop.querySelector('[type=checkbox]').checked=mineOnly;
    const count=Number(statusFilter!=='all')+Number(!!teamQuery)+Number(mineOnly);
    pop.querySelector('summary').textContent='Filters'+(count?' · '+count:'');
  }
  function mountFilters(){
    const heading=document.querySelector('#hot .sec-head');if(!heading)return;
    const pop=document.createElement('details');pop.className='fixture-filter-popover';
    pop.innerHTML=window.mcMarkup('<summary>Filters</summary><div class="fixture-tools"><div class="fixture-states" role="group" aria-label="Match status">'+[['all','All'],['in','Live'],['pre','Upcoming'],['post','Finished']].map(([v,t])=>'<button type="button" data-state="'+v+'">'+t+'</button>').join('')+'</div><input type="search" aria-label="Search teams" placeholder="Search teams" maxlength="100"><label><input type="checkbox"> My picks</label><button type="button" class="btn btn-ghost" data-reset-filters>Clear filters</button><span class="fixture-freshness" role="status"></span><a class="fixture-schedule-shortcut" href="sports.html">Full schedule →</a></div>');
    heading.append(pop);syncFilterControls();
    const changed=()=>{page=1;paint();};
    pop.querySelectorAll('[data-state]').forEach(b=>b.onclick=()=>{statusFilter=b.dataset.state;changed();});
    pop.querySelector('[type=search]').oninput=e=>{teamQuery=e.target.value;changed();};
    pop.querySelector('[type=checkbox]').onchange=e=>{mineOnly=e.target.checked;changed();};
    pop.querySelector('[data-reset-filters]').onclick=resetFilters;
    document.addEventListener('click',e=>{if(!pop.contains(e.target))pop.open=false;});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&pop.open){pop.open=false;pop.querySelector('summary').focus();}});
  }
  function resetFilters(){statusFilter='all';teamQuery='';mineOnly=false;page=1;paint();}
  let lastScoreUpdate=0;
  setInterval(()=>{if(!lastScoreUpdate||!navigator.onLine)return;const age=Math.floor((Date.now()-lastScoreUpdate)/1000);const el=document.querySelector('.fixture-freshness');if(el&&el.dataset.fresh==='yes')el.textContent=age<10?'Updated just now':'Updated '+age+'s ago';},1000);
  function freshness(text){if(text==='Updated just now')lastScoreUpdate=Date.now();window.__scoreSync={at:lastScoreUpdate,ok:text==='Updated just now',pending:text==='Reconnecting…'};window.ExperienceSync?.set('scores',window.__scoreSync);const el=document.querySelector('.fixture-freshness');if(el){el.textContent=text;el.dataset.fresh=text==='Updated just now'?'yes':'no';}}
  /* Which chip owns the current league drill-down. Derived rather than stored:
     a league id maps to exactly one sport, so "soccer + Premier League" and
     "football + NFL" can share one variable without ever colliding. */
  function leagueIn(cat, id) {
    if (!id) return false;
    const lg = leagueById(id);
    return !!lg && lg.sport === cat;
  }

  /* the leagues a chip's drop-down can offer — every competition of that sport
     the owner has switched on, so the menu always lists the full family (NFL,
     NCAA Football / Premier League, LaLiga, …) even when the current window
     happens to hold none of them */
  function catLeagues(cat) {
    return leaguesBySport(cat);
  }

  function renderChips() {
    const box = $('#cat-chips');
    if (!box) return;
    box.innerHTML = window.mcMarkup(CATS.map(c => {
      /* a drill-down counts the league, not the whole sport — the chip must
         never advertise fourteen matches while the list under it says none */
      const n = c.id === 'all' ? Math.min(18, all.length) : all.length
        ? (c.dropdown && leagueIn(c.id, leagueFilter)
          ? all.filter(m => m.league === leagueFilter).length
          : all.filter(c.test).length)
        : 0;
      const cnt = `<span class="cc">${n}</span>`;
      const ico = c.badge
        ? `<span class="ci ci-badge ci-${c.id}">${c.badge}</span>`
        : `<span class="ci">${c.icon}</span>`;
      /* Soccer and Football are a labelled button plus a small ▾ that opens a
         league drop-down; the other chips are plain buttons. */
      if (c.dropdown) {
        const curLg = leagueIn(c.id, leagueFilter) ? leagueById(leagueFilter) : null;
        const label = curLg ? curLg.name : c.name;
        /* `open` marks the one chip whose menu is up: with two drop-downs in
           the row, tagging both would make paintDrop() rebuild whichever came
           first in the DOM instead of the one actually clicked */
        return `<div class="cat-drop${c.id === catFilter ? ' active' : ''}${dropOpen && c.id === catFilter ? ' open' : ''}"
          data-cat="${c.id}">
          <button type="button" class="cat-chip" data-cat="${c.id}">${ico}${esc(label)}${cnt}<span class="cat-inline-arrow" aria-hidden="true">⌄</span></button>
          <button type="button" class="cat-caret" data-caret="${c.id}" aria-label="Choose league">▾</button>
        </div>`;
      }
      return `<button type="button" class="cat-chip${c.id === catFilter ? ' active' : ''}"
        data-cat="${c.id}">${ico}${esc(c.name)}${cnt}</button>`;
    }).join(''));

    box.querySelectorAll('.cat-chip').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.cat;
        const c = CATS.find(x => x.id === id);
        /* a chip with a drop-down opens its menu when the label is clicked,
           the same as the ▾ — no separate arrow target needed. Re-tapping the
           chip that already owns the drill-down keeps the league it shows. */
        if (c && c.dropdown) {
          const same = catFilter === id;
          dropOpen = same ? !dropOpen : true;
          if (!same) {
            catFilter = id;
            leagueFilter = null;
            page = 1;
          }
          renderChips();
          /* moving to another sport redraws the board at once, so the chip
             never reads "Football" over a list of soccer fixtures; opening
             the menu on the sport already shown leaves the list alone */
          if (same) paintDrop(); else paint();
          return;
        }
        /* tapping the sport that is already on clears it — with no "All" chip
           left in the row, this is the way back to the whole board */
        catFilter = catFilter === id ? 'all' : id;
        leagueFilter = null;          // picking a sport clears any league drill-down
        page = 1;
        dropOpen = false;
        renderChips();
        paint();
      };
    });
    box.querySelectorAll('.cat-caret').forEach(b => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const id = b.dataset.caret;
        /* the arrow of another chip moves the drill-down to that sport; the
           same arrow just toggles its own menu */
        const same = catFilter === id;
        dropOpen = same ? !dropOpen : true;
        if (!same) {
          catFilter = id;
          leagueFilter = null;
          page = 1;
        }
        renderChips();
        if (same) paintDrop(); else paint();
      };
    });
    /* The menu is a popover pinned to the caret, not a child of the chip row:
       that row scrolls sideways on a phone, and an absolutely positioned child
       of a scroll container is clipped by it — which is exactly how the ▾ came
       to look dead on mobile. One teardown pair covers outside taps, any
       scroll (the anchor would drift away) and a resize. */
    if (dropOpen && $('.cat-drop.open')) { mountDrop(); paintDrop(); }
    else closeDrop(true);
  }

  let dropClose = null;              /* outside-tap listener while the menu is up */
  let dropUnpin = null;              /* scroll / resize teardown */

  function mountDrop() {
    if (!dropClose) {
      dropClose = ev => {
        const t = ev.target;
        if (t && t.closest && (t.closest('.cat-drop') || t.closest('.cat-menu'))) return;
        closeDrop();
      };
      document.addEventListener('click', dropClose);
    }
    if (!dropUnpin) {
      dropUnpin = ev => { if (ev && ev.target && ev.target.closest && ev.target.closest('.cat-menu')) return; closeDrop(); };
      window.addEventListener('scroll', dropUnpin, true);
      window.addEventListener('resize', dropUnpin);
    }
  }

  /* `quiet` skips the repaint — used from inside renderChips, which is already
     drawing the row */
  function closeDrop(quiet) {
    dropOpen = false;
    const m = document.querySelector('.cat-menu');
    if (m) m.remove();
    if (dropClose) { document.removeEventListener('click', dropClose); dropClose = null; }
    if (dropUnpin) {
      window.removeEventListener('scroll', dropUnpin, true);
      window.removeEventListener('resize', dropUnpin);
      dropUnpin = null;
    }
    if (!quiet) renderChips();
  }

  /* Keep the panel aligned to the whole capsule, including when its arrow is
     visually merged into the chip. */
  function placeDrop(menu, host) {
    const r = host.getBoundingClientRect();
    const pad = 10, vw = window.innerWidth, vh = window.innerHeight;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    let left = Math.max(pad, Math.min(r.left, vw - pad - w));
    let top = r.bottom + 6;
    if (top + h > vh - pad) top = Math.max(pad, r.top - 6 - h);
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
  }

  /* the league menu itself, rendered into <body> once the chip row is in
     place (see the note above: inside the scrolling row it would be cut).
     Any chip marked `dropdown` gets one: Soccer drills into its competitions,
     Football into NFL / NCAA, and the menu is built from whichever chip is
     currently open. */
  function paintDrop() {
    const host = $('.cat-drop.open');
    if (!host) return;
    const cat = host.dataset.cat || 'soccer';
    const c = CATS.find(x => x.id === cat) || CATS[0];
    let menu = document.querySelector('.cat-menu');
    if (!menu) {
      menu = document.createElement('div');
      menu.className = 'cat-menu league-directory';
      document.body.appendChild(menu);
    }
    const leagues = catLeagues(cat);
    const items = [
      { id: null, label: 'All ' + c.name, icon: c.icon },
      ...leagues.map(lg => ({ id: lg.id, label: lg.name, icon: '' }))
    ];
    /* the number of fixtures each competition actually has in the window —
       without it a league with none reads as a broken filter rather than an
       empty week */
    const countOf = it => it.id
      ? all.filter(m => m.league === it.id).length
      : all.filter(c.test).length;
    const itemHTML = it => {
      const n = countOf(it);
      return `<button type="button" class="cat-menu-item${leagueIn(cat, leagueFilter) && leagueFilter === it.id ? ' on' : ''}${n ? '' : ' is-empty'}" data-lg="${esc(it.id || '')}" aria-pressed="${leagueFilter===it.id}" title="${esc(it.label)}" data-league-label="${esc(it.label)}">
        ${it.icon ? `<span class="ci">${it.icon}</span>` : leagueIconFor(it.id, c.icon)}
        <span>${esc(it.label)}</span>
        <span class="cat-count">${n}</span>
        ${leagueIn(cat, leagueFilter) && leagueFilter === it.id ? '<span class="cat-check">✓</span>' : ''}
      </button>`;
    };
    const directory = window.LeagueDirectory;
    const sections = directory.groups.map(group => {
      const entries = items.filter(it => it.id && directory.group(it.id) === group.id);
      return entries.length ? '<details class="league-menu-group" data-league-group open><summary class="league-band">' + esc(group.en) + '<span>'+entries.length+'</span></summary><div class="league-option-grid">' + entries.map(itemHTML).join('') + '</div></details>' : '';
    }).join('');
    menu.innerHTML = window.mcMarkup('<div class="league-search-head"><input type="search" class="league-search" data-league-search placeholder="Search competitions" aria-label="Search competitions" autocomplete="off"><p class="league-window-note">Counts reflect the current fixture window.</p></div>' + itemHTML(items[0]) + sections + '<p class="league-search-empty" data-league-empty hidden>No matching competitions</p>');
    menu.querySelectorAll('.cat-menu-item').forEach(b => b.onclick = () => {
      leagueFilter = b.dataset.lg || null;
      catFilter = cat;
      dropOpen = false;
      page = 1;
      closeDrop(true);          // drops the popover and its listeners
      renderChips();
      paint();
    });
    placeDrop(menu, host);
  }

  /* a tiny badge for the league rows in the menu — reuse the league icon.
     Same rule as leagueIcon(): the white cut on its dark plate, because the
     colour cut of Ligue 1 / Premier League / UCL is a black tile that turns
     into an unreadable blob at 16px. `fallback` is the sport's own emoji, so
     a competition without a logo still shows a ball rather than a soccer one. */
  function leagueIconFor(id, fallback) {
    const ico = fallback || '⚽';
    const lg = leagueById(id);
    if (!lg || !lg.logo) return `<span class="ci">${ico}</span>`;
    const fb = ` data-image-fallback="${esc(ico)}"`;
    return `<span class="ci"><img src="${esc(lg.logoDark || lg.logo)}" alt=""${fb}></span>`;
  }

  /* the matches that match the current category, in their existing order */
  function filtered() {
    if (catFilter === 'all') return all;        // no sport chip is on
    const c = CATS.find(x => x.id === catFilter) || CATS[0];
    /* a league drill-down is stricter than the sport chip it lives under */
    if (c.dropdown && leagueIn(c.id, leagueFilter)) {
      return all.filter(m => m.sport === c.id && m.league === leagueFilter);
    }
    return all.filter(c.test);
  }

  /* The home board shows three pages (six a page) so it never turns into an
     endless list — the full schedule lives on Match Center. A result still
     inside its half-hour window is exempt from the cut: on a busy night it
     would otherwise fall past the eighteenth card and look as if it had
     vanished at the final whistle. This is applied to the view being drawn,
     never to `all`, so a league drill-down is never emptied by other sports
     kicking off earlier. */
  function featuredMix(list) {
    const limit = Math.min(18, list.length);
    const football = list.filter(m => m.sport === 'soccer');
    const others = list.filter(m => m.sport !== 'soccer');
    let footballCount = Math.min(football.length, Math.round(limit * 0.7));
    let otherCount = Math.min(others.length, limit - footballCount);
    footballCount = Math.min(football.length, limit - otherCount);
    // Spread secondary sports across the board instead of one league crowding them out.
    const queues = ['basketball', 'baseball', 'football'].map(sport => others.filter(m => m.sport === sport));
    const secondary = [];
    while (secondary.length < otherCount) {
      let added = false;
      for (const queue of queues) if (queue.length && secondary.length < otherCount) { secondary.push(queue.shift()); added = true; }
      if (!added) break;
    }
    const result = []; let f = 0, o = 0;
    for (let i = 0; i < limit; i++) {
      const wantFootball = footballCount < Math.round(limit * 0.7)
        ? f < footballCount
        : Math.ceil((i + 1) * footballCount / limit) > f;
      if ((wantFootball && f < footballCount) || o >= secondary.length) result.push(football[f++]);
      else result.push(secondary[o++]);
    }
    return result.filter(Boolean);
  }
  function capBoard(list) {
    return catFilter === 'all' ? featuredMix(list) : list.slice(0, 18);
  }

  function bindVotes() {
    $$('.vote[data-vote]').forEach(g => {
      g.querySelectorAll('.vbtn').forEach(b => {
        if (b.disabled) return;
        b.onclick = async ev => {
          ev.stopPropagation();
          if (b.dataset.busy) return;
          const mm = cur.find(x => String(x.id) === String(g.dataset.vote));
          b.dataset.busy = '1';
          /* paint the choice immediately — the relay takes ~0.4s and waiting
             for it made a single click feel like nothing happened */
          g.querySelectorAll('.vbtn').forEach(x => x.classList.toggle('on', x === b));
          const r = await VoteStore.vote(g.dataset.vote, b.dataset.pick,
            {
              league: mm && mm.league, kickoff: mm && mm.date,
              home: mm && mm.home && mm.home.nm, away: mm && mm.away && mm.away.nm
            });
          delete b.dataset.busy;
          if (!r.ok) {
            paint();
            if (!r.silent) toast(voteError(r.reason));
            return;
          }
          toast('Prediction saved');
          paint();
        };
      });
    });
  }

  function paint() {
    const box = $('#home-matches');
    try{localStorage.setItem('p2.home.filters',JSON.stringify({cat:catFilter,league:leagueFilter,status:statusFilter,query:teamQuery,mine:mineOnly}));}catch{}
    const mineKeys=myPickKeys();
    syncFilterControls();
    const list = capBoard(filtered().filter(m=>(statusFilter==='all'||m.state===statusFilter)&&matchingTeam(m)&&(!mineOnly||mineKeys.has(m.league+'|'+String(m.id)))).sort((a,b)=>(a.state==='in'?0:1)-(b.state==='in'?0:1)||P2.rankMatch(a)-P2.rankMatch(b)||new Date(a.date)-new Date(b.date)));
    const heading = document.querySelector('#hot .sec-head h2');
    if (heading) heading.textContent = catFilter === 'soccer' ? 'Football fixtures' : 'Live & upcoming matches';
    const subtitle = document.querySelector('#hot .sec-head .sub');
    if (subtitle) subtitle.textContent = catFilter === 'soccer' ? 'Make your pick. Build your next FC 27 squad.' : 'Use a ticket. Pick a winner. Earn coins.';
    const existingFilters=document.querySelector('.fixture-filter-popover');
    const overview = $('#home-overview');
    if (overview) {
      const live = list.filter(m => m.state === 'in').length;
      const pending = list.filter(m => m.state === 'pre' && new Date(m.date).getTime() <= Date.now()).length;
      const upcoming = list.filter(m => m.state === 'pre' && new Date(m.date).getTime() > Date.now()).length;
      overview.hidden = false;
      overview.innerHTML = window.mcMarkup(`<span><b>${list.length}</b> fixtures</span>${live ? `<span class="fixture-live"><i aria-hidden="true"></i><b>${live}</b> live</span>` : ''}${pending ? `<span><b>${pending}</b> awaiting status update</span>` : ''}<span><b>${upcoming}</b> upcoming</span><span class="fixture-summary-note">Kick-off times follow your selected time zone</span>`);
    }
    if(existingFilters&&existingFilters.parentElement!==document.querySelector('#hot .sec-head'))document.querySelector('#hot .sec-head').append(existingFilters);
    const feedWarning = feedFailures
      ? `<div class="empty" role="status" data-layout="grid-column-1-1-display-flex-align-items-center-justify-co-13">Some fixture feeds did not respond (${feedFailures}) — some matches may be missing.<button class="btn btn-ghost" id="home-feed-retry" type="button">Retry</button></div>`
      : '';
    if (!list.length && (statusFilter!=='all'||teamQuery||mineOnly)) {
      box.innerHTML=window.mcMarkup('<div class="empty" data-layout="grid-column-1-1">No matches match these filters. <button type="button" class="btn btn-ghost" id="reset-fixture-tools">Clear filters</button></div>');
      $('#reset-fixture-tools').onclick=resetFilters;return;
    }
    if (!list.length) {
      if (feedFailures) {
        box.innerHTML = window.mcMarkup(feedWarning);
        const retry = $('#home-feed-retry');
        if (retry) retry.onclick = () => loadMatches();
        renderChips();
        return;
      }
      const c = CATS.find(x => x.id === catFilter);
      /* with no sport chip on ("all") the sentence names nothing */
      let label = c ? c.name + ' ' : '';
      if (c && c.dropdown && leagueIn(c.id, leagueFilter)) {
        const lg = leagueById(leagueFilter);
        label = (lg ? lg.name : c.name) + ' ';
      }
      box.innerHTML = window.mcMarkup('<div class="empty" data-layout="grid-column-1-1" role="status">No '+esc(label)+'matches in the next few days.<br><a class="btn btn-primary fixture-next-action" id="home-next-day" href="sports.html">View the full schedule</a><p id="home-next-note">Checking the next confirmed match day…</p></div>');
      const nextLink=$('#home-next-day'),nextNote=$('#home-next-note'),nextIds=leagueFilter?[leagueFilter]:catLeagues(catFilter||'soccer').map(l=>l.id);FixtureFeedback.nextMatch(nextIds,ymd(new Date())).then(next=>{if(!nextLink.isConnected)return;if(next){nextLink.href='sports.html?leagues='+encodeURIComponent(nextIds.join(','))+'&d='+next.date;nextLink.textContent='Next match day: '+P2.fmtDateKey(next.date);nextNote.textContent=next.count+' confirmed matches';}else nextNote.textContent='More fixtures will appear when schedules are confirmed.';}).catch(()=>{if(nextNote.isConnected)nextNote.textContent='Choose another date in the full schedule.';});
      renderChips();
      return;
    }
    const sl = P2.pageSlice(list, page);
    page = sl.page;
    cur = sl.items;
    box.innerHTML = window.mcMarkup(feedWarning + cur
      .map(m => {
        m._pred = statsByLeague.has(m.league) ? predict(m.league, m.home, m.away, { stats: statsByLeague.get(m.league) }) : null;
        m._vsKey = voteState(m).key;         // remember which pick state was drawn
        return matchCard(m, m._pred);
      })
      .join('')
      + P2.pagerHTML(page, sl.pages, list.length));
    P2.bindPager(box, p => {
      page = p;
      paint();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    const retry = $('#home-feed-retry');
    if (retry) retry.onclick = () => loadMatches();
    bindVotes();

    /* A view drawn for the first time — the Soccer drill-down is the usual
       case — may hold cards whose tallies were never read. Ask for exactly
       those and patch the numbers in place, instead of letting them sit on
       "syncing…" until the next 15-second beat. No repaint: patching keeps a
       click that is already in flight intact. */
    const cold = cur.filter(m => m.versus && !VoteStore.get(m.id).ready).map(m => m.id);
    if (cold.length) {
      VoteStore.hydrate(cold).then(ok => {
        if (!ok) return;
        cur.forEach(m => {
          const card = $(`.match[data-id="${m.id}"]`);
          if (card) P2.paintVoteNumbers(card, VoteStore.get(m.id));
        });
      }).catch(() => {});
    }
  }

  /* ---------- order ----------
     The list re-orders itself while it is on screen: a match that ends
     jumps to the very front, and a quarter of an hour later it drops
     back to the later pages. The page therefore re-sorts on a timer as
     well as on every poll — otherwise a finished result would sit in
     front of the list for good. */
  let orderSig = '';
  const orderKey = list => list.map(m => m.id).join(',');

  /** true when the order actually changed, so the page knows to redraw */
  function resort() {
    const sorted = all.slice().sort((a, b) =>
      P2.rankMatch(a) - P2.rankMatch(b) || new Date(a.date) - new Date(b.date));
    const sig = orderKey(sorted);
    if (sig === orderSig) return false;
    orderSig = sig;
    all = sorted;
    return true;
  }

  /* ---------- fixtures ----------
     The home page shows the next few days, oldest first, plus whatever is
     already in play. ESPN buckets fixtures by US-Eastern date, so we pull
     one day-bucket behind (to catch a game still in progress that is filed
     under yesterday's date) and three days ahead, then keep everything that
     kicks off inside that horizon. A kick-off time is printed on every card,
     so a longer horizon never leaves the board feeling empty. */
  const HORIZON_DAYS = 3;
  const HORIZON_MS = HORIZON_DAYS * 86400000;

  /* The board is assembled from one streamed request (see /api/board), so a
     card can appear as soon as the first bucket lands instead of after the
     slowest of forty. `cells` holds one entry per competition × day: an array
     of matches, or null for a bucket the server could not fetch. */
  let loadingMatches = false;
  async function loadMatches() {
    if (loadingMatches) return;
    loadingMatches = true;
    const box = $('#home-matches');
    feedFailures = 0;
    if (!all.length && window.FixtureFeedback) box.innerHTML = window.mcMarkup(FixtureFeedback.loading());
    try {
      /* Every ESPN competition the console has left switched on — basketball,
         football, baseball and the whole soccer family. */
      const picks = P2.visibleLeagues()
        .map(l => l.id);
      const pathOf = id => {
        const l = leagueById(id);
        return l.sport + '/' + l.path;
      };
      const idOfPath = {};
      picks.forEach(id => { idOfPath[pathOf(id)] = id; });

      /* ESPN files each league under its competition timezone. Build the
         same rolling window in the selected display zone, or in each venue
         zone when Match venue (auto) is selected. */
      const jobs = [];
      const nowIso = new Date().toISOString();
      for (let offset = -1; offset < HORIZON_DAYS; offset++) {
        picks.forEach(id => {
          const key = P2.dateKeyIn(nowIso, P2.tzFor(id));
          const base = /^\d{8}$/.test(key || '')
            ? new Date(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6, 8))
            : new Date();
          base.setDate(base.getDate() + offset);
          const bk = ymd(base);
          jobs.push({ id: id, bk: bk, path: pathOf(id), day: bk });
        });
      }

      /* day-major: every competition's copy of today first, then tomorrow —
         the first batch is already a complete screen */

      /* Standings sharpen the win model, but they are seven files of 60–140 KB
         and they used to sit in the same Promise.all as the fixtures — the
         cards could not paint until the slowest league table had landed. They
         now arrive after the first paint and only repaint the percentages. */
      /* Fired only after the board has landed: ten league tables of 60–140 KB
         each would otherwise share the browser's connections with the very
         requests that put cards on the screen. */
      let stPromise = null;
      const startStats = () => {
        if (!stPromise) {
          stPromise = Promise.all(picks.map(id => fetchTeamStats(id).catch(() => ({})))).catch(() => []);
        }
        return stPromise;
      };

      const cells = new Map();
      const cellKey = j => j.id + '|' + j.bk;
      let drew = false;
      let timer = 0;
      let settled = false;

      const inWindow = m => {
        const now = Date.now();
        const ts = new Date(m.date).getTime();
        if (!isFinite(ts)) return false;
        /* a finished match keeps its card for half an hour so the result can
           still be read, then it leaves this list */
        if (m.state === 'post') return P2.awaitingFinal(m) || ['postponed','delayed','suspended','interrupted'].includes(P2.matchDisruption(m)) ? ts >= now - 86400000 : !P2.finalGone(m);
        /* a live match started earlier but is still worth showing */
        if (m.state === 'in') return true;
        // A delayed scoreboard must not remove a match precisely at kick-off:
        // keeping it also allows the poller to discover its live/final state.
        return ts >= now - 86400000 && ts <= now + HORIZON_MS;
      };

      function compose() {
        let list = [];
        cells.forEach(arr => { if (arr) list = list.concat(arr); });
        const seenMatches = new Set();
        list = list.filter(m => {
          const key = m.league + '|' + m.id;
          if (!inWindow(m) || seenMatches.has(key)) return false;
          seenMatches.add(key);
          return true;
        });
        if (!list.length) return null;

        /* every record ESPN handed us goes into the shared table — a team's
           season record may have moved because of a game on another day */
        P2.absorbRecords(list);

        /* a result that has just landed sits at the very front, live matches
           follow, the fixtures wait and everything already finished queues
           up at the back */
        list.sort((a, b) => P2.rankMatch(a) - P2.rankMatch(b) || new Date(a.date) - new Date(b.date));

        /* The cap used to sit right here, on the whole window, and that is what
           made the league drill-down lie: Ligue 1 kicks off later than the
           Premier League, so its fixtures were cut before a visitor could ever
           filter for them — the chip then answered "no matches" with fourteen
           soccer games sitting behind it. Keep the window whole (a soft bound
           only guards memory) and cap what is actually drawn, in capBoard. */
        if (list.length > 240) list = list.slice(0, 240);
        return list;
      }

      function draw() {
        const list = compose();
        if (!list) return false;
        all = list;
        page = 1;
        renderChips();
        list.forEach(m => { P2.syncClock(m, null); m._vsKey = P2.voteState(m).key; });
        orderSig = orderKey(all);
        paint();
        drew = true;
        return true;
      }

      /* Painting on every single bucket would rebuild the grid forty times in
         a few hundred milliseconds; one repaint per frame-ish is enough to
         make the board feel like it fills in while it loads. */
      const kick = () => {
        /* nothing on screen yet: draw on the spot, because the first bucket
           almost always already holds a whole screen of cards */
        if (!drew) { draw(); return; }
        if (timer || settled) return;
        timer = setTimeout(() => {
          timer = 0;
          if (!settled) draw();
        }, 140);
      };

      let streamed = true;
      let boardTimer;
      try {
        await Promise.race([P2.boardFetch(jobs, o => {
          if (settled) return;
          const id = idOfPath[o.p];
          if (!id) return;
          const arr = o.e ? P2.eventsOf(id, o.e) : null;
          arr && arr.forEach(m => { m.bucket = o.d; });
          cells.set(id + '|' + o.d, arr);
          kick();
        }), new Promise((resolve, reject) => {
          boardTimer = setTimeout(() => reject(new Error('Fixture request timed out')), 18000);
        })]);
      } catch (e) {
        // Only static hosting needs per-feed fallback. An unavailable local
        // feed must finish promptly instead of launching hundreds of retries.
        streamed = !/board (404|405)\b/.test(e.message);
      } finally {
        clearTimeout(boardTimer);
      }
      settled = true;
      if (timer) { clearTimeout(timer); timer = 0; }

      if (!streamed) {
        /* Static hosting has no combined /api/board endpoint. Fetch feeds in
           parallel and paint as soon as the first useful day arrives instead
           of keeping the whole page blank until every league has responded. */
        settled = false;
        let nextJob = 0;
        const workerCount = Math.min(8, jobs.length);
        const workers = Array.from({ length: workerCount }, async () => {
          while (nextJob < jobs.length) {
            const index = nextJob++;
            const j = jobs[index];
            const arr = await fetchScoreboard(j.id, j.bk).catch(() => null);
            if (arr) arr.forEach(m => { m.bucket = j.bk; });
            cells.set(cellKey(j), arr || null);
            kick();
          }
        });
        await Promise.all(workers);
        settled = true;
        if (timer) { clearTimeout(timer); timer = 0; }
      }

      feedFailures = jobs.filter(j => cells.get(cellKey(j)) == null).length;freshness(feedFailures?'Update delayed':'Updated just now');
      draw();
      if (!drew && all.length) {
        paint();
        return;
      }
      if (!drew) {
        if (feedFailures) {
          box.innerHTML = window.mcMarkup(`<div class="empty" role="status" data-layout="grid-column-1-1">The fixtures could not be loaded (${feedFailures} feeds did not respond).<br><button class="btn btn-primary" id="home-feed-retry" type="button" data-layout="margin-top-12px">Retry</button></div>`);
          const retry = $('#home-feed-retry');
          if (retry) retry.onclick = () => loadMatches();
        } else {
          box.innerHTML = window.mcMarkup(`<div class="empty" data-layout="grid-column-1-1">No matches coming up — <a href="sports.html" data-layout="color-var-blue-2">View the full schedule</a></div>`);
        }
        return;
      }
      scheduleLive();
      /* the standings landed or they did not; either way the board is already
         readable, so this only refreshes the numbers on it */
      startStats().then(stArr => {
        if (!stArr || !stArr.length) return;
        picks.forEach((id, index) => statsByLeague.set(id, stArr[index] || {}));
        all.forEach(m => { delete m._pred; });
        paint();
      }).catch(() => {});
      /* the real final-whistle time of a result decides whether it still
         belongs at the front — one extra request per recent match */
      P2.hydrateEndTimes(all).then(() => { if (resort()) paint(); }).catch(() => {});
      /* real tallies arrive a beat later — repaint then, never before */
      VoteStore.hydrate(all.filter(m => m.versus).map(m => m.id))
        .then(ok => { if (ok) paint(); }).catch(() => {});
      scheduleTally();
    } catch (e) {
      feedFailures = Math.max(feedFailures, 1);freshness('Update delayed');
      box.innerHTML = window.mcMarkup(`<div class="empty" role="alert" data-layout="grid-column-1-1">Could not load fixtures right now. ${esc(e.message)}<br><button class="btn btn-primary" id="home-feed-retry" type="button" data-layout="margin-top-12px">Retry</button></div>`);
      const retry = $('#home-feed-retry');
      if (retry) retry.onclick = () => loadMatches();
    } finally {
      loadingMatches = false;
    }
  }
  /* ---------- community tallies ----------
     Ballots sit in the cloud, so a number only moves when we ask again.
     One batched RPC covers the whole page, which makes a short beat cheap;
     the patch is surgical (numbers and bar widths only) so a card is never
     rebuilt under the cursor mid-click. A hidden tab backs off. */
  const TALLY_MS = 15000;
  const TALLY_HIDDEN_MS = 60000;
  let tallyTimer = null;
  let tallyBusy = false;

  function scheduleTally(delay) {
    clearTimeout(tallyTimer);
    if (P2.OFFLINE || !VoteStore.remote) return;
    tallyTimer = setTimeout(async () => {
      if (document.hidden) { scheduleTally(TALLY_HIDDEN_MS); return; }
      if (tallyBusy || !all.length) { scheduleTally(); return; }
      const list = all.filter(m => m.versus);
      if (!list.length) { scheduleTally(); return; }

      tallyBusy = true;
      const before = {};
      list.forEach(m => { before[m.id] = VoteStore.get(m.id); });
      let ok = false;
      try { ok = await VoteStore.hydrate(list.map(m => m.id)); } catch (e) { ok = false; }
      tallyBusy = false;

      if (ok) {
        /* only the cards on screen can be patched — the rest pick up the
           new tally when their page is rendered */
        cur.forEach(m => {
          const now = VoteStore.get(m.id);
          if (P2.sameTally(before[m.id], now)) return;
          const card = $(`.match[data-id="${m.id}"]`);
          if (card) P2.paintVoteNumbers(card, now);
        });
      }
      scheduleTally();
    }, delay || TALLY_MS);
  }

  /* ---------- live scores (same idea as the Match Center) ---------- */
  let liveTargetCursor = 0;
  function targets(advance = false) {
    const now = Date.now();
    const out = [], seen = new Set();
    all.forEach(m => {
      if (!m.versus) return;
      const t = new Date(m.date).getTime();
      const hot = P2.needsScoreRefresh(m) ||
        (m.state === 'pre' && t - now <= 30 * 60000 && t - now >= -86400000);
      if (!hot) return;
      const b = m.bucket || P2.dateKeyIn(m.date, P2.tzVenue(m.league));
      const k = m.league + '|' + b;
      if (seen.has(k)) return;
      seen.add(k);
      out.push([m.league, b]);
    });
    // Rotate buckets so busy multi-league days cannot starve later leagues.
    if (!out.length) return out;
    const batch = Array.from({ length: Math.min(3, out.length) }, (_, i) => out[(liveTargetCursor + i) % out.length]);
    if (advance) liveTargetCursor = (liveTargetCursor + batch.length) % out.length;
    const visible = P2.visibleScoreTargets(out, cur);
    return visible.concat(batch.filter(p => !visible.some(v => v[0] === p[0] && v[1] === p[1])));
  }

  function showLiveFeedWarning(count) {
    let el = $('#home-live-warning');
    if (!count) { if (el) el.remove(); return; }
    const box = $('#home-matches');
    if (!box || !box.parentNode) return;
    if (!el) {
      el = document.createElement('div');
      el.id = 'home-live-warning';
      el.className = 'warn-bar';
      el.setAttribute('role', 'status');
      box.parentNode.insertBefore(el, box);
    }
    el.innerHTML = window.mcMarkup(`⚠ ${count} live score feed${count === 1 ? '' : 's'} could not refresh — scores may be out of date. <button class="btn btn-ghost" id="home-live-retry" type="button" data-layout="height-24px-font-size-11-5px-margin-left-8px">Retry</button>`);
    const retry = $('#home-live-retry');
    if (retry) retry.onclick = () => tickLive();
  }

  async function tickLive() {
    clearTimeout(liveTimer);
    if (P2.OFFLINE || document.hidden || !all.length) { scheduleLive(); return; }

    /* the 30-minute pick deadline is wall-clock, not feed-driven */
    if (all.some(m => m.versus && m._vsKey !== voteState(m).key)) paint();

    const t = targets(true);
    if (!t.length) { showLiveFeedWarning(0); scheduleLive(); return; }

    const boards = await mapLimit(t, 2,
      p => fetchScoreboard(p[0], p[1], { fresh: true }).catch(() => null), 150);
    showLiveFeedWarning(boards.filter(b => !b).length);freshness(boards.some(b=>!b)?'Update delayed':'Updated just now');
    const byId = new Map();
    boards.forEach(b => (b || []).forEach(x => byId.set(String(x.id), x)));

    /* the "1-0" under a team name is a season record, and it moves when
       that team wins somewhere else — so the whole league's current match
       day is read as well, not just the fixtures on screen */
    boards.forEach(b => { if (b) P2.absorbRecords(b); });
    P2.refreshTeamRecords(all).catch(() => {});

    let changed = 0;
    const flashes = [];

    /* a result that has been on screen for half an hour now leaves the list.
       The poller is the natural place to notice: no other event would ever
       redraw the page at exactly that moment. */
    const stale = new Set(all.filter(m => !P2.awaitingFinal(m) && !['postponed','delayed','suspended','interrupted'].includes(P2.matchDisruption(m)) && P2.finalGone(m)).map(m => m.id));
    if (stale.size) {
      all = all.filter(m => !stale.has(m.id));
      orderSig = orderKey(all);
      renderChips();
      paint();
      scheduleLive();
      return;
    }

    all.forEach(m => {
      const n = byId.get(String(m.id));
      if (!n) return;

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
      /* the moment it turns Final is the timestamp the half-hour counts
         from, and it has to outlive a page reload */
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
      m._vsKey = null;
      changed++;
    });

    if (changed && (statusFilter!=='all'||mineOnly)) { paint();flashes.forEach(f=>P2.scoreFlash($(`.match[data-id="${f.id}"]`),f.side,f.delta));scheduleLive();return; }
    if (changed) {
      /* the order can change on its own — a match that just ended jumps to
         the front of the list — so it is checked before the cards are
         patched: a changed order means the page is redrawn anyway */
      if (resort()) {
        paint();
      } else {
        /* patch only the cards that actually moved, so the page never flashes */
        cur.forEach(m => {
          const el = $(`.match[data-id="${m.id}"]`);
          if (!el) return;
          /* the record may have moved the model — the probability is redrawn */
          m._pred = statsByLeague.has(m.league) ? predict(m.league, m.home, m.away, { stats: statsByLeague.get(m.league) }) : null;
          const tmp = document.createElement('div');
          tmp.innerHTML = window.mcMarkup(matchCard(m, m._pred));
          if (tmp.firstElementChild) el.replaceWith(tmp.firstElementChild);
        });
        bindVotes();
      }
      flashes.forEach(f => P2.scoreFlash($(`.match[data-id="${f.id}"]`), f.side, f.delta));
    }
    scheduleLive();
  }

  function scheduleLive() {
    clearTimeout(liveTimer);
    if (P2.OFFLINE) return;
    const live = all.some(m => m.state === 'in');
    liveTimer = setTimeout(tickLive, live || targets().length ? P2.Cfg.pollSec() * 1000 : 45000);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tickLive();
  });

  /* game clock walks every second, polls only re-anchor it */
  let orderTick = 0;
  setInterval(() => {
    if (!all.length) return;
    P2.tickClockLabels(all);
    /* the pick countdown drifts by the minute even with nothing fetched */
    P2.tickVoteClocks(all);
    /* the front window of a finished match runs out on its own, so the
       order is re-checked on a timer — not only when a score arrives */
    if (++orderTick % 5 === 0 && resort()) paint();
  }, 1000);

  /* the home page is fixtures only — the marketplace/product grid was
     dropped because this build focuses on match coverage, not trading */

  /* the reader changed the time zone — the kick-off times on the cards
     have to be redrawn in the new zone */
  window.addEventListener('p2pah:tz', () => {
    if (all.length) paint();
    loadMatches();
  });

  /* the ballot turned out to be off (first RPC answered 501) — every card
     still showing three live buttons has to take the lock line instead */
  window.addEventListener('p2pah:votingoff', () => { if (all.length) paint(); });

  /* "Clear all" in the top-bar drop-down wiped this device's ballot, so the
     cards have to lose their highlight and pick up the new tallies */
  document.addEventListener('p2:cleared', () => {
    if (!all.length) return;
    const ids = all.filter(m => m.versus).map(m => m.id);
    const done = () => paint();
    if (ids.length) VoteStore.hydrate(ids).then(done, done); else done();
  });

  window.addEventListener('arena:changed',()=>{if(mineOnly&&all.length)paint();});
  mountFilters();
  window.addEventListener('offline',()=>freshness('Offline · reconnecting'));
  window.addEventListener('online',()=>{freshness('Reconnecting…');tickLive();});
  loadMatches();
})();
