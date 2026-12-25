/* Diagnostic: does the linked workbook reach the app? */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-diag-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1800));

  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 1200));

  const out = await win.webContents.executeJavaScript(`(() => {
    const res = {};
    res.hasFn = typeof M.Store.__linkedWorkbook;
    res.formula = typeof M.Formula;
    try {
      res.templates = (M.Store.get().projectTemplates || []).map((t) => t.id);
      res.hasLinked = (M.Store.get().projectTemplates || []).some((t) => t.id === 'biz-linked');
    } catch (e) { res.templatesErr = e.message; }
    try {
      const wb = M.Store.__linkedWorkbook();
      res.sheets = wb.map((s) => ({ name: s.name, rows: s.rows.length }));
    } catch (e) { res.wbErr = e.message; }
    try {
      const sheets = {};
      M.Store.__linkedWorkbook().forEach((s) => { sheets[s.name.toLowerCase()] = s; });
      res.calc = {
        invoiced: M.Formula.run('=SUM(Invoices.C2:C5)', { sheets, sheet: '' }),
        collected: M.Formula.run('=SUM(Payments.C2:C4)', { sheets, sheet: '' }),
        owed: M.Formula.run('=SUM(Invoices.E2:E5)', { sheets, sheet: '' }),
      };
    } catch (e) { res.calcErr = e.message; }
    return res;
  })()`).catch((e) => 'THREW: ' + String(e && e.message));

  fs.writeFileSync('D:/opencode/diag.json', JSON.stringify({ out, errors }, null, 2));
  app.exit(0);
});