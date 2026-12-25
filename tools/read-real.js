/* Feeds the user's real .xlsx through the app's own reader and reports what it
   returns, so parser bugs are found against real data rather than synthetic. */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('usage: node tools/read-real.js <file.xlsx>'); process.exit(1); }

const PROFILE = path.join(os.tmpdir(), 'moneta-readreal-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await new Promise((r) => setTimeout(r, 1800));

  const b64 = fs.readFileSync(file).toString('base64');
  const out = await win.webContents.executeJavaScript(`(async () => {
    const bin = atob(${JSON.stringify(b64)});
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    try {
      const sheets = await M.Sheets.fromXLSX(bytes.buffer);
      return {
        sheetCount: sheets.length,
        names: sheets.map((s) => s.name),
        rowCounts: sheets.map((s) => s.rows.length),
        firstRows: sheets[0].rows.slice(0, 6).map((r) => r.slice(0, 13)),
        headerWidths: sheets[0].rows.slice(0, 6).map((r) => r.length),
      };
    } catch (e) {
      return { error: String(e && e.message) };
    }
  })()`);
  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});