/* Loads the app bare and reports every console error, so a broken script is
   found by name rather than by guessing. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-syn-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const msgs = [];
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') msgs.push(String(e.message));
  });
  win.webContents.on('render-process-gone', (e) => msgs.push('process gone: ' + JSON.stringify(e.details)));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(2500);
  const loaded = await win.webContents.executeJavaScript(`(() => ({
    names: Object.keys(window.M || {}).sort(),
    count: Object.keys(window.M || {}).length,
  }))()`).catch((e) => ({ err: String(e && e.message) }));
  console.log(JSON.stringify({ loaded, msgs }, null, 1));
  app.exit(0);
});