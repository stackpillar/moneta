/* Trace what actually happens during a password change on device A. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 860,
    webPreferences: { sandbox: true, contextIsolation: true, partition: 'persist:trace' },
  });
  const logs = [];
  win.webContents.on('console-message', (e) => logs.push(String(e.message)));
  await win.loadFile(path.join(ROOT, 'index.html'));
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.getElementById('authForm')`).catch(() => false)) break;
    await sleep(120);
  }

  const username = 'tr' + Math.random().toString(36).slice(2, 7);
  const password = 'first-pass-1';
  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = ${JSON.stringify(username)};
    document.getElementById('authPassword').value = ${JSON.stringify(password)};
    document.getElementById('authConfirm').value = ${JSON.stringify(password)};
    document.querySelector('[data-mode="signup"]').click();
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 160; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`).catch(() => false)) break;
    await sleep(150);
  }
  await win.webContents.executeJavaScript(`(() => { const s=document.querySelector('[data-action="onboarding-skip"]'); if(s) s.click(); return true; })()`);
  await sleep(500);
  await win.webContents.executeJavaScript(`(() => { M.Store.commit((st) => st.income.push({ id:'m', date:'2026-11-28', amount: 1, source:'Salary', account:'M-Pesa', notes:'m' })); M.UI.refresh(); return true; })()`);
  await sleep(2500);

  const id = await win.webContents.executeJavaScript(`M.Auth.record().accountId`);
  const before = await win.webContents.executeJavaScript(`M.Sync.session ? M.Sync.session.accountId : null`);

  const changeResult = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      await M.Auth.changePassword(${JSON.stringify(password)}, 'second-pass-2');
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e.message) }; }
  })()`);
  await sleep(2500);

  const after = await win.webContents.executeJavaScript(`M.Sync.session ? M.Sync.session.accountId : null`);
  console.log(JSON.stringify({
    username, id, sessionIdBefore: before, sessionIdAfter: after,
    changeResult, logs: logs.slice(0, 12),
  }, null, 2));
  app.exit(0);
});