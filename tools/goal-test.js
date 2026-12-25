/* Verifies the savings goal counts money kept after spending — and that assets
   move net worth without moving the goal. This is the rule the owner asked
   for, so it is pinned down rather than left to the arithmetic.

   Run with: npx electron tools/goal-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-goal-' + Date.now());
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

  /* ---- a known book: 50,000 saved against a 100,000 goal ------------ */
  out.seed = await js(`(() => {
    const today = new Date().toISOString().slice(0, 10);
    M.Store.commit((st) => {
      st.config.goal = 100000;
      st.savings.openingDate = '2020-01-01';
      st.savings.openingBalance = 50000;
      st.income = []; st.spending = []; st.loans = []; st.assets = []; st.projects = [];
      st.plan = { startYear: Number(today.slice(0, 4)), income: null, spending: null,
                  incomeGrowth: 0, spendingGrowth: 0, returnRate: 0 };
    });
    const g = M.Store.goalState();
    return { saved: g.saved, progress: g.progress, remaining: g.remaining, netWorth: g.netWorth };
  })()`);
  check('savings is what counts', out.seed.saved === 50000, out.seed);
  check('progress is savings over the goal', out.seed.progress === 0.5, out.seed);
  check('remaining is the rest of the goal', out.seed.remaining === 50000, out.seed);

  /* ---- an asset raises net worth, and nothing else ------------------ */
  out.asset = await js(`(() => {
    const today = new Date().toISOString().slice(0, 10);
    M.Store.commit((st) => {
      st.assets.push({ id: 'a1', date: today, item: 'Laptop', category: 'Electronics & Electricals',
                       cost: 100000, value: 100000, status: 'Owned', notes: '' });
    });
    const g = M.Store.goalState();
    return { saved: g.saved, progress: g.progress, netWorth: g.netWorth, outside: g.outside };
  })()`);
  check('an asset does not move the goal', out.asset.progress === 0.5, out.asset);
  check('an asset does not move savings', out.asset.saved === 50000, out.asset);
  check('an asset does move net worth', out.asset.netWorth === 150000, out.asset);
  check('the difference is reported as outside the goal', out.asset.outside === 100000, out.asset);

  /* ---- spending slows the goal, income speeds it up ---------------- */
  out.flow = await js(`(() => {
    const today = new Date().toISOString().slice(0, 10);
    M.Store.commit((st) => {
      st.spending.push({ id: 's1', date: today, amount: 10000, category: 'Food & Groceries',
                         paidTo: 'Food', account: 'M-Pesa', notes: '' });
    });
    const afterSpending = M.Store.goalState().progress;
    M.Store.commit((st) => {
      st.income.push({ id: 'i1', date: today, amount: 40000, source: 'Salary', account: 'M-Pesa', notes: '' });
    });
    const g = M.Store.goalState();
    return { afterSpending, progress: g.progress, saved: g.saved, netWorth: g.netWorth };
  })()`);
  check('spending sets the goal back', Math.abs(out.flow.afterSpending - 0.4) < 1e-9, out.flow);
  check('income counts as savings', Math.abs(out.flow.progress - 0.8) < 1e-9, out.flow);
  check('savings is income minus spending plus opening', out.flow.saved === 80000, out.flow);
  check('net worth still carries the asset', out.flow.netWorth === 180000, out.flow);

  /* ---- the 5-year plan reaches the goal on savings, not net worth -- */
  out.plan = await js(`(() => {
    M.Store.commit((st) => {
      st.plan = { startYear: Number(new Date().toISOString().slice(0, 4)), income: 30000, spending: 0,
                  incomeGrowth: 0, spendingGrowth: 0, returnRate: 0 };
    });
    const p = M.Store.projection();
    const now = new Date().toISOString().slice(0, 7);
    const hit = p.summary.goalMonth;
    const before = hit ? p.months.filter((m) => m.key < hit.key) : [];
    return {
      now,
      goalMonth: hit ? hit.key : null,
      hitBalance: hit ? hit.balance : null,
      anyEarlyMonthAlreadyWorthIt: before.some((m) => m.netWorth >= 100000),
      earlyMonthsShortOnSavings: before.filter((m) => m.balance < 100000).length,
    };
  })()`);
  check('the plan still reaches the goal', !!out.plan.goalMonth, out.plan);
  check('the plan does not claim the goal today', out.plan.goalMonth > out.plan.now, out.plan);
  check('the month it picks has savings above the goal', out.plan.hitBalance >= 100000, out.plan);
  check('net worth alone would have picked an earlier month', out.plan.anyEarlyMonthAlreadyWorthIt === true && out.plan.earlyMonthsShortOnSavings > 0, out.plan);

  /* ---- the dashboard shows the savings figure ---------------------- */
  await js(`(() => { location.hash = '#/dashboard'; M.UI.refresh(); return true; })()`);
  await sleep(900);
  out.card = await js(`(() => {
    const card = document.querySelector('.goal-card');
    if (!card) return { found: false };
    const figures = Array.from(card.querySelectorAll('.goal-figures > div')).map((d) => ({
      label: (d.querySelector('span') || {}).textContent || '',
      value: (d.querySelector('strong') || {}).textContent || '',
    }));
    return { found: true, figures, text: card.textContent, progress: M.Store.goalState().progress };
  })()`);
  check('the goal card renders', out.card.found === true, out.card);
  check('it shows money saved rather than worth', (out.card.figures || []).some((f) => /Saved so far/i.test(f.label) && /80,000/.test(f.value)), out.card.figures);
  check('it shows the right share of the goal', /80\.0%/.test(JSON.stringify(out.card.figures || [])), out.card.figures);
  check('it says assets are outside the goal', /never count here|assets and loans/i.test(out.card.text || ''), out.card.text);

  /* ---- the Excel export says the same thing ------------------------ */
  out.book = await js(`(() => {
    const tabs = M.Workbook.build();
    const summary = tabs.find((t) => t.name === 'Summary');
    const pick = (label) => {
      const row = summary.rows.find((r) => r[0] === label);
      return row ? row[1] : null;
    };
    return {
      saved: pick('Saved toward goal'),
      progress: pick('Progress to goal'),
      basis: pick('Goal counts'),
      netWorth: pick('Net worth'),
    };
  })()`);
  check('the export uses savings for goal progress', /80\.0%/.test(String(out.book.progress)), out.book);
  check('the export states the basis', /savings only/i.test(String(out.book.basis)), out.book);
  check('the export still reports net worth separately', /180,000/.test(String(out.book.netWorth)), out.book);

  /* ---- health and the alerts read the same number ------------------ */
  out.health = await js(`(() => ({
    progress: M.Store.health().goalProgress,
    saved: M.Store.health().goalSaved,
  }))()`);
  check('health reports the savings progress', Math.abs(out.health.progress - 0.8) < 1e-9, out.health);

  out.errors = errors.filter((e) => !/favicon|ERR_FILE_NOT_FOUND/i.test(e));
  check('no console errors', out.errors.length === 0, out.errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});
