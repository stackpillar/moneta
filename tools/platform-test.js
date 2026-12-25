/* Verifies the platform work: conversion, languages, plan length, clearance,
   print settings, and the conflict review. Run with: npx electron tools/platform-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-plat-' + Date.now());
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
  /* This suite is about the local platform, not the cloud: with sync off the
     ledger is the seed on this device, instead of whatever the shared admin
     vault happened to hold from an earlier run. */
  await js(`(() => { if (M.Sync) M.Sync.saveConfig({ enabled: false }); return true; })()`);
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

  /* ---- the calculator ------------------------------------------------ */
  out.rates = await js(`(() => {
    const c = (a, f, t) => { const r = M.Rates.calculate(a, f, t); return r ? { rate: r.rate, result: r.result } : null; };
    return {
      kesToUsd: c(1290, 'KES', 'USD'),
      roundTrip: c(1, 'USD', 'KES'),
      same: c(500, 'KES', 'KES'),
      usdKes: M.Rates.rate('USD', 'KES'),
      kesUsd: M.Rates.rate('KES', 'USD'),
      inverseOk: Math.abs(M.Rates.rate('USD', 'KES') * M.Rates.rate('KES', 'USD') - 1) < 1e-9,
      knownKwd: M.Rates.known('KWD'),
      unknownXYZ: M.Rates.known('XYZ'),
      age: M.Rates.age(),
    };
  })()`);
  check('KES to USD converts', out.rates.kesToUsd && Math.abs(out.rates.kesToUsd.result - 10) < 0.01, out.rates);
  check('the rate round-trips', out.rates.inverseOk === true, out.rates);
  check('the same currency is a pass-through', out.rates.same.rate === 1 && out.rates.same.result === 500, out.rates);
  check('an unknown code says so rather than guessing', out.rates.unknownXYZ === false, out.rates);

  /* ---- end-to-end: change the reading currency, everything follows ---- */
  out.convert = await js(`(() => {
    try {
      /* Start from a known state: a fresh profile should be KES, but a run
         must not depend on whatever the last commit happened to leave. */
      M.Store.commit((st) => { st.config.currency = 'KES'; st.config.baseCurrency = 'KES'; st.config.displayCurrency = 'KES'; });
      const before = M.U.fmtMoney(129000);
      M.Store.commit((st) => { st.config.currency = 'USD'; st.config.displayCurrency = 'USD'; });
      const after = M.U.fmtMoney(129000);
      const worth = M.Store.netWorthBreakdown();
      M.Store.commit((st) => { st.config.currency = 'KES'; st.config.displayCurrency = 'KES'; });
      return { before, after, totalUSD: worth.total, base: M.Rates.base(), show: M.Rates.display() };
    } catch (e) { return { __threw: e.message, stack: String(e.stack || '').split('\\n')[1] || '' }; }
  })()`);
  const after = String(out.convert.after || '');
  check('the same ledger reads as USD', /USD/.test(after), out.convert);
  check('the amount follows the rate', Math.abs(Number(after.replace(/[^0-9.]/g, '') || NaN) - 1000) < 1.5, out.convert);
  check('the original is untouched when read in shillings', /KES/.test(String(out.convert.before || '')), out.convert);

  /* ---- a hand-set rate beats the table -------------------------------- */
  out.override = await js(`(() => {
    /* Read in USD, then type a rate of 200 KES per USD — the table would have
       said 129, and the typed one must win. */
    M.Store.commit((st) => { st.config.displayCurrency = 'USD'; st.config.rateOverrides = {}; });
    const tableRate = M.U.fmtMoney(129000);
    M.Rates.setOverride('USD', 200);
    const typedRate = M.U.fmtMoney(129000);
    M.Store.commit((st) => { st.config.displayCurrency = 'KES'; st.config.rateOverrides = {}; });
    return { tableRate, typedRate };
  })()`);
  check('a typed rate beats the table', Math.abs(Number(out.override.typedRate.replace(/[^0-9.]/g, '')) - 645) < 2, out.override);
  check('the table rate is different', Number(out.override.tableRate.replace(/[^0-9.]/g, '')) !== Number(out.override.typedRate.replace(/[^0-9.]/g, '')), out.override);

  /* ---- languages ----------------------------------------------------- */
  out.lang = await js(`(() => {
    const list = M.I18n.LIST;
    const cov = {};
    list.forEach((l) => { cov[l] = M.I18n.coverage(l); });
    return {
      count: list.length,
      hasSwahili: list.indexOf('sw') >= 0,
      namesSwahili: M.I18n.NAMES.sw,
      cov,
      optionsHasSwahili: M.I18n.options('sw').indexOf('value="sw"') >= 0,
      englishFallback: M.I18n.t('nav.today'),
    };
  })()`);
  check('there are many languages', out.lang.count >= 15, out.lang);
  check('Kiswahili is among them', out.lang.hasSwahili === true, out.lang);
  check('Kiswahili is named in its own language', out.lang.namesSwahili === 'Kiswahili', out.lang);
  check('every language covers the shell', Math.min(...Object.values(out.lang.cov)) > 50, out.lang);
  check('the picker offers it', out.lang.optionsHasSwahili === true, out.lang);

  /* ---- switching language changes the shell -------------------------- */
  out.swahili = await js(`(() => {
    M.I18n.set('sw');
    /* The drawer is re-read from the language, so ask the app to redraw. */
    M.UI.refresh();
    const nav = Array.from(document.querySelectorAll('.nav-item .nav-text')).map((n) => n.textContent);
    const rtl = document.documentElement.getAttribute('dir');
    M.I18n.set('en');
    M.UI.refresh();
    return { nav, rtl };
  })()`);
  check('the menu is in Kiswahili', (out.swahili.nav || []).some((t) => t === 'Leo' || t === 'Mikopo' || t === 'Fedha'), out.swahili);
  check('left-to-right is right for it', out.swahili.rtl !== 'rtl', out.swahili);

  out.arabic = await js(`(() => {
    M.I18n.set('ar');
    const dir = document.documentElement.getAttribute('dir');
    M.I18n.set('en');
    return { dir };
  })()`);
  check('Arabic flips the page', out.arabic.dir === 'rtl', out.arabic);

  /* ---- the plan's length is the reader's ----------------------------- */
  await js(`(() => { M.UI.go('plan'); return true; })()`);
  await sleep(900);
  out.plan = await js(`(() => {
    const before = document.querySelector('.kpi-value') ? document.querySelector('.kpi-value').textContent : '';
    return { title: (document.getElementById('topbarTitle') || {}).textContent || '', rows: document.querySelectorAll('.data-table tbody tr').length, hasYears: !!document.getElementById('planYears'), years: (document.getElementById('planYears') || {}).value };
  })()`);
  check('the plan page opens', /plan/i.test(out.plan.title), out.plan);
  check('the length is editable', out.plan.hasYears === true, out.plan);
  await js(`(() => { document.querySelector('[data-action="plan-years"][data-years="10"]').click(); return true; })()`);
  await sleep(800);
  out.plan10 = await js(`(() => ({
    title: (document.getElementById('topbarTitle') || {}).textContent || '',
    rows: document.querySelectorAll('.plan-form, .data-table') ? document.querySelectorAll('.data-table tbody tr').length : 0,
  }))()`);
  check('ten years is ten years', /10/.test(out.plan10.title), out.plan10);
  await js(`(() => { document.getElementById('planYears').value = '20'; document.getElementById('planForm').dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(800);
  out.plan20 = await js(`(() => ({ title: (document.getElementById('topbarTitle') || {}).textContent || '' }))()`);
  check('a typed number is honoured', /20/.test(out.plan20.title), out.plan20);

  /* ---- loan clearance ------------------------------------------------ */
  out.clear = await js(`(() => {
    const sum = M.Store.get();
    const before = M.Store.loanClearance();
    M.Store.commit((st) => {
      st.loans = [
        { id: 'x1', date: '2025-01-10', person: 'A', type: 'I lent', amount: 30000, fee: 0, repaid: 30000, dateRepaid: '2025-07-10', dueDate: '2025-07-10', notes: '' },
        { id: 'x2', date: '2025-03-01', person: 'B', type: 'I lent', amount: 12000, fee: 0, repaid: 0, dateRepaid: '', dueDate: '', notes: '' },
      ];
    });
    const after = M.Store.loanClearance();
    return {
      knownPace: after.knownPace,
      lent: after.lent,
      openMonths: after.open.length ? after.open[0].monthsToClear : null,
      clearBy: after.allClearBy,
      totalBack: after.totalToComeBack,
    };
  })()`);
  check('a pace is read from the cleared loan', out.clear.knownPace === true, out.clear);
  check('the pace is roughly monthly', Math.abs(out.clear.lent - 30000 / 6.15) < 1500, out.clear);
  check('the open loan gets a date', out.clear.openMonths > 0 && !!out.clear.clearBy, out.clear);
  check('money coming back is counted', out.clear.totalBack === 12000, out.clear);

  await js(`(() => { M.UI.go('loans'); return true; })()`);
  await sleep(900);
  out.clearPage = await js(`(() => ({
    hasCard: document.body.textContent.indexOf('When will this be clear') >= 0,
    projected: document.body.textContent.indexOf('Projected date') >= 0,
  }))()`);
  check('the loan page asks when it clears', out.clearPage.hasCard === true, out.clearPage);
  check('and shows the projected dates', out.clearPage.projected === true, out.clearPage);

  /* ---- print --------------------------------------------------------- */
  out.print = await js(`(() => {
    const btn = document.querySelector('[data-action="print-page"]');
    const cards = document.querySelectorAll('.card-print').length;
    const root = !!document.getElementById('printRoot');
    return { btn: !!btn, cards, root };
  })()`);
  check('the print button is in the top bar', out.print.btn === true, out.print);
  check('every card can be printed', out.print.cards > 0, out.print);
  check('the print sheet exists', out.print.root === true, out.print);

  /* ---- conflict review ------------------------------------------------ */
  out.conflicts = await js(`(() => {
    const local = { id: 'dup', date: '2026-01-01', amount: 100, category: 'Rent', notes: 'local' };
    M.Store.commit((st) => { st.income = [Object.assign({}, local)]; });
    return {
      hasApi: typeof M.Sync.conflicts === 'function'
        && typeof M.Sync.resolveConflict === 'function'
        && typeof M.Sync.reviewConflicts === 'function',
      noneYet: M.Sync.conflicts().length === 0,
    };
  })()`);
  check('the conflict API exists', out.conflicts.hasApi === true, out.conflicts);
  check('and starts with nothing to review', out.conflicts.noneYet === true, out.conflicts);

  out.errors = errors.filter((e) => !/favicon|ERR_FILE_NOT_FOUND/i.test(e));
  check('no console errors', out.errors.length === 0, out.errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});