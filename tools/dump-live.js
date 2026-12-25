/* READ-ONLY dump of the real Moneta profile's localStorage. Does not write anything. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const REAL_PROFILE = path.join(os.homedir(), 'AppData', 'Roaming', 'Moneta');
app.setPath('userData', REAL_PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));

  const out = await win.webContents.executeJavaScript(`(() => {
    const keys = Object.keys(localStorage);
    const info = { keys, sizes: {}, samples: {} };
    keys.forEach((k) => {
      const v = localStorage.getItem(k) || '';
      info.sizes[k] = v.length;
      info.samples[k] = v.slice(0, 300);
    });
    return info;
  })()`).catch((e) => ({ err: String(e && e.message) }));

  fs.writeFileSync('D:/opencode/live-store.json', JSON.stringify(out, null, 2));
  app.exit(0);
});
