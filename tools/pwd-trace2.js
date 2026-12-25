/* Debug the fresh-device sign-in path. */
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
    webPreferences: { sandbox: true, contextIsolation: true, partition: 'persist:dbg2' },
  });
  const logs = [];
  win.webContents.on('console-message', (e) => logs.push(String(e.message)));
  await win.loadFile(path.join(ROOT, 'index.html'));
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.getElementById('authForm')`).catch(() => false)) break;
    await sleep(120);
  }

  const username = 'db' + Math.random().toString(36).slice(2, 7);
  const password = 'first-pass-1';
  /* device A creates */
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
  await sleep(300);
  await win.webContents.executeJavaScript(`(() => { M.Store.commit((st) => st.income.push({ id:'m', date:'2026-11-29', amount: 5, source:'Salary', account:'M-Pesa', notes:'m' })); M.UI.refresh(); return true; })()`);
  await sleep(3000);
  console.log('A created:', await win.webContents.executeJavaScript(`M.Store.get().income.length`));

  /* wipe the local profile to simulate a brand-new device */
  await win.webContents.executeJavaScript(`(async () => {
    const keys = Object.keys(localStorage);
    localStorage.clear();
    return keys.length;
  })()`);
  await win.webContents.executeJavaScript(`M.Auth.signOut(); true`);
  await sleep(800);

  /* device B signs in from the cloud alone */
  const bResult = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const out = {};
    try {
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = ${JSON.stringify(password)};
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      for (let i = 0; i < 100; i++) {
        if (document.querySelector('.app-shell') && M.Store.get()) break;
        await sleep(150);
      }
      out.shell = !!document.querySelector('.app-shell');
      out.hasState = !!M.Store.get();
      out.income = M.Store.get() ? M.Store.get().income.length : null;
      out.user = M.Auth.current();
      out.error = (document.getElementById('authError') || {}).textContent || '';
    } catch (e) {
      out.thrown = String(e && e.message || e);
    }
    return out;
  })()`);
  console.log('B RESULT', JSON.stringify(bResult, null, 2));
  console.log('LOGS', JSON.stringify(logs.slice(0, 8), null, 2));
  app.exit(0);
});