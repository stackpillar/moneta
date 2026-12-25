'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-dbg2-' + Date.now());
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
    const ctx = { sheets, sheet: '' };
    const inv = sheets.invoices;
    const res = {};
    try { res.direct = M.Formula.__cell(inv, 'F2', ctx); } catch (e) { res.directErr = e.message; }
    try { res.tokens = M.Formula.tokenise('Invoices.F2').map((t) => t.type + ':' + (t.text || t.op || t.value)); } catch (e) { res.tokErr = e.message; }
    try { res.parsed = M.Formula.parseRef('INVOICES.F2'); } catch (e) { res.parseErr = e.message; }
    try { res.tree = JSON.stringify(M.Formula.parse(M.Formula.tokenise('INVOICES.F2'))); } catch (e) { res.treeErr = e.message; }
    return res;
  })()`).catch((e) => ({ err: String(e && e.message) }));
  console.log(JSON.stringify(out, null, 1));
  app.exit(0);
});
