/* Drives a real file through the Projects importer: the shape advice, the
   column picker, and both the ordinary and register paths.
   Run with: npx electron tools/projects-import-test.js */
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

const PROFILE = path.join(os.tmpdir(), 'moneta-projimp-' + Date.now());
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
  await sleep(1200);

  /* Make sure a sheet is open so the importer has a destination. */
  const sheetReady = await js(`(() => {
    M.UI.state.projects = M.UI.state.projects || {};
    const sheets = M.Store.get().projects || [];
    if (!sheets.length) {
      M.Store.commit((st) => st.projects.push({
        id: 'ptest', name: 'Test sheet', notes: '',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Member', type: 'text', total: false },
          { name: 'Contribution', type: 'amount', total: true },
          { name: 'Note', type: 'text', total: false },
        ],
        rows: [],
      }));
      M.Store.commit((st) => { st.projects.forEach((p) => { if (p.id === 'ptest') M.UI.state.projects.current = p.id; }); });
    } else {
      M.UI.state.projects.current = sheets[0].id;
    }
    const cur = (M.Store.get().projects || []).find((p) => p.id === M.UI.state.projects.current);
    return { hasSheet: !!cur, columns: cur ? cur.columns.map((c) => c.name) : [] };
  })()`);

  await js(`location.hash = '#/projects'`);
  await sleep(900);
  await js(`document.querySelector('[data-action="project-import"]')?.click()`);
  await sleep(800);

  const b64 = fs.readFileSync(file).toString('base64');
  out.advice = await js(`(async () => {
    const bin = atob(${JSON.stringify(b64)});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'Kachieng.xlsx'));
    const input = document.querySelector('.modal #projectFile');
    if (!input) return { noInput: true };
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 2500));
    const advice = document.getElementById('projectAdvice');
    return {
      mapAreaOpen: !document.getElementById('projectMapArea').hidden,
      adviceText: (advice || {}).innerText.slice(0, 300) || '',
      isRegister: /register of people by month/i.test((advice || {}).innerText || ''),
      hasYearField: !!document.getElementById('projectUnpivotYear'),
      mapTableShown: !document.getElementById('projectMapTableWrap').hidden,
      mapRows: document.querySelectorAll('#projectMapBody tr').length,
      goDisabled: document.getElementById('projectImportGo').disabled,
      error: (document.getElementById('projectImportError') || {}).textContent || '',
    };
  })()`);

  /* Preview / add for the register path. */
  out.commit = await js(`(async () => {
    const go = document.getElementById('projectImportGo');
    if (!go || go.disabled) return { goDisabled: true };
    const target = (M.Store.get().projects || []).find((p) => p.id === M.UI.state.projects.current);
    const before = target ? target.rows.length : 0;
    go.click();
    await new Promise((r) => setTimeout(r, 1500));
    const after = (M.Store.get().projects || []).find((p) => p.id === M.UI.state.projects.current);
    return {
      added: after ? after.rows.length - before : 0,
      sample: after && after.rows.length ? after.rows.slice(0, 3) : [],
      columns: after ? after.columns.map((c) => c.name) : [],
      toast: (document.getElementById('toastRoot') || {}).innerText || '',
    };
  })()`);

  /* Now an ordinary CSV against the same sheet, to test the picker. */
  await js(`M.UI.closeModal()`);
  await sleep(400);
  await js(`document.querySelector('[data-action="project-import"]')?.click()`);
  await sleep(700);
  const csv = Buffer.from('Member,When,Paid,Note\nGrace,2026-01-05,300,first\nHosea,2026-01-06,250,second\n').toString('base64');
  out.ordinary = await js(`(async () => {
    const bin = atob(${JSON.stringify(csv)});
    const dt = new DataTransfer();
    dt.items.add(new File([bin], 'rows.csv', { type: 'text/csv' }));
    const input = document.querySelector('.modal #projectFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 2000));
    const advice = document.getElementById('projectAdvice');
    const selects = Array.from(document.querySelectorAll('#projectMapBody select'));
    const chosen = selects.map((s) => (s.options[s.selectedIndex] || {}).textContent || '');
    const before = (M.Store.get().projects || []).find((p) => p.id === M.UI.state.projects.current).rows.length;
    document.getElementById('projectImportGo').click();
    await new Promise((r) => setTimeout(r, 1200));
    const after = (M.Store.get().projects || []).find((p) => p.id === M.UI.state.projects.current);
    return {
      adviceText: (advice || {}).innerText.slice(0, 260) || '',
      isRegister: /register of people by month/i.test((advice || {}).innerText || ''),
      mapRows: selects.length,
      autoChosen: chosen,
      added: after.rows.length - before,
      sample: after.rows.slice(0, 2),
    };
  })()`);

  /* An incompatible file: a single column of text with no labels at all. */
  await js(`M.UI.closeModal()`);
  await sleep(400);
  await js(`document.querySelector('[data-action="project-import"]')?.click()`);
  await sleep(700);
  const junk = Buffer.from('justonecolumn\nsomevalue\nanothervalue\n').toString('base64');
  out.incompatible = await js(`(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([atob(${JSON.stringify(junk)})], 'junk.csv', { type: 'text/csv' }));
    const input = document.querySelector('.modal #projectFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 1800));
    const advice = document.getElementById('projectAdvice');
    return {
      adviceText: (advice || {}).innerText.slice(0, 300) || '',
      warnsAboutFormat: /expected|match|header row/i.test((advice || {}).innerText || ''),
      goDisabled: document.getElementById('projectImportGo').disabled,
    };
  })()`);

  out.errors = errors;
  out.sheetReady = sheetReady;
  check('a sheet was available', sheetReady.hasSheet === true, sheetReady);
  check('the register is recognised', out.advice.isRegister === true, out.advice);
  check('the reshape is explained', /turn each name-and-month pair/i.test(out.advice.adviceText || ''), out.advice);
  check('the year is offered for a register', out.advice.hasYearField === true, out.advice);
  check('a register adds rows', out.commit.added > 0, out.commit);
  check('the register rows are dated', /\d{4}-\d{2}-\d{2}/.test(JSON.stringify(out.commit.sample || [])), out.commit.sample);
  check('an ordinary file gets a column picker', out.ordinary.mapRows >= 3, out.ordinary);
  check('columns are auto-matched by name', out.ordinary.autoChosen.filter((t) => t && t !== 'Skip this column').length >= 3, out.ordinary.autoChosen);
  check('an ordinary file adds rows', out.ordinary.added >= 2, out.ordinary);
  check('an incompatible file warns and blocks',
    out.incompatible.warnsAboutFormat === true && out.incompatible.goDisabled === true, out.incompatible);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});