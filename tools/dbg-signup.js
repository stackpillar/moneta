/* Diagnoses the signup path used by the visual checks. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-dbg6-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1360, height: 880, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c);
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1800);

  const step1 = await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (!tab) return { noTab: true };
    tab.click();
    return {
      selected: document.querySelector('.auth-tabs button[aria-selected="true"]').dataset.mode,
      btnText: document.getElementById('authSubmit').textContent,
      hidden: Array.from(document.querySelectorAll('.auth-form [data-when]')).map((e) => e.dataset.when + ':' + (e.hidden ? 'hidden' : 'shown')),
    };
  })()`);

  const step2 = await js(`(() => {
    document.getElementById('authUsername').value = 'demo';
    document.getElementById('authDisplay').value = 'Demo';
    document.getElementById('authPassword').value = 'demo1234';
    document.getElementById('authConfirm').value = 'demo1234';
    document.getElementById('authForm').requestSubmit
      ? document.getElementById('authForm').requestSubmit()
      : document.getElementById('authSubmit').click();
    return true;
  })()`);

  await sleep(2500);

  const step3 = await js(`(() => ({
    err: (document.getElementById('authError') || {}).textContent || '',
    errHidden: (document.getElementById('authError') || {}).hidden,
    shell: !!document.querySelector('.app-shell'),
    users: JSON.parse(localStorage.getItem('moneta.users.v1') || '{}').users.map((u) => u.username),
    sess: localStorage.getItem('moneta.session.v1'),
  }))()`).catch((e) => ({ e: e.message }));

  console.log(JSON.stringify({ step1, step3, errs }, null, 1));
  app.exit(0);
});