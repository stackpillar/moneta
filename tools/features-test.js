/* Feature checks: onboarding, month grouping, direct assets, Projects sheet,
   spreadsheet import, delete-with-undo, and double-confirmed clears.
   Run with: electron tools/features-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const consoleErrors = [];
const failures = [];
const PROFILE = path.join(os.tmpdir(), 'moneta-feat-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

function check(name, ok, detail) {
  if (!ok) failures.push({ name, detail: detail == null ? null : detail });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(win, selector, timeout) {
  const ms = timeout || 15000;
  const started = Date.now();
  while (Date.now() - started < ms) {
    const found = await win.webContents.executeJavaScript(`!!document.querySelector(${JSON.stringify(selector)})`).catch(() => false);
    if (found) return true;
    await sleep(120);
  }
  return false;
}
let stepName = 'boot';
  const ev = async (win, code) => {
    try {
      return await win.webContents.executeJavaScript(code);
    } catch (e) {
      throw new Error('at step ' + stepName + ': ' + e.message);
    }
  };

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 900,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('console-message', (event) => {
    const text = String((event && event.message) || '');
    const level = event && event.level;
    if (level === 'error' || (level == null && /error/i.test(text))) consoleErrors.push(text);
  });

  const username = 'feat' + Math.random().toString(36).slice(2, 7);
  const password = 'feature-pass-1';
  const r = {};

  try {
    await win.loadFile(path.join(ROOT, 'app.html'));
    await waitFor(win, '#authForm');

    /* sign up a fresh account ------------------------------------------------ */
    await ev(win, `(() => {
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = ${JSON.stringify(password)};
      document.getElementById('authConfirm').value = ${JSON.stringify(password)};
      document.querySelector('[data-mode="signup"]').click();
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return true;
    })()`);
    check('fresh account signs in', await waitFor(win, '.app-shell', 25000), { username });

    /* onboarding -------------------------------------------------------------- */
    r.onboarding = await waitFor(win, '.modal', 9000);
    if (r.onboarding) {
      await ev(win, `(() => {
        const f = document.getElementById('onbForm');
        if (f) f.querySelector('[name="name"]').value = 'Feature Owner';
        return true;
      })()`);
      for (let i = 0; i < 8; i++) {
        stepName = "onCategories"; stepName = "onCategories"; stepName = "onCategories"; const onCategories = await ev(win, `(() => {
          const f = document.getElementById('onbForm');
          return !!(f && f.querySelector('[name="group"]'));
        })()`);
        if (onCategories) {
          await ev(win, `(() => {
            const f = document.getElementById('onbForm');
            f.querySelector('[name="name"]').value = 'Rent';
            f.querySelector('[name="group"]').value = 'Bills & fees';
            f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            return true;
          })()`);
          await sleep(250);
        }
        stepName = "moved"; stepName = "moved"; stepName = "moved"; const moved = await ev(win, `(() => {
          const n = document.querySelector('[data-action="onboarding-next"]');
          if (!n) return false;
          n.click();
          return true;
        })()`);
        if (!moved) break;
        await sleep(250);
      }
      await ev(win, `(() => { const n = document.querySelector('[data-action="onboarding-next"]'); if (n) n.click(); return true; })()`);
      await sleep(600);
    }
    r.details = await ev(win, `(() => ({
      name: M.Store.get().config.name,
      categories: M.Store.get().config.categories.map((c) => c.name),
      groups: M.Store.get().config.groups,
    }))()`);
    check('onboarding keeps the owner and their own category',
      r.details.name === 'Feature Owner' && r.details.categories.includes('Rent'), r.details);

    /* future month ------------------------------------------------------------ */
    await ev(win, `(() => {
      M.Store.commit((st) => st.income.push({
        id: 'future', date: '2027-03-09', amount: 5, source: 'Other', account: '', notes: 'future month',
      }));
      M.UI.render();
      return true;
    })()`);
    await ev(win, `(() => { location.hash = '#/income'; return true; })()`);
    await sleep(700);
    r.monthBands = await ev(win, `(() => {
      try {
        return JSON.stringify([...document.querySelectorAll('.month-band .month-toggle strong')].map((n) => n.textContent));
      } catch (err) { return 'ERR ' + err.message; }
    })()`);
    check('a dated entry creates its own month section',
      JSON.parse(r.monthBands).some((l) => /2027/.test(l)), r.monthBands);

    /* direct asset ------------------------------------------------------------ */
    await ev(win, `(() => {
      M.Store.commit((st) => st.assets.push({
        id: 'feat-asset', date: '2026-11-28', item: 'Sofa set', category: 'Furniture',
        cost: 42000, value: 37000, status: 'Owned', notes: '',
      }));
      return true;
    })()`);
    r.asset = await ev(win, `(() => {
      const f = M.Store.assetsSummary().items.find((a) => a.id === 'feat-asset');
      return { found: !!f, origin: f && f.origin };
    })()`);
    check('assets can be logged without a spending row',
      r.asset.found && r.asset.origin === 'Logged directly', r.asset);

    /* projects ---------------------------------------------------------------- */
    await ev(win, `(() => { location.hash = '#/projects'; return true; })()`);
    await sleep(700);
    r.templates = await ev(win, `document.querySelectorAll('.template-card').length`);
    await ev(win, `(() => { document.querySelector('.template-card').click(); return true; })()`);
    await sleep(800);
    r.sheet = await ev(win, `(() => ({
      title: (document.querySelector('.page-title') || {}).textContent,
      headers: [...document.querySelectorAll('.sheet-table th')].map((h) => h.textContent.trim()),
      hasAddRow: !!document.querySelector('[data-action="project-add-row"]'),
      hasImport: !!document.querySelector('[data-action="project-import"]'),
      hasExcel: !!document.querySelector('[data-action="project-export-xls"]'),
      hasConnect: !!document.querySelector('[data-action="connect-apps"]'),
    }))()`);
    check('projects sheet renders with its own toolbar',
      r.sheet.hasAddRow && r.sheet.hasImport && r.sheet.hasExcel && r.sheet.hasConnect, r.sheet);

    /* type into the sheet and see the total move ----------------------------- */
    stepName = "typed"; stepName = "typed"; stepName = "typed"; const typed = await ev(win, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      M.Store.commit((st) => {
        const p = st.projects[st.projects.length - 1];
        p.rows.push(['2026-11-28', 'Member A', 500, 0, '', 'first']);
      });
      M.UI.render();
      await sleep(300);
      const input = document.querySelector('.sheet-input[data-col="2"]');
      input.value = '1250';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(400);
      const foot = document.querySelector('.sheet-table tfoot');
      return { total: foot ? foot.textContent : '', stored: M.Store.get().projects[0].rows[0][2] };
    })()`);
    r.typed = typed;
    check('a cell edit updates the sheet total',
      typed.stored === '1250' && /1,250/.test(typed.total), typed);

    /* send a column to the personal ledger ---------------------------------- */
    r.connect = await ev(win, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('[data-action="connect-apps"]').click();
      await sleep(400);
      const form = document.getElementById('connectForm');
      form.querySelector('[name="column"]').value = '2';
      form.querySelector('[name="destination"]').value = 'income';
      form.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-action="connect-send"]').click();
      await sleep(600);
      const sent = M.Store.get().income.filter((t) => t.notes && t.notes.indexOf('Project') >= 0 || t.amount === 1250);
      return { sent: sent.length, sheets: M.Store.get().projects.length };
    })()`);
    check('a column can be sent into the personal ledger', r.connect.sent >= 1, r.connect);

    /* spreadsheet import ----------------------------------------------------- */
    await ev(win, `(() => { M.Import.open(); return true; })()`);
    await sleep(500);
    const csv = 'Date,Source,Account,Amount,Notes\n'
      + '2026-11-02,Salary,M-Pesa,90000,Imported one\n'
      + '2026-11-03,Salary,M-Pesa,1000,Imported two\n'
      + 'plain row\n';
    await ev(win, `(async () => {
      const text = ${JSON.stringify(csv)};
      const file = new File([text], 'import.csv', { type: 'text/csv' });
      const input = document.getElementById('importFile');
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(1100);
    r.mapStep = await ev(win, `!!document.getElementById('importSheet')`);
    r.debug = await ev(win, `JSON.stringify(M.Import._debug())`);
    r.domMapping = await ev(win, `JSON.stringify([...document.querySelectorAll('[data-map]')].map((s) => s.dataset.map + '=' + s.value))`);
    r.mapping = await ev(win, `M.Sheets.guessMapping(['Date','Source','Account','Amount','Notes'], 'income')`);
    await ev(win, `(() => { document.querySelector('[data-action="import-preview"]')?.click(); return true; })()`);
    await sleep(700);
    r.preview = await ev(win, `(() => ({
      rows: document.querySelectorAll('.import-preview .data-table tbody tr').length,
      problems: (document.querySelector('.import-problems') || {}).textContent || '',
    }))()`);
    await ev(win, `(() => { document.querySelector('[data-action="import-confirm"]')?.click(); return true; })()`);
    await sleep(800);
    r.imported = await ev(win, `(() => ({
      imported: M.Store.get().income.filter((t) => /^Imported/.test(t.notes)).length,
      remembered: M.Store.get().config.incomeSources.includes('Salary'),
      starterSources: M.Store.get().config.incomeSources.length,
      starterCategories: M.Store.get().config.categories.length,
    }))()`);
    check('import maps the columns itself',
      r.mapStep && r.mapping.date === 0 && r.mapping.amount === 3, { mapStep: r.mapStep, mapping: r.mapping });
    check('import preview shows only valid rows', r.preview.rows === 2, r.preview);
    check('good rows land and new values are remembered',
      r.imported.imported === 2 && r.imported.remembered, r.imported);

    /* delete asks, and can be undone ---------------------------------------- */
    r.deleteFlow = await ev(win, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      try {
      location.hash = '#/income';
      await sleep(600);
      const notes = M.Store.get().income.map((t) => t.notes);
      const target = M.Store.get().income.find((t) => /^Imported/.test(t.notes || ''));
      if (!target) return { noButton: true, notes, count: M.Store.get().income.length };
      const id = target.id;
      const button = [...document.querySelectorAll('[data-action="delete-income"]')].find((b) => b.dataset.id === id);
      if (!button) return { noButton: true };
      button.click();
      await sleep(450);
      const asked = !!document.querySelector('.modal');
      const confirmButton = [...document.querySelectorAll('.modal-foot button')].find((b) => /delete/i.test(b.textContent));
      if (confirmButton) confirmButton.click();
      await sleep(500);
      const gone = !M.Store.get().income.some((t) => t.id === id);
      const undo = document.querySelector('.toast-undo');
      if (undo) undo.click();
      await sleep(400);
      const back = M.Store.get().income.some((t) => t.id === id);
      return { asked, gone, back };
      } catch (err) { return { crashed: String(err && err.stack || err) }; }
    })()`);
    check('a delete asks first, then can be undone',
      r.deleteFlow.asked && r.deleteFlow.gone && r.deleteFlow.back, r.deleteFlow);

    /* clearing everything asks twice ---------------------------------------- */
    r.clearFlow = await ev(win, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      location.hash = '#/settings';
      await sleep(500);
      document.querySelector('[data-action="clear-data"]')?.click();
      await sleep(450);
      const first = !!document.querySelector('.modal');
      const go = [...document.querySelectorAll('.modal-foot button')].find((b) => /continue|clear/i.test(b.textContent));
      if (go) go.click();
      await sleep(450);
      const second = !!document.getElementById('clearDataForm');
      return { first, second };
    })()`);
    check('clearing everything asks twice', r.clearFlow.first && r.clearFlow.second, r.clearFlow);
    await ev(win, `(() => { document.querySelector('.modal [data-action="close-modal"]')?.click(); return true; })()`);

    check('no console errors', consoleErrors.length === 0, consoleErrors);
    console.log(JSON.stringify({ ok: failures.length === 0, failures, results: r, consoleErrors }, null, 2));
  } catch (error) {
    failures.push({ name: 'uncaught', detail: String((error && error.stack) || error) });
    console.log(JSON.stringify({ ok: false, failures, results: r, consoleErrors }, null, 2));
  }

  app.exit(failures.length === 0 ? 0 : 1);
});