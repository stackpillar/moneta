'use strict';
/* Every surface the loan work touches, read back from the running app:
   the loan form's fund choice, the Loans page with its fund tag and filter,
   People & projects with the fund ledger, Money in / out with their
   "from loan" rows, Settings with the fund card, and the two fixed bugs on
   Money flow. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PROFILE = path.join(os.tmpdir(), 'moneta-loanvis-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile('D:/opencode/money-app/index.html');
  await sleep(1500);
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await js(`window.__errs = []; window.addEventListener('error', (e) => { window.__errs.push(String(e.message)); }); true`);
  await js(`window.fetch = () => Promise.reject(new Error('offline loanvis')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]'); if (tab) tab.click();
    const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
    f('authUsername','loanvis'); f('authDisplay','Loan Vis');
    f('authPassword','loan1234'); f('authConfirm','loan1234');
    document.getElementById('authForm').requestSubmit(); return true; })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await js(`(() => {
    M.Store.commit((st) => {
      st.config.setupDone = true;
      st.savings.openingDate = '2026-01-01';
      st.config.funds = ['Kachieng'];
      st.config.fundShares = { Kachieng: 20 };
    });
    return true;
  })()`);
  for (let i = 0; i < 20; i++) {
    if (await js(`!document.querySelector('[data-action="onboarding-skip"]')`).catch(() => true)) break;
    await js(`(() => { const b = document.querySelector('[data-action="onboarding-skip"]'); if (b) b.click(); return true; })()`);
    await sleep(150);
  }

  /* Seed the ledger: one borrowed loan with interest, one personal lent loan,
     and two from the Kachieng fund. */
  const seeded = await js(`(() => {
    const S = M.Store, U = M.U;
    const add = (loan) => {
      const rec = Object.assign({ id: U.uid('l') }, loan);
      S.commit((st) => { st.loans.push(rec); });
      S.syncLoanEffects(rec.id);
    };
    add({ date: '2026-06-01', amount: 10000, person: 'Equity Bank', type: 'I borrowed',
      fee: 1000, repaid: 11000, dateRepaid: '2026-07-01', fundedBy: 'Mine', account: 'Bank' });
    add({ date: '2026-06-05', amount: 5000, person: 'Mary Wanjiku', type: 'I lent',
      fee: 500, repaid: 5500, dateRepaid: '2026-07-05', fundedBy: 'Mine' });
    add({ date: '2026-06-10', amount: 5000, person: 'Peter Kamau', type: 'I lent',
      fee: 500, repaid: 5500, dateRepaid: '2026-07-10', fundedBy: 'Kachieng' });
    add({ date: '2026-06-20', amount: 3000, person: 'Anne Achieng', type: 'I lent',
      fee: 0, repaid: 0, dueDate: '2026-08-01', fundedBy: 'Kachieng' });
    return { loans: S.get().loans.length };
  })()`);

  /* Each page: go there, give it a moment, then read the text. */
  const readPage = async (route) => {
    await js(`(() => { location.hash = ${JSON.stringify('#/' + route)}; return true; })()`);
    await sleep(900);
    return js(`(() => {
      const c = document.getElementById('content');
      return c ? (c.innerText || '') : '';
    })()`);
  };
  const countRows = async (sel, filter) => js(`(() => {
    const rows = [...document.querySelectorAll(${JSON.stringify(sel)})];
    ${filter ? `return rows.filter((tr) => ${filter}).length;` : 'return rows.length;'}
  })()`);
  const rowNames = async (sel) => js(`(() => [...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent.trim()))()`);

  const out = { seeded };
  out.loans = await readPage('loans');
  out.fundTags = await rowNames('.cell-fund');
  out.fundFilterExists = await js(`!!document.querySelector('[data-action="set-loan-fund"]')`);
  out.fundFilterOptions = await js(`(() => {
    const p = document.querySelector('[data-action="set-loan-fund"]');
    return p ? [...p.options].map((o) => o.value) : [];
  })()`);
  /* Filter to the fund: only its two loans should remain. */
  const filtered = await js(`(() => {
    const p = document.querySelector('[data-action="set-loan-fund"]');
    if (!p) return null;
    p.value = 'Kachieng';
    p.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(400);
  out.filteredCount = await countRows('#loanRows tr');
  out.filteredNames = await rowNames('#loanRows .cell-main');

  out.people = await readPage('people');
  out.fundRows = await js(`(() => [...document.querySelectorAll('.fund-row')]
    .map((e) => e.innerText.split(String.fromCharCode(10)).join(' | ')))()`);

  out.income = await readPage('income');
  out.spending = await readPage('spending');
  await sleep(500);
  out.autoIncomeRows = await countRows('#incomeRows tr', "/from loan/i.test(tr.innerText)");
  out.autoSpendingRows = await countRows('#spendingRows tr', "/from loan/i.test(tr.innerText)");

  out.settings = await readPage('settings');
  await sleep(600);
  out.settingsFundCard = await js(`(() => {
    const cards = [...document.querySelectorAll('#content .card')];
    const card = cards.find((c) => /Group funds/.test(c.innerText || ''));
    if (!card) return null;
    const shares = [...card.querySelectorAll('.fund-share-input')].map((i) => ({
      fund: i.dataset.fund, value: i.value,
    }));
    return {
      exists: true,
      shareInputs: shares,
      chips: [...card.querySelectorAll('.chip')].map((c) => c.textContent.trim()),
      hasNote: /share of the interest a fund/.test(card.innerText || ''),
    };
  })()`);
  out.settingsHasFunds = !!(out.settingsFundCard && out.settingsFundCard.exists);
  out.settingsHasShare = !!(out.settingsFundCard && out.settingsFundCard.shareInputs.length);

  out.flow = await readPage('flow');
  const flow = String(out.flow || '');
  out.flowHasUndefined = /undefined/.test(flow);
  out.flowPaceLine = (flow.split('\n').find((l) => /vs earlier/.test(l)) || '').trim();
  out.flowAverages = flow.split('\n').filter((l) => /avg/.test(l)).slice(0, 3);

  /* The loan form's fund choice. */
  await js(`(() => { if (M.PH && M.PH.openEntry) M.PH.openEntry('loan'); return true; })()`);
  await sleep(700);
  out.formFundOptions = await js(`(() => {
    const modal = document.querySelector('#modalRoot .modal');
    const picker = modal && modal.querySelector('[name="fundedBy"]');
    if (!picker) return [];
    const list = document.getElementById(picker.getAttribute('list'));
    return list ? [...list.querySelectorAll('option')].map((o) => o.value) : [];
  })()`);
  out.formFundDefault = await js(`(() => {
    const modal = document.querySelector('#modalRoot .modal');
    const picker = modal && modal.querySelector('[name="fundedBy"]');
    return picker ? picker.value : null;
  })()`);

  const errs = await js(`(() => window.__errs || [])()`);
  fs.writeFileSync('D:/opencode/loan-visual.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify({
    seeded, fundTags: out.fundTags, fundFilterExists: out.fundFilterExists,
    fundFilterOptions: out.fundFilterOptions, filteredCount: out.filteredCount,
    filteredNames: out.filteredNames, fundRows: out.fundRows,
    autoIncomeRows: out.autoIncomeRows, autoSpendingRows: out.autoSpendingRows,
    settingsHasFunds: out.settingsHasFunds, settingsHasShare: out.settingsHasShare,
    flowHasUndefined: out.flowHasUndefined, flowPaceLine: out.flowPaceLine,
    flowAverages: out.flowAverages, formFundOptions: out.formFundOptions,
    formFundDefault: out.formFundDefault, pageErrors: errs,
  }, null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });