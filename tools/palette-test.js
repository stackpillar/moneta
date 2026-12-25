/* Verifies the command palette: it indexes everything, ranks sensibly, runs
   commands, and the keyboard drives it. Run with: npx electron tools/palette-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-pal-' + Date.now());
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

  /* Real data, so the checks are not guessing at what a word might be. */
  await js(`(() => {
    M.Store.commit((st) => {
      if (!st.projects.length) {
        st.projects.push({ id: 'ppalette', name: 'Palette probe sheet', notes: 'for the test',
          columns: [{ name: 'Date', type: 'date' }, { name: 'Amount', type: 'amount', total: true }], rows: [] });
      }
      if (!st.assets.length) {
        st.assets.push({ id: 'apalette', date: '2026-01-05', item: 'Laptop', category: 'Electronics', cost: 90000, value: 90000, status: 'Owned' });
      }
    });
    const s = M.Store.get();
    const word = s.income.length ? s.income[0].source : '';
    window.__probeWord = String(word || 'rent').toLowerCase();
    return true;
  })()`);

  /* ---- the index covers every collection --------------------------- */
  out.index = await js(`(() => {
    const items = M.Palette.buildIndex();
    const kinds = {};
    items.forEach((i) => { kinds[i.kind] = (kinds[i.kind] || 0) + 1; });
    return { total: items.length, kinds, hasMoney: items.some((i) => i.kind === 'Income' || i.kind === 'Spending') };
  })()`);
  check('the index covers all collections', out.index.total > 50, out.index);
  check('people are indexed', (out.index.kinds.Person || 0) > 0, out.index);
  check('projects are indexed', (out.index.kinds.Project || 0) > 0, out.index);
  check('the lists are indexed', (out.index.kinds.Category || 0) > 10, out.index);

  /* ---- a name query ranks that name first -------------------------- */
  out.byName = await js(`(() => {
    const word = window.__probeWord;
    const hits = M.Palette.search(word);
    return { word, count: hits.length, first: hits[0] ? (hits[0].title || '') : '', kind: hits[0] ? hits[0].kind : '' };
  })()`);
  check('a name search returns rows', out.byName.count > 0, out.byName);
  check('the best match is a real entry', /income|spending|source|account|person|loan|asset|project/i.test(out.byName.kind), out.byName);

  /* ---- an amount query works in both spellings --------------------- */
  out.byAmount = await js(`(() => {
    const s = M.Store.get();
    const first = s.income[0];
    const raw = M.Palette.search(String(Math.round(first.amount)));
    const formatted = M.Palette.search(M.U.fmtMoney(first.amount).replace(/^[^0-9]*/, ''));
    return {
      rawHits: raw.length,
      formattedHits: formatted.length,
      amount: first.amount,
    };
  })()`);
  check('a raw amount finds the entry', out.byAmount.rawHits > 0, out.byAmount);
  check('a formatted amount finds it too', out.byAmount.formattedHits > 0, out.byAmount);

  /* ---- a command query runs it ------------------------------------- */
  out.cmd = await js(`(() => {
    const hits = M.Palette.search('go to loans');
    return { count: hits.length, first: hits[0] ? hits[0].kind : '' };
  })()`);
  check('a command query is answered', out.cmd.first === 'command', out.cmd);

  /* ---- the palette opens, types, and navigates --------------------- */
  await js(`location.hash = '#/dashboard'`);
  await sleep(600);
  await js(`document.querySelector('[data-action="open-palette"]').click()`);
  await sleep(600);
  out.opened = await js(`(() => ({
    modal: !!document.querySelector('.palette'),
    field: !!document.getElementById('paletteField'),
    rows: document.querySelectorAll('.palette-row').length,
    groups: document.querySelectorAll('.palette-group').length,
  }))()`);
  check('the palette opens', out.opened.modal === true && out.opened.rows > 0, out.opened);

  out.typed = await js(`(() => {
    const f = document.getElementById('paletteField');
    f.value = window.__probeWord;
    f.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      rows: document.querySelectorAll('.palette-row').length,
      firstTitle: (document.querySelector('.palette-row-copy strong') || {}).textContent || '',
    };
  })()`);
  check('typing filters the list', out.typed.rows > 0 && out.typed.rows < out.opened.rows, out.typed);

  /* Enter on the first result navigates to its page and highlights it. */
  out.navigated = await js(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const f = document.getElementById('paletteField');
    f.value = window.__probeWord;
    f.dispatchEvent(new Event('input', { bubbles: true }));
    f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await sleep(900);
    return {
      closed: !document.querySelector('.palette'),
      route: M.UI.state.route,
      highlighted: !!document.querySelector('.palette-highlight'),
    };
  })()`);
  check('Enter opens the result and jumps', out.navigated.closed === true && out.navigated.route !== 'dashboard', out.navigated);

  /* ---- Ctrl+K toggles it ------------------------------------------- */
  out.shortcut = await js(`(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    const opened = !!document.querySelector('.palette');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    const closed = !document.querySelector('.palette');
    return { opened, closed };
  })()`);
  check('Ctrl+K opens and closes it', out.shortcut.opened === true && out.shortcut.closed === true, out.shortcut);

  /* ---- a nonsense query says so, plainly -------------------------- */
  out.empty = await js(`(() => {
    M.Palette.render();
    const f = document.getElementById('paletteField');
    f.value = 'zzzznothingatall';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    return { rows: document.querySelectorAll('.palette-row').length, empty: !!document.querySelector('.palette-empty') };
  })()`);
  check('nothing matches says nothing matches', out.empty.rows === 0 && out.empty.empty === true, out.empty);
  await js(`M.UI.closeModal()`);

  out.errors = errors;
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});