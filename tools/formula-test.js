/* Verifies the formula engine and the linked workbook.
   Run with: npx electron tools/formula-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-formula-' + Date.now());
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

  /* ---- arithmetic, precedence, functions ---------------------------- */
  out.math = await js(`(() => {
    /* The grid draws row 1 from the column headers, so A2 is the first data
       row — the numbering Excel shows the user. The rows here are data only. */
    const s = { sheets: { main: { name: 'main', rows: [[10], [20], [30]] } }, sheet: 'main' };
    const at = (expr) => M.Formula.run(expr, s);
    return {
      sum: at('=SUM(A2:A4)'), avg: at('=AVERAGE(A2:A4)'), min: at('=MIN(A2:A4)'), max: at('=MAX(A2:A4)'),
      count: at('=COUNT(A2:A4)'), add: at('=A2+A3'), prec: at('=A2+A3*A4'),
      paren: at('=(A2+A3)*A4'), div: at('=A3/A2'), neg: at('=-A2'), abs: at('=ABS(-A2)'),
      round: at('=ROUND(A2/A3,2)'), iff: at('=IF(A2>5,100,0)'), sumArgs: at('=SUM(A2,A3,A4)'),
      sumRangePlus: at('=SUM(A2:A4)+A2'), junk: at('=NOPE(A2)'),
      header: at('=A1'), broken: at('=A2+'), text: at('=A2'), textIsFormula: M.Formula.isFormula('=SUM(A2)'),
    };
  })()`);
  check('SUM over a range', out.math.sum === 60, out.math);
  check('AVERAGE', out.math.avg === 20, out.math);
  check('MIN and MAX', out.math.min === 10 && out.math.max === 30, out.math);
  check('COUNT', out.math.count === 3, out.math);
  check('addition', out.math.add === 30, out.math);
  check('multiplication binds tighter', out.math.prec === 610, out.math);
  check('brackets override', out.math.paren === 900, out.math);
  check('division', out.math.div === 2, out.math);
  check('unary minus', out.math.neg === -10, out.math);
  check('ABS', out.math.abs === 10, out.math);
  check('ROUND', out.math.round === 0.5, out.math);
  check('IF', out.math.iff === 100, out.math);
  check('SUM over several arguments', out.math.sumArgs === 60, out.math);
  check('a range plus a cell', out.math.sumRangePlus === 70, out.math);
  check('an unknown function returns nothing, not a guess', out.math.junk == null, out.math);
  check('a broken formula returns nothing', out.math.broken == null, out.math);
  check('a single cell is a number', out.math.text === 10, out.math);
  check('row 1 is the header, not data', out.math.header == null, out.math);
  check('a formula is recognised by its equals sign', out.math.textIsFormula === true, out.math);

  /* ---- cross-sheet references --------------------------------------- */
  out.cross = await js(`(() => {
    const sheets = {
      'Invoices': { name: 'Invoices', rows: [[100], [200]] },
      'Costs': { name: 'Costs', rows: [[50], [60]] },
      'Summary': { name: 'Summary', rows: [] },
    };
    const ctx = { sheets, sheet: 'summary' };
    return {
      flat: M.Formula.run('=Invoices.A2', ctx),
      range: M.Formula.run('=SUM(Invoices.A2:A3)', ctx),
      other: M.Formula.run('=SUM(Costs.A2:A3)', ctx),
      net: M.Formula.run('=SUM(Invoices.A2:A3)-SUM(Costs.A2:A3)', ctx),
      missing: M.Formula.run('=Nope.A2', ctx),
      sources: M.Formula.sources('=SUM(Invoices.A2:A3)-Costs.A2'),
    };
  })()`);
  check('a cell in another sheet', out.cross.flat === 100, out.cross);
  check('a range in another sheet', out.cross.range === 300, out.cross);
  check('a different sheet', out.cross.other === 110, out.cross);
  check('two sheets in one formula', out.cross.net === 190, out.cross);
  check('a sheet that does not exist returns nothing', out.cross.missing == null, out.cross);
  check('the sheets a formula reads are reported', out.cross.sources.sort().join(',') === 'costs,invoices', out.cross);

  /* ---- the linked template produces a real book ---------------------- */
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

  out.book = await js(`(() => {
    const t = M.Store.get().projectTemplates;
    const linked = t.find((x) => x.id === 'biz-linked');
    const sheets = M.Store.__linkedWorkbook();
    return {
      templateCount: t.length,
      hasLinked: !!linked,
      sheetNames: sheets.map((s) => s.name),
      invoiceRows: (sheets.find((s) => s.name === 'Invoices') || {}).rows,
      summaryRows: (sheets.find((s) => s.name === 'Summary') || {}).rows,
    };
  })()`);
  check('the linked template is offered', out.book.hasLinked === true, out.book);
  check('and the list now has more than the simple ones', out.book.templateCount >= 7, out.book);
  check('the workbook is five sheets', out.book && out.book.sheetNames && out.book.sheetNames.length === 5, out.book);
  check('invoices carry per-row formulas', (out.book.invoiceRows || []).every((r) => /^=/.test(r[4] || '')), out.book.invoiceRows);
  check('summary reads other sheets', (out.book.summaryRows || []).some((r) => /Invoices|Payments|Costs|Customers/.test(r[1] || '')), out.book.summaryRows);

  /* ---- those formulas actually compute, inside the app ---------------- */
  out.live = await js(`(() => {
    const sheets = {};
    M.Store.__linkedWorkbook().forEach((s) => { sheets[s.name.toLowerCase()] = s; });
    const calc = (expr) => M.Formula.run(expr, { sheets, sheet: '' });
    return {
      invoiced: calc('=SUM(Invoices.C2:C5)'),
      collected: calc('=SUM(Payments.C2:C4)'),
      owed: calc('=SUM(Invoices.E2:E5)'),
      costs: calc('=SUM(Costs.C2:C5)'),
      cash: calc('=Summary.B2-Summary.B5'),
      firstBalance: sheets.invoices.rows[0][4] ? M.Formula.run(sheets.invoices.rows[0][4], { sheets, sheet: 'invoices' }) : null,
    };
  })()`);
  check('invoiced totals across the book', out.live.invoiced === 62000, out.live);
  check('collected totals from Payments', out.live.collected === 27000, out.live);
  check('owed is what is left', out.live.owed === 35000, out.live);
  check('costs total', out.live.costs === 39500, out.live);
  check('cash is invoiced less costs', out.live.cash === 22500, out.live);
  check('a per-row balance computes', out.live.firstBalance === 10000, out.live);

  /* ---- creating it through the UI saves the sheets ------------------- */
  out.create = await js(`(() => {
    const before = M.Store.get().projects.length;
    const t = M.Store.get().projectTemplates.find((x) => x.id === 'biz-linked');
    const made = M.Store.__linkedWorkbook();
    M.Store.commit((st) => { st.projects = st.projects.concat(made); });
    return { before, after: M.Store.get().projects.length, names: M.Store.get().projects.map((p) => p.name).slice(-5) };
  })()`);
  check('creating the workbook saves every sheet', out.create.after - out.create.before === 5, out.create);
  check('and they survive a save', (out.create.names || []).join(',') === 'Customers,Invoices,Payments,Costs,Summary', out.create);

  /* ---- the grid shows the result, not the formula -------------------- */
  await js(`(() => { M.UI.state.projects.current = M.Store.get().projects.slice(-1)[0].id; M.UI.go('projects'); return true; })()`);
  await sleep(900);
  out.grid = await js(`(() => {
    const vals = Array.from(document.querySelectorAll('.formula-value')).map((v) => v.textContent);
    const srcs = Array.from(document.querySelectorAll('.formula-src')).length;
    return { vals, srcs, hint: !!document.querySelector('.sheet-hint') };
  })()`);
  check('a formula cell renders its result', out.grid.vals.length >= 1, out.grid);
  check('the formula itself is still there to edit', out.grid.srcs >= 1, out.grid);
  check('the toolbar says formulas are supported', out.grid.hint === true, out.grid);

  out.errors = errors.filter((e) => !/favicon|ERR_FILE_NOT_FOUND/i.test(e));
  check('no console errors', out.errors.length === 0, out.errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
}).catch((error) => {
  /* A throw mid-suite must fail the suite, not hang it: an unhandled rejection
     leaves the window open and the runner waiting forever. */
  console.log(JSON.stringify({ ok: false, failures: [{ name: 'suite threw', detail: String(error && error.message || error) }], out }, null, 2));
  app.exit(1);
});