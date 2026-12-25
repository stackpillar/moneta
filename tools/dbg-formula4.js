'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-dbg4-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);
  const out = await win.webContents.executeJavaScript(`(() => ({
    isF: M.Formula.isFormula('=C2-D2'),
    isF2: M.Formula.isFormula(' =C2-D2'),
    cellSrc: String(M.Formula.__cell).slice(0, 900),
  }))()`).catch((e) => ({ err: String(e && e.message) }));
  console.log(JSON.stringify(out, null, 1));
  app.exit(0);
});
