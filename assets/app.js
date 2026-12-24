/* Moneta — boot */
(function (M) {
  'use strict';
  function fail(error) {
    console.error(error);
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `<div style="max-width:640px;margin:12vh auto;padding:32px;font-family:'Segoe UI',system-ui,sans-serif">
        <h1 style="margin:0 0 8px">Moneta could not start</h1>
        <p style="color:#64748B">Reload the app. If it keeps happening, check the browser console for details.</p>
        <pre style="white-space:pre-wrap;background:#F1F5F9;padding:16px;border-radius:12px;font-size:12px">${String(error && error.stack || error)}</pre>
      </div>`;
    }
  }

  async function boot() {
    M.Theme.init();
    await M.Auth.ensureAccounts();
    M.UI.init();
    M.Auth.renderAuth('signin');
    /* Reminders only start once a ledger is actually open. */
    M.Notify.start();
    /* Android's Back gesture navigates instead of closing the app. */
    if (M.Back) M.Back.init();
    /* The phone checks for a newer APK and offers to install it. */
    if (M.AppUpdater) M.AppUpdater.start();
    /* Row selection: tick a few rows and analyse them. */
    if (M.Analysis) M.Analysis.init();
    /* Ctrl+K: find anything, go anywhere. */
    if (M.Palette) M.Palette.init();
    /* The privacy mask and its keyboard shortcut. */
    if (M.Privacy) M.Privacy.init();
    /* The idle lock: watches for a walk-away and covers the books. */
    if (M.Lock) M.Lock.init();
    /* Add any recurring entry whose date has arrived this month. */
    if (M.Recurring) {
      try {
        const made = M.Recurring.runDue(new Date());
        if (made.length && M.UI) M.UI.toast(`Added ${made.length} recurring ${made.length === 1 ? 'entry' : 'entries'} for this month`);
      } catch (e) { console.warn('Recurring entries failed', e); }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot().catch(fail));
  else boot().catch(fail);
})(window.M);