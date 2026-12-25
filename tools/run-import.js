/* Reproduces a spreadsheet upload end to end: opens the wizard, feeds it a CSV
   and an XLSX, and reports what the wizard does at each step.
   Run with: npx electron tools/import-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-import-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

/* A tiny but real .xlsx: a zip with one sheet, built with a stored (uncompressed)
   entry so no deflate is needed. */
function buildXlsx(rows) {
  const sheet = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetData>' + rows.map((r, i) => '<row r="' + (i + 1) + '">' + r.map((c, j) =>
      '<c r="' + String.fromCharCode(65 + j) + (i + 1) + '" t="inlineStr"><is><t>' +
      String(c).replace(/&/g, '&').replace(/</g, '<') + '</t></is></c>').join('') +
    '</row>').join('') + '</sheetData></worksheet>';

  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': sheet,
  };

  /* Build a zip with stored (method 0) entries. */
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
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);           /* stored */
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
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
    h.writeUInt16LE(0, 8);
    h.writeUInt16LE(0, 10);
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

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (~c) >>> 0;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 820, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const ev = (code) => win.webContents.executeJavaScript(code);
  const out = {};

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(600);
  await ev(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`)); i++) await sleep(150);
  out.shell = await ev(`!!document.querySelector('.app-shell')`);
  await sleep(900);

  /* ---- the sheet reader works directly --------------------------------- */
  const rows = [
    ['Date', 'Amount', 'Source', 'Account', 'Notes'],
    ['2026-01-05', '12,000', 'Salary', 'M-Pesa', 'january'],
    ['2026-01-07', '3,500.50', 'Freelance', 'KCB', 'logo'],
  ];
  out.sheetsApi = await ev(`(async () => {
    const csv = 'Date,Amount,Source,Account,Notes\\n2026-01-05,12000,Salary,M-Pesa,jan\\n';
    try {
      const sheets = M.Sheets.fromCSV(csv);
      return { ok: true, sheets: sheets.length, rows: sheets[0].rows.length, header: sheets[0].header };
    } catch (e) { return { ok: false, error: String(e && e.message) }; }
  })()`);

  out.xlsxApi = await ev(`(async () => {
    /* Build the workbook inside the page from a base64 payload. */
    const b64 = ${JSON.stringify(buildXlsx(rows).toString('base64'))};
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const sheets = await M.Sheets.fromXLSX(bytes.buffer);
      return { ok: true, sheets: sheets.length, rows: sheets[0].rows.length, header: sheets[0].header, first: sheets[0].rows[0] };
    } catch (e) { return { ok: false, error: String(e && e.message) }; }
  })()`);

  /* ---- the wizard opens ------------------------------------------------ */
  await ev(`location.hash = '#/settings'`);
  await sleep(700);
  await ev(`M.Import.open()`);
  await sleep(700);
  out.wizard = await ev(`(() => {
    const modal = document.querySelector('.modal');
    return {
      open: !!modal,
      hasDrop: !!document.getElementById('importDrop'),
      hasInput: !!document.getElementById('importFile'),
      inputId: (document.getElementById('importFile') || {}).id,
      inputHidden: (document.getElementById('importFile') || {}).hidden,
      dropTag: (document.getElementById('importDrop') || {}).tagName,
      buttons: Array.from(document.querySelectorAll('.modal [data-action], .modal button')).map((b) => b.textContent.trim()).slice(0, 8),
    };
  })()`);

  /* ---- feed it a CSV through the file input --------------------------- */
  out.csvUpload = await ev(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const dt = new DataTransfer();
    const csv = 'Date,Amount,Source,Account,Notes\\n2026-01-05,12000,Salary,M-Pesa,jan\\n2026-01-07,3500.50,Freelance,KCB,logo\\n';
    dt.items.add(new File([csv], 'money.csv', { type: 'text/csv' }));
    const input = document.getElementById('importFile');
    if (!input) return { ok: false, error: 'no file input in the DOM' };
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(1200);
    return {
      nameShown: (document.getElementById('importName') || {}).textContent || '',
      error: (document.getElementById('importError') || {}).textContent || '',
      selects: document.querySelectorAll('[data-map]').length,
      sheetSelect: !!document.getElementById('importSheet'),
      rowPreview: (document.querySelector('.import-preview') || {}).textContent || '',
    };
  })()`);

  /* ---- and an XLSX ---------------------------------------------------- */
  out.xlsxUpload = await ev(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const b64 = ${JSON.stringify(buildXlsx(rows).toString('base64'))};
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'money.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const input = document.getElementById('importFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(1800);
    return {
      nameShown: (document.getElementById('importName') || {}).textContent || '',
      error: (document.getElementById('importError') || {}).textContent || '',
      selects: document.querySelectorAll('[data-map]').length,
      rowPreview: (document.querySelector('.import-preview') || {}).textContent || '',
      bodyText: (document.querySelector('.modal-body') || {}).innerText.slice(0, 300) || '',
    };
  })()`);

  /* ---- the settings-page entry point ---------------------------------- */
  out.settingsEntry = await ev(`(() => {
    const btn = document.querySelector('[data-action="open-import"]');
    return { found: !!btn, label: btn ? btn.textContent.trim() : '' };
  })()`);

  out.errors = errors;
  check('signs in', out.shell === true, out.shell);
  check('the CSV reader works', out.sheetsApi.ok === true && out.sheetsApi.rows === 2, out.sheetsApi);
  check('the XLSX reader works', out.xlsxApi.ok === true && out.xlsxApi.rows === 3, out.xlsxApi);
  check('the import wizard opens', out.wizard.open === true && out.wizard.hasInput === true, out.wizard);
  check('a CSV upload is read and mapped', out.csvUpload.selects > 0, out.csvUpload);
  check('an XLSX upload is read and mapped', out.xlsxUpload.selects > 0, out.xlsxUpload);
  check('settings has an import button', out.settingsEntry.found === true, out.settingsEntry);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});