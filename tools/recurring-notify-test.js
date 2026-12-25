/* Recurring reminders, with and without a phone.

   The bills-are-due alert is the one rule whose words are new, so this checks
   the plain-English copy, the suppression once the entry is posted, the
   once-only delivery, and that the sentence reaches a non-English reader with
   the reader's own name in the right place.

   Run with: npx electron tools/recurring-notify-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-recurring-notify-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
process.on('unhandledRejection', (error) => {
  console.error('unhandled rejection:', error && error.stack || error);
  app.exit(2);
});

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 760, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => {
    const m = String(e.message);
    if (e.level === 'error' && !/navigator\.vibrate/.test(m)) errors.push(m);
  });
  const ev = async (code, label) => {
    try { return await win.webContents.executeJavaScript(code); }
    catch (error) { console.error('script failed at ' + label + ': ' + (error && error.message)); throw error; }
  };
  const out = {};

  await win.loadFile(path.join(ROOT, 'index.html'));
  for (let i = 0; i < 100 && !(await ev(`!!document.getElementById('authUsername')`, 'wait')); i++) await sleep(100);
  await ev(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`, 'sign in');
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`, 'wait shell')); i++) await sleep(150);
  out.shell = await ev(`!!document.querySelector('.app-shell')`, 'shell');

  /* ---- an approaching recurring entry warns once --------------------- */
  out.rules = await ev(`(() => {
    const month = M.U.currentMonthKey();
    const now = new Date();
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const dayOut = Math.min(now.getDate() + 2, last);
    const dayIn = Math.min(now.getDate() + 3, last);
    if (dayOut > now.getDate()) M.Recurring.add({ kind: 'spending', name: 'Rent', amount: 2000, day: dayOut });
    if (dayIn > now.getDate() && dayIn !== dayOut) M.Recurring.add({ kind: 'income', name: 'Salary', amount: 50000, day: dayIn });
    /* Only the recurring rule is on: the ledger's overdue loans would otherwise
       outrank these in the popup, which makes the assertion about *this* rule
       depend on how far the engine happened to get before the test ran. */
    const off = {};
    ['overdue', 'dueToday', 'dueSoon', 'budget', 'essentials', 'milestone', 'daily', 'insight', 'sync']
      .forEach((k) => { off[k] = false; });
    off.recurring = true;
    /* Quiet hours are a wall-clock fact, not a property of this rule: an
       equal from/to is the engine's own "off", so the popup assertions do
       not flip depending on what time of day the suite runs. */
    M.Notify.saveSettings({ rules: off, quietFrom: '00:00', quietTo: '00:00' });
    const items = M.Notify.collect().filter((n) => n.id.indexOf('recurring-') === 0);
    const first = M.Notify.checkNow().filter((n) => n.id.indexOf('recurring-') === 0);
    const second = M.Notify.checkNow().filter((n) => n.id.indexOf('recurring-') === 0);
    const known = M.Notify.deliveredMap();
    return {
      count: items.length,
      items: items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, action: n.action, route: n.route })),
      firstPop: first.length,
      secondPop: second.length,
      deliveredNow: items.filter((n) => known[n.id]).length,
      month,
    };
  })()`, 'rules');

  /* ---- a month already posted stays quiet ---------------------------- */
  out.quiet = await ev(`(() => {
    const month = M.U.currentMonthKey();
    M.Recurring.rules().forEach((r) => M.Recurring.update(r.id, { lastRun: month }));
    const count = M.Notify.collect().filter((n) => n.id.indexOf('recurring-') === 0).length;
    M.Recurring.rules().forEach((r) => M.Recurring.update(r.id, { lastRun: null }));
    return { count, month };
  })()`, 'quiet');

  /* ---- the words reach every language -------------------------------- */
  out.langs = await ev(`(() => {
    const en = M.Notify.collect().filter((n) => n.id.indexOf('recurring-') === 0);
    const english = en.map((n) => ({
      title: M.I18n.untag(M.I18n.tr(n.title)),
      body: M.I18n.untag(M.I18n.tr(n.body)),
      action: M.I18n.untag(M.I18n.tr(n.action)),
    }));
    const seen = {};
    M.I18n.LIST.filter((c) => c !== 'en').forEach((code) => {
      M.I18n.set(code);
      seen[code] = en.map((n) => ({
        title: M.I18n.untag(M.I18n.tr(n.title)),
        body: M.I18n.untag(M.I18n.tr(n.body)),
        action: M.I18n.untag(M.I18n.tr(n.action)),
      }));
    });
    M.I18n.set('en');
    return { english, seen };
  })()`, 'langs');

  /* ---- the tray switch and its default ------------------------------- */
  out.desktop = await ev(`(() => ({
    hasBridge: !!(window.MonetaDesktop && window.MonetaDesktop.setDesktopSettings),
    backgroundDefault: M.Notify.settings().background,
    backgroundToggle: M.Notify.saveSettings({ background: true }).background && M.Notify.settings().background,
    cleared: M.Notify.saveSettings({ background: false }).background === false,
  }))()`, 'desktop');

  await ev(`(() => { M.Recurring.rules().forEach((r) => M.Recurring.remove(r.id)); return true; })()`, 'cleanup');
  out.errors = errors;

  /* ---------- assertions ---------- */
  check('signs in', out.shell === true, out.shell);
  const items = out.rules.items || [];
  const spend = items.filter((n) => n.title.indexOf('is due in') >= 0);
  const income = items.filter((n) => n.title.indexOf('arrives in') >= 0);
  check('an approaching recurring entry produces an alert', items.length >= 1, items);
  check('the spending alert names the rule and the window', spend.length >= 1 && spend[0].title.indexOf('Rent') >= 0 && spend[0].body.indexOf('2,000.00') >= 0, spend[0]);
  check('the income alert is worded as money arriving', income.length >= 1 && income[0].title.indexOf('Salary') >= 0 && income[0].body.indexOf('50,000.00') >= 0, income[0]);
  check('an alert routes to the settings page that owns recurring',
    items.every((n) => n.route === 'settings' && n.action === 'Review recurring'), items.map((n) => n.route));
  check('a recurring alert is delivered once', out.rules.firstPop >= 1 && out.rules.secondPop === 0 && out.rules.deliveredNow === items.length,
    { firstPop: out.rules.firstPop, secondPop: out.rules.secondPop, deliveredNow: out.rules.deliveredNow, count: items.length });
  check('a rule already run this month does not warn again', out.quiet && out.quiet.count === 0, out.quiet);
  check('the tray switch defaults off and can be turned on and off',
    out.desktop.backgroundDefault === false && out.desktop.backgroundToggle === true && out.desktop.cleared === true, out.desktop);

  const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const english = (out.langs && out.langs.english) || [];
  const seen = (out.langs && out.langs.seen) || {};
  const misses = [];
  Object.keys(seen).forEach((code) => {
    (seen[code] || []).forEach((row, i) => {
      const en = english[i];
      if (!en) return;
      if (!row.title || plain(row.title) === plain(en.title)) misses.push(code + ' title: ' + plain(en.title));
      if (!row.body || plain(row.body) === plain(en.body)) misses.push(code + ' body: ' + plain(en.body));
      if (!row.action || plain(row.action) === 'Review recurring') misses.push(code + ' action');
    });
  });
  check('the recurring words are translated in every language', misses.length === 0, misses.slice(0, 8));
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({
    ok: failures.length === 0,
    failures,
    out: { shell: out.shell, rules: out.rules, quiet: out.quiet, sw: seen.sw, misses: misses.slice(0, 8) },
  }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});