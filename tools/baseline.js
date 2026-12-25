'use strict';
/* Step 0 baseline: every number the loan work must not move by accident.
   Reads the real account's store through the app's own functions. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const PROFILE = path.join(os.tmpdir(), 'moneta-baseline-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile('D:/opencode/money-app/index.html');
  await sleep(1500);
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await js(`window.fetch = () => Promise.reject(new Error('offline baseline')); true`);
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
    const loans = s.loans.map((l) => S.loansSummary().rows.find((r) => r.id === l.id) || l);
    const sum = S.loansSummary();
    const bd = S.netWorthBreakdown();
    const d = S.dashboardData();
    const y = S.monthlyStats('2026-12');
    const flow = S.monthlySeries(14, U.currentMonthKey());
    const proj = S.projection({});
    return {
      counts: { income: s.income.length, spending: s.spending.length, loans: s.loans.length },
      savings: S.savingsBalance(),
      opening: s.savings.openingBalance,
      netWorth: bd.total, owedToMe: bd.owedToMe, iOwe: bd.iOwe, assets: bd.assets,
      overdueCount: sum.overdueCount, overdueToMe: sum.overdueToMe,
      dueNext7: sum.dueNext7, openCount: sum.openCount,
      today: {
        worth: d.netWorth, saved: d.saved, income: d.income, spending: d.spending,
        net: d.net, keepRate: d.keepRate, overdue: d.overdueCount,
      },
      month2026: { income: y.income, spending: y.spending, net: y.net, loansNet: y.loansNet, cashNet: y.cashNet },
      flowWindow: {
        income: U.sum(flow, (m) => m.income), spending: U.sum(flow, (m) => m.spending),
        kept: U.sum(flow, (m) => m.net), loansNet: U.sum(flow, (m) => m.loansNet),
      },
      plan: {
        finalNetWorth: proj.summary ? proj.summary.finalNetWorth : null,
        totalSaved: proj.summary ? proj.summary.totalSaved : null,
        years: proj.plan ? proj.plan.years : null,
        startYear: proj.plan ? proj.plan.startYear : null,
        endMonth: proj.months && proj.months.length ? proj.months[proj.months.length - 1].key : null,
        expectedIncome: proj.expectedIncome, expectedSpending: proj.expectedSpending,
        currentBalance: proj.months && proj.months.length ? proj.months[0].balance : null,
      },
      savingsTable: S.monthlySeries(14, U.currentMonthKey()).map((m) => ({
        key: m.key, income: m.income, spending: m.spending, net: m.net,
        loansNet: m.loansNet, cashNet: m.cashNet, endBalance: S.savingsBalance(U.monthEnd(m.key)),
      })),
      todayCards: {
        worth: d.netWorth, saved: d.saved, income: d.income, spending: d.spending,
        net: d.net, keepRate: d.keepRate, savingsRate: d.savingsRate,
        overdueCount: d.overdueCount, overdueToMe: d.loans ? d.loans.overdueToMe : null,
      },
      loans: loans.map((l) => ({
        person: l.person, type: l.type, amount: l.amount, fee: l.fee, repaid: l.repaid,
        balance: l.balance, date: l.date, dateRepaid: l.dateRepaid, dueDate: l.dueDate,
        status: l.status, notes: (l.notes || '').slice(0, 40), account: l.account,
      })),
      /* The one the brief flags: a repayment dated in the future. */
      futureRepaid: loans.filter((l) => l.dateRepaid && l.dateRepaid > U.todayISO())
        .map((l) => ({ person: l.person, amount: l.amount, repaid: l.repaid, dateRepaid: l.dateRepaid, balance: l.balance })),
      negativeBalance: loans.filter((l) => l.balance < 0)
        .map((l) => ({ person: l.person, amount: l.amount, repaid: l.repaid, balance: l.balance })),
      kachieng: loans.filter((l) => /Kachieng/i.test(l.notes || '')).length,
    };
  })()`);
  fs.writeFileSync('D:/opencode/baseline.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify({
    counts: out.counts, savings: out.savings, netWorth: out.netWorth,
    owedToMe: out.owedToMe, iOwe: out.iOwe, overdueCount: out.overdueCount,
    futureRepaid: out.futureRepaid, negativeBalance: out.negativeBalance, kachieng: out.kachieng,
  }, null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });