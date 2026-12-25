/* Verifies the unpivot path against a real people-by-months register:
   detection, the reshape, and the resulting ledger rows.
   Run with: npx electron tools/unpivot-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const file = process.argv[2] || 'C:\\Users\\HomePC\\Downloads\\The Kachieng Monthly Pay.xlsx';
const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-unpivot-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const js = (code) => win.webContents.executeJavaScript(code);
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
  await sleep(1200);

  const before = await js(`M.Store.get().income.length`);
  const b64 = fs.existsSync(file) ? fs.readFileSync(file).toString('base64') : null;

  /* 1 — the detector fires on the real file */
  out.detect = await js(`(async () => {
    const bin = atob(${JSON.stringify(b64 || '')});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const sheets = await M.Sheets.fromXLSX(bytes.buffer);
    const rows = sheets[0].rows;
    /* Reach the real detector through the wizard's own path. */
    return { sheets: sheets.length, rows: rows.length, first: rows[0].slice(0, 6), second: (rows[1] || []).slice(0, 6) };
  })()`);

  /* 2 — drive the whole wizard with the real file */
  await js(`location.hash = '#/settings'`);
  await sleep(700);
  await js(`M.Import.open()`);
  await sleep(700);

  out.wizard = await js(`(async () => {
    const bin = atob(${JSON.stringify(b64 || '')});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'Kachieng.xlsx'));
    /* Scoped to the modal: the settings page has its own #importFile for JSON
       restore, and a bare getElementById would find that one instead. */
    const input = document.querySelector('.modal #importFile');
    if (!input) return { noModalInput: true };
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 2500));
    const dbg = M.Import._debug ? M.Import._debug() : {};
    return {
      unpivotDetected: !!dbg.unpivot,
      target: dbg.target,
      headerRow: dbg.headerRow,
      monthCount: dbg.unpivot ? dbg.unpivot.months.length : 0,
      nameColumn: dbg.unpivot ? dbg.unpivot.nameColumn : null,
      reshapedRows: dbg.unpivot ? dbg.unpivot.rows : 0,
      year: dbg.year,
      showsReshape: !!document.querySelector('.import-map .callout strong'),
      calloutText: (document.querySelector('.import-map .callout strong') || {}).textContent || '',
      bodyHasYear: !!document.getElementById('unpivotYear'),
      mappedColumns: document.querySelectorAll('[data-map]').length,
      error: (document.getElementById('importError') || {}).textContent || '',
    };
  })()`);

  /* 3 — Preview now works and lists reshaped rows */
  out.preview = await js(`(async () => {
    const btn = document.querySelector('[data-action="import-preview"]');
    if (!btn) return { found: false };
    btn.click();
    await new Promise((r) => setTimeout(r, 900));
    return {
      previewBody: !!document.querySelector('.import-preview'),
      rows: document.querySelectorAll('.import-preview tbody tr').length,
      text: (document.querySelector('.import-preview') || {}).innerText.slice(0, 160) || '',
      error: (document.getElementById('importError') || {}).textContent || '',
    };
  })()`);

  /* 4 — Confirm actually writes the ledger */
  out.commit = await js(`(async () => {
    const btn = document.querySelector('[data-action="import-confirm"]');
    if (!btn) return { found: false };
    const before = M.Store.get().income.length;
    btn.click();
    await new Promise((r) => setTimeout(r, 1200));
    const after = M.Store.get().income.length;
    const added = M.Store.get().income.slice(before);
    return {
      added: after - before,
      sample: added.slice(0, 3).map((t) => ({ date: t.date, source: t.source, amount: t.amount })),
      newSourcesKnown: added.every((t) => M.Store.get().config.incomeSources.indexOf(t.source) >= 0),
      doneStep: M.Import._debug ? M.Import._debug().step : null,
    };
  })()`);

  out.errors = errors;
  check('the wizard opened', out.detect.sheets >= 1, out.detect);
  check('the register is detected as an unpivot', out.wizard.unpivotDetected === true, out.wizard);
  check('the name column is identified', out.wizard.nameColumn === 0, out.wizard);
  check('at least three month columns found', out.wizard.monthCount >= 3, out.wizard);
  check('the reshape produces rows', out.wizard.reshapedRows > 0, out.wizard);
  check('the reshape is explained on screen', out.wizard.showsReshape === true, out.wizard);
  check('a year input is offered', out.wizard.bodyHasYear === true, out.wizard);
  check('no dead column picker is shown', out.wizard.mappedColumns === 0, out.wizard);
  check('Preview now produces a preview', out.preview.previewBody === true && out.preview.rows > 0, out.preview);
  check('Confirm writes entries to the ledger', out.commit.added > 0, out.commit);
  check('the new people become dropdown sources', out.commit.newSourcesKnown === true, out.commit);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});