/* No checkout or price calculation: the existing product page owns both. */
function bundleUrl(value, search) {
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !(url.hostname === 'mmoexp.com' || url.hostname.endsWith('.mmoexp.com'))) return null;
  const incoming = new URLSearchParams(search);
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
    const value = incoming.get(key);
    if (value && value.length <= 150 && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.href;
}
if (typeof module !== 'undefined') module.exports = { bundleUrl };
if (typeof document !== 'undefined') {
  const config = window.MATCHDAY_CONFIG;
  document.querySelectorAll('[data-roster]').forEach(list => {
    config.teams[list.dataset.roster].players.forEach((name, index) => {
      const li = document.createElement('li');
      const number = document.createElement('span'); number.textContent = String(index + 1).padStart(2, '0');
      li.append(number, document.createTextNode(name || 'To be confirmed'));
      if (!name) li.className = 'unconfirmed';
      list.append(li);
    });
  });
  function track(event, team) {
    if (Array.isArray(window.dataLayer)) window.dataLayer.push({event, campaign: 'fc27_city_paris_20261014', team, placement: new URLSearchParams(location.search).get('utm_content') || 'direct'});
  }
  const selections = [...document.querySelectorAll('.selection')];
  selections.forEach(selection => selection.querySelector('summary').addEventListener('click', event => {
    event.preventDefault();
    const open = !selection.open;
    selections.forEach(item => item.open = open);
  }));
  document.querySelectorAll('.product-link').forEach(link => {
    const team = link.dataset.team;
    const target = bundleUrl(config.teams[team].productUrl, location.search);
    if (!target) { link.removeAttribute('href'); link.setAttribute('aria-disabled', 'true'); return; }
    link.href = target;
    link.addEventListener('click', () => track('matchday_bundle_click', team));
  });
  function updateClock() {
    const kickoff = Date.parse(config.kickoff);
    const remaining = Math.max(0, Math.floor((kickoff - Date.now()) / 1000));
    if (!Number.isFinite(kickoff)) { document.querySelector('#countdown-label').textContent = 'KICK-OFF TO BE CONFIRMED'; return; }
    if (!remaining) document.querySelector('#countdown-label').textContent = 'KICK-OFF TIME HAS PASSED';
    const values = {days: Math.floor(remaining / 86400), hours: Math.floor(remaining / 3600) % 24, minutes: Math.floor(remaining / 60) % 60, seconds: remaining % 60};
    for (const [id, value] of Object.entries(values)) document.getElementById(id).textContent = String(value).padStart(2, '0');
  }
  updateClock(); setInterval(updateClock, 1000);
  const deadline = Date.parse(config.offerEndsAt);
  if (Number.isFinite(deadline)) {
    function updateOffer() {
      if (Date.now() >= deadline) {
        document.querySelectorAll('.deal-tag').forEach(label => label.textContent = 'CLUB BUNDLE');
        document.querySelectorAll('.hero-discount,.card-offer,.offer-basis').forEach(label => label.hidden = true);
        document.querySelector('.offer-faq').textContent = 'The current bundle price and availability are shown on the product page.';
        document.querySelector('.hero-offer').textContent = 'EXPLORE THE CLUB BUNDLES';
        document.querySelectorAll('.offer-period').forEach(label => label.textContent = 'THIS MATCHDAY OFFER HAS ENDED');
      }
    }
    updateOffer(); setInterval(updateOffer, 1000);
  }
}
