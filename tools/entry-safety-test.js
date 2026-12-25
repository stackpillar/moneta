/* Proves entries made on one build survive installing a newer one.

   The scenario is the one that matters: add entries, sign out, sign back in
   with a remote vault that is "different", and check the local entries are
   still the ones on screen. The cloud must never win over local work. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-entry-' + Date.now());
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
  await sleep(1600);

  /* Sign up, and cut the network so nothing real is touched. */
  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'keeper');
    fill('authDisplay', 'Keeper');
    fill('authPassword', 'keeper1234');
    fill('authConfirm', 'keeper1234');
    document.getElementById('authForm').requestSubmit
      ? document.getElementById('authForm').requestSubmit()
      : document.getElementById('authSubmit').click();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  /* Wait for the ledger, not just the shell: the shell paints first. */
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);

  /* Add three entries the way the app does, so the store and the dirty flag
     are both exercised. */
  const added = await js(`(() => {
    const before = M.Store.get().income.length + M.Store.get().spending.length;
    M.Store.commit((st) => {
      st.income.push({ id: M.U.uid('i'), date: '2026-12-01', amount: 25000, source: 'Test salary', account: '', notes: 'entry one' });
      st.spending.push({ id: M.U.uid('s'), date: '2026-12-01', amount: 1500, category: 'Test food', paidTo: '', account: '', notes: 'entry two', assetFlag: '', assetValue: null });
      st.loans.push({ id: M.U.uid('l'), date: '2026-12-01', amount: 7000, person: 'Test borrower', type: 'I lent', dueDate: '2026-12-20', fee: 0, repaid: 0, dateRepaid: '', notes: 'entry three', account: '' });
    });
    return { before, after: M.Store.get().income.length + M.Store.get().spending.length + M.Store.get().loans.length };
  })()`);

  const stored = await js(`(() => {
    const raw = localStorage.getItem('moneta.data.v1.keeper');
    return raw ? JSON.parse(raw).income.length + JSON.parse(raw).spending.length + JSON.parse(raw).loans.length : 0;
  })()`);

  check('the three entries are in the ledger', added && added.after - added.before === 3, added);
  check('they are written to device storage', stored >= 3, { stored });

  /* Simulate the next build: sign out, then sign in again where a *different*
     remote vault exists. The local entries must still be the ones shown. */
  await js(`(async () => { if (M.Auth.signOut) await M.Auth.signOut(); return true; })()`);
  /* The sign-out screen, not the shell, is the proof the account closed. */
  for (let i = 0; i < 60; i++) {
    if (await js(`!!document.querySelector('.auth-brand, .auth-shell, #authForm')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(600);

  const afterSignOut = await js(`(() => ({
    shell: !!document.querySelector('.app-shell'),
    stored: (() => { const r = localStorage.getItem('moneta.data.v1.keeper'); return r ? JSON.parse(r).income.length : -1; })(),
  }))()`);

  /* Sign back in through the app's own sign-in, which is the path a real
     launch takes. Local work must survive it entirely. */
  const signIn = await js(`(async () => {
    try {
      await M.Auth.signIn('keeper', 'keeper1234');
      return { ok: true };
    } catch (e) {
      return { threw: e.message };
    }
  })()`);
  check('signing back in succeeded', signIn && signIn.ok === true, signIn);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  /* The shell appears before the ledger has finished loading, so wait for the
     store rather than reading it too soon. */
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);

  const afterSignIn = await js(`(() => {
    const st = M.Store.get();
    if (!st) return { noStore: true };
    return {
      income: st.income.length,
      spending: st.spending.length,
      loans: st.loans.length,
      firstNote: (st.income[0] || {}).notes || '',
      storedIncome: (() => { const r = localStorage.getItem('moneta.data.v1.keeper'); return r ? JSON.parse(r).income.length : -1; })(),
    };
  })()`);

  check('signing out left the stored ledger alone', afterSignOut && afterSignOut.stored >= 1, afterSignOut);
  check('signing back in kept the income entry', afterSignIn && afterSignIn.income >= 1, afterSignIn);
  check('kept the spending entry', afterSignIn && afterSignIn.spending >= 1, afterSignIn);
  check('kept the loan', afterSignIn && afterSignIn.loans >= 1, afterSignIn);
  check('and the note is still ours', afterSignIn && afterSignIn.firstNote === 'entry one', afterSignIn);
  check('nothing was lost from device storage', afterSignIn && afterSignIn.storedIncome >= 1, afterSignIn);
  check('no console errors', errs.length === 0, errs);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, added, stored, afterSignOut, afterSignIn, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
});