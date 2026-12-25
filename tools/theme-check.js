/* Theme check: the saved theme paints before first paint, the picker lists all
   themes, and picking one swaps the palette and survives a reload. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-theme-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 700, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const out = {};
  const ev = (code) => win.webContents.executeJavaScript(code);

  await win.loadFile(path.join(ROOT, 'index.html'));
  out.bootTheme = await ev(`document.documentElement.getAttribute('data-theme')`);
  out.bgIsThemed = await ev(`getComputedStyle(document.body).backgroundColor`);

  /* Sign in as Admin so Settings is reachable. */
  await ev(`(() => {
    const f = document.getElementById('authForm');
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  for (let i = 0; i < 100 && !(await ev(`!!document.querySelector('.app-shell')`)); i++) {
    await new Promise((r) => setTimeout(r, 150));
  }

  await ev(`location.hash = '#/settings'`);
  await new Promise((r) => setTimeout(r, 700));
  out.cards = await ev(`document.querySelectorAll('.theme-card').length`);
  out.labels = await ev(`Array.from(document.querySelectorAll('.theme-card strong')).map((e) => e.textContent)`);

  await ev(`document.querySelector('[data-theme="forest"]').click()`);
  await new Promise((r) => setTimeout(r, 400));
  out.afterPick = await ev(`document.documentElement.getAttribute('data-theme')`);
  out.bgAfterPick = await ev(`getComputedStyle(document.body).backgroundColor`);
  out.selectedCard = await ev(`document.querySelectorAll('.theme-card.on').length`);
  out.toast = await ev(`(document.querySelector('#toastRoot') || {}).innerText || ''`);

  await ev(`location.reload()`);
  await new Promise((r) => setTimeout(r, 1500));
  out.afterReload = await ev(`document.documentElement.getAttribute('data-theme')`);
  out.bgAfterReload = await ev(`getComputedStyle(document.body).backgroundColor`);

  out.errors = errors;
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});