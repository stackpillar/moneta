'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const PROFILE = path.join(os.tmpdir(), 'moneta-dbg-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile('D:/opencode/money-app/index.html');
  await new Promise((r) => setTimeout(r, 1500));
  const out = await win.webContents.executeJavaScript(`(() => {
    const s = '0 items counted';
    const { shape, vals } = M.I18n.normDyn(s);
    const key = shape.split('\\u0001').join('{n}').split('\\u0002').join('{d}');
    return {
      shape: JSON.stringify(shape), vals, key,
      hasRow: !!M.I18n.DYN[key], rowSw: M.I18n.DYN[key] && M.I18n.DYN[key].sw,
      trIn: M.I18n.trIn(s, 'sw'),
      tr: (M.I18n.set('sw'), M.I18n.tr(s)),
      dynCount: Object.keys(M.I18n.DYN).length,
    };
  })()`);
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});
