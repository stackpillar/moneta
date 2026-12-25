'use strict';
/* After the principal rules and the fund exclusion: the same numbers as the
   Step 0 baseline, so every difference has to be explained. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const PROFILE = path.join(os.tmpdir(), 'moneta-after-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile('D:/opencode/money-app/index.html');
  await sleep(1500);
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await js(`window.fetch = () => Promise.reject(new Error('offline after')); true`);
  await js(`(() => {
    const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
    f('authUsername','admin'); f('authPassword','admin');
    const form=document.getElementById('authForm'); if(form) form.requestSubmit(); return true; })()`);
  for (let i = 0; i < 150; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  const out = await js(`(() => {
    const S = M.Store, U = M.U;
    const s = S.get();
    const sum = S.loansSummary();
    const bd = S.netWorthBreakdown();
    const d = S.dashboardData();
    const y = S.monthlyStats('2026-12');
    const flow = S.monthlySeries(14, U.currentMonthKey());
    const proj = S.projection({});
    return {
      counts: { income: s.income.length, spending: s.spending.length, loans: s.loans.length },
      savings: S.savingsBalance(),
      netWorth: bd.total, owedToMe: bd.owedToMe, iOwe: bd.iOwe, assets: bd.assets,
      overdueCount: sum.overdueCount, overdueToMe: sum.overdueToMe,
      dueNext7: sum.dueNext7, openCount: sum.openCount, groupCount: sum.groupCount,
      funds: sum.funds,
      today: { worth: d.netWorth, overdue: d.overdueCount, overdueToMe: d.loans ? d.loans.overdueToMe : null },
      month2026: { income: y.income, spending: y.spending, net: y.net, loansNet: y.loansNet, cashNet: y.cashNet },
      flowWindow: {
        income: U.sum(flow, (m) => m.income), spending: U.sum(flow, (m) => m.spending),
        kept: U.sum(flow, (m) => m.net), loansNet: U.sum(flow, (m) => m.loansNet),
      },
      plan: { finalNetWorth: proj.summary ? proj.summary.finalNetWorth : null, totalSaved: proj.summary ? proj.summary.totalSaved : null },
      savingsTable: S.monthlySeries(14, U.currentMonthKey()).map((m) => ({
        key: m.key, income: m.income, spending: m.spending, net: m.net,
        loansNet: m.loansNet, cashNet: m.cashNet, endBalance: S.savingsBalance(U.monthEnd(m.key)),
      })),
      /* Reconciliation: the sum of the monthly nets must equal the savings. */
      reconcile: {
        startOpening: s.savings.openingBalance,
        sumOfMonths: U.sum(flow, (m) => m.net) + U.sum(flow, (m) => m.loansNet),
        savingsNow: S.savingsBalance(),
      },
    };
  })()`);
  fs.writeFileSync('D:/opencode/after.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify({
    counts: out.counts, savings: out.savings, netWorth: out.netWorth,
    owedToMe: out.owedToMe, overdueCount: out.overdueCount, groupCount: out.groupCount,
    funds: out.funds, plan: out.plan, reconcile: out.reconcile,
  }, null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });