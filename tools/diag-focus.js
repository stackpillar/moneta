/* Focused diagnostics for onboarding + Sheets parsing. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PROFILE = path.join(os.tmpdir(), 'moneta-diag2-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const logs = [];
  win.webContents.on('console-message', (e) => logs.push(String(e.message)));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);

  const username = 'diag' + Math.random().toString(36).slice(2, 6);
  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = ${JSON.stringify(username)};
    document.getElementById('authPassword').value = 'diag-pass-1';
    document.getElementById('authConfirm').value = 'diag-pass-1';
    document.querySelector('[data-mode="signup"]').click();
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`)) break;
    await sleep(150);
  }
  await sleep(1200);

  const sheets = await win.webContents.executeJavaScript(`(async () => {
    const out = {};
    try {
      out.api = !!M.Sheets;
      const text = 'Date,Source,Amount\\n2026-11-02,Salary,90000\\n';
      const parsed = M.Sheets.fromCSV(text);
      out.sheets = JSON.stringify(parsed).slice(0, 200);
      out.guess = JSON.stringify(M.Sheets.guessMapping(parsed[0].rows[0], 'income'));
    } catch (e) { out.error = String(e && e.stack || e); }
    return out;
  })()`);
  console.log('SHEETS', JSON.stringify(sheets, null, 2));

  const onb = await win.webContents.executeJavaScript(`(() => {
    try {
      const before = M.Store.get().config.categories.length === 0;
      M.UI.openOnboarding();
      return { before, modal: !!document.querySelector('.modal'), title: (document.querySelector('.modal-head h3') || {}).textContent };
    } catch (e) { return { error: String(e && e.stack || e) }; }
  })()`);
  console.log('ONBOARDING', JSON.stringify(onb, null, 2));

  /* step through the wizard fully */
  const walk = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const seen = [];
    for (let i = 0; i < 8; i++) {
      const title = (document.querySelector('.modal-head h3') || {}).textContent;
      const fields = [...document.querySelectorAll('.modal-body [name]')].map((n) => n.name);
      seen.push({ title, fields });
      const next = document.querySelector('[data-action="onboarding-next"]');
      if (!next) break;
      if (next.dataset.last === '1') { next.click(); break; }
      next.click();
      await sleep(300);
    }
    return seen;
  })()`);
  console.log('WALK', JSON.stringify(walk, null, 2));
  console.log('LOGS', JSON.stringify(logs, null, 2));
  app.exit(0);
});