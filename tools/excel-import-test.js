/* Reads a genuine .xlsx workbook through the app's own reader and the import
   wizard, end to end, in a throwaway profile. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildXlsx } = require('./build-xlsx.js');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-xls-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };

/* A workbook of the shape a real person keeps: dates, who it came from, what
   it cost, and a reminder. Lined up so the app can map date/amount/source. */
const ROWS = [
  ['Date', 'From', 'Amount', 'Notes'],
  ['2026-01-05', 'Salary', 50000, 'January pay'],
  ['2026-01-08', 'Rent refund', 15000, 'Deposit back'],
  ['2026-01-12', 'Side work', 3200, 'Weekend job'],
  ['2026-02-03', 'Freelance', 12000, 'One contract'],
  ['2026-02-14', 'Salary', 1800, 'Top-up'],
];
const bytes = buildXlsx([ROWS]);
fs.writeFileSync('D:/opencode/test-book.xlsx', bytes);
console.log('wrote a real .xlsx:', bytes.length, 'bytes,', ROWS.length, 'rows');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1700);

  /* Hand the real file to the app's reader, exactly as the wizard does. */
  const read = await js(`(async () => {
    const bytes = new Uint8Array(${JSON.stringify([...bytes])});
    const sheets = await M.Sheets.fromXLSX(bytes.buffer);
    return {
      count: sheets.length,
      name: sheets[0].name,
      rows: sheets[0].rows.map((r) => r.slice(0, 4)),
    };
  })()`);

  check('the app can read a genuine .xlsx', read && read.count === 1 && read.rows && read.rows.length === ROWS.length, read);
  check('and the cells come back as typed', read && read.rows && read.rows[1] && Number(read.rows[1][2]) === 50000, read);
  check('with the header on row 1', read && read.rows && read.rows[0] && String(read.rows[0][0]) === 'Date', read);

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'importer');
    fill('authDisplay', 'Importer');
    fill('authPassword', 'import1234');
    fill('authConfirm', 'import1234');
    document.getElementById('authForm').requestSubmit
      ? document.getElementById('authForm').requestSubmit()
      : document.getElementById('authSubmit').click();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);

  /* Open the wizard, hand it the real file the way the file input does, then
     walk it to the preview and commit. */
  const wizard = await js(`(async () => {
    M.Import.open();
    await new Promise((r) => setTimeout(r, 300));
    const bytes = new Uint8Array(${JSON.stringify([...bytes])});
    const file = new File([bytes], 'test-book.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const input = document.getElementById('importFile');
    if (!input) return { noInput: true };
    const list = new DataTransfer();
    list.items.add(file);
    input.files = list.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 900));
    return M.Import._debug ? M.Import._debug() : null;
  })()`);
  console.log('wizard after file chosen:', JSON.stringify(wizard));

  check('the wizard picked the file and mapped itself', wizard && wizard.step === 'map' && wizard.rowCount === ROWS.length, wizard);
  check('the header row was found', wizard && Array.isArray(wizard.header) && String(wizard.header[0]) === 'Date', wizard);

  const mapped = await js(`(() => (M.Import._debug ? M.Import._debug() : null))()`);
  console.log('wizard mapping:', JSON.stringify(mapped && mapped.mapping));

  const preview = await js(`(() => {
    const modal = document.querySelector('[role=dialog], .modal, .modal-shell');
    const btn = modal && modal.querySelector('[data-action="import-preview"]');
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(700);
  const step3 = await js(`(() => (M.Import._debug ? M.Import._debug() : null))()`);
  console.log('wizard at preview:', JSON.stringify(step3));
  check('the preview step was reached', step3 && step3.step === 'preview', step3);

  /* Commit what the preview showed, then check the ledger really has it. */
  const committed = await js(`(() => {
    const modal = document.querySelector('[role=dialog], .modal, .modal-shell');
    const btn = modal && modal.querySelector('[data-action="import-confirm"]');
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(1000);

  const ledger = await js(`(() => ({
    income: M.Store.get().income.map((e) => ({ d: e.date, a: e.amount, s: e.source })),
    spending: M.Store.get().spending.map((e) => ({ d: e.date, a: e.amount, c: e.category })),
    projects: M.Store.get().projects.length,
  }))()`);
  console.log('ledger after import:', JSON.stringify(ledger, null, 1).slice(0, 1500));

  check('the import landed real entries', ledger && ledger.income.length === 5, ledger);
  check('and every amount survived the trip', ledger && ledger.income.reduce((n, e) => n + e.a, 0) === 82000, ledger);
  check('with the dates intact', ledger && ledger.income[0].d === '2026-01-05' && ledger.income[4].d === '2026-02-14', ledger);
  check('and the sources carried across', ledger && ledger.income[0].s === 'Salary' && ledger.income[1].s === 'Rent refund', ledger);
  check('the sheets were not imported as projects', ledger && ledger.projects === 0, ledger);
  check('no console errors', errs.length === 0, errs);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, read, wizard, mapped, step3, committed, ledger, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
  /* A suite must never be able to stall the run: the report is already
     printed, so leaving after a fixed budget is safe. */
  setTimeout(() => app.exit(failures.length === 0 ? 0 : 1), 5000).unref();
});