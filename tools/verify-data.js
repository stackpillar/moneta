/* Verifies the real account's data, straight from the source of truth. */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'assets', 'seed.js'), 'utf8');

/* Evaluate the seed on its own, in this process. */
const sandbox = { window: {} };
const fn = new Function('window', src + '\nreturn window.MONETA_SEED;');
const seed = fn(sandbox.window);

const list = (a) => (Array.isArray(a) ? a : []);
const count = (a) => list(a).length;
const sum = (a, pick) => list(a).reduce((t, x) => t + (pick ? pick(x) : x), 0);

const income = list(seed.income);
const spending = list(seed.spending);
const loans = list(seed.loans);
const assets = list(seed.assets);
const projects = list(seed.projects);

const out = {
  counts: {
    income: income.length,
    spending: spending.length,
    loans: loans.length,
    assets: assets.length,
    projects: projects.length,
  },
  money: {
    incomeTotal: sum(income, (t) => Number(t.amount) || 0),
    spendingTotal: sum(spending, (t) => Number(t.amount) || 0),
    loanLent: sum(loans.filter((l) => l.type === 'I lent'), (l) => Number(l.amount) || 0),
    loanBorrowed: sum(loans.filter((l) => l.type === 'I borrowed'), (l) => Number(l.amount) || 0),
    assetValue: sum(assets, (a) => Number(a.value != null ? a.value : a.cost) || 0),
    savingsOpening: Number((seed.savings || {}).openingBalance) || 0,
  },
  spans: {
    incomeFrom: income.map((t) => t.date).sort()[0] || null,
    incomeTo: income.map((t) => t.date).sort().pop() || null,
    spendingFrom: spending.map((t) => t.date).sort()[0] || null,
    spendingTo: spending.map((t) => t.date).sort().pop() || null,
    oldestLoan: loans.map((l) => l.date).sort()[0] || null,
  },
  config: {
    name: seed.config.name,
    currency: seed.config.currency,
    goal: seed.config.goal,
    essentials: seed.config.essentials,
    categories: count(seed.config.categories),
    sources: count(seed.config.incomeSources),
    accounts: count(seed.config.accounts),
    groups: count(seed.config.groups),
    sourceNames: seed.config.incomeSources,
    accountNames: seed.config.accounts,
  },
  people: Array.from(new Set(loans.map((l) => l.person).filter(Boolean))),
  /* The net worth the dashboard has always shown. */
  netWorth:
    (Number(seed.savings.openingBalance) || 0)
    + sum(income, (t) => Number(t.amount) || 0)
    - sum(spending, (t) => Number(t.amount) || 0)
    + sum(assets, (a) => Number(a.value != null ? a.value : a.cost) || 0)
    + sum(loans.filter((l) => l.type === 'I lent'), (l) => (Number(l.amount) || 0) - (Number(l.repaid) || 0))
    - sum(loans.filter((l) => l.type === 'I borrowed'), (l) => (Number(l.amount) || 0) - (Number(l.repaid) || 0)),
};

/* A dated fingerprint, so any future run is comparable to this one. */
const crypto = require('crypto');
const digest = crypto.createHash('sha256')
  .update(JSON.stringify(seed))
  .digest('hex')
  .slice(0, 16);
out.fingerprint = digest;

console.log(JSON.stringify(out, null, 2));

/* And the raw rows, written out so nothing depends on this app running. */
const dump = {
  income, spending, loans, assets,
  savings: seed.savings, plan: seed.plan,
  config: seed.config,
};
const target = path.join(ROOT, 'data');
fs.mkdirSync(target, { recursive: true });
fs.writeFileSync(path.join(target, 'recovered-ledger.json'), JSON.stringify(dump, null, 2));
console.log('\nWrote ' + path.join(target, 'recovered-ledger.json')
  + ' (' + Math.round(fs.statSync(path.join(target, 'recovered-ledger.json')).size / 1024) + ' KB)');