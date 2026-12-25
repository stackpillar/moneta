/* Capture the full stack of the boot-time error. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const PROFILE = path.join(os.tmpdir(), 'moneta-stack-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await sleep(2200);
  const stack = await win.webContents.executeJavaScript(`(() => window.__lastError || 'none')()`).catch((e) => String(e));
  const logs = [];
  win.webContents.on('console-message', (e) => logs.push(String(e.message)));
  /* re-register and force a render to catch it */
  await win.webContents.executeJavaScript(`(() => {
    window.__errs = [];
    window.addEventListener('error', (e) => { window.__errs.push(String(e.error && e.error.stack || e.message)); });
    try { M.Auth.signIn('admin', 'admin'); } catch (err) { window.__errs.push('signIn ' + err); }
    return true;
  })()`);
  await sleep(2500);
  const errs = await win.webContents.executeJavaScript(`window.__errs`);
  console.log(JSON.stringify({ stack, errs, logs }, null, 2));
  app.exit(0);
});