/* Signs up in an isolated profile (with the network stubbed out so the
   sandbox run never waits on the cloud), then captures the shell, Projects
   and Settings so the icon can be checked by eye. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-visual-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1360, height: 880,
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => { errs.push(String(e && e.message)); return null; });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1800);

  /* The app's real account must never be touched, and this run must not hang
     on a network round-trip, so the fetch is stubbed for the whole session. */
  await js(`window.fetch = () => Promise.reject(new Error('offline sandbox')); true`);

  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'demo');
    fill('authDisplay', 'Demo');
    fill('authPassword', 'demo1234');
    fill('authConfirm', 'demo1234');
    document.getElementById('authForm').requestSubmit
      ? document.getElementById('authForm').requestSubmit()
      : document.getElementById('authSubmit').click();
    return true;
  })()`);

  for (let i = 0; i < 90; i++) {
    if (await js(`!!document.querySelector('.app-shell')`)) break;
    await sleep(200);
  }
  await sleep(1200);

  const authError = await js(`((document.getElementById('authError') || {}).textContent || '')`);
  console.log('auth error:', JSON.stringify(authError));

  /* The setup questions belong to the user, so they are dismissed here only
     to let the shell behind them be captured. */
  await js(`(() => {
    const skip = Array.from(document.querySelectorAll('button')).find((b) => /skip for now/i.test(b.textContent || ''));
    if (skip) skip.click();
    return !!skip;
  })()`);
  await sleep(1200);

  const shot = async (name, hash, wait) => {
    await js(`location.hash = '${hash}'; true`);
    await sleep(wait);
    /* Hidden windows keep the last painted frame; nudge a repaint. */
    win.setSize(1361, 881);
    await sleep(300);
    win.setSize(1360, 880);
    await sleep(900);
    const img = await win.webContents.capturePage();
    fs.writeFileSync('D:/opencode/' + name + '.png', img.toPNG());
  };

  await shot('v-shell', '#/dashboard', 1500);
  await shot('v-projects', '#/projects', 1500);
  await shot('v-settings', '#/settings', 1500);

  const state = await js(`(() => ({
    shell: !!document.querySelector('.app-shell'),
    avatars: document.querySelectorAll('.avatar img').length,
    brand: (document.querySelector('.brand-mark img') || {}).naturalWidth || 0,
    route: location.hash,
    tabRows: document.querySelectorAll('.wb-sheet, .wb-tab, [data-sheet]').length,
  }))()`);

  console.log(JSON.stringify({ state, errs }, null, 1));
  app.exit(0);
});