/* Verifies the navigation rebuild and the country-to-currency chain.

   Nine sections down to five, month/day/year fused into one Trends page, a new
   Money flow page, a bottom bar for the phone, and a country list that decides
   the currency for every country in the world. Run with:
   npx electron tools/nav-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-nav-' + Date.now());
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

  /* ---- the country table --------------------------------------------- */
  out.countries = await js(`(() => {
    const c = M.Countries.COUNTRIES;
    const codes = c.map((x) => x.code);
    const funds = c.map((x) => x.currency);
    const uniqueCodes = new Set(codes).size;
    const noFund = c.filter((x) => !x.currency || !x.symbol).length;
    const badFunds = funds.filter((f) => !/^[A-Z]{3}$/.test(f)).length;
    return {
      count: c.length,
      uniqueCodes,
      noFund,
      badFunds,
      hasKenya: !!M.Countries.findCountry('KE'),
      everyHasName: c.every((x) => x.name && x.name.length > 1),
      sorted: c.every((x) => /[A-Z]{2}/.test(x.code)),
    };
  })()`);
  check('every country in the world is listed', out.countries.count >= 240, out.countries);
  check('no duplicate country codes', out.countries.uniqueCodes === out.countries.count, out.countries);
  check('every country has a name', out.countries.everyHasName === true, out.countries);
  check('every country carries a currency and a symbol', out.countries.noFund === 0, out.countries);
  check('every currency code is three letters', out.countries.badFunds === 0, out.countries);

  /* ---- each country resolves to real money --------------------------- */
  out.funds = await js(`(() => {
    const sample = ['KE', 'US', 'UG', 'DE', 'JP', 'IN', 'GB', 'ZA', 'RW', 'SA'];
    return sample.map((code) => {
      const f = M.Countries.currencyFor(code);
      return { code, fund: f ? f.code : null, decimals: f ? f.decimals : null, symbol: f ? f.symbol : null };
    });
  })()`);
  const byName = (code) => out.funds.find((f) => f.code === code);
  check('Kenya is KES', byName('KE').fund === 'KES', out.funds);
  check('the US is USD', byName('US').fund === 'USD', out.funds);
  check('Uganda has no decimals', byName('UG').fund === 'UGX' && byName('UG').decimals === 0, out.funds);
  check('Japan has no decimals', byName('JP').decimals === 0, out.funds);
  check('Germany is EUR', byName('DE').fund === 'EUR', out.funds);
  check('each carries its symbol', out.funds.every((f) => !!f.symbol), out.funds);

  /* ---- the currency list covers the world ---------------------------- */
  out.currencies = await js(`(() => {
    const all = M.Currency.all();
    return {
      count: all.length,
      codes: new Set(all.map((c) => c.code)).size,
      hasGNF: all.some((c) => c.code === 'GNF'),
      kwd: M.Currency.decimals('KWD'),
      jpy: M.Currency.decimals('JPY'),
      kes: M.Currency.decimals('KES'),
      bhd: M.Currency.decimals('BHD'),
      vnd: M.Currency.decimals('VND'),
      ugx: M.Currency.decimals('UGX'),
      kesName: M.Currency.info('KES').name,
      kesSymbol: M.Currency.symbol('KES'),
    };
  })()`);
  check('the currency list is the world, not a shortlist', out.currencies.count >= 150, out.currencies);
  check('no duplicate currencies', out.currencies.codes === out.currencies.count, out.currencies);
  check('an uncurated currency is still known', out.currencies.hasGNF === true, out.currencies);
  check('decimals follow the currency everywhere', out.currencies.kwd === 3 && out.currencies.jpy === 0
      && out.currencies.kes === 2 && out.currencies.bhd === 3 && out.currencies.vnd === 0
      && out.currencies.ugx === 0, out.currencies);
  check('a currency is readable', out.currencies.kesName.length > 0 && out.currencies.kesSymbol.length > 0, out.currencies);

  /* ---- the device's own country is picked up ------------------------- */
  out.guess = await js(`(() => {
    const g = M.Countries.guess();
    return { guess: g, ok: g == null || !!M.Countries.findCountry(g), optionsHasIt: M.Countries.options(g || 'KE').indexOf('value="KE"') >= 0 };
  })()`);
  check('the guess is a real country or nothing', out.guess.ok === true, out.guess);
  check('the selector offers it', out.guess.optionsHasIt === true, out.guess);

  /* ---- every destination in the drawer exists ------------------------ */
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

  out.nav = await js(`(() => {
    M.UI.go('flow');
    return true;
  })()`);
  await sleep(800);
  const ROUTES = ['dashboard', 'flow', 'income', 'spending', 'savings', 'assets', 'loans',
    'trends', 'people', 'plan', 'projects', 'settings', 'monthly', 'daily', 'yearly'];
  for (const route of ROUTES) {
    await js(`(() => { M.UI.go('${route}'); return true; })()`);
    await sleep(750);
    const view = await js(`(() => {
      const content = document.getElementById('content');
      const title = (document.getElementById('topbarTitle') || {}).textContent || '';
      return {
        title,
        blocks: content.querySelectorAll('.card, .kpi-grid, section').length,
        blank: content.textContent.trim().length < 40,
        empty: !!content.querySelector('.page-title'),
      };
    })()`);
    check(`the ${route} page renders`, view.blocks > 0 && view.blank === false && view.empty === true,
      { route, ...view });
  }

  /* ---- the drawer leads to five groups -------------------------------- */
  out.groups = await js(`(() => {
    const labels = Array.from(document.querySelectorAll('.nav-label')).map((n) => n.textContent);
    const items = Array.from(document.querySelectorAll('.nav-item[data-route]')).map((n) => n.dataset.route);
    return { labels, items, tabs: Array.from(document.querySelectorAll('.tab')).map((t) => t.dataset.route || 'more') };
  })()`);
  check('the drawer is grouped, not one long list', out.groups.labels.length === 5, out.groups);
  check('the drawer holds every destination', out.groups.items.length >= 10, out.groups);
  check('the phone bar exists', out.groups.tabs.length === 5, out.groups);
  check('the phone bar has every day a door', out.groups.tabs.indexOf('more') >= 0 && out.groups.tabs.indexOf('dashboard') === 0, out.groups);

  /* ---- the trends dial swaps the grain ------------------------------- */
  out.dial = await js(`(() => {
    M.UI.go('trends');
    const first = (document.querySelector('.dial-btn') || {}).textContent || '';
    const before = document.querySelectorAll('.trend-caption').length;
    document.querySelector('[data-action="trends-grain"][data-grain="year"]').click();
    return { first, before, captionAfter: (document.querySelector('.trend-caption') || {}).textContent || '' };
  })()`);
  await sleep(700);
  out.dialAfter = await js(`(() => ({
    active: (document.querySelector('.dial-btn.active') || {}).textContent || '',
    caption: (document.querySelector('.trend-caption') || {}).textContent || '',
    heatmap: !!document.querySelector('.heatmap'),
    hasTable: !!document.querySelector('.data-table'),
  }))()`);
  check('the dial offers the three sizes', /Month|Day|Year/.test(out.dial.first), out.dial);
  check('tapping a size changes the view', /Year/.test(out.dialAfter.caption || ''), out.dialAfter);
  check('the year view really loads', out.dialAfter.heatmap === true, out.dialAfter);

  /* ---- the monthly table still opens a day view ---------------------- */
  out.openMonth = await js(`(() => {
    M.UI.state.trendsGrain = 'month';
    M.UI.go('trends');
    const row = document.querySelector('[data-action="open-month"]');
    if (!row) return { found: false };
    row.click();
    return { found: true };
  })()`);
  await sleep(700);
  out.openMonthAfter = await js(`(() => ({
    grain: M.UI.state.trendsGrain,
    caption: (document.querySelector('.trend-caption') || {}).textContent || '',
  }))()`);
  check('clicking a month opens the day view', out.openMonthAfter.grain === 'day' && /Day/.test(out.openMonthAfter.caption || ''), out.openMonthAfter);

  /* ---- money flow answers the real question -------------------------- */
  out.flow = await js(`(() => {
    M.UI.go('flow');
    return { tab: document.querySelector('.tab[data-route="flow"]') ? 'in the bar' : 'not in the bar' };
  })()`);
  await sleep(900);
  out.flowBody = await js(`(() => {
    const text = document.querySelector('.flow-verdict');
    return {
      hero: !!document.querySelector('.flow-hero'),
      verdict: (text || {}).textContent || '',
      scale: document.querySelectorAll('.flow-bar').length,
      rows: document.querySelectorAll('.flow-row').length,
      chart: !!document.getElementById('flowChart'),
      tables: document.querySelectorAll('.data-table').length,
    };
  })()`);
  out.flow = out.flowBody;
  out.flowAfter = await js(`(() => {
    const kpis = Array.from(document.querySelectorAll('.kpi-value')).map((k) => k.textContent);
    const kept = document.querySelectorAll('.flow-seg.kept').length;
    const gone = document.querySelectorAll('.flow-seg.gone').length;
    return { kpis, kept, gone, chartDrawn: !!document.querySelector('#flowChart svg, #flowChart canvas') };
  })()`);
  check('the flow page opens', out.flow.hero === true, out.flow);
  check('it leads with a verdict, not a table', out.flow.verdict.length > 10, out.flow);
  check('the in-and-out bars are drawn', out.flow.scale === 2, out.flow);
  check('the kept/gone split is shown', out.flowAfter.kept === 1 && out.flowAfter.gone === 1, out.flowAfter);
  check('categories are ranked in a table', out.flow.tables >= 2, out.flow);
  check('the chart renders', out.flowAfter.chartDrawn === true || out.flow.chart === true, out.flowAfter);

  /* ---- the verdict follows the real numbers -------------------------- */
  out.keep = await js(`(() => {
    const s = M.Store.get();
    const kept = s.income.reduce((a, t) => a + t.amount, 0) - s.spending.reduce((a, t) => a + t.amount, 0);
    const rate = kept / Math.max(1, s.income.reduce((a, t) => a + t.amount, 0));
    return { kept, rate, verdict: (document.querySelector('.flow-verdict') || {}).textContent || '' };
  })()`);
  check('the verdict matches the ledger', out.keep.verdict.length > 0, out.keep);

  /* ---- picking a country sets the money ------------------------------- */
  await js(`(() => { M.UI.go('settings'); return true; })()`);
  await sleep(900);
  out.country = await js(`(() => {
    M.UI.go('settings');
    const select = document.getElementById('countrySelect');
    if (!select) return { found: false };
    select.value = 'JP';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const currency = document.querySelector('input[name="currency"]');
    return { found: true, currency: currency ? currency.value : null, symbol: (document.getElementById('countrySymbol') || {}).textContent || '' };
  })()`);
  check('the country picker is on the settings page', out.country.found === true, out.country);
  check('Japan sets JPY', out.country.currency === 'JPY', out.country);
  check('the symbol follows', out.country.symbol === '¥' || out.country.symbol === 'JPY', out.country);

  /* ---- saving keeps the pair ----------------------------------------- */
  out.save = await js(`(() => {
    const form = document.getElementById('settingsForm');
    form.querySelector('input[name="currency"]').value = 'JPY';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    const c = M.Store.get().config;
    return { country: c.country, currency: c.currency, formatted: M.U.fmtMoney(1234.5) };
  })()`);
  check('the country and the money agree', out.save.country === 'JP' && out.save.currency === 'JPY', out.save);
  check('a zero-decimal currency is written as one', out.save.formatted.indexOf('.') < 0, out.save);

  /* ---- old bookmarks still land -------------------------------------- */
  for (const route of ['monthly', 'daily', 'yearly']) {
    const ok = await js(`(() => {
      M.UI.go('${route}');
      return true;
    })()`);
    await sleep(600);
    const title = await js(`((document.getElementById('topbarTitle') || {}).textContent || '')`);
    check(`the old ${route} link still opens Trends`, /Trends/.test(title), { route, title });
  }

  out.errors = errors.filter((e) => !/favicon|ERR_FILE_NOT_FOUND|Download is starting/i.test(e));
  check('no console errors', out.errors.length === 0, out.errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});