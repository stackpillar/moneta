/* Diagnostics: what the onboarding and import modals actually contain. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-diag-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const logs = [];
  win.webContents.on('console-message', (e) => logs.push(String(e.message)));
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
    const ready = await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`);
    if (ready) break;
    await sleep(150);
  }
  await sleep(800);

  const onboardingState = await win.webContents.executeJavaScript(`(() => ({
    modal: !!document.querySelector('.modal'),
    modalTitle: (document.querySelector('.modal-head h3') || {}).textContent,
    formId: (document.querySelector('.modal-body form') || {}).id,
    fields: [...document.querySelectorAll('.modal-body [name]')].map((n) => n.name),
    nextButton: !!document.querySelector('[data-action="onboarding-next"]'),
    footerText: (document.querySelector('.modal-foot') || {}).textContent,
  }))()`);
  console.log('ONBOARDING', JSON.stringify(onboardingState, null, 2));

  /* try one step */
  await win.webContents.executeJavaScript(`(() => {
    const next = document.querySelector('[data-action="onboarding-next"]');
    if (next) next.click();
    return true;
  })()`);
  await sleep(500);
  const afterNext = await win.webContents.executeJavaScript(`(() => ({
    title: (document.querySelector('.modal-head h3') || {}).textContent,
    fields: [...document.querySelectorAll('.modal-body [name]')].map((n) => n.name),
  }))()`);
  console.log('AFTER NEXT', JSON.stringify(afterNext, null, 2));

  /* import */
  await win.webContents.executeJavaScript(`(() => { M.Import.open(); return true; })()`);
  await sleep(600);
  const importState = await win.webContents.executeJavaScript(`(() => {
    const input = document.getElementById('importFile');
    return {
      modal: !!document.querySelector('.modal'),
      title: (document.querySelector('.modal-head h3') || {}).textContent,
      hasInput: !!input,
      error: (document.getElementById('importError') || {}).textContent || '',
      targets: [...document.querySelectorAll('.import-target')].map((b) => b.dataset.target),
    };
  })()`);
  console.log('IMPORT', JSON.stringify(importState, null, 2));

  const fileResult = await win.webContents.executeJavaScript(`(async () => {
    const text = 'Date,Source,Amount\\n2026-11-02,Salary,90000\\n';
    const file = new File([text], 'import.csv', { type: 'text/csv' });
    const input = document.getElementById('importFile');
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(1200);
  const afterFile = await win.webContents.executeJavaScript(`(() => ({
    sheet: !!document.getElementById('importSheet'),
    error: (document.getElementById('importError') || {}).textContent || '',
    title: (document.querySelector('.modal-head h3') || {}).textContent,
    fileName: (document.getElementById('importName') || {}).textContent || '',
  }))()`);
  console.log('AFTER FILE', JSON.stringify(afterFile, null, 2));
  console.log('LOGS', JSON.stringify(logs, null, 2));
  app.exit(0);
});