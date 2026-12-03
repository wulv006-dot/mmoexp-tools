(() => {
  'use strict';
  const key = 'mmoexp_points_preview_v2';
  const initial = () => ({ balance: 100, score: 0, daily: '', picks: [], redemptions: [], verified: false, email: '' });
  let state; try { state = JSON.parse(localStorage.getItem(key)) || initial(); } catch (_) { state = initial(); }
  const matches = [
    { id: 'demo-fc', league: 'FOOTBALL · DEMO', home: 'North London', away: 'Manchester Blue', options: ['Home', 'Draw', 'Away'], result: 'Home' },
    { id: 'demo-nba', league: 'BASKETBALL · DEMO', home: 'Los Angeles', away: 'Boston', options: ['Home', 'Away'], result: 'Away' },
    { id: 'demo-nfl', league: 'NFL · DEMO', home: 'Kansas City', away: 'Buffalo', options: ['Home', 'Away'], result: 'Home' },
    { id: 'demo-ncaa', league: 'NCAA FOOTBALL · DEMO', home: 'Oregon', away: 'Ohio State', options: ['Home', 'Away'], result: 'Away' }
  ];
  const rewards = [{ name: 'Game currency starter pack', icon: '🪙', cost: 300 }, { name: 'MMOEXP order credit', icon: '🎁', cost: 800 }, { name: 'Premium game reward', icon: '🏆', cost: 1500 }];
  const selected = {};
  const $ = s => document.querySelector(s);
  $('.panel p').textContent = 'Start with 100 free guest points. Verify your email for 100 extra points and unlock rewards. Commit 10, 25 or 50 per match. A correct pick returns your stake plus an equal bonus; an incorrect pick loses the committed points.';
  const save = () => localStorage.setItem(key, JSON.stringify(state));
  let toastTimer;
  function toast(message) { $('#toast').textContent = message; $('#toast').style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').style.display = 'none', 3500); }
  function render() {
    $('#balance').textContent = state.balance.toLocaleString();
    $('#score').textContent = (state.score > 0 ? '+' : '') + state.score;
    $('#pending').textContent = state.picks.filter(p => !p.settled).reduce((n, p) => n + p.stake, 0);
    const today = new Date().toLocaleDateString('en-CA');
    $('#daily').disabled = state.verified && state.daily === today;
    $('#daily').textContent = !state.verified ? 'Verify email · Get +100' : state.daily === today ? 'Daily points claimed ✓' : 'Claim daily +20';
    $('.wallet > span').textContent = state.verified ? 'YOUR REWARD POINTS' : 'YOUR GUEST POINTS';
    $('#join-button').hidden = state.verified;
    $('#join-copy').textContent = state.verified ? 'Email verified in this demo. Your remaining guest points and predictions are kept, and the 100-point bonus has been added. Progress is saved in this browser only.' : 'Your 100 guest points are ready. Verify your email to get 100 extra points and unlock reward redemptions. Your remaining points and predictions stay with you.';
    $('#join h2').textContent = state.verified ? 'Your next chapter is unlocked.' : 'Keep your progress. Get rewarded.';
    $('#matches').innerHTML = window.mcMarkup(matches.map(m => {
      const pick = state.picks.find(p => p.id === m.id);
      return `<article class="match"><div class="meta"><span>${m.league}</span><span>${pick && pick.settled ? 'SETTLED' : 'OPEN'}</span></div><div class="teams"><span>${m.home}</span><i>VS</i><span>${m.away}</span></div><div class="choices">${m.options.map(o => `<button data-match="${m.id}" data-option="${o}" class="${(pick ? pick.option : selected[m.id]) === o ? 'selected' : ''}" ${pick ? 'disabled' : ''}>${o}</button>`).join('')}</div><div class="stake"><span>Points to commit</span><select aria-label="Points to commit for ${m.home} versus ${m.away}" data-stake="${m.id}" ${pick ? 'disabled' : ''}>${[10,25,50].map(n => `<option ${pick && pick.stake === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div><button class="confirm" data-confirm="${m.id}" ${pick ? 'disabled' : ''}>${pick ? (pick.settled ? (pick.won ? 'Correct pick · reward added' : 'Prediction settled') : 'Prediction locked ✓') : 'Confirm prediction'}</button><small>${pick && pick.settled ? 'Demo result: ' + m.result : 'Correct pick: your stake is returned + an equal bonus.'}</small></article>`;
    }).join(''));
    $('#rewards').innerHTML = window.mcMarkup(rewards.map((r,i) => `<article class="reward"><div class="icon">${r.icon}</div><h3>${r.name}</h3><b>${r.cost.toLocaleString()} pts</b><p class="muted">${state.balance < r.cost ? (r.cost-state.balance) + ' more points to go' : 'Points goal reached ✓'}</p><button data-redeem="${i}" ${state.verified && state.balance < r.cost ? 'disabled' : ''}>${state.verified ? 'Redeem preview' : 'Verify to unlock'}</button></article>`).join(''));
    $('#history').innerHTML = window.mcMarkup(state.picks.length || state.redemptions.length ? state.picks.slice().reverse().map(p => `<div class="record">${matches.find(m => m.id === p.id).home} vs ${matches.find(m => m.id === p.id).away}<span>${p.option} · ${p.stake} points</span><b class="${p.settled ? (p.won ? 'win' : 'loss') : ''}">${p.settled ? (p.won ? '+' + p.stake + ' net points · Won' : '-' + p.stake + ' points · Lost') : 'Awaiting result'}</b></div>`).join('') + state.redemptions.slice().reverse().map(r => `<div class="record">${rewards[r].name}<span>Demo redemption recorded</span></div>`).join('') : '<p>Your first prediction starts here. Choose a match to join the action.</p>');
    $('#settle').disabled = !state.picks.some(p => !p.settled);
  }
  document.addEventListener('click', e => {
    const option = e.target.closest('[data-option]');
    if (option) { selected[option.dataset.match] = option.dataset.option; option.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('selected', b === option)); }
    const confirm = e.target.closest('[data-confirm]');
    if (confirm) {
      const id = confirm.dataset.confirm, option = selected[id], stake = Number(document.querySelector(`[data-stake="${id}"]`).value);
      if (!option) return toast('Choose Home, Draw or Away first.');
      if (state.picks.some(p => p.id === id)) return;
      if (state.balance < stake) return toast('Not enough points. Claim your daily free points.');
      state.balance -= stake; state.picks.push({id,option,stake,settled:false}); save(); render(); toast('Prediction locked. Your points are now in play.');
    }
    const redeem = e.target.closest('[data-redeem]');
    if (redeem) { if(!state.verified)return openEmail(); const i=Number(redeem.dataset.redeem),r=rewards[i]; if(state.balance<r.cost)return; state.balance-=r.cost;state.redemptions.push(i);save();render();toast('Demo redemption saved — no real reward was issued.'); }
  });
  let codeRequested = false;
  let requestedEmail = '';
  function openEmail() { if(state.verified)return; $('#email-dialog').showModal(); $('#verify-email').focus(); }
  $('#join-button').onclick = openEmail;
  $('#close-email').onclick = () => $('#email-dialog').close();
  $('#verify-email').addEventListener('input', () => { codeRequested=false; $('#code-step').hidden=true; $('#verify-code').required=false; $('#verify-code').value=''; $('#email-submit').textContent='Continue'; $('#email-error').textContent=''; });
  $('#email-form').onsubmit = e => {
    e.preventDefault();
    if(state.verified)return;
    const email=$('#verify-email').value.trim().toLowerCase();
    if(!$('#verify-email').checkValidity())return $('#verify-email').reportValidity();
    if(!codeRequested){ requestedEmail=email;codeRequested=true;$('#code-step').hidden=false;$('#verify-code').required=true;$('#email-submit').textContent='Verify & claim 100 points';$('#verify-code').focus();return; }
    if(email!==requestedEmail || $('#verify-code').value.trim()!=='123456'){ $('#email-error').textContent='Enter the demo code 123456 to continue.';return; }
    state.verified=true;state.email=email;state.balance+=100;save();render();$('#email-dialog').close();toast('Demo email verified. 100 extra points added — your progress is kept.');
  };
  $('#daily').onclick = () => { if(!state.verified)return openEmail(); const day = new Date().toLocaleDateString('en-CA'); if(state.daily===day)return;state.daily=day;state.balance+=20;save();render();toast('20 free points added.'); };
  $('#settle').onclick = () => { state.picks.filter(p=>!p.settled).forEach(p=>{p.settled=true;p.won=p.option===matches.find(m=>m.id===p.id).result;state.score+=p.won?p.stake:-p.stake;if(p.won)state.balance+=p.stake*2;});save();render();toast('Demo results settled. Check your history and reward points.'); };
  $('#reset').onclick = () => { if(!window.confirm('Reset all local demo points, predictions and redemptions?'))return;state=initial();selected && Object.keys(selected).forEach(k=>delete selected[k]);codeRequested=false;$('#email-form').reset();$('#verify-code').required=false;$('#code-step').hidden=true;$('#email-submit').textContent='Continue';save();render();toast('Demo reset. Your 100 guest points are ready.'); };
  render();
})();
