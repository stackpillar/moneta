/* Diagnostic: complete the import wizard and report each step. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-diag4-' + Date.now());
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
  await sleep(700);
  await win.webContents.executeJavaScript(`(() => {
    const skip = document.querySelector('[data-action="onboarding-skip"]');
    if (skip) skip.click();
    return true;
  })()`);

  const steps = [];
  await win.webContents.executeJavaScript(`(() => { M.Import.open(); return true; })()`);
  await sleep(500);
  steps.push(['open', await win.webContents.executeJavaScript(`!!document.getElementById('importFile')`)]);

  await win.webContents.executeJavaScript(`(async () => {
    const text = 'Date,Source,Account,Amount,Notes\n2026-11-02,Salary,M-Pesa,90000,Imported one\n2026-11-03,Salary,M-Pesa,1000,Imported two\nplain row\n';
    const file = new File([text], 'import.csv', { type: 'text/csv' });
    const input = document.getElementById('importFile');
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(1000);
  const mapState = await win.webContents.executeJavaScript(`(() => ({
    sheet: !!document.getElementById('importSheet'),
    error: (document.getElementById('importError') || {}).textContent,
    selects: [...document.querySelectorAll('[data-map]')].map((s) => ({ i: s.dataset.map, v: s.value })),
    dropped: [...document.querySelectorAll('[data-drop]')].map((b) => b.dataset.drop),
    targetButtons: [...document.querySelectorAll('.import-target')].map((b) => b.dataset.target + ':' + b.className),
  }))()`);
  console.log('MAP', JSON.stringify(mapState, null, 2));

  await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-target="income"]')?.click(); return true; })()`);
  await sleep(500);
  const afterTarget = await win.webContents.executeJavaScript(`(() => ({
    sheet: !!document.getElementById('importSheet'),
    error: (document.getElementById('importError') || {}).textContent,
    selects: [...document.querySelectorAll('[data-map]')].map((s) => ({ i: s.dataset.map, v: s.value })),
  }))()`);
  console.log('AFTER TARGET', JSON.stringify(afterTarget, null, 2));

  await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="import-preview"]')?.click(); return true; })()`);
  await sleep(700);
  const preview = await win.webContents.executeJavaScript(`(() => ({
    title: (document.querySelector('.modal-head h3') || {}).textContent,
    error: (document.getElementById('importError') || {}).textContent,
    rows: document.querySelectorAll('.import-preview .data-table tbody tr').length,
    problems: (document.querySelector('.import-problems') || {}).textContent || '',
    stats: [...document.querySelectorAll('.import-preview .data-stats strong')].map((n) => n.textContent),
  }))()`);
  console.log('PREVIEW', JSON.stringify(preview, null, 2));

  await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="import-confirm"]')?.click(); return true; })()`);
  await sleep(800);
  const done = await win.webContents.executeJavaScript(`(() => ({
    title: (document.querySelector('.modal-head h3') || {}).textContent,
    imported: M.Store.get().income.filter((t) => /^Imported/.test(t.notes)).map((t) => t.notes + ' ' + t.source + ' ' + t.amount),
    remembered: M.Store.get().config.incomeSources,
    accounts: M.Store.get().config.accounts,
  }))()`);
  console.log('DONE', JSON.stringify(done, null, 2));
  app.exit(0);
});