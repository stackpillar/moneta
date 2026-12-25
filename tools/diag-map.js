/* Diagnostic: does the import preview button actually work? */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-map2-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));

  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.getElementById('authForm')`).catch(() => false)) break;
    await sleep(120);
  }

  const username = 'diag' + Math.random().toString(36).slice(2, 6);
  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = ${JSON.stringify(username)};
    document.getElementById('authPassword').value = 'diag-pass-1';
    document.getElementById('authConfirm').value = 'diag-pass-1';
    document.querySelector('[data-mode="signup"]').click();
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 120; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`).catch(() => false)) break;
    await sleep(150);
  }
  await sleep(500);
  await win.webContents.executeJavaScript(`(() => {
    const skip = document.querySelector('[data-action="onboarding-skip"]');
    if (skip) skip.click();
    return true;
  })()`);

  const out = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const log = {};
    try {
      M.Import.open();
      await sleep(500);
      log.pickHasFile = !!document.getElementById('importFile');
      const text = 'Date,Source,Account,Amount,Notes\\n2026-11-02,Salary,M-Pesa,90000,Imported one\\n2026-11-03,Salary,M-Pesa,1000,Imported two\\nplain row\\n';
      const file = new File([text], 'import.csv', { type: 'text/csv' });
      const input = document.getElementById('importFile');
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(1200);
      log.mapStep = !!document.getElementById('importSheet');
      log.mapSelects = [...document.querySelectorAll('[data-map]')].map((s) => s.dataset.map + '=' + s.value);
      const previewButton = document.querySelector('[data-action="import-preview"]');
      log.previewButton = !!previewButton;
      if (previewButton) previewButton.click();
      await sleep(800);
      log.hasPreview = !!document.querySelector('.import-preview');
      log.previewRows = document.querySelectorAll('.import-preview .data-table tbody tr').length;
      log.footText = (document.querySelector('.modal-foot') || {}).textContent;
      log.modalTitle = (document.querySelector('.modal-head h3') || {}).textContent;
    } catch (err) {
      log.error = String(err && err.stack || err);
    }
    return log;
  })()`).catch((e) => String(e));
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});