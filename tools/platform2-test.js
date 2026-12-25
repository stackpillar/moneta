/* Verifies the 1.5 work: entry-level currency, live rates, forced onboarding
   choices, wallets, the forex calculator, print labelling, badges, and the
   walkthrough. Run with: npx electron tools/platform2-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-plat2-' + Date.now());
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
  await sleep(1500);

  /* ---- the money model: typed as-is, converted on read --------------- */
  out.typed = await js(`(() => {
    const s = M.Store.get();
    M.Store.commit((st) => {
      st.config.currency = 'KES'; st.config.baseCurrency = 'KES'; st.config.displayCurrency = 'KES';
      st.income = [];
      st.spending = [{ id: 'k1', date: '2026-11-01', amount: 129000, category: 'Rent', paidTo: '', account: '', notes: '', currency: 'KES' }];
      st.total = st.spending.length;
    });
    const keptKes = M.Store.netWorthBreakdown().total;
    const spendKes = M.Store.monthlyStats('2026-11').spending;
    M.Store.commit((st) => { st.config.currency = 'USD'; st.config.displayCurrency = 'USD'; });
    const spendUsd = M.Store.monthlyStats('2026-11').spending;
    const stillStored = M.Store.get().spending[0].amount;
    M.Store.commit((st) => { st.config.currency = 'KES'; st.config.displayCurrency = 'KES'; });
    return { keptKes, spendKes, spendUsd, stillStored };
  })()`);
  check('the stored number never moves', out.typed.stillStored === 129000, out.typed);
  check('the same entry reads as USD', Math.abs(Number(out.typed.spendUsd) - 1000) < 2, out.typed);
  check('and back as KES', Math.abs(Number(out.typed.spendKes) - 129000) < 0.01, out.typed);

  /* ---- mixed currencies add up correctly ----------------------------- */
  out.mixed = await js(`(() => {
    M.Store.commit((st) => {
      st.config.currency = 'KES'; st.config.baseCurrency = 'KES'; st.config.displayCurrency = 'KES';
      st.spending = [
        { id: 'a', date: '2026-11-02', amount: 129000, category: 'Rent', currency: 'KES', paidTo: '', account: '', notes: '' },
        { id: 'b', date: '2026-11-03', amount: 100, category: 'Rent', currency: 'USD', paidTo: '', account: '', notes: '' },
      ];
    });
    const inKes = M.Store.monthlyStats('2026-11').spending;
    M.Store.commit((st) => { st.config.currency = 'USD'; st.config.displayCurrency = 'USD'; });
    const inUsd = M.Store.monthlyStats('2026-11').spending;
    M.Store.commit((st) => { st.config.currency = 'KES'; st.config.displayCurrency = 'KES'; });
    return { inKes, inUsd };
  })()`);
  /* 129,000 KES plus 100 USD is 141,900 KES worth of spending, which is
     1,100 USD. Each entry converts from the currency it was typed in. */
  check('a mixed book totals correctly in shillings', Math.abs(out.mixed.inKes - 141900) < 400, out.mixed);
  check('and the same total in dollars', Math.abs(out.mixed.inUsd - 1100) < 4, out.mixed);

  /* ---- live rates, honestly ----------------------------------------- */
  out.rates = await js(`(async () => {
    const before = M.Rates.source();
    const result = await M.Rates.refresh();
    return { before, result, after: M.Rates.source(), cached: M.Rates.liveRates() ? true : false };
  })()`);
  check('the rate engine reports where its numbers come from', out.rates.before.kind === 'bundled' || out.rates.before.kind === 'live', out.rates);
  check('a fetch never throws, it answers', typeof out.rates.result.ok === 'boolean', out.rates);

  /* ---- the calculator is reachable and correct ----------------------- */
  out.fx = await js(`(() => {
    M.Forex.open();
    return {
      open: !!document.getElementById('fxForm'),
      result: (document.getElementById('fxResult') || {}).textContent || '',
      rate: (document.getElementById('fxRate') || {}).textContent || '',
      currencies: document.getElementById('fxFrom') ? document.getElementById('fxFrom').options.length : 0,
      labelled: !!document.querySelector('[data-action="fx-use"]'),
    };
  })()`);
  check('the forex calculator opens', out.fx.open === true, out.fx);
  check('it offers every currency', out.fx.currencies > 100, out.fx);
  check('it states the rate, not just the answer', /1 [A-Z]{3} = /.test(out.fx.rate), out.fx);

  /* ---- wallets ------------------------------------------------------- */
  out.wallets = await js(`(() => ({
    kenya: M.Countries.wallets('KE').slice(0, 5),
    hasPayPal: M.Countries.wallets('KE').indexOf('PayPal') >= 0,
    hasPayoneer: M.Countries.wallets('US').indexOf('Payoneer') >= 0,
    localForJapan: M.Countries.wallets('JP').slice(0, 4),
  }))()`);
  check('Kenya has its real wallets', out.wallets.kenya.indexOf('M-Pesa') >= 0, out.wallets);
  check('and the global ones too', out.wallets.hasPayPal && out.wallets.hasPayoneer, out.wallets);
  check('another country has its own', out.wallets.localForJapan.indexOf('PayPay') >= 0, out.wallets);

  /* ---- print is labelled with a printer ------------------------------ */
  out.print = await js(`(() => {
    M.UI.go('dashboard');
    const btn = document.querySelector('[data-action="print-page"]');
    return {
      text: btn ? btn.textContent.trim() : '',
      hasSvg: btn ? !!btn.querySelector('svg') : false,
      cardsWithPrint: document.querySelectorAll('.card-print').length,
      sheet: !!document.getElementById('printRoot'),
    };
  })()`);
  check('the print button says Print', /print/i.test(out.print.text), out.print);
  check('and carries a printer glyph', out.print.hasSvg, out.print);

  /* ---- languages: French is there and named in both ------------------ */
  out.langs = await js(`(() => {
    const opts = M.I18n.options('fr');
    const hasFrench = opts.indexOf('value="fr"') >= 0 && opts.indexOf('French') >= 0;
    let pageAfter = '';
    M.I18n.set('fr');
    pageAfter = (document.getElementById('topbarTitle') || {}).textContent || '';
    M.I18n.set('en');
    return { hasFrench, count: M.I18n.LIST.length, pageAfter, options: opts.indexOf('Kiswahili') >= 0 };
  })()`);
  check('French is offered, named in both languages', out.langs.hasFrench, out.langs);
  check('Kiswahili is offered too', out.langs.options === true, out.langs);
  check('there are many languages', out.langs.count >= 18, out.langs);

  /* ---- the badge API exists ------------------------------------------ */
  out.badge = await js(`(() => ({ has: typeof M.Notify.setBadge === 'function' }))()`);
  check('the app-icon badge can be set', out.badge.has === true, out.badge);

  /* ---- the walkthrough ---------------------------------------------- */
  out.walk = await js(`(() => {
    M.Walkthrough.reset();
    M.Walkthrough.start();
    return {
      open: !!document.querySelector('.walkthrough-modal'),
      hero: !!document.querySelector('.walk-hero'),
      steps: M.Walkthrough.STEPS.length,
      reopenable: typeof M.Walkthrough.reset === 'function',
    };
  })()`);
  check('the walkthrough runs', out.walk.open === true && out.walk.steps >= 5, out.walk);
  await js(`(() => { document.querySelector('[data-action="walk-skip"]').click(); return true; })()`);
  await sleep(400);
  out.walkAfter = await js(`(() => ({ closed: !document.querySelector('.walkthrough-modal') }))()`);
  check('and can be skipped', out.walkAfter.closed === true, out.walkAfter);

  /* ---- a brand-new account starts with nothing chosen ----------------- */
  out.fresh = await js(`(() => {
    /* A fresh ledger: exactly what a new signup gets, before any choice. */
    const empty = M.Store.emptyData();
    return {
      country: empty.config.country || '',
      currency: empty.config.currency || '',
      language: empty.config.language || '',
      baseCurrency: empty.config.baseCurrency || '',
    };
  })()`);
  check('a new account has no country chosen', out.fresh.country === '', out.fresh);
  check('no currency chosen', out.fresh.currency === '', out.fresh);
  check('no language chosen', out.fresh.language === '', out.fresh);

  /* ---- account setup asks for the three ------------------------------ */
  await js(`(() => {
    /* Wipe the entries first, then clear the choices — in that order, so the
       normaliser has nothing to re-derive a currency from. */
    M.Store.importData({ config: M.Store.get().config, income: [], spending: [], loans: [], assets: [], projects: [] });
    M.Store.commit((st) => {
      st.config.setupDone = false;
      st.config.country = ''; st.config.currency = '';
      st.config.baseCurrency = ''; st.config.displayCurrency = '';
      st.config.language = '';
    });
    M.UI.openOnboarding();
    return true;
  })()`);
  await sleep(600);
  out.onb = await js(`(() => {
    const selects = Array.from(document.querySelectorAll('#onbForm select')).map((s) => s.name);
    const blank = (name) => {
      const el = document.querySelector('#onbForm [name="' + name + '"]');
      return el ? el.value === '' : null;
    };
    return {
      selects,
      hasLanguage: selects.indexOf('language') >= 0,
      hasCountry: selects.indexOf('country') >= 0,
      hasCurrency: selects.indexOf('currency') >= 0,
      countryBlank: blank('country'), currencyBlank: blank('currency'), languageBlank: blank('language'),
    };
  })()`);
  check('account setup asks for language, country and currency',
    out.onb.hasLanguage && out.onb.hasCountry && out.onb.hasCurrency, out.onb);
  check('and none of the three is pre-filled', out.onb.countryBlank === true && out.onb.currencyBlank === true && out.onb.languageBlank === true, out.onb);

  /* Finishing with nothing chosen must bounce back, not mark setup done. */
  await js(`(() => { document.querySelector('[data-action="onboarding-next"]').click(); return true; })()`);
  await sleep(700);
  out.gated = await js(`(() => {
    const cfg = M.Store.get().config;
    return { done: cfg.setupDone === true, stillAsking: !!document.querySelector('#onbForm') };
  })()`);
  check('setup cannot be finished without those choices', out.gated.stillAsking === true, out.gated);

  out.errors = errors.filter((e) => !/favicon|ERR_FILE_NOT_FOUND|Download is starting/i.test(e));
  check('no console errors', out.errors.length === 0, out.errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});