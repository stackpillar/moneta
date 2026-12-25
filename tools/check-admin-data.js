/* Lists Admin's full income ledger so a stray or duplicate row can be
   identified precisely, and compares it with the workbook seed. */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const PROFILE = path.join(os.tmpdir(), 'moneta-admincheck-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile('D:/opencode/money-app/index.html');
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
  await sleep(2500);

  const report = await win.webContents.executeJavaScript(`(() => {
    const rows = M.Store.get().income.map((t, i) => ({
      n: i + 1, id: t.id, date: t.date, amount: t.amount, source: t.source, account: t.account, notes: t.notes || '',
    }));
    /* The workbook seed, straight from the shipped file. */
    const seed = (window.MONETA_SEED || {}).income || [];
    const seedKeys = seed.map((t) => t.date + '|' + t.amount + '|' + t.source);
    const liveKeys = rows.map((t) => t.date + '|' + t.amount + '|' + t.source);
    const inSeedOnly = seedKeys.filter((k) => liveKeys.indexOf(k) < 0);
    const inLiveOnly = liveKeys.filter((k) => seedKeys.indexOf(k) < 0);
    return {
      liveCount: rows.length,
      seedCount: seed.length,
      extraInLive: inLiveOnly,
      missingFromLive: inSeedOnly,
      rows,
    };
  })()`);
  console.log(JSON.stringify(report, null, 2));
  app.exit(0);
});