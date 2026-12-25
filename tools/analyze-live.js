/* Per-call wrapped analysis. Captures console errors too. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-analyze-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

const SCRIPT = `
(function () {
  var out = { calls: {}, errors: [] };
  function call(name, fn) {
    try { out.calls[name] = fn(); }
    catch (e) { out.calls[name] = null; out.errors.push(name + ': ' + (e && e.message)); }
  }
  call('storeKeys', function () { return Object.keys(M.Store).join(','); });
  call('load', function () { M.Store.load('admin'); return 'ok'; });
  call('shape', function () {
    var s = M.Store.get();
    return {
      income: s.income.length, spending: s.spending.length,
      loans: s.loans.length, assets: (s.assets || []).length,
      incomeTotal: s.income.reduce(function (a, r) { return a + Number(r.amount || 0); }, 0),
      spendingTotal: s.spending.reduce(function (a, r) { return a + Number(r.amount || 0); }, 0),
      opening: s.savings && s.savings.openingBalance,
      openingDate: s.savings && s.savings.openingDate,
      goal: s.config && s.config.goal,
      baseCurrency: s.config && s.config.baseCurrency,
      displayCurrency: s.config && s.config.displayCurrency,
    };
  });
  ['savingsBalance', 'netWorth', 'netWorthBreakdown', 'loansSummary', 'monthlyStats', 'dashboardData', 'dailyStats', 'health', 'projection', 'yearlyStats'].forEach(function (k) {
    call(k, function () { return typeof M.Store[k] === 'function' ? M.Store[k]() : 'NOT A FUNCTION'; });
  });
  return out;
})()
`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));

  const out = await win.webContents.executeJavaScript(SCRIPT).catch((e) => ({ fatal: String(e && e.message) }));
  fs.writeFileSync('D:/opencode/live-numbers.json', JSON.stringify({ out, consoleErrors: errs }, null, 2));
  app.exit(0);
});
