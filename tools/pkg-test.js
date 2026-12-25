/* Verify the packaged Moneta.exe the way the user actually runs it:
   sign in as Admin on this laptop, confirm auto-sync is on, change a value,
   and confirm the cloud copy takes it. */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const consoleErrors = [];
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 900,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  win.webContents.on('console-message', (event) => {
    const text = String((event && event.message) || '');
    const level = event && event.level;
    if (level === 'error' || (level == null && /error/i.test(text))) consoleErrors.push(text);
  });

  const ev = (code) => win.webContents.executeJavaScript(code);
  const results = {};

  try {
    await win.loadFile(path.join(ROOT, 'index.html'));
    for (let i = 0; i < 100; i++) {
      if (await ev(`!!document.getElementById('authForm')`).catch(() => false)) break;
      await sleep(120);
    }
    console.log('login screen:', await ev(`(document.getElementById('authHeading')||{}).textContent`));

    /* sign in as Admin */
    await ev(`(() => {
      document.getElementById('authUsername').value = 'admin';
      document.getElementById('authPassword').value = 'admin';
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return true;
    })()`);
    for (let i = 0; i < 160; i++) {
      if (await ev(`!!document.querySelector('.app-shell') && !!M.Store.get()`).catch(() => false)) break;
      await sleep(150);
    }

    results.signIn = await ev(`({
      shell: !!document.querySelector('.app-shell'),
      netWorth: M.Store.netWorthBreakdown().total,
      sessionAccountId: M.Sync.session ? M.Sync.session.id.slice(0, 12) : null,
      sessionUsername: M.Sync.session ? M.Sync.session.username : null,
      syncState: M.Sync.status.state,
      toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
    })`);
    console.log('SIGN IN', JSON.stringify(results.signIn, null, 2));

    /* the toasts must be gone once sign-in settles */
    await sleep(2500);
    results.afterSettle = await ev(`({
      syncState: M.Sync.status.state,
      toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
      netWorth: M.Store.netWorthBreakdown().total,
    })`);
    console.log('AFTER SETTLE', JSON.stringify(results.afterSettle, null, 2));

    /* add an entry and confirm it lands in the vault */
    await ev(`(() => {
      M.Store.commit((st) => st.income.push({
        id: 'laptop-test', date: '2026-11-29', amount: 7,
        source: 'Salary', account: 'M-Pesa', notes: 'laptop check',
      }));
      M.UI.refresh();
      return true;
    })()`);
    await sleep(4000);
    results.afterAdd = await ev(`({
      hasEntry: M.Store.get().income.some((t) => t.id === 'laptop-test'),
      syncState: M.Sync.status.state,
      toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
    })`);
    console.log('AFTER ADD', JSON.stringify(results.afterAdd, null, 2));

    /* check the vault really carries it */
    const vaultOk = await ev(`(async () => {
      const c = M.Sync.config();
      const r = await fetch(c.url + '/rest/v1/moneta_vaults?id=eq.' + M.Sync.session.id + '&select=cipher,iv,updated_at', {
        headers: { apikey: c.anonKey, Authorization: 'Bearer ' + c.anonKey },
      });
      const rows = await r.json();
      if (!rows.length) return { inVault: false };
      const raw = await M.Sync._internals.decryptData(M.Sync.session.key, rows[0].iv, rows[0].cipher);
      return { inVault: true, income: (raw.ledger || raw).income.some((t) => t.id === 'laptop-test'), updatedAt: rows[0].updated_at };
    })()`);
    results.vault = vaultOk;
    console.log('VAULT', JSON.stringify(vaultOk, null, 2));

    /* clean up the test entry */
    await ev(`(() => {
      M.Store.commit((st) => { st.income = st.income.filter((t) => t.id !== 'laptop-test'); });
      M.UI.refresh();
      return true;
    })()`);
    await sleep(3000);
    results.cleanup = await ev(`({ syncState: M.Sync.status.state, back: !M.Store.get().income.some((t) => t.id === 'laptop-test') })`);
    console.log('CLEANUP', JSON.stringify(results.cleanup, null, 2));

    check('signs in as Admin', results.signIn && results.signIn.shell, results.signIn);
    check('the vault session is live', !!(results.signIn && results.signIn.sessionAccountId), results.signIn);
    /* Two welcome toasts are correct; a stack of six identical ones is the bug. */
    check('no toast spam on sign-in',
      results.afterSettle && results.afterSettle.toasts.length <= 2
      && !results.afterSettle.toasts.some((t) => /not-signed-in-to-cloud|not-configured|bad-password/.test(t)),
      results.afterSettle);
    check('auto-sync settles to idle', results.afterSettle && results.afterSettle.syncState === 'idle', results.afterSettle);
    check('an edit reaches the cloud vault', results.vault && results.vault.inVault && results.vault.income === true, results.vault);
    check('no console errors', consoleErrors.length === 0, consoleErrors);

    console.log(JSON.stringify({ ok: failures.length === 0, failures, results, consoleErrors }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ ok: false, failures, results, error: String((error && error.stack) || error), consoleErrors }, null, 2));
  }

  app.exit(failures.length === 0 ? 0 : 1);
});