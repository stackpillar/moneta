/* Boot diagnostic: load index.html cleanly and report any script error. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const PROFILE = path.join(os.tmpdir(), 'moneta-bootdiag-' + Date.now());
fs.rmSync(PROFILE, { recursive: true, force: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const logs = [];
  win.webContents.on('console-message', (e) => {
    const frames = (e.stackTrace || []).map((f) => `${f.functionName || '?'}@${String(f.url || '').split('/').pop()}:${f.line}`).join(' > ');
    logs.push(`${e.level}|${e.message}${frames ? ' ## ' + frames : ''}`);
  });
  try {
    await win.loadFile(path.join(__dirname, '..', 'index.html'));
    console.log('loadFile OK');
  } catch (e) {
    console.log('loadFile FAILED: ' + String(e && e.message));
  }
  await new Promise((r) => setTimeout(r, 2000));
  const probe = await win.webContents.executeJavaScript(`(() => ({
    scripts: Array.from(document.scripts).map((s) => s.getAttribute('src') || 'inline'),
    hasM: !!window.M,
    hasAuth: !!(window.M && window.M.Auth),
    hasUI: !!(window.M && window.M.UI),
    hasPages: !!(window.M && window.M.PH),
    hasNotify: !!(window.M && window.M.Notify),
  }))()`).catch((e) => ({ jsError: String(e) }));
  console.log(JSON.stringify({ probe, logs }, null, 2));
  app.exit(0);
});