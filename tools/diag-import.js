/* Diagnostic: run the import wizard end to end and report the exact failure. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-diag3-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);

  const username = 'diag' + Math.random().toString(36).slice(2, 6);
  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = ${JSON.stringify(username)};
    document.getElementById('authPassword').value = 'diag-pass-1';
    document.getElementById('authConfirm').value = 'diag-pass-1';
    document.querySelector('[data-mode="signup"]').click();
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`)) break;
    await sleep(150);
  }
  await sleep(600);
  await win.webContents.executeJavaScript(`(() => {
    const skip = document.querySelector('[data-action="onboarding-skip"]');
    if (skip) skip.click();
    return true;
  })()`);

  /* instrument readFile with the stack */
  const instrumented = await win.webContents.executeJavaScript(`(async () => {
    const out = {};
    const text = 'Date,Source,Amount\\n2026-11-02,Salary,90000\\n';
    const file = new File([text], 'import.csv', { type: 'text/csv' });
    try {
      /* call the same path the wizard uses, but catch precisely */
      const sheets = M.Sheets.fromCSV(text);
      out.parsed = JSON.stringify(sheets).slice(0, 160);
      const flat = [];
      sheets.forEach((s) => { s.rows.forEach((r) => r.forEach((c) => flat.push(c))); });
      out.flats = flat.length;
      const anyFields = ['date', 'item', 'category', 'cost', 'value', 'status', 'notes'];
      const mapping = M.Sheets.guessMapping(sheets[0].rows[0], null);
      out.mapping = JSON.stringify(mapping);
      const auto = anyFields.filter((f) => mapping[f] !== undefined);
      out.auto = auto;
    } catch (e) {
      out.error = String(e && e.stack || e);
    }
    return out;
  })()`);
  console.log('PARSE', JSON.stringify(instrumented, null, 2));

  /* now the real wizard path */
  await win.webContents.executeJavaScript(`(() => { M.Import.open(); return true; })()`);
  await sleep(500);
  await win.webContents.executeJavaScript(`(async () => {
    const text = 'Date,Source,Amount\\n2026-11-02,Salary,90000\\n';
    const file = new File([text], 'import.csv', { type: 'text/csv' });
    const input = document.getElementById('importFile');
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    try { input.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    return true;
  })()`);
  await sleep(1000);
  const after = await win.webContents.executeJavaScript(`(() => ({
    sheet: !!document.getElementById('importSheet'),
    error: (document.getElementById('importError') || {}).textContent || '',
    title: (document.querySelector('.modal-head h3') || {}).textContent,
  }))()`);
  console.log('AFTER', JSON.stringify(after, null, 2));

  /* monkey-patch to catch the internal error */
  const patched = await win.webContents.executeJavaScript(`(async () => {
    const out = {};
    const original = window.onerror;
    window.onerror = function (msg) { out.onerror = String(msg); return false; };
    return out;
  })()`);
  await sleep(300);
  console.log('ONERROR', JSON.stringify(patched, null, 2));

  app.exit(0);
});