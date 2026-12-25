/* Verifies every editable list in Settings appears as a dropdown in the entry
   forms, and that a value typed into a form is remembered everywhere.
   Run with: npx electron tools/pickers-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-pickers-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 820, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const ev = (code) => win.webContents.executeJavaScript(code);
  const out = {};

  /* Clicks a data-action button, waiting for the page to render it. */
  async function clickAction(name) {
    for (let i = 0; i < 60; i++) {
      const found = await ev(`!!document.querySelector('[data-action="${name}"]')`).catch(() => false);
      if (found) { await ev(`document.querySelector('[data-action="${name}"]').click()`); return true; }
      await sleep(150);
    }
    return false;
  }

  async function go(route) {
    await ev(`location.hash = '#/${route}'`);
    await sleep(700);
  }

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(600);
  await ev(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`)); i++) await sleep(150);
  out.shell = await ev(`!!document.querySelector('.app-shell')`);
  await sleep(900);

  /* ---- the settings lists actually populate the dropdowns ------------ */
  await go('income');
  out.clickedIncome = await clickAction('add-income');
  await sleep(600);

  out.incomePicker = await ev(`(() => {
    const lists = {};
    document.querySelectorAll('#entryForm .picker-input').forEach((input) => {
      const list = document.getElementById(input.getAttribute('list'));
      lists[input.name] = list ? Array.from(list.querySelectorAll('option')).map((o) => o.value) : [];
    });
    const settings = {
      sources: M.Store.get().config.incomeSources.slice(0, 3),
      accounts: M.Store.get().config.accounts.slice(0, 3),
    };
    return {
      lists,
      sourceHasFirst: lists.source.indexOf(settings.sources[0]) >= 0,
      accountHasFirst: lists.account.indexOf(settings.accounts[0]) >= 0,
      sourceCount: lists.source.length,
    };
  })()`);

  /* ---- a new source typed into the form reaches Settings ------------ */
  await ev(`(() => {
    const form = document.querySelector('#entryForm');
    form.querySelector('[name="date"]').value = '2026-11-29';
    form.querySelector('[name="amount"]').value = '1234';
    form.querySelector('[name="source"]').value = 'Side hustle beta';
    form.querySelector('[name="account"]').value = 'KCB Bank';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  await sleep(900);

  out.remembered = await ev(`(() => ({
    sourceInSettings: M.Store.get().config.incomeSources.indexOf('Side hustle beta') >= 0,
    accountInSettings: M.Store.get().config.accounts.indexOf('KCB Bank') >= 0,
    entrySaved: M.Store.get().income.some((t) => t.source === 'Side hustle beta' && t.account === 'KCB Bank'),
  }))()`);

  /* ---- and the next form shows them -------------------------------- */
  await ev(`M.UI.closeModal()`);
  out.clickedAgain = await clickAction('add-income');
  await sleep(500);
  out.nextForm = await ev(`(() => {
    const source = document.querySelector('#entryForm [name="source"]');
    const account = document.querySelector('#entryForm [name="account"]');
    const sourceList = document.getElementById(source.getAttribute('list'));
    const accountList = document.getElementById(account.getAttribute('list'));
    return {
      sourceListed: Array.from(sourceList.querySelectorAll('option')).some((o) => o.value === 'Side hustle beta'),
      accountListed: Array.from(accountList.querySelectorAll('option')).some((o) => o.value === 'KCB Bank'),
    };
  })()`);
  await ev(`M.UI.closeModal()`);

  /* ---- spending: category and paid from ------------------------------ */
  await go('spending');
  out.clickedSpending = await clickAction('add-spending');
  await sleep(600);
  out.spendingPicker = await ev(`(() => {
    const cat = document.querySelector('#entryForm [name="category"]');
    const acc = document.querySelector('#entryForm [name="account"]');
    const catList = Array.from(document.getElementById(cat.getAttribute('list')).querySelectorAll('option')).map((o) => o.value);
    const accList = Array.from(document.getElementById(acc.getAttribute('list')).querySelectorAll('option')).map((o) => o.value);
    const configured = M.Store.get().config.categories.map((c) => c.name);
    return {
      categoryCount: catList.length,
      categoryHasConfigured: configured.some((name) => catList.indexOf(name) >= 0),
      accountCount: accList.length,
    };
  })()`);

  await ev(`(() => {
    const form = document.querySelector('#entryForm');
    form.querySelector('[name="date"]').value = '2026-11-29';
    form.querySelector('[name="amount"]').value = '500';
    form.querySelector('[name="category"]').value = 'Transport beta';
    form.querySelector('[name="paidTo"]').value = 'Somewhere';
    form.querySelector('[name="account"]').value = 'Cash';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  await sleep(900);
  out.newCategory = await ev(`(() => ({
    inSettings: M.Store.get().config.categories.some((c) => c.name === 'Transport beta'),
    saved: M.Store.get().spending.some((t) => t.category === 'Transport beta'),
  }))()`);

  /* ---- loans: person and account ------------------------------------ */
  await go('loans');
  out.clickedLoan = await clickAction('add-loan');
  await sleep(600);
  out.loanPicker = await ev(`(() => {
    const person = document.querySelector('#entryForm [name="person"]');
    const acc = document.querySelector('#entryForm [name="account"]');
    const people = Array.from(document.getElementById(person.getAttribute('list')).querySelectorAll('option')).map((o) => o.value);
    const accounts = Array.from(document.getElementById(acc.getAttribute('list')).querySelectorAll('option')).map((o) => o.value);
    return { peopleCount: people.length, accountCount: accounts.length, people: people.slice(0, 5) };
  })()`);
  await ev(`M.UI.closeModal()`);

  /* ---- assets form uses the category picker -------------------------- */
  await go('assets');
  out.clickedAsset = await clickAction('add-asset');
  await sleep(600);
  out.assetPicker = await ev(`(() => {
    const cat = document.querySelector('#entryForm [name="category"]');
    if (!cat) return { found: false };
    const list = Array.from(document.getElementById(cat.getAttribute('list')).querySelectorAll('option')).map((o) => o.value);
    return { found: true, count: list.length };
  })()`);
  await ev(`M.UI.closeModal()`);

  /* ---- undo the test data ------------------------------------------- */
  await ev(`(() => {
    M.Store.commit((st) => {
      st.income = st.income.filter((t) => t.source !== 'Side hustle beta');
      st.spending = st.spending.filter((t) => t.category !== 'Transport beta');
      st.config.incomeSources = st.config.incomeSources.filter((s) => s !== 'Side hustle beta');
      st.config.accounts = st.config.accounts.filter((a) => a !== 'KCB Bank');
      st.config.categories = st.config.categories.filter((c) => c.name !== 'Transport beta');
    });
    return true;
  })()`);
  await sleep(600);

  out.errors = errors;
  check('signs in', out.shell === true, out.shell);
  check('income form lists settings sources', out.incomePicker.sourceHasFirst === true && out.incomePicker.sourceCount > 3, out.incomePicker);
  check('income form lists settings accounts', out.incomePicker.accountHasFirst === true, out.incomePicker);
  check('a typed source lands in Settings', out.remembered.sourceInSettings === true, out.remembered);
  check('a typed account lands in Settings', out.remembered.accountInSettings === true, out.remembered);
  check('the entry saved with both new values', out.remembered.entrySaved === true, out.remembered);
  check('the next form offers the new source', out.nextForm.sourceListed === true, out.nextForm);
  check('the next form offers the new account', out.nextForm.accountListed === true, out.nextForm);
  check('spending form lists settings categories', out.spendingPicker.categoryCount > 3 && out.spendingPicker.categoryHasConfigured === true, out.spendingPicker);
  check('spending form lists settings accounts', out.spendingPicker.accountCount > 3, out.spendingPicker);
  check('a typed category lands in Settings', out.newCategory.inSettings === true, out.newCategory);
  check('the typed category saved on the entry', out.newCategory.saved === true, out.newCategory);
  check('loan form lists known people', out.loanPicker.peopleCount > 0, out.loanPicker);
  check('loan form lists settings accounts', out.loanPicker.accountCount > 3, out.loanPicker);
  check('asset form uses the category picker', out.assetPicker.found === true && out.assetPicker.count > 0, out.assetPicker);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});