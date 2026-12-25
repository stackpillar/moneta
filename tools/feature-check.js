/* Boots the app and verifies every new feature is present and working:
   multi-currency, row selection + analysis, the privacy mask, the goal card
   and the in-app updater. Run with: npx electron tools/feature-check.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-feat-' + Date.now());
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
  await sleep(1400);

  /* ---- modules loaded ------------------------------------------------ */
  out.modules = await js(`(() => ({
    currency: !!(M.Currency && M.Currency.LIST.length >= 20),
    privacy: !!M.Privacy,
    analysis: !!(M.Analysis && M.Analysis.SOURCES),
    appUpdater: !!M.AppUpdater,
    theme: !!(M.Theme && M.Theme.LIST.length >= 6),
  }))()`);
  check('every new module loaded', Object.values(out.modules).every(Boolean), out.modules);

  /* ---- currency ------------------------------------------------------ */
  out.currency = await js(`(() => {
    const before = M.Store.get().config.currency;
    M.Store.commit((st) => { st.config.currency = 'JPY'; });
    const jpy = M.U.fmtMoney(1234.5);
    M.Store.commit((st) => { st.config.currency = 'KES'; });
    const kes = M.U.fmtMoney(1234.5);
    M.Store.commit((st) => { st.config.currency = before; });
    return { jpy, kes, list: M.Currency.LIST.length, codes: M.Currency.LIST.slice(0, 4).map((c) => c.code) };
  })()`);
  /* JPY is written with no decimals; KES with two. */
  check('currency changes the formatting', /JPY/.test(out.currency.jpy) && !out.currency.jpy.includes('.'), out.currency);
  check('two-decimal currencies keep their decimals', /KES/.test(out.currency.kes) && out.currency.kes.includes('.'), out.currency);
  check('a long currency list is offered', out.currency.list >= 20, out.currency.list);

  /* ---- the privacy mask --------------------------------------------- */
  out.mask = await js(`(() => {
    const off = document.documentElement.getAttribute('data-mask');
    M.Privacy.toggle();
    const on = document.documentElement.getAttribute('data-mask');
    const btn = document.getElementById('maskToggle');
    const label = btn ? btn.title : '';
    M.Privacy.toggle();
    const back = document.documentElement.getAttribute('data-mask');
    return { off, on, back, label };
  })()`);
  check('the mask toggles on', out.mask.on === '1', out.mask);
  check('the mask toggles back off', out.mask.back === null, out.mask);
  check('the button label follows the state', /Show amounts/.test(out.mask.label), out.mask);

  /* ---- row selection + analysis ------------------------------------- */
  await js(`location.hash = '#/assets'`);
  await sleep(1000);
  out.select = await js(`(() => {
    const boxes = Array.from(document.querySelectorAll('.sel-box'));
    if (!boxes.length) return { boxes: 0, rows: document.querySelectorAll('tbody tr').length, route: M.UI.state.route };
    const box = boxes[0];
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    const bar = document.querySelector('.sel-bar');
    return {
      boxes: boxes.length,
      barShown: bar ? !bar.hidden : false,
      barText: bar ? bar.innerText.replace(/\\s+/g, ' ') : '',
      count: M.Analysis.count('assets'),
    };
  })()`);
  check('rows gained checkboxes', out.select.boxes > 0, out.select);
  check('ticking a row shows the running total', out.select.barShown === true, out.select);

  out.analyse = await js(`(() => {
    M.Analysis.open();
    const modal = document.querySelector('.modal');
    return {
      opened: !!modal,
      title: modal ? (modal.querySelector('h3') || {}).textContent : '',
      kinds: document.querySelectorAll('#analysisKinds [data-kind]').length,
      dims: document.querySelectorAll('#analysisDim option').length,
      hasChart: !!document.getElementById('analysisChart'),
      chartSvg: !!document.querySelector('#analysisChart svg'),
      tableRows: document.querySelectorAll('#analysisTable tr').length,
      totalShown: (document.querySelector('.analysis-total strong') || {}).textContent || '',
    };
  })()`);
  check('the analysis panel opens', out.analyse.opened === true, out.analyse);
  check('five chart kinds are offered', out.analyse.kinds === 5, out.analyse);
  check('a chart actually draws', out.analyse.chartSvg === true, out.analyse);
  check('a breakdown table is built', out.analyse.tableRows > 0, out.analyse);
  check('a total is shown', out.analyse.totalShown.length > 0, out.analyse);

  /* switching chart kind redraws */
  out.analyseSwitch = await js(`(() => {
    const btns = Array.from(document.querySelectorAll('#analysisKinds [data-kind]'));
    btns.find((b) => b.dataset.kind === 'bar').click();
    return { svg: !!document.querySelector('#analysisChart svg'), count: document.querySelectorAll('#analysisChart svg').length };
  })()`);
  check('switching to a bar chart redraws', out.analyseSwitch.svg === true, out.analyseSwitch);
  await js(`M.UI.closeModal()`);

  /* ---- the goal card ------------------------------------------------ */
  out.goal = await js(`(() => {
    M.Store.commit((st) => { st.config.goal = 400000; });
    return true;
  })()`);
  await js(`location.hash = '#/dashboard'`);
  await sleep(900);
  out.goalCard = await js(`(() => {
    const card = Array.from(document.querySelectorAll('.card')).find((c) => /savings goal/i.test(c.innerText));
    return {
      present: !!card,
      hasGoalMarkup: !!document.querySelector('.goal-track'),
      marks: document.querySelectorAll('.goal-mark').length,
      steps: document.querySelectorAll('.goal-step').length,
      fill: (document.querySelector('.goal-fill') || {}).style ? document.querySelector('.goal-fill').style.width : '',
      figures: document.querySelectorAll('.goal-figures > div').length,
      goalValue: M.Store.get().config.goal,
    };
  })()`);
  check('the goal card appears on the dashboard', out.goalCard.present === true, out.goalCard);
  check('the quarter marks are drawn', out.goalCard.marks === 4 && out.goalCard.steps === 4, out.goalCard);
  check('the progress fill has a width', /%$/.test(out.goalCard.fill || ''), out.goalCard);

  out.goalEdit = await js(`(() => {
    document.querySelector('[data-action="edit-goal"]').click();
    const modal = document.querySelector('.modal');
    const input = modal.querySelector('[name="goal"]');
    input.value = '500000';
    modal.querySelector('[data-action="save-goal"]').click();
    return { saved: M.Store.get().config.goal, modalGone: !document.querySelector('.modal') };
  })()`);
  check('the goal can be set from the dashboard', out.goalEdit.saved === 500000, out.goalEdit);

  /* ---- the updater -------------------------------------------------- */
  out.updater = await js(`(() => {
    const r = M.AppUpdater.newerThan('1.0.9', '1.0.4');
    const same = M.AppUpdater.newerThan('1.0.4', '1.0.4');
    return { newer: r, same, hasCheck: typeof M.AppUpdater.check === 'function' };
  })()`);
  check('the updater compares versions', out.updater.newer === true && out.updater.same === false, out.updater);

  out.errors = errors;
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});