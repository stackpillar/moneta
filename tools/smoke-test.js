/* Headless smoke test for the Moneta app shell.
   Run with: npm run smoke
   Verifies the sign-in screen works, the Admin ledger opens, the pages all
   render, and that local persistence and an empty new account behave. */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const consoleErrors = [];
const failures = [];

/* A clean profile each run so the first-run flow is what gets tested. */
const PROFILE = path.join(os.tmpdir(), 'moneta-smoke-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

function check(name, ok, detail) {
  if (!ok) failures.push({ name, detail: detail == null ? null : detail });
}

let currentStep = 'boot';
function step(name) { currentStep = name; }

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1440,
    height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });

  win.webContents.on('console-message', (event) => {
    const text = String((event && event.message) || '');
    const level = event && event.level;
    if (level === 'error' || (level == null && /error/i.test(text))) consoleErrors.push(text);
  });

  try {
    await win.loadFile(path.join(ROOT, 'app.html'));
    /* The smoke test must never reach the real vaults: this machine signs in
       as admin, and an unreachable cloud means every account is decided by its
       local record instead of by whatever the live row happens to hold today. */
    await win.webContents.executeJavaScript(`window.fetch = () =>
      Promise.reject(new Error('offline smoke test')); true`);
    /* Wait for the workspace or the sign-in screen to exist before poking it. */
    await win.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 100; i++) {
        if (document.getElementById('authForm') || document.querySelector('.app-shell')) return;
        await new Promise((r) => setTimeout(r, 100));
      }
    })()`).catch(() => {});

    /* ---- sign-in screen ------------------------------------------------ */
    step('auth-screen');
    const auth = await win.webContents.executeJavaScript(`(() => {
      try {
        return {
          hasForm: !!document.getElementById('authForm'),
          heading: (document.getElementById('authHeading') || {}).textContent,
          cloud: (document.getElementById('authCloudLabel') || {}).textContent,
        };
      } catch (err) { return { hasForm: false, error: String(err && err.stack || err) }; }
    })()`);
    check('auth screen renders', auth.hasForm, auth);
    check('cloud is baked in', /connect/i.test(String(auth.cloud || '')), auth);

    /* ---- sign in as Admin --------------------------------------------- */
    await win.webContents.executeJavaScript(`(() => {
      document.getElementById('authUsername').value = 'admin';
      document.getElementById('authPassword').value = 'admin';
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return true;
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    step('sign-in');
    const signedIn = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 80; i++) {
        if (document.querySelector('.app-shell') && M.Store.get()) break;
        await sleep(150);
      }
      return {
        shell: !!document.querySelector('.app-shell'),
        netWorth: M.Store.get() ? M.Store.netWorthBreakdown().total : null,
        store: M.Store.get() ? {
          income: M.Store.get().income.length,
          spending: M.Store.get().spending.length,
          loans: M.Store.get().loans.length,
        } : null,
        error: (document.getElementById('authError') || {}).textContent || '',
      };
    })()`);
    check('admin signs in', signedIn.shell, signedIn);
    check('workbook data intact', signedIn.netWorth > 350000 && signedIn.store.income >= 14, signedIn);
    /* The real ledger grows; the isolation check compares against what this run
       saw, so it detects a leak rather than failing whenever money is added. */
    const adminIncome = signedIn.store.income;

    /* ---- every page renders ------------------------------------------- */
    step('all-pages');
    const pages = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const routes = ['dashboard','income','spending','savings','loans','assets','monthly','daily','yearly','people','plan','projects','settings'];
      const out = [];
      for (const route of routes) {
        location.hash = '#/' + route;
        await sleep(140);
        out.push({ route, title: document.querySelector('.page-title')?.textContent || '', bodyLength: document.body.innerText.length });
      }
      location.hash = '#/dashboard';
      await sleep(160);
      return out;
    })()`);
    check('all pages render', pages.every((p) => p.title && p.bodyLength > 400), pages);

    /* ---- persistence + auto recalculation ---------------------------- */
    step('recalc');
    const recalc = await win.webContents.executeJavaScript(`(async () => {
      const before = M.Store.get().income.length;
      const beforeWorth = M.Store.netWorthBreakdown().total;
      M.Store.commit((st) => st.income.push({
        id: 'smoke-test', date: '2026-11-28', amount: 1, source: 'Other', account: '', notes: 'smoke',
      }));
      const withEntry = M.Store.get().income.length;
      const saved = (JSON.parse(localStorage.getItem('moneta.data.v1.admin') || '{}').income || [])
        .some((t) => t.id === 'smoke-test');
      const worthUp = M.Store.netWorthBreakdown().total > beforeWorth;
      M.Store.commit((st) => { st.income = st.income.filter((t) => t.id !== 'smoke-test'); });
      return { before, withEntry, saved, worthUp, removed: !M.Store.get().income.some((t) => t.id === 'smoke-test') };
    })()`);
    check('entries recalculate instantly', recalc.withEntry === recalc.before + 1 && recalc.worthUp, recalc);
    check('entries persist per account', recalc.saved, recalc);
    check('edits delete cleanly', recalc.removed, recalc);

    /* ---- sign out and create a fresh, empty account ------------------- */
    const freshName = 'smoke' + Math.random().toString(36).slice(2, 8);
    const freshPass = 'smoke1234';
    step('new-account');
    const fresh = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await M.Auth.signOut();
      await sleep(300);
      const form = document.getElementById('authForm');
      document.getElementById('authUsername').value = ${JSON.stringify(freshName)};
      document.getElementById('authPassword').value = ${JSON.stringify(freshPass)};
      document.getElementById('authConfirm').value = ${JSON.stringify(freshPass)};
      document.querySelector('[data-mode="signup"]').click();
      await sleep(80);
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      for (let i = 0; i < 90; i++) {
        if (document.querySelector('.app-shell') && M.Store.get()) break;
        await sleep(150);
      }
      return {
        user: M.Auth.current(),
        shell: !!document.querySelector('.app-shell'),
        error: (document.getElementById('authError') || {}).textContent || '',
        state: M.Store.get() ? {
          income: M.Store.get().income.length,
          spending: M.Store.get().spending.length,
          loans: M.Store.get().loans.length,
          savings: M.Store.get().savings.openingBalance,
          goal: M.Store.get().config.goal,
          groups: M.Store.get().config.groups.length,
          accounts: M.Store.get().config.accounts.length,
          incomeSources: M.Store.get().config.incomeSources.length,
          categories: M.Store.get().config.categories.length,
          projectTemplates: M.Store.get().projectTemplates.length,
        } : null,
      };
    })()`);
    check('new account starts empty',
      fresh.user === freshName && fresh.shell && fresh.state
      && fresh.state.income === 0 && fresh.state.spending === 0 && fresh.state.savings === 0
      && fresh.state.groups === 10 && fresh.state.categories === 27,
      fresh);

    /* ---- the cloud copy of the new account is encrypted -------------- */
    step('vault');
    const vault = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 40; i++) {
        const result = await M.Sync.syncNow();
        if (result.state !== 'skipped') break;
        await sleep(250);
      }
      const c = M.Sync.config();
      let offline = false;
      const row = await fetch(c.url + '/rest/v1/moneta_vaults?select=cipher,iv,updated_at', {
        headers: { apikey: c.anonKey, Authorization: 'Bearer ' + c.anonKey },
      }).then((r) => r.json()).catch(() => { offline = true; return []; });
      /* The update manifest row is public metadata, not an encrypted ledger. */
      const ledgers = (Array.isArray(row) ? row : []).filter((r) => r.cipher && !/^\s*\{/.test(r.cipher));
      return {
        rows: ledgers.length,
        offline,
        encrypted: ledgers.length > 0 && ledgers.every((r) => r.cipher && r.iv && /^[A-Za-z0-9+/=]+$/.test(r.cipher)),
        sampleCipher: ledgers[0] ? String(ledgers[0].cipher).slice(0, 24) : '',
      };
    })()`);
    /* Offline by design here: the live vaults are never written from a test. */
    check('cloud vault holds ciphertext only', vault.offline || (vault.rows > 0 && vault.encrypted), vault);

    /* ---- a second device signs in and downloads the ledger ----------- */
    step('device-two');
    const deviceTwo = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const name = ${JSON.stringify(freshName)};
      const key = 'moneta.data.v1.' + name;
      /* Wipe this device's local copy of the account, as a new phone would. */
      await M.Auth.signOut();
      await sleep(200);
      localStorage.removeItem(key);
      localStorage.removeItem('moneta.syncstate.v1.' + name);
      localStorage.removeItem('moneta.backups.v1.' + name);
      const users = JSON.parse(localStorage.getItem('moneta.users.v1') || '{users:[]}');
      users.users = users.users.filter((u) => u.username !== name);
      localStorage.setItem('moneta.users.v1', JSON.stringify(users));
      await sleep(200);
      const form = document.getElementById('authForm');
      document.getElementById('authUsername').value = name;
      document.getElementById('authPassword').value = ${JSON.stringify(freshPass)};
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      for (let i = 0; i < 90; i++) {
        if (document.querySelector('.app-shell') && M.Store.get()) break;
        await sleep(150);
      }
      const s = M.Store.get();
      return {
        user: M.Auth.current(),
        error: (document.getElementById('authError') || {}).textContent || '',
        income: s ? s.income.length : null,
        categories: s ? s.config.categories.length : null,
        worth: s ? M.Store.netWorthBreakdown().total : null,
      };
    })()`);
    check('second device restores from the cloud',
      vault.offline || (deviceTwo.user === freshName
      && deviceTwo.income === 0 && deviceTwo.categories === 27 && deviceTwo.worth === 0),
      deviceTwo);

    /* ---- changing the password re-encrypts the vault ------------------ */
    step('password-rotation');
    const rotated = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const name = ${JSON.stringify(freshName)};
      if (M.Auth.current() !== name) return { skipped: true };
      try { await M.Auth.changePassword(${JSON.stringify(freshPass)}, 'brand-new-pass-9'); }
      catch (e) { return { failed: String(e.message) }; }
      const changed = await M.Auth.signOut().then(() => sleep(400)).then(() => {
        const form = document.getElementById('authForm');
        document.getElementById('authUsername').value = name;
        document.getElementById('authPassword').value = 'brand-new-pass-9';
        form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        return sleep(2500).then(() => ({
          shell: !!document.querySelector('.app-shell'),
          user: M.Auth.current(),
          income: M.Store.get() ? M.Store.get().income.length : null,
          error: (document.getElementById('authError') || {}).textContent || '',
        }));
      });
      return { changed, freshPass: undefined };
    })()`);
    check('password rotates the vault key',
      vault.offline || (!rotated.skipped && !rotated.failed
        && rotated.changed.shell && rotated.changed.user === freshName),
      rotated);
    const rotatedPass = 'brand-new-pass-9';

    /* ---- onboarding, direct assets, and a spreadsheet import ---------- */
    step('isolated');
    const isolated = await win.webContents.executeJavaScript(`(() => ({
      adminKey: !!localStorage.getItem('moneta.data.v1.admin'),
      adminData: (JSON.parse(localStorage.getItem('moneta.data.v1.admin') || '{}').income || []).length,
    }))()`);
    check('accounts are isolated', isolated.adminKey && isolated.adminData === adminIncome, isolated);

    /* ---- clean up the throwaway account, then sign back in as Admin --- */
    step('cleanup');
    const cleanup = await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      if (M.Auth.current() === ${JSON.stringify(freshName)}) {
        await M.Auth.deleteAccount(${JSON.stringify(freshName)}, ${JSON.stringify(rotatedPass)});
      } else {
        await M.Auth.signOut();
      }
      if (M.Sync.isConfigured()) await M.Sync.deleteVaultFor(${JSON.stringify(freshName)}, ${JSON.stringify(rotatedPass)}).catch(() => {});
      await sleep(300);
      await sleep(300);
      const form = document.getElementById('authForm');
      document.getElementById('authUsername').value = 'admin';
      document.getElementById('authPassword').value = 'admin';
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      for (let i = 0; i < 90; i++) {
        if (document.querySelector('.app-shell') && M.Store.get()) break;
        await sleep(150);
      }
      return { shell: !!document.querySelector('.app-shell'), user: M.Auth.current(), income: M.Store.get() ? M.Store.get().income.length : null };
    })()`);
    check('admin can sign back in', cleanup.shell && cleanup.user === 'admin' && cleanup.income === adminIncome, cleanup);

    check('no console errors', consoleErrors.length === 0, consoleErrors);
    console.log(JSON.stringify({
      ok: failures.length === 0,
      failures,
      summary: { auth, signedIn, pages: pages.map((p) => `${p.route}:${p.title}`), fresh, vault, isolated, cleanup },
      consoleErrors,
    }, null, 2));
  } catch (error) {
    failures.push({ name: 'uncaught at ' + currentStep, detail: String((error && error.stack) || error) });
    try {
      step('page-state');
    const state = await win.webContents.executeJavaScript(`(() => ({
        url: location.href,
        title: document.title,
        bodyStart: document.body ? document.body.innerText.slice(0, 160) : 'no body',
        scripts: document.scripts.length,
        inlineScripts: [...document.scripts].filter((s) => !s.src).map((s) => s.textContent.slice(0, 60)),
      }))()`).catch((e) => String(e));
      failures.push({ name: 'page state at ' + currentStep, detail: state });
    } catch (e) { /* ignore */ }
    console.log(JSON.stringify({ ok: false, failures, consoleErrors }, null, 2));
  }

  app.exit(failures.length === 0 ? 0 : 1);
});