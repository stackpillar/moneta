/* Boot check: load index.html in a clean profile and report what happens. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const PROFILE = path.join(os.tmpdir(), 'moneta-bootprofile-' + Date.now());
fs.rmSync(PROFILE, { recursive: true, force: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, preload: path.join(__dirname, 'preload-errors.js') },
  });
  const logs = [];
  win.webContents.on('console-message', (e) => {
    const frames = (e.stackTrace || []).map((f) => `${f.functionName || '?'}@${String(f.url || '').split('/').pop()}:${f.line}`).join(' > ');
    logs.push(`${e.message} ${frames ? '## ' + frames : ''}`);
  });
  win.webContents.on('render-process-gone', (e, d) => logs.push('GONE ' + JSON.stringify(d)));
  try {
    await win.loadFile(path.join(__dirname, '..', 'index.html'));
  } catch (e) {
    console.log('loadFile failed', String(e));
  }
  await new Promise((r) => setTimeout(r, 2500));
  const out = await win.webContents.executeJavaScript(`(() => ({
    form: !!document.getElementById('authForm'),
    body: document.body.innerText.slice(0, 200),
    scripts: document.scripts.length,
    M: !!window.M, auth: !!(window.M && M.Auth),
    errors: window.__monetaErrors || [],
  }))()`).catch((e) => ({ error: String(e) }));
  console.log(JSON.stringify({ out, logs }, null, 2));
  app.exit(0);
});