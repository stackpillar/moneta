/* Imports a real multi-sheet .xlsx — income, spending and loans on separate
   sheets — and proves each sheet lands in the part of the ledger it belongs to,
   in one action. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildXlsx } = require('./build-xlsx.js');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-wbimport-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };

/* A workbook the way a person would keep one. */
const INCOME = [
  ['Date', 'Source', 'Amount', 'Notes'],
  ['2026-01-05', 'Salary', 50000, 'January pay'],
  ['2026-01-28', 'Freelance', 12000, 'One contract'],
  ['2026-02-10', 'Salary', 50000, 'February pay'],
];
const SPENDING = [
  ['Date', 'Category', 'Amount', 'Notes'],
  ['2026-01-08', 'Rent', 15000, 'January rent'],
  ['2026-01-19', 'Food', 3200, 'Groceries'],
  ['2026-02-11', 'Transport', 1800, 'Fuel'],
];
const LOANS = [
  ['Date', 'Person', 'Amount', 'Notes'],
  ['2026-01-15', 'Brian Mwangi', 7000, 'Lent for stock'],
  ['2026-02-02', 'Cynthia Wanjiru', 4000, 'Short loan'],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1700);

  const bytes = buildXlsx([INCOME, SPENDING, LOANS]);
  fs.writeFileSync('D:/opencode/multi-sheet.xlsx', bytes);
  console.log('wrote a 3-sheet .xlsx:', bytes.length, 'bytes');

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'importer2');
    fill('authDisplay', 'Importer');
    fill('authPassword', 'import1234');
    fill('authConfirm', 'import1234');
    document.getElementById('authForm').requestSubmit();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(800);

  /* A brand-new account is walked through onboarding 350ms after it enters the
     app, and that dialog covers the whole screen. The test is about importing,
     not about a tour, so the tour is marked as done up front — and if it has
     already appeared, it is closed. Either way the wizard has the screen to
     itself, which is what a real reader would have after setup. */
  await js(`(() => { M.Store.commit((st) => { st.config.setupDone = true; }); return true; })()`);
  for (let i = 0; i < 40; i++) {
    const tour = await js(`(() => {
      const btn = document.querySelector('[data-action="onboarding-skip"]');
      if (btn) { btn.click(); return true; }
      return false;
    })()`).catch(() => false);
    if (tour) break;
    await sleep(150);
  }
  await sleep(400);

  const before = await js(`(() => ({
    income: M.Store.get().income.length,
    spending: M.Store.get().spending.length,
    loans: M.Store.get().loans.length,
  }))()`);
  check('the ledger starts empty', before && before.income === 0 && before.spending === 0 && before.loans === 0, before);

  /* Open the wizard and hand it the real workbook. */
  const b64 = fs.readFileSync('D:/opencode/multi-sheet.xlsx').toString('base64');
  const opened = await js(`(async () => {
    M.Import.open();
    /* The dialog builds its file input when it mounts. Wait for it, then
       dispatch on that exact node so the listener attached to it fires. */
    let input = null;
    for (let i = 0; i < 60; i++) {
      input = document.getElementById('importFile');
      if (input) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!input) return { noInput: true };
    const bytes = Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0));
    const file = new File([bytes], 'ledger.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const list = new DataTransfer();
    list.items.add(file);
    input.files = list.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 40; i++) {
      if (M.Import._debug() && M.Import._debug().step !== 'pick') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    return M.Import._debug ? M.Import._debug() : null;
  })()`);
  console.log('wizard after file:', JSON.stringify(opened));

  check('a whole workbook was recognised as such',
    opened && opened.step === 'plan' && opened.planLength >= 3, opened);

  const plan = await js(`(() => (M.Import._debug ? M.Import._debug() : null))()`);
  check('the plan covers income, spending and loans',
    plan && plan.plan && plan.plan.length >= 3, plan);

  /* Confirm the plan. Wait for the plan screen itself, so a slow read cannot
     be confirmed before it exists. */
  let confirmed = false;
  for (let i = 0; i < 40; i++) {
    const onPlan = await js(`(() => {
      const modal = document.querySelector('#modalRoot .modal');
      const btn = modal && modal.querySelector('[data-action="import-confirm"]');
      return !!btn && !!M.Import._debug() && M.Import._debug().step === 'plan';
    })()`).catch(() => false);
    if (onPlan) {
      await js(`(() => {
        const modal = document.querySelector('#modalRoot .modal');
        const btn = modal.querySelector('[data-action="import-confirm"]');
        if (btn) btn.click();
        return true;
      })()`);
      confirmed = true;
      break;
    }
    await sleep(200);
  }
  check('the plan screen was reached', confirmed === true, { confirmed });
  await sleep(1800);

  /* The commit writes through the store, so wait for it rather than assuming. */
  let after = null;
  for (let i = 0; i < 40; i++) {
    after = await js(`(() => {
      const st = M.Store.get();
      if (!st) return null;
      if (st.income.length || st.spending.length || st.loans.length) {
        return {
          income: st.income.map((e) => ({ a: e.amount, s: e.source })),
          spending: st.spending.map((e) => ({ a: e.amount, c: e.category })),
          loans: st.loans.map((e) => ({ a: e.amount, p: e.person })),
        };
      }
      return null;
    })()`).catch(() => null);
    if (after) break;
    await sleep(250);
  }
  console.log('ledger after:', JSON.stringify(after, null, 1).slice(0, 1200));

  check('three income rows landed', after && after.income.length === 3, after);
  check('three spending rows landed', after && after.spending.length === 3, after);
  check('two loan rows landed', after && after.loans.length === 2, after);
  check('the income amounts are right',
    after && after.income.reduce((n, e) => n + e.a, 0) === 112000, after);
  check('the spending categories carried across',
    after && after.spending.some((e) => e.c === 'Rent'), after);
  check('the loan names carried across',
    after && after.loans.some((e) => e.p === 'Brian Mwangi'), after);
  check('no console errors', errs.length === 0, errs);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, before, opened, after, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
});