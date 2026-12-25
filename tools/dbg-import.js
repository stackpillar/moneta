/* Diagnoses why the import modal's file input is not found. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-dbgimp-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1700);

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'demo');
    fill('authDisplay', 'Demo');
    fill('authPassword', 'demo1234');
    fill('authConfirm', 'demo1234');
    document.getElementById('authForm').requestSubmit();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(700);

  const opened = await js(`(() => {
    M.Import.open();
    const modal = document.querySelector('#modalRoot .modal');
    return {
      modal: !!modal,
      bodyLen: modal ? modal.querySelector('.modal-body').innerHTML.length : 0,
      input: !!document.getElementById('importFile'),
      debug: M.Import._debug ? M.Import._debug().step : null,
    };
  })()`);
  console.log('after open:', JSON.stringify(opened));

  await sleep(600);
  const later = await js(`(() => ({
    input: !!document.getElementById('importFile'),
    step: M.Import._debug().step,
    modal: !!document.querySelector('#modalRoot .modal'),
  }))()`);
  console.log('after 600ms:', JSON.stringify(later));
  app.exit(0);
});