/* Reproduces the reported bug: a username or password changed locally is
   overwritten by a stale vault copy on the next sync.

   The fix under test: a local change that has never been published wins over
   whatever the cloud still remembers. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-rename-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1700);

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'firstname');
    fill('authDisplay', 'First');
    fill('authPassword', 'firstpass1');
    fill('authConfirm', 'firstpass1');
    document.getElementById('authForm').requestSubmit();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(700);

  const before = await js(`(() => {
    const u = M.Auth.record();
    return { username: u.username, hash: u.hash.slice(0, 12) };
  })()`);

  /* 1. Change the password. */
  const pw = await js(`(async () => {
    try { await M.Auth.changePassword('firstpass1', 'brandnewpass1'); return { ok: true }; }
    catch (e) { return { threw: e.message }; }
  })()`);
  check('the password change succeeded', pw && pw.ok === true, pw);

  const afterPassword = await js(`(() => M.Auth.record().hash.slice(0, 12))()`);
  check('the new password hash is live', before && afterPassword && afterPassword !== before.hash, { before, afterPassword });

  /* 2. A stale vault arrives carrying the OLD password and OLD username. This
        is exactly what a sync pulls after a change that never got pushed. */
  const adopted = await js(`(() => {
    const db = JSON.parse(localStorage.getItem('moneta.users.v1'));
    const stale = db.users.find((u) => u.username === 'firstname');
    return M.Auth.adoptRemoteAccount({
      username: 'firstname',
      displayName: 'First',
      password: { salt: stale.salt, hash: stale.hash, iterations: stale.iterations },
    });
  })()`);

  const afterStale = await js(`(() => {
    const u = M.Auth.record();
    return { username: u.username, hash: u ? u.hash.slice(0, 12) : null };
  })()`);
  check('a stale vault did not overwrite the new password',
    afterStale && afterStale.hash === afterPassword, { afterPassword, afterStale, adopted });

  /* 3. The same for a rename. */
  const renamed = await js(`(async () => {
    try { await M.Auth.renameAccount('secondname'); return { ok: true }; }
    catch (e) { return { threw: e.message }; }
  })()`);
  check('the rename succeeded', renamed && renamed.ok === true, renamed);

  const afterRename = await js(`(() => M.Auth.current())()`);
  check('the account is now called secondname', afterRename === 'secondname', afterRename);

  /* A vault that still remembers the old name arrives. */
  await js(`(() => M.Auth.adoptRemoteAccount({
    username: 'firstname', displayName: 'First',
  }))()`);

  const afterStaleRename = await js(`(() => M.Auth.current())()`);
  check('a stale vault did not undo the rename', afterStaleRename === 'secondname',
    { afterRename, afterStaleRename });

  /* 4. Signing in with the NEW password still works, and the ledger is open. */
  const signIn = await js(`(async () => {
    await M.Auth.signOut();
    try { await M.Auth.signIn('secondname', 'brandnewpass1'); return { ok: true }; }
    catch (e) { return { threw: e.message }; }
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  const final = await js(`(() => ({ income: M.Store.get() ? M.Store.get().income.length : null }))()`);

  check('signing in with the new name and password works', signIn && signIn.ok === true, signIn);
  check('and the ledger is open', final && final.income === 0, final);
  check('no console errors', errs.length === 0, errs);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, before, pw, afterPassword, afterStale, renamed, afterRename, afterStaleRename, signIn, final, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
});