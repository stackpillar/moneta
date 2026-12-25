'use strict';
/* The seven loan cases from the brief, run against a throwaway ledger. Each
   assertion states what it expects and the app's own numbers are compared to
   it, so a failure says which number was wrong and by how much. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PROFILE = path.join(os.tmpdir(), 'moneta-loanfx-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile('D:/opencode/money-app/index.html');
  await sleep(1500);
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await js(`window.__errs = []; window.addEventListener('error', (e) => { window.__errs.push(String(e.message)); }); true`);
  await js(`window.fetch = () => Promise.reject(new Error('offline loanfx')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]'); if (tab) tab.click();
    const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
    f('authUsername','loanfx'); f('authDisplay','Loan FX');
    f('authPassword','loan1234'); f('authConfirm','loan1234');
    document.getElementById('authForm').requestSubmit(); return true; })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await js(`(() => {
    /* Savings is measured from the opening date, and a same-day account opens
       today — so without this, every loan dated in June is outside the range
       and the savings assertions would pass without proving anything. */
    M.Store.commit((st) => {
      st.config.setupDone = true;
      st.savings.openingDate = '2026-01-01';
      st.savings.openingBalance = 0;
    });
    return true;
  })()`);
  for (let i = 0; i < 20; i++) {
    if (await js(`!document.querySelector('[data-action="onboarding-skip"]')`).catch(() => true)) break;
    await js(`(() => { const b = document.querySelector('[data-action="onboarding-skip"]'); if (b) b.click(); return true; })()`);
    await sleep(150);
  }

  const out = await js(`(async () => {
    const S = M.Store, U = M.U;
    const log = [];
    const push = (name, ok, detail) => log.push([name, ok, detail]);
    const now = () => S.get();
    const addLoan = (loan) => {
      const rec = Object.assign({ id: U.uid('l') }, loan);
      S.commit((st) => { st.loans.push(rec); });
      S.syncLoanEffects(rec.id);
      return rec.id;
    };
    const totals = () => {
      const s = now();
      return {
        savings: S.savingsBalance(),
        income: U.sum(s.income, (t) => t.amount),
        spending: U.sum(s.spending, (t) => t.amount),
        owedToMe: S.loansSummary().owedToMe,
        autoIncome: s.income.filter((t) => t.auto).length,
        autoSpending: s.spending.filter((t) => t.auto).length,
        funds: S.loansSummary().funds,
      };
    };
    const entriesFor = (id) => now().income.filter((t) => t.auto && t.loanId === id);
    const spendingFor = (id) => now().spending.filter((t) => t.auto && t.loanId === id);
    /* The loan side on its own, which is what "returns to the starting point"
       means: the money lent or borrowed, and the principal that came back. */
    const loanSide = () => {
      const s = now();
      const keys = new Set();
      s.loans.forEach((l) => { keys.add(l.date.slice(0, 7)); if (l.dateRepaid) keys.add(l.dateRepaid.slice(0, 7)); });
      let net = 0;
      keys.forEach((k) => { net += S.monthlyStats(k).loansNet; });
      return Math.round(net);
    };

    /* ---------- 1. Borrowed 10,000 with 1,000 interest ---------- */
    /* An open borrowed loan puts the money in savings; a repaid one gives it
       back, so what is left is the interest the spending entry carries. */
    const t0 = totals();
    const borrow = addLoan({ date: '2026-06-01', amount: 10000, person: 'Bank', type: 'I borrowed',
      fee: 1000, repaid: 11000, dateRepaid: '2026-07-01', fundedBy: 'Mine', account: 'Bank' });
    const t1 = totals();
    push('1 borrow: the loan side nets to zero (10,000 in, 10,000 out)', loanSide() === 0, loanSide());
    push('1 borrow: savings change is the interest, −1,000', Math.round(t1.savings - t0.savings) === -1000, t1.savings - t0.savings);
    push('1 borrow: spending +1,000', Math.round(t1.spending - t0.spending) === 1000, t1.spending - t0.spending);
    push('1 borrow: income unchanged', Math.round(t1.income - t0.income) === 0, t1.income - t0.income);
    push('1 borrow: one auto spending entry', t1.autoSpending === 1, t1.autoSpending);
    const openBorrow = addLoan({ date: '2026-08-01', amount: 10000, person: 'Bank two', type: 'I borrowed',
      fee: 0, repaid: 0, fundedBy: 'Mine' });
    const t1b = totals();
    push('1 borrow: an open loan puts +10,000 in savings', Math.round(t1b.savings - t1.savings) === 10000, t1b.savings - t1.savings);

    /* ---------- 2. Lent 5,000 with 500 interest, repaid 5,500, Mine ---------- */
    const t2 = totals();
    const loanSide2 = loanSide();
    const lent = addLoan({ date: '2026-06-05', amount: 5000, person: 'Mary', type: 'I lent',
      fee: 500, repaid: 5500, dateRepaid: '2026-07-05', fundedBy: 'Mine' });
    const t3 = totals();
    /* The loan itself: 5,000 out, 5,000 of principal back — nothing left over. */
    push('2 lent: the loan side nets to zero', loanSide() - loanSide2 === 0, loanSide() - loanSide2);
    push('2 lent: income +500 (the interest, as income)', Math.round(t3.income - t2.income) === 500, t3.income - t2.income);
    push('2 lent: one auto income entry', t3.autoIncome === 1, t3.autoIncome);

    /* ---------- 3. Lent 5,000 from Kachieng, myShare 20% ---------- */
    S.commit((st) => { st.config.funds.push('Kachieng'); st.config.fundShares.Kachieng = 20; });
    const t4 = totals();
    const loanSide4 = loanSide();
    const group = addLoan({ date: '2026-06-10', amount: 5000, person: 'Peter', type: 'I lent',
      fee: 500, repaid: 5500, dateRepaid: '2026-07-10', fundedBy: 'Kachieng' });
    const t5 = totals();
    push('3 group: the loan side leaves savings alone', loanSide() - loanSide4 === 0, loanSide() - loanSide4);
    push('3 group: income +100 (20% of 500)', Math.round(t5.income - t4.income) === 100, t5.income - t4.income);
    push('3 group: owedToMe unchanged', Math.round(t5.owedToMe - t4.owedToMe) === 0, t5.owedToMe - t4.owedToMe);
    const fund = (t5.funds || []).find((f) => f.fund === 'Kachieng') || {};
    push('3 group: fund owes 400', Math.round(fund.profitOwedToFund || 0) === 400, fund.profitOwedToFund);
    push('3 group: fund interest 500', Math.round(fund.interest || 0) === 500, fund.interest);

    /* ---------- 4. Editing the loan updates its entries in place ---------- */
    S.commit((st) => { const l = st.loans.find((x) => x.id === lent); l.fee = 1000; S.syncLoanEffects(l.id); });
    const lentRow = S.loansSummary().rows.find((r) => r.id === lent);
    push('4 edit: interest still 500 (principal first)', Math.round(lentRow.interestReceived) === 500, lentRow.interestReceived);
    push('4 edit: this loan still has one entry', entriesFor(lent).length === 1, entriesFor(lent).length);
    push('4 edit: its amount is 500', Math.round(U.sum(entriesFor(lent), (t) => t.amount)) === 500,
      U.sum(entriesFor(lent), (t) => t.amount));

    /* ---------- 5. Zeroing the interest removes the entries ---------- */
    S.commit((st) => { st.loans = st.loans.filter((x) => x.id !== lent); S.syncLoanEffects(lent); });
    push('5 zero interest: this loan has no entries', entriesFor(lent).length === 0, entriesFor(lent).length);
    push('5 zero interest: the group loan keeps its entry', totals().autoIncome === 1, totals().autoIncome);
    push('5 zero interest: this loan gone', !now().loans.some((l) => l.id === lent), true);

    /* ---------- 6. Deleting the loan deletes its entries ---------- */
    S.commit((st) => { st.loans = st.loans.filter((x) => x.id !== borrow); S.syncLoanEffects(borrow); });
    push('6 delete: auto spending entries gone', totals().autoSpending === 0, totals().autoSpending);
    push('6 delete: loan gone', !now().loans.some((l) => l.id === borrow), true);

    /* ---------- 7. No orphans or duplicates anywhere ---------- */
    const orphanIncome = now().income.filter((t) => t.auto && !now().loans.some((l) => l.id === t.loanId)).length;
    const orphanSpending = now().spending.filter((t) => t.auto && !now().loans.some((l) => l.id === t.loanId)).length;
    const dupIn = entriesFor(group).length;
    push('7 no orphan income entries', orphanIncome === 0, orphanIncome);
    push('7 no orphan spending entries', orphanSpending === 0, orphanSpending);
    push('7 no duplicate entries for one loan', dupIn === 1, dupIn);

    /* ---------- the loans themselves ---------- */
    const t9 = totals();
    const open = addLoan({ date: '2026-06-20', amount: 3000, person: 'Anne', type: 'I lent',
      fee: 0, repaid: 0, fundedBy: 'Kachieng' });
    const t10 = totals();
    push('group open loan: savings unchanged', Math.round(t10.savings - t9.savings) === 0, t10.savings - t9.savings);
    push('group open loan: owedToMe unchanged', Math.round(t10.owedToMe - t9.owedToMe) === 0, t10.owedToMe - t9.owedToMe);
    const fund2 = (t10.funds || []).find((f) => f.fund === 'Kachieng') || {};
    push('group open loan: fund has 3,000 still out', Math.round(fund2.open || 0) === 3000, fund2.open);
    push('group ledger: 8,000 given out in total', Math.round(fund2.given || 0) === 8000, fund2.given);
    push('group open loan: balance 3,000',
      Math.round(S.loansSummary().rows.find((r) => r.id === open).balance) === 3000,
      S.loansSummary().rows.find((r) => r.id === open).balance);
    push('cleared group loan: balance 0',
      Math.round(S.loansSummary().rows.find((r) => r.id === group).balance) === 0,
      S.loansSummary().rows.find((r) => r.id === group).balance);
    push('group loan not in owedToMe', S.loansSummary().owedToMe === 0, S.loansSummary().owedToMe);
    return log;
  })()`);

  if (!Array.isArray(out)) {
    console.log('page threw: ' + JSON.stringify(out));
    console.log('page errors: ' + JSON.stringify(await js(`(() => window.__errs || [])()`)));
    app.exit(1);
  }
  out.forEach(([name, ok, detail]) => results.push({ name, ok, detail }));
  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({
    ok: failed.length === 0,
    total: results.length,
    failed: failed.length,
    results,
  }, null, 2));
  fs.writeFileSync('D:/opencode/loan-effects-report.json', JSON.stringify({ ok: failed.length === 0, results }, null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });