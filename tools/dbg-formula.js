'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-dbg-' + Date.now());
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
    const calc = (e) => M.Formula.run(e, { sheets, sheet: '' });
    const inv = sheets.invoices;
    const res = {
      fRow: inv.rows[0],
      f1: calc('=Invoices.F2'),
      f2: M.Formula.run('=C2-D2', { sheets, sheet: 'invoices' }),
      sum: calc('=SUM(Invoices.F2:F5)'),
      c: calc('=Invoices.C2'),
      owed: calc('=SUM(Invoices.C2:C5)-SUM(Invoices.D2:D5)'),
    };
    return res;
  })()`).catch((e) => ({ err: String(e && e.message) }));
  console.log(JSON.stringify(out, null, 1));
  app.exit(0);
});
