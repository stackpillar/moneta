/* Boot the app with an early error handler to capture the real stack. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const PROFILE = path.join(os.tmpdir(), 'moneta-stack2-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true, contextIsolation: true,
      preload: path.join(__dirname, 'preload-errors.js'),
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await sleep(2500);
  const errs = await win.webContents.executeJavaScript(`(() => window.__monetaErrors || [])()`).catch(() => 'n/a');
  console.log(JSON.stringify(errs, null, 2));
  app.exit(0);
});