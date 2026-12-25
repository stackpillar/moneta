/* Verifies every starter layout: count, and that its pre-filled formulas compute. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-tpl-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));

  const out = await win.webContents.executeJavaScript(`(() => {
    M.Store.load('admin');
    const tpls = M.Store.get().projectTemplates || [];
    const report = tpls.map((t) => {
      const sheet = { name: t.name.toLowerCase(), columns: t.columns, rows: (t.rows || []).map((r) => r.slice()) };
      const sheets = {}; sheets[sheet.name] = sheet;
      const computed = [];
      sheet.rows.forEach((row, ri) => {
        row.forEach((cell, ci) => {
          if (typeof cell === 'string' && cell.charAt(0) === '=') {
            let v = null, e = null;
            try { v = M.Formula.run(cell, { sheets, sheet: sheet.name }); } catch (err) { e = err.message; }
            computed.push({ row: ri + 2, col: ci, f: cell, v, e });
          }
        });
      });
      return { id: t.id, name: t.name, columns: t.columns.length, rows: (t.rows || []).length, computed };
    });
    return { count: tpls.length, templates: report };
  })()`).catch((e) => ({ err: String(e && e.message) }));

  fs.writeFileSync('D:/opencode/template-check.json', JSON.stringify({ out, errs }, null, 2));
  app.exit(0);
});
