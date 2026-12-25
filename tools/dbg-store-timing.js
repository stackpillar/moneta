/* Answers one question: after M.Auth.signIn resolves, is the store loaded? */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-timing-' + Date.now());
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
    fill('authUsername', 'keeper');
    fill('authDisplay', 'Keeper');
    fill('authPassword', 'keeper1234');
    fill('authConfirm', 'keeper1234');
    const form = document.getElementById('authForm');
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit'));
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  console.log('1 after signup store income:', JSON.stringify(await js(`M.Store.get() ? M.Store.get().income.length : 'null'`)));

  await js(`(async () => { if (M.Auth.signOut) await M.Auth.signOut(); return true; })()`);
  await sleep(1500);
  console.log('2 after signOut store:', JSON.stringify(await js(`M.Store.get() === null ? 'null' : 'set'`)));

  const signInResult = await js(`(async () => {
    try { await M.Auth.signIn('keeper', 'keeper1234'); return { ok: true }; }
    catch (e) { return { threw: e.message }; }
  })()`);
  console.log('3 signIn returned:', JSON.stringify(signInResult));

  console.log('4 immediately after:', JSON.stringify(await js(`M.Store.get() === null ? 'null' : 'set:' + M.Store.get().income.length`)));

  await sleep(2000);
  console.log('5 after 2s:', JSON.stringify(await js(`M.Store.get() === null ? 'null' : 'set:' + M.Store.get().income.length`)));
  console.log('6 shell present:', JSON.stringify(await js(`!!document.querySelector('.app-shell')`)));
  console.log('7 stored ledger:', JSON.stringify(await js(`(() => { const r = localStorage.getItem('moneta.data.v1.keeper'); return r ? JSON.parse(r).income.length : 'none'; })()`)));
  app.exit(0);
});