/* Verifies the search box on every page: it exists, it filters rows, and it
   finds both names and amounts. Run with: npx electron tools/search-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-search-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 820, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  /* Capture the renderer's own errors, including the stack, so a failing test
     names the real cause instead of a generic "script failed" warning. */
  const pageErrors = [];
  await win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  await win.loadFile(path.join(ROOT, 'index.html')).catch((e) => {
    console.log('LOAD FAILED: ' + String(e && e.message));
  });
  win.webContents.on('render-process-gone', (e, d) => pageErrors.push('renderer gone ' + JSON.stringify(d)));
  const ev = (code) => win.webContents.executeJavaScript(code).catch((e) => {
    pageErrors.push(String(e && e.message || e));
    throw e;
  });
  const out = {};

  await sleep(600);
  await ev(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`)); i++) await sleep(150);
  out.shell = await ev(`!!document.querySelector('.app-shell')`);
  await sleep(900);

  /* A known row from the workbook, so the test is not guesswork. */
  const fixture = await ev(`(() => {
    const inc = M.Store.get().income[0];
    const sp = M.Store.get().spending[0];
    const loan = M.Store.get().loans[0];
    const asset = M.Store.get().assets[0];
    return {
      income: { source: inc.source, amount: inc.amount, notes: inc.notes || '' },
      spending: { category: sp.category, amount: sp.amount, paidTo: sp.paidTo || '' },
      loan: { person: loan.person, amount: loan.amount },
      asset: { item: asset.item, cost: asset.cost },
    };
  })()`);

  async function go(route) {
    await ev(`location.hash = '#/${route}'`);
    await sleep(800);
  }

  /* Types into a page's search box and reports how many rows remain. */
  async function typeSearch(id, text) {
    await ev(`(() => {
      const el = document.getElementById('${id}');
      el.value = ${JSON.stringify(text)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(600);
    return null;
  }

  const rowCount = (selector) => ev(`document.querySelectorAll('${selector}').length`);

  /* ---- income ------------------------------------------------------- */
  await go('income');
  out.incomeBox = await ev(`!!document.getElementById('incomeSearch')`);
  const incAll = await rowCount('#incomeRows tr');
  await typeSearch('incomeSearch', fixture.income.source);
  out.incomeByName = await ev(`document.querySelectorAll('#incomeRows tr').length`);
  await typeSearch('incomeSearch', String(Math.round(fixture.income.amount)));
  out.incomeByAmount = await ev(`document.querySelectorAll('#incomeRows tr').length`);
  await typeSearch('incomeSearch', 'zzzzzzzznothing');
  out.incomeNoMatch = await ev(`document.querySelectorAll('#incomeRows tr').length`);

  /* ---- spending ----------------------------------------------------- */
  await go('spending');
  out.spendingBox = await ev(`!!document.getElementById('spendingSearch')`);
  await typeSearch('spendingSearch', fixture.spending.category);
  out.spendingByCategory = await ev(`document.querySelectorAll('#spendingRows tr').length`);
  await typeSearch('spendingSearch', String(Math.round(fixture.spending.amount)));
  out.spendingByAmount = await ev(`document.querySelectorAll('#spendingRows tr').length`);

  /* ---- savings ------------------------------------------------------ */
  await go('savings');
  out.savingsBox = await ev(`!!document.getElementById('savingsSearch')`);
  const savAll = await ev(`document.querySelectorAll('#savingsRows tr').length`);
  await typeSearch('savingsSearch', 'Jan');
  out.savingsByMonth = await ev(`document.querySelectorAll('#savingsRows tr').length`);
  await typeSearch('savingsSearch', 'zzzzznothing');
  out.savingsNoMatch = await ev(`document.querySelectorAll('#savingsRows tr').length`);

  /* ---- loans -------------------------------------------------------- */
  await go('loans');
  out.loanBox = await ev(`!!document.getElementById('loanSearch')`);
  await typeSearch('loanSearch', fixture.loan.person);
  out.loanByPerson = await ev(`document.querySelectorAll('#loanRows tr').length`);
  await typeSearch('loanSearch', String(Math.round(fixture.loan.amount)));
  out.loanByAmount = await ev(`document.querySelectorAll('#loanRows tr').length`);

  /* ---- assets ------------------------------------------------------- */
  await go('assets');
  out.assetBox = await ev(`!!document.getElementById('assetSearch')`);
  await typeSearch('assetSearch', fixture.asset.item);
  out.assetByItem = await ev(`document.querySelectorAll('#assetRows tr').length`);
  await typeSearch('assetSearch', String(Math.round(fixture.asset.cost)));
  out.assetByCost = await ev(`document.querySelectorAll('#assetRows tr').length`);

  /* the "/" shortcut focuses whatever search box the page has */
  await go('income');
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))`);
  await sleep(300);
  out.shortcutFocus = await ev(`document.activeElement && document.activeElement.id === 'incomeSearch'`);

  out.errors = errors;
  out.pageErrors = pageErrors;
  out.fixture = fixture;
  out.incAll = incAll;
  out.savAll = savAll;

  /* If a step threw, say so with the real message rather than leaving a
     silent "script failed" with no clue where it came from. */
  if (pageErrors.length) {
    console.log('RENDERER ERRORS:');
    pageErrors.slice(0, 5).forEach((e) => console.log('  ' + e));
  }

  check('signs in', out.shell === true, out.shell);
  check('income has a search box', out.incomeBox === true, out.incomeBox);
  check('income search finds a source name', out.incomeByName > 0 && out.incomeByName < incAll, { incAll, byName: out.incomeByName });
  check('income search finds an amount', out.incomeByAmount > 0, { byAmount: out.incomeByAmount });
  check('income search empties on no match', out.incomeNoMatch === 0, out.incomeNoMatch);
  check('spending has a search box', out.spendingBox === true, out.spendingBox);
  check('spending search finds a category', out.spendingByCategory > 0, out.spendingByCategory);
  check('spending search finds an amount', out.spendingByAmount > 0, out.spendingByAmount);
  check('savings has a search box', out.savingsBox === true, out.savingsBox);
  check('savings search filters to a month', out.savingsByMonth > 0 && out.savingsByMonth < savAll, { savAll, byMonth: out.savingsByMonth });
  check('savings search empties on no match', out.savingsNoMatch === 0, out.savingsNoMatch);
  check('loans has a search box', out.loanBox === true, out.loanBox);
  check('loans search finds a person', out.loanByPerson > 0, out.loanByPerson);
  check('loans search finds an amount', out.loanByAmount > 0, out.loanByAmount);
  check('assets has a search box', out.assetBox === true, out.assetBox);
  check('assets search finds an item name', out.assetByItem > 0, out.assetByItem);
  check('assets search finds a cost', out.assetByCost > 0, out.assetByCost);
  check('the "/" shortcut focuses the search box', out.shortcutFocus === true, out.shortcutFocus);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});