'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-dbg3-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);
  const out = await win.webContents.executeJavaScript(`(() => {
    const sheets = {};
    M.Store.__linkedWorkbook().forEach((s) => { sheets[s.name.toLowerCase()] = s; });
    const ctx = { sheets, sheet: '', __probe: true };
    const inv = sheets.invoices;
    const res = {};
    res.compiledDirect = JSON.stringify(M.Formula.compile('=C2-D2'));
    res.directRun = M.Formula.run('=C2-D2', { sheets, sheet: 'invoices', __probe: true });
    res.cell = M.Formula.__cell(inv, 'F2', ctx);
    res.err = ctx.__error || null;
    res.raw = inv.rows[0];
    return res;
  })()`).catch((e) => ({ err: String(e && e.message) }));
  console.log(JSON.stringify(out, null, 1));
  app.exit(0);
});
