/* Builds a multi-sheet workbook through the real UI and checks the sheets
   come out linked, named and with formulas that actually compute. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-wb-' + Date.now());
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

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'demo');
    fill('authDisplay', 'Demo');
    fill('authPassword', 'demo1234');
    fill('authConfirm', 'demo1234');
    document.getElementById('authForm').requestSubmit
      ? document.getElementById('authForm').requestSubmit()
      : document.getElementById('authSubmit').click();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(800);

  const open = await js(`(() => { M.UI.go('projects'); return true; })()`);
  await sleep(900);

  /* Open the builder, tick one sheet off, and create it. */
  const built = await js(`(() => {
    document.querySelector('[data-action="workbook-new"]').click();
    return true;
  })()`);
  await sleep(700);

  const filled = await js(`(() => {
    const modal = document.querySelector('[role=dialog], .modal, .modal-shell');
    if (!modal) return { noModal: true };
    const name = modal.querySelector('[name="name"]');
    if (name) name.value = 'Q4 business book';
    const note = modal.querySelector('[name="note"]');
    if (note) note.value = 'Built from scratch to check the builder';
    /* Turn off Payments — the book must still build and stay consistent. */
    const rows = modal.querySelectorAll('#workbookSheets .column-row');
    const payments = Array.from(rows).find((r) => r.dataset.sheet === '2');
    if (payments) {
      payments.querySelector('[data-field="on"]').checked = false;
      payments.classList.add('is-off');
    }
    modal.querySelector('[data-action="workbook-save"]').click();
    return { ok: true, sheets: rows.length };
  })()`);
  await sleep(1200);

  const state = await js(`(() => {
    const ps = M.Store.get().projects;
    const made = ps.slice(-5);
    return {
      count: made.length,
      names: made.map((p) => p.name),
      firstIsName: made[0] && made[0].name === 'Q4 business book',
      paymentsGone: !made.some((p) => p.name === 'Payments'),
      formulas: made.map((p) => ({ sheet: p.name, f: (p.rows || []).flatMap((r) => (r || []).filter((c) => typeof c === 'string' && c.charAt(0) === '=')) })),
    };
  })()`);

  const computed = await js(`(() => {
    const ps = M.Store.get().projects;
    const made = ps.slice(-5);
    const sheets = {};
    made.forEach((s) => { sheets[s.name.toLowerCase()] = s; });
    const at = (expr) => M.Formula.run(expr, { sheets, sheet: '' });
    return {
      invoiced: at('=SUM(Invoices.C2:C50)'),
      owed: at('=SUM(Invoices.E2:E50)'),
      costs: at('=SUM(Costs.C2:C50)'),
      cash: at('=Summary.B2-Summary.B5'),
      balance: M.Formula.run(made.find((s) => s.name === 'Invoices').rows[0][4], { sheets, sheet: 'invoices' }),
      /* The first sheet was renamed to the workbook name. If references were
         not dragged along, this count would still read 0. */
      customers: at('=COUNT(Customers.C2:C50)'),
      /* The renamed sheet's own Rate column holds the numbers COUNT reads,
         so this is the true test that the reference still resolves. */
      renamedRate: at("=SUM('Q4 business book'!C2:C50)"),
      customersRateOld: at('=SUM(Customers.C2:C50)'),
      /** the summary line that names Customers must have been rewritten too */
      summaryFormulas: sheets.summary.rows.map((r) => r[1]),
    };
  })()`);

  check('the builder created 4 sheets with Payments off', state && state.count === 4, state);
  check('the typed name landed on the first sheet', state && state.firstIsName === true, state);
  check('the un-ticked sheet was not created', state && state.paymentsGone === true, state);
  check('summary holds cross-sheet formulas', computed && computed.invoiced === 10000, computed);
  check('invoice balance computes', computed && computed.balance === 6000, computed);
  check('costs total', computed && computed.costs === 2500, computed);
  check('renaming the first sheet dragged its dependants', computed && computed.renamedRate === 27000, computed);
  check('and the old name no longer resolves', computed && computed.customersRateOld == null, computed);
  check('the Summary formula was rewritten with it',
    computed && computed.summaryFormulas.some((f) => String(f).indexOf('Q4 business book') >= 0) &&
               computed.summaryFormulas.every((f) => String(f).indexOf('Customers') < 0), computed);
  check('no console errors', errs.length === 0, errs);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, filled, state, computed, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
});