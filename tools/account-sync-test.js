/* Cross-device account behaviour: a password change or a rename made on one
   device must take effect on the other, and the vault must stay reachable.
   Run with: electron tools/account-sync-test.js */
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
let currentStep = 'boot';
  const step = (name) => { currentStep = name; };

/* Two "devices": two windows over two isolated profiles, sharing the cloud.
   Each window hosts its own partition so the two never share localStorage. */
async function makeDevice(label) {
  const profile = path.join(os.tmpdir(), 'moneta-sync-' + label + '-' + Date.now());
  fs.mkdirSync(profile, { recursive: true });
  const win = new BrowserWindow({
    show: false, width: 1280, height: 860,
    webPreferences: { sandbox: true, contextIsolation: true, partition: 'persist:' + label },
  });
  win.webContents.on('console-message', (event) => {
    const text = String((event && event.message) || '');
    const level = event && event.level;
    if (level === 'error' || (level == null && /error/i.test(text))) consoleErrors.push(`[${label}] ${text}`);
  });
  /* Keep the stack of anything the page throws so failures are diagnosable. */
  win.webContents.executeJavaScript(`window.__pageStacks = [];
    window.addEventListener('error', (e) => window.__pageStacks.push(String(e.error && e.error.stack || e.message)));
    window.addEventListener('unhandledrejection', (e) => window.__pageStacks.push('unhandled: ' + String((e.reason && e.reason.stack) || e.reason)));
  `).catch(() => {});
  return win;
}

async function waitForm(win) {
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.getElementById('authForm')`).catch(() => false)) return true;
    await sleep(120);
  }
  return false;
}
const ev = (win, code) => win.webContents.executeJavaScript(code);

app.whenReady().then(async () => {
  const username = 'dev' + Math.random().toString(36).slice(2, 7);
  const password = 'first-pass-1';
  let a; let b;

  try {
    /* ---- device A creates the account ----------------------------------- */
    a = await makeDevice('a');
    await a.loadFile(path.join(ROOT, 'index.html'));
    await waitForm(a);
    await ev(a, `(() => {
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = ${JSON.stringify(password)};
      document.getElementById('authConfirm').value = ${JSON.stringify(password)};
      document.querySelector('[data-mode="signup"]').click();
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return true;
    })()`);
    const aIn = await waitShell(a);
    check('device A signs in and creates the account', aIn, { username });

    await ev(a, `(() => {
      const skip = document.querySelector('[data-action="onboarding-skip"]');
      if (skip) skip.click();
      return true;
    })()`);
    await sleep(400);
    /* a marker entry so we can prove the ledger travelled */
    await ev(a, `(() => {
      M.Store.commit((st) => st.income.push({
        id: 'marker', date: '2026-11-28', amount: 4321, source: 'Salary', account: 'M-Pesa', notes: 'marker',
      }));
      M.UI.refresh();
      return true;
    })()`);
    await waitRemote(a);
    const aIds = await ev(a, `(() => {
      const rec = M.Auth.record();
      const dir = M.Sync.session ? M.Sync.session.id : null;
      return { localAccountId: rec ? rec.accountId : null, sessionAccountId: dir, username: M.Auth.current() };
    })()`);
    console.log('DEVICE A IDS', JSON.stringify(aIds));
    await sleep(1500);

    step("b-signin");/* ---- device B signs in and gets the ledger -------------------------- */
    b = await makeDevice('b');
    await b.loadFile(path.join(ROOT, 'index.html'));
    await waitForm(b);
    await ev(b, `(() => {
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = ${JSON.stringify(password)};
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return true;
    })()`);
    const bIn = await waitShell(b);
    check('device B signs in from the cloud alone', bIn, { username });
    const bIds = await ev(b, `(() => {
      const rec = M.Auth.record();
      return { localAccountId: rec ? rec.accountId : null, sessionAccountId: M.Sync.session ? M.Sync.session.id : null, username: M.Auth.current() };
    })()`);
    console.log('DEVICE B IDS', JSON.stringify(bIds));
    await sleep(600);
    const bMarker = await ev(b, `M.Store.get().income.some((t) => t.id === 'marker')`);
    check('device B receives the ledger', bMarker === true, { bMarker });

    step("project-push");/* ---- a project sheet created on A reaches B ------------------------- */
    const aBeforeProject = await ev(a, `M.Sync.stateFor(${JSON.stringify(username)}).lastCipher || null`);
    await ev(a, `(() => {
      M.Store.commit((st) => st.projects.push({
        id: 'proj-sync', name: 'Laptop sheet',
        columns: [{ name: 'Date', type: 'date' }, { name: 'Amount', type: 'amount', total: true }],
        rows: [['2026-11-28', 250]],
      }));
      M.UI.refresh();
      return true;
    })()`);
    const aProjectSync = await waitNewSync(a, username);
    if (!aProjectSync) {
      const diag = await ev(a, `({ status: M.Sync.status, state: M.Sync.stateFor(${JSON.stringify(username)}), projects: M.Store.get().projects.length, session: !!M.Sync.session })`);
      console.log('A AFTER PROJECT', JSON.stringify(diag));
    }
    check('the project sheet is published', !!aProjectSync, { aBeforeProject, aProjectSync });
    const bProject = await ev(b, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let sheet = null;
      for (let i = 0; i < 20 && !sheet; i++) {
        if (i) await sleep(500);
        await M.Sync.syncNow();
        sheet = M.Store.get().projects.find((p) => p.id === 'proj-sync');
      }
      return { found: !!sheet, rows: sheet ? sheet.rows.length : 0 };
    })()`);
    check('device B receives a new project sheet', bProject.found === true, bProject);
    check('the project sheet keeps its rows', bProject.rows === 1, bProject);

    step("password-change");/* ---- password change on A ------------------------------------------- */
    await ev(a, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      location.hash = '#/settings';
      await sleep(500);
      document.querySelector('[data-action="change-password"]').click();
      await sleep(400);
      const form = document.getElementById('passwordForm');
      form.querySelector('[name="old"]').value = ${JSON.stringify(password)};
      form.querySelector('[name="new"]').value = 'second-pass-2';
      form.querySelector('[name="confirm"]').value = 'second-pass-2';
      document.querySelector('[data-action="save-password"]').click();
      await sleep(1200);
      return !!document.querySelector('.modal') === false;
    })()`);
    await waitRemote(a);

    /* The change re-encrypts and moves the vault; wait for the cloud to answer
       under the new password instead of assuming the click finished. */
    let moved = false;
    for (let i = 0; i < 80 && !moved; i++) {
      await sleep(250);
      moved = await ev(a, `M.Sync.vaultExists(${JSON.stringify(username)}, 'second-pass-2')`).catch(() => false);
    }
    check('the password change moves the vault', moved === true, { moved });

    step("new-password");/* ---- device B: the new password works, the old one does not --------- */
    const bAfter = await ev(b, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await M.Auth.signOut();
      await sleep(600);
      const form = document.getElementById('authForm');
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = 'second-pass-2';
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      /* Sign-in derives keys and may adopt the vault: poll rather than guess. */
      let shellWithNew = false;
      for (let i = 0; i < 60 && !shellWithNew; i++) {
        if (i) await sleep(250);
        shellWithNew = !!document.querySelector('.app-shell');
      }
      const diag = {
        sessionId: M.Sync.session ? M.Sync.session.id : null,
        recordId: M.Auth.record() ? M.Auth.record().accountId : null,
      };
      const stillHasMarker = M.Store.get() ? M.Store.get().income.some((t) => t.id === 'marker') : false;
      return { shellWithNew, stillHasMarker, user: M.Auth.current(), error: (document.getElementById('authError') || {}).textContent || '' };
    })()`);
    check('the new password opens device B', bAfter.shellWithNew, bAfter);
    check('device B keeps the ledger across the change', bAfter.stillHasMarker, bAfter);

    const oldRejected = await ev(b, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await M.Auth.signOut();
      await sleep(600);
      const form = document.getElementById('authForm');
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = ${JSON.stringify(password)};
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      let shell = false;
      for (let i = 0; i < 40 && !shell; i++) {
        if (i) await sleep(250);
        shell = !!document.querySelector('.app-shell');
      }
      return { shell, error: (document.getElementById('authError') || {}).textContent || '' };
    })()`);
    check('the old password is refused everywhere', !oldRejected.shell, oldRejected);

    /* The old-password attempt left B signed out: sign it back in with the
       current password so the rename has a signed-in device to act on. */
    await ev(b, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await M.Auth.signOut();
      await sleep(600);
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = 'second-pass-2';
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      for (let i = 0; i < 60; i++) {
        if (i) await sleep(250);
        if (document.querySelector('.app-shell')) break;
      }
      return !!document.querySelector('.app-shell');
    })()`);

    step("rename");/* ---- rename on B ---------------------------------------------------- */
    const newName = 'renamed' + Math.random().toString(36).slice(2, 6);
    await ev(b, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      location.hash = '#/settings';
      await sleep(500);
      document.querySelector('[data-action="rename-account"]').click();
      await sleep(400);
      document.querySelector('#renameForm [name="username"]').value = ${JSON.stringify(newName)};
      document.querySelector('[data-action="rename-confirm"]').click();
      await sleep(1200);
      return { user: M.Auth.current(), noModal: !document.querySelector('.modal') };
    })()`);
    let renamed = false;
    for (let i = 0; i < 60 && !renamed; i++) {
      await sleep(250);
      renamed = await ev(b, `M.Auth.current() === ${JSON.stringify(newName)}`).catch(() => false);
    }
    check('device B takes the new name', renamed === true, { newName });
    await waitRemote(b);

    step("a-follows-rename");/* ---- device A notices the old vault is gone, then signs in again ---- */
    const aRenamed = await ev(a, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const result = await M.Sync.syncNow();
      await sleep(2200);
      const signedOut = !!document.getElementById('authForm');
      if (signedOut) {
        document.getElementById('authUsername').value = ${JSON.stringify(newName)};
        document.getElementById('authPassword').value = 'second-pass-2';
        document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        for (let i = 0; i < 60; i++) {
          if (i) await sleep(250);
          if (document.querySelector('.app-shell')) break;
        }
      }
      return {
        result: result.state || result.reason,
        signedOut,
        user: M.Auth.current(),
        shell: !!document.querySelector('.app-shell'),
        hasMarker: M.Store.get() ? M.Store.get().income.some((t) => t.id === 'marker') : false,
        hasProject: M.Store.get() ? M.Store.get().projects.some((p) => p.id === 'proj-sync') : false,
      };
    })()`);
    check('a rename signs the other device out', aRenamed.signedOut === true, aRenamed);
    check('the new name opens device A', aRenamed.shell === true && aRenamed.user === newName, aRenamed);
    check('the ledger survives the rename', aRenamed.hasMarker === true && aRenamed.hasProject === true, aRenamed);

    check('no console errors', consoleErrors.length === 0, consoleErrors);
    const stacks = await ev(a, `window.__pageStacks || []`).catch(() => []);
    const stacksB = await ev(b, `window.__pageStacks || []`).catch(() => []);
    console.log(JSON.stringify({ ok: failures.length === 0, failures, username, newName, bAfter, oldRejected, aRenamed, consoleErrors, stacks, stacksB }, null, 2));
  } catch (error) {
    failures.push({ name: 'uncaught at ' + currentStep, detail: String((error && error.stack) || error) });
    let stacks = [];
    let stacksB = [];
    try { stacks = await ev(a, `window.__pageStacks || []`); } catch (e) {}
    try { stacksB = await ev(b, `window.__pageStacks || []`); } catch (e) {}
    console.log(JSON.stringify({ ok: false, failures, consoleErrors, stacks, stacksB }, null, 2));
  }

  app.exit(failures.length === 0 ? 0 : 1);

  async function waitShell(win) {
    for (let i = 0; i < 160; i++) {
      if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`).catch(() => false)) return true;
      await sleep(150);
    }
    return false;
  }

  /* Wait until the vault on the server carries what this device holds. */
  async function waitRemote(win) {
    for (let i = 0; i < 60; i++) {
      const state = await ev(win, `M.Sync.status.state`).catch(() => 'off');
      if (state === 'idle') return true;
      await sleep(250);
    }
    return false;
  }

  /* Wait for a fresh push: the stored cipher must move away from the one we
     saw before the edit, and the engine must settle back to idle. */
  async function waitNewSync(win, user, before) {
    for (let i = 0; i < 80; i++) {
      await sleep(250);
      const now = await ev(win, `M.Sync.stateFor(${JSON.stringify(user)}).lastCipher || null`).catch(() => null);
      const state = await ev(win, `M.Sync.status.state`).catch(() => 'off');
      if (now && now !== before && state === 'idle') return now;
    }
    return null;
  }
});