(function () {
  function updateHome() {
    const panel = document.querySelector('.home-match-first #arena-panel');
    if (!panel) return;
    if (window.__STATIC_FRONTEND) {
      const action = panel.querySelector('.arena-actions button:first-child');
      if (action) {
        const link = document.createElement('a');
        link.className = 'home-view-matches';
        link.href = 'sports.html';
        link.textContent = 'View matches';
        action.replaceWith(link);
      }
      const note = panel.querySelector('.hosted-preview-note');
      if (note && !note.dataset.updated) {
        note.dataset.updated = 'true';
        note.textContent = 'Browse matches and rewards. Sign-in, check-in and predictions are coming soon.';
      }
    }
  }
  updateHome();
  new MutationObserver(updateHome).observe(document.querySelector('main') || document.body, {childList: true, subtree: true});
})();
