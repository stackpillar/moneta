/* Moneta — Android back button.

   On a phone the system Back gesture must behave like a browser back button:
   close what is on top, then walk back through the pages, and only leave the
   app when there is genuinely nowhere left to go. Without this, Capacitor hands
   the event to Android and the app closes instead of navigating. */
window.M = window.M || {};
(function (M) {
  'use strict';

  /* The dashboard is "home": backing out of it should ask, not quit silently. */
  const HOME = 'dashboard';
  let exitArmedAt = 0;
  const ARM_WINDOW_MS = 2600;

  function appPlugin() {
    const c = window.Capacitor;
    if (!c || !c.Plugins || !c.Plugins.App) return null;
    const App = c.Plugins.App;
    return typeof App.addListener === 'function' ? App : null;
  }

  function modalOpen() {
    return !!document.querySelector('.modal');
  }

  function sidebarOpen() {
    return document.body.classList.contains('sidebar-open');
  }

  /* Walk one step back through the router. Returns false when already home. */
  function stepBack() {
    const route = (M.UI && M.UI.state && M.UI.state.route) || HOME;
    if (route !== HOME) {
      const hash = location.hash.replace(/^#\/?/, '');
      /* One entry of history exists only if a previous route was visited;
         otherwise jump straight to the dashboard. */
      if (window.history.length > 1 && hash) {
        window.history.back();
        /* history.back() is async: make sure the app does not sit on a blank
           route if it never fires (some WebViews swallow it). */
        setTimeout(() => {
          const now = (M.UI && M.UI.state && M.UI.state.route) || HOME;
          if (now === route) M.UI.go(HOME);
        }, 260);
      } else {
        M.UI.go(HOME);
      }
      return true;
    }
    return false;
  }

  function handleBack() {
    /* 1 · anything floating on top takes the Back press first. */
    if (modalOpen()) {
      const close = document.querySelector('[data-action="close-modal"]');
      if (close) close.click();
      return;
    }
    /* 2 · the mobile drawer. */
    if (sidebarOpen() && M.UI && M.UI.state) {
      M.UI.state.sidebarOpen = false;
      document.body.classList.remove('sidebar-open');
      return;
    }
    /* 3 · a page deeper than the dashboard: go back one. */
    if (stepBack()) return;

    /* 4 · Home with a fresh press: ask once, then leave. */
    const now = Date.now();
    if (now - exitArmedAt < ARM_WINDOW_MS) {
      exitArmedAt = 0;
      const App = appPlugin();
      if (App && App.exitApp) App.exitApp();
      return;
    }
    exitArmedAt = now;
    if (M.UI && M.UI.toast) M.UI.toast('Press back again to leave Moneta', 'info');
  }

  function init() {
    const App = appPlugin();
    if (!App) return;
    App.addListener('backButton', () => handleBack());
  }

  M.Back = { init, handleBack };
})(window.M);