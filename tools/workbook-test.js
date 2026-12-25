/* Verifies the whole ledger exports as one Excel workbook with a tab per
   section. Run with: npx electron tools/workbook-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-wb-' + Date.now());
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

  /* ---- the tabs, and the shape of each ----------------------------- */
  out.tabs = await js(`(() => {
    const tabs = M.Workbook.build();
    return {
      count: tabs.length,
      names: tabs.map((t) => t.name),
      summary: tabs.find((t) => t.name === 'Summary') || null,
      income: tabs.find((t) => t.name === 'Income') || null,
      spending: tabs.find((t) => t.name === 'Spending') || null,
      loans: tabs.find((t) => t.name === 'Loans') || null,
      savings: tabs.find((t) => t.name === 'Savings') || null,
    };
  })()`);
  check('every section is a tab', out.tabs.count >= 8, out.tabs);
  check('the core sections are all present',
    out.tabs.names.indexOf('Summary') >= 0 && out.tabs.names.indexOf('Income') >= 0
    && out.tabs.names.indexOf('Spending') >= 0 && out.tabs.names.indexOf('Loans') >= 0
    && out.tabs.names.indexOf('Savings') >= 0 && out.tabs.names.indexOf('Assets') >= 0,
    out.tabs.names);
  check('income rows are carried', (out.tabs.income ? out.tabs.income.rows.length : 0) > 0, out.tabs.income);
  check('spending rows are carried', (out.tabs.spending ? out.tabs.spending.rows.length : 0) > 0, out.tabs.spending);
  check('the summary opens the workbook', (out.tabs.summary ? out.tabs.summary.rows.length : 0) >= 8, out.tabs.summary);

  /* ---- the XML is a real workbook ---------------------------------- */
  out.xml = await js(`(() => {
    const xml = M.Workbook.toXML(M.Workbook.build());
    const tabCount = (xml.match(/<Worksheet /g) || []).length;
    return {
      length: xml.length,
      tabCount,
      hasWorkbook: /<Workbook/.test(xml),
      hasExcelHeader: /mso-application progid="Excel.Sheet"/.test(xml),
      hasNumbers: /ss:Type="Number"/.test(xml),
      hasHeader: /ss:ID="HeadCell"/.test(xxlFix(xml)) || /HeadCell/.test(xml),
    };
    function xxlFix(x) { return x; }
  })()`);
  check('the XML is an Excel workbook', out.xml.hasWorkbook === true && out.xml.hasExcelHeader === true, out.xml);
  check('every tab is written', out.xml.tabCount === out.tabs.count, out.xml);
  check('numbers are stored as numbers', out.xml.hasNumbers === true, out.xml);

  /* ---- column letters ---------------------------------------------- */
  out.cols = await js(`([0, 1, 25, 26, 27].map((i) => M.Workbook.colName(i)))`);
  check('column letters go past Z', JSON.stringify(out.cols) === JSON.stringify(['A', 'B', 'Z', 'AA', 'AB']), out.cols);

  /* ---- the settings button works ----------------------------------- */
  await js(`location.hash = '#/settings'`);
  await sleep(900);
  out.button = await js(`(() => {
    const b = document.querySelector('[data-action="export-workbook"]');
    if (!b) return { found: false };
    b.click();
    const toast = document.getElementById('toastRoot');
    const found = Array.from(toast.querySelectorAll('.toast')).some((t) => /Workbook exported/i.test(t.textContent));
    return { found: true, answered: found };
  })()`);
  check('the export button exists and answers', out.button.found === true && out.button.answered === true, out.button);

  /* ---- the palette command finds it -------------------------------- */
  out.palette = await js(`(() => {
    const hits = M.Palette.search('excel workbook');
    return { count: hits.length, first: hits[0] ? hits[0].kind : '' };
  })()`);
  check('the palette can run the export', out.palette.first === 'command', out.palette);

  /* Clean up the download the button made. */
  await js(`(() => {
    document.querySelectorAll('a[download]').forEach((a) => { try { a.href = '#'; } catch (e) {} });
    return true;
  })()`);

  out.errors = errors;
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});