/* Diagnostic: why does a due rule produce nothing? */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-probe-rec-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));
  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 1200));
  const out = await win.webContents.executeJavaScript(`(() => {
    const rule = M.Recurring.add({ kind: 'spending', name: 'Rent', amount: 25000, day: 1, category: 'Rent due', account: 'KCB Bank', notes: 'monthly rent' });
    const rules = M.Recurring.rules();
    const today = new Date();
    const made = M.Recurring.runDue(today); const again = M.Recurring.runDue(today); return { made, secondRun: again.length, date: M.Recurring.thisMonthDate(rules[0], today) };
    return {
      ruleCount: rules.length,
      firstRule: rules[0],
      todayISO: today.toISOString(),
      made,
      spendingCount: M.Store.get().spending.length,
      module: typeof M.Recurring,
      funcs: Object.keys(M.Recurring),
    };
  })()`).catch((e) => String(e && e.message));
  fs.writeFileSync('D:/opencode/rec-probe.json', JSON.stringify({ out, errors }, null, 2));
  app.exit(0);
});