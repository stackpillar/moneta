/* Verifies the Android back button navigates instead of exiting:
   modal first, then the drawer, then back through pages, then a confirm-to-exit
   at the dashboard. Run with: npx electron tools/back-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-back-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

/* A fake Capacitor bridge so the handler's own detection path is exercised,
   not a real Android runtime. */
const fakeCapacitor = `
  window.__backEvents = [];
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      App: {
        addListener: (name, cb) => { window.__backEvents.push({ name, cb }); return { remove: () => {} }; },
        exitApp: () => { window.__exited = true; },
      },
    },
  };
`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await win.webContents.executeJavaScript(fakeCapacitor);
  await sleep(1500);

  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(1200);

  const js = (expression) => win.webContents.executeJavaScript(expression)
    .catch((e) => ({ __error: String(e && e.message) }));
  const out = {};

  /* The listener must be registered on the real (faked) bridge. */
  out.registered = await js(`(() => ({
    listeners: (window.__backEvents || []).length,
    name: (window.__backEvents[0] || {}).name,
    hasBack: !!M.Back,
  }))()`);

  const pressBack = () => js(`(() => {
    const l = (window.__backEvents || [])[0];
    if (!l || !l.cb) return { noListener: true };
    l.cb();
    return { fired: true };
  })()`);

  /* 1 — a modal takes the Back press and closes. */
  await js(`location.hash = '#/income'`);
  await sleep(800);
  await js(`document.querySelector('[data-action="add-income"]').click()`);
  await sleep(700);
  const modalBefore = await js(`!!document.querySelector('.modal')`);
  await pressBack();
  await sleep(500);
  const modalAfter = await js(`!!document.querySelector('.modal')`);
  out.modalCloses = { before: modalBefore, after: modalAfter };

  /* 2 — the mobile drawer closes, and does not change page. */
  await js(`M.UI.state.sidebarOpen = true; document.body.classList.add('sidebar-open')`);
  await sleep(300);
  const drawerBefore = await js(`document.body.classList.contains('sidebar-open')`);
  await pressBack();
  await sleep(400);
  const drawerAfter = await js(`document.body.classList.contains('sidebar-open')`);
  const routeHeld = await js(`M.UI.state.route`);
  out.drawerCloses = { before: drawerBefore, after: drawerAfter, routeHeld };

  /* 3 — a deeper page goes back rather than exiting. */
  await js(`location.hash = '#/loans'`);
  await sleep(800);
  const routeBefore = await js(`M.UI.state.route`);
  await pressBack();
  await sleep(1200);
  const routeAfter = await js(`M.UI.state.route`);
  const exitedEarly = await js(`!!window.__exited`);
  out.pageGoesBack = { before: routeBefore, after: routeAfter, exitedEarly };

  /* 4 — at the dashboard, one press warns, a second leaves. */
  await js(`M.UI.go('dashboard')`);
  await sleep(800);
  await js(`window.__exited = false`);
  await pressBack();
  await sleep(400);
  const firstWarn = await js(`({ exited: !!window.__exited, toast: (document.querySelector('#toastRoot') || {}).innerText || '' })`);
  await sleep(3000); /* past the arm window */
  await pressBack();
  await sleep(600);
  const secondExit = await js(`!!window.__exited`);
  out.exitNeedsTwoPresses = { first: firstWarn, second: secondExit };

  /* 5 — a second press inside the arm window leaves immediately. */
  await js(`M.UI.go('dashboard'); window.__exited = false;`);
  await sleep(600);
  await pressBack();
  await sleep(300);
  await pressBack();
  await sleep(400);
  out.quickSecondPressExits = await js(`!!window.__exited`);

  check('the back listener is registered', out.registered.listeners === 1 && out.registered.name === 'backButton', out.registered);
  check('back closes a modal first', out.modalCloses.before === true && out.modalCloses.after === false, out.modalCloses);
  check('back closes the drawer without changing page',
    out.drawerCloses.before === true && out.drawerCloses.after === false && out.drawerCloses.routeHeld !== 'settings', out.drawerCloses);
  check('back navigates instead of exiting',
    out.pageGoesBack.before !== 'dashboard' && out.pageGoesBack.after === 'dashboard' && out.pageGoesBack.exitedEarly === false,
    out.pageGoesBack);
  check('one press at home warns rather than quits',
    out.exitNeedsTwoPresses.first.exited === false, out.exitNeedsTwoPresses);
  check('a second press at home leaves',
    out.exitNeedsTwoPresses.second === true, out.exitNeedsTwoPresses);
  check('two quick presses leave immediately', out.quickSecondPressExits === true, out.quickSecondPressExits);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});