/* Walks the import wizard step by step and reports exactly where it stops,
   including any error thrown in the renderer. Run: npx electron tools/import-diag.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PROFILE = path.join(os.tmpdir(), 'moneta-impdiag-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

/* A real, stored (uncompressed) .xlsx so the reader has a genuine zip to open. */
function crc32(buf) {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (~c) >>> 0;
}
function buildXlsx(rows) {
  const sheet = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rows.map((r, i) => '<row r="' + (i + 1) + '">' + r.map((c, j) =>
      '<c r="' + String.fromCharCode(65 + j) + (i + 1) + '" t="inlineStr"><is><t>' +
      String(c).replace(/&/g, '&').replace(/</g, '<') + '</t></is></c>').join('') + '</row>').join('') +
    '</sheetData></worksheet>';
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': sheet,
  };
  const parts = [];
  const central = [];
  let offset = 0;
  for (const name of Object.keys(files)) {
    const data = Buffer.from(files[name], 'utf8');
    const crc = crc32(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, data);
    central.push({ name: nameBuf, crc, size: data.length, offset });
    offset += local.length + nameBuf.length + data.length;
  }
  const centralStart = offset;
  let centralBuf = Buffer.alloc(0);
  for (const c of central) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(20, 6);
    h.writeUInt32LE(c.crc, 16);
    h.writeUInt32LE(c.size, 20);
    h.writeUInt32LE(c.size, 24);
    h.writeUInt16LE(c.name.length, 28);
    h.writeUInt32LE(c.offset, 42);
    centralBuf = Buffer.concat([centralBuf, h, c.name]);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(centralStart, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

const ROWS = [
  ['Date', 'Amount', 'Source', 'Account', 'Notes'],
  ['2026-01-05', '12000', 'Salary', 'M-Pesa', 'january'],
  ['2026-01-07', '3500.50', 'Freelance', 'KCB', 'logo'],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const pageErrors = [];
  await win.webContents.on('console-message', (e) => {
    if (e.level === 'error') pageErrors.push('console: ' + e.message);
  });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);

  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(1200);

  const js = (expression) => win.webContents.executeJavaScript(expression)
    .catch((e) => { pageErrors.push('threw: ' + String(e && e.message)); return { __error: String(e && e.message) }; });

  const out = {};

  /* 1 — open the wizard */
  await js(`location.hash = '#/settings'`);
  await sleep(800);
  await js(`M.Import.open()`);
  await sleep(800);
  out.step1_wizardOpen = await js(`(() => {
    const m = document.querySelector('.modal');
    return {
      modal: !!m,
      step: !!document.getElementById('importFile'),
      dropzone: !!document.getElementById('importDrop'),
      readBtn: !!document.getElementById('importReadBtn'),
      readBtnDisabled: (document.getElementById('importReadBtn') || {}).disabled,
      targets: document.querySelectorAll('[data-target]').length,
      bodyText: (document.querySelector('.modal-body') || {}).innerText.slice(0, 90) || '',
    };
  })()`);

  /* 2 — choose a target (the documented order) */
  await js(`document.querySelector('[data-target="income"]').click()`);
  await sleep(400);
  out.step2_targetChosen = await js(`(() => ({
    targetOn: document.querySelectorAll('.import-target.on').length,
    readBtnStillDisabled: (document.getElementById('importReadBtn') || {}).disabled,
  }))()`);

  /* 3 — set the file directly on the modal's input and fire change */
  const csvB64 = Buffer.from('Date,Amount,Source,Account,Notes\n2026-01-05,12000,Salary,M-Pesa,jan\n2026-01-07,3500.50,Freelance,KCB,logo\n').toString('base64');
  const xlsxB64 = buildXlsx(ROWS).toString('base64');

  out.step3_csv = await js(`(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([atob(${JSON.stringify(csvB64)})], 'money.csv', { type: 'text/csv' }));
    const input = document.getElementById('importFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 2500));
    return {
      mapSelects: document.querySelectorAll('[data-map]').length,
      sheetSelect: !!document.getElementById('importSheet'),
      headerSelect: !!document.getElementById('importHeader'),
      nameShown: (document.getElementById('importName') || {}).textContent || '',
      error: (document.getElementById('importError') || {}).textContent || '',
      previewBtn: !!document.querySelector('[data-action="import-preview"]'),
      bodyText: (document.querySelector('.modal-body') || {}).innerText.slice(0, 120) || '',
    };
  })()`);

  /* 4 — the same through the xlsx path */
  await js(`M.Import.open()`);
  await sleep(700);
  out.step4_xlsx = await js(`(async () => {
    const dt = new DataTransfer();
    const bin = atob(${JSON.stringify(xlsxB64)});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    dt.items.add(new File([bytes], 'money.xlsx'));
    const input = document.getElementById('importFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 2500));
    return {
      mapSelects: document.querySelectorAll('[data-map]').length,
      error: (document.getElementById('importError') || {}).textContent || '',
      bodyText: (document.querySelector('.modal-body') || {}).innerText.slice(0, 120) || '',
    };
  })()`);

  /* 5 — the reader on its own, to isolate reader vs wizard */
  out.step5_readers = await js(`(async () => {
    const csv = 'Date,Amount,Source\\n2026-01-05,12000,Salary\\n';
    const a = (() => { try { const s = M.Sheets.fromCSV(csv); return { ok: !!s.length, rows: s[0].rows.length }; } catch (e) { return { error: String(e.message) }; } })();
    const bin = atob(${JSON.stringify(xlsxB64)});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const b = await (async () => { try { const s = await M.Sheets.fromXLSX(bytes.buffer); return { ok: !!s.length, rows: s[0].rows.length }; } catch (e) { return { error: String(e.message) }; } })();
    return { csv: a, xlsx: b };
  })()`);

  out.pageErrors = pageErrors;
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});