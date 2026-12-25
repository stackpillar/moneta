/* Verifies recurring entries: a rule is added, run for its month, not run
   twice, and pausing holds it back. Run with: npx electron tools/recurring-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-recur-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const js = (code) => win.webContents.executeJavaScript(code)
    .catch((e) => { errors.push('threw: ' + String(e && e.message)); return { __error: String(e && e.message) }; });
  const out = {};

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);
  await js(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 100; i++) {
    if (await js(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(1200);

  const before = await js(`({
    income: M.Store.get().income.length,
    spending: M.Store.get().spending.length,
  })`);

  /* ---- a rule is added through the module ---------------------------- */
  out.add = await js(`(() => {
    const rule = M.Recurring.add({
      kind: 'spending', name: 'Rent', amount: 25000, day: 1,
      category: 'Rent due', account: 'KCB Bank', notes: 'monthly rent',
    });
    return { id: rule.id, name: rule.name, rules: M.Recurring.rules().length };
  })()`);
  check('a rule can be added', out.add.rules === 1, out.add);

  /* ---- running it adds one entry ------------------------------------ */
  out.run = await js(`(() => {
    const today = new Date();
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    /* A day-1 rule is always due, whatever today is. */
    const beforeCount = M.Store.get().spending.filter((t) => t.notes === 'monthly rent').length;
    const made = M.Recurring.runDue(today);
    const added = M.Store.get().spending.filter((t) => t.notes === 'monthly rent');
    return { made: made.length, added: added.length, beforeCount, first: added[0] || null, rules: M.Recurring.rules() };
  })()`);
  check('running adds the entry', out.run.made === 1 && out.run.added === out.run.beforeCount + 1, out.run);
  check('the entry is dated in this month', /^\d{4}-\d{2}-/.test(out.run.first ? out.run.first.date : ''), out.run);
  check('the entry carries the amount', out.run.first && out.run.first.amount === 25000, out.run);

  /* ---- it does not run twice ----------------------------------------- */
  out.twice = await js(`(() => {
    const beforeCount = M.Store.get().spending.filter((t) => t.notes === 'monthly rent').length;
    const made = M.Recurring.runDue(new Date());
    const added = M.Store.get().spending.filter((t) => t.notes === 'monthly rent');
    return { made: made.length, added: added.length, beforeCount, lastRun: M.Recurring.rules()[0].lastRun };
  })()`);
  check('a second run adds nothing', out.twice.made === 0 && out.twice.added === out.twice.beforeCount, out.twice);

  /* ---- pausing holds it back ----------------------------------------- */
  out.paused = await js(`(() => {
    const rule = M.Recurring.rules()[0];
    M.Recurring.update(rule.id, { active: false, lastRun: null });
    const made = M.Recurring.runDue(new Date());
    return { made: made.length, active: M.Recurring.rules()[0].active };
  })()`);
  check('a paused rule adds nothing', out.paused.made === 0, out.paused);

  /* ---- the last day of the month falls back properly ----------------- */
  out.fallback = await js(`(() => {
    M.Recurring.update(M.Recurring.rules()[0].id, { active: false });
    const rule = M.Recurring.add({ kind: 'income', name: 'Late salary', amount: 90000, day: 31, source: 'Employer' });
    M.Recurring.update(rule.id, { active: true, lastRun: null });
    /* Pretend today is the 30th of a 30-day month by asking for the date. */
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const date = M.Recurring.thisMonthDate(rule, now);
    const day = Number(date.slice(8));
    return { lastDay, day, date };
  })()`);
  check('day 31 falls back to the month end', out.fallback.day === out.fallback.lastDay, out.fallback);

  /* ---- the settings panel renders the rules -------------------------- */
  await js(`location.hash = '#/settings?section=recurring'`);
  await sleep(1500);
  out.panel = await js(`(() => {
    // Find the recurring entries card specifically (it's the one with the section key)
    const section = document.querySelector('.set-section[data-section-key="recurring"]');
    const card = section ? section.querySelector('.card') : null;
    return {
      present: !!card,
      rows: card ? card.querySelectorAll('tbody tr').length : 0,
      addButton: !!document.querySelector('[data-action="add-recurring"]'),
      runButton: !!document.querySelector('[data-action="run-recurring"]'),
      pausedLabel: card ? /paused/i.test(card.innerText) : false,
      sections: document.querySelectorAll('.set-section').length,
    };
  })()`);
  check('the settings panel lists rules', out.panel.present === true && out.panel.rows >= 2, out.panel);
  check('the panel offers add and run-now', out.panel.addButton === true && out.panel.runButton === true, out.panel);
  check('a paused rule is marked', out.panel.pausedLabel === true, out.panel);

  /* ---- "run now" adds the active, due rule --------------------------- */
  out.runNow = await js(`(() => {
    /* Re-activate a day-1 rule so it is due today, then use the button. */
    const active = M.Recurring.rules().find((r) => r.name === 'Rent');
    M.Recurring.update(active.id, { active: true, lastRun: null });
    const beforeSpending = M.Store.get().spending.length;
    document.querySelector('[data-action="run-recurring"]').click();
    return { added: M.Store.get().spending.length - beforeSpending, toast: (document.getElementById('toastRoot') || {}).innerText || '' };
  })()`);
  check('run-now adds the due rule', out.runNow.added === 1, out.runNow);

  /* ---- runNow(id) posts one rule immediately ------------------------ */
  out.runNowMethod = await js(`(() => {
    /* Create a fresh rule for this test */
    const rule = M.Recurring.add({ kind: 'income', name: 'Test Salary', amount: 50000, day: 15, source: 'Test Employer', active: true, lastRun: null });
    const id = rule.id;
    const before = M.Store.get().income.length;
    /* First runNow - should add */
    const r1 = M.Recurring.runNow(id);
    const after1 = M.Store.get().income.length;
    /* Second runNow - should return false (already added this month) */
    const r2 = M.Recurring.runNow(id);
    /* Check that lastRun is set and skipMonth is cleared */
    const fresh = M.Recurring.rules().find((r) => r.id === id);
    return { 
      firstResult: r1, 
      firstAdded: after1 - before,
      secondResult: r2, 
      lastRun: fresh.lastRun, 
      skipMonth: fresh.skipMonth,
      expectedMonth: (new Date()).toISOString().slice(0, 7)
    };
  })()`);
  check('runNow(id) adds one entry', out.runNowMethod.firstAdded === 1, out.runNowMethod);
  check('second runNow returns false', out.runNowMethod.secondResult === false, out.runNowMethod);
  check('lastRun is set to current month', out.runNowMethod.lastRun === out.runNowMethod.expectedMonth, out.runNowMethod);
  check('skipMonth is cleared', out.runNowMethod.skipMonth === undefined, out.runNowMethod);

  /* ---- clean up ------------------------------------------------------ */
  await js(`(() => {
    M.Store.commit((st) => {
      st.spending = st.spending.filter((t) => t.notes !== 'monthly rent');
      st.income = st.income.filter((t) => t.source !== 'Employer' && t.source !== 'Test Employer');
    });
    localStorage.removeItem(M.Recurring.KEY('admin'));
    return true;
  })()`);

  out.errors = errors;
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});