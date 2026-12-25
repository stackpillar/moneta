/* Rewrite the normalize() defaults and emptyData() in assets/store.js so that:
   - a fresh account is a true blank slate (no inherited categories)
   - standalone assets are a first-class list alongside spending-derived ones */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/store.js';
let s = fs.readFileSync(p, 'utf8');

const normalizeStart = s.indexOf('  function normalize(raw) {');
const normalizeEnd = s.indexOf('  let state = null;');
if (normalizeStart < 0 || normalizeEnd < 0) {
  console.error('normalize markers not found', { normalizeStart, normalizeEnd });
  process.exit(1);
}

const normalize = `function normalize(raw) {
    const seed = clone(window.MONETA_SEED || {});
    const source = raw || seed;
    const s = Object.assign({}, seed, source);
    s.config = Object.assign({}, seed.config || {}, source.config || {});
    s.savings = Object.assign({}, seed.savings || {}, source.savings || {});
    s.plan = Object.assign({}, seed.plan || {}, source.plan || {});

    s.config.incomeSources = Array.isArray(s.config.incomeSources) ? s.config.incomeSources.filter(Boolean) : [];
    s.config.accounts = Array.isArray(s.config.accounts) ? s.config.accounts.filter(Boolean) : [];
    s.config.groups = Array.isArray(s.config.groups) ? s.config.groups.filter(Boolean) : [];
    s.config.categories = Array.isArray(s.config.categories) ? s.config.categories.map((c) => ({
      name: String(c.name || '').trim(),
      group: String(c.group || '').trim(),
      budget: Number(c.budget) || 0,
      asset: !!c.asset,
    })).filter((c) => c.name) : [];
    /* Keep the "Other" catch-all for imported and unknown values. */
    if (!s.config.categories.some((c) => c.name === 'Other')) {
      s.config.categories.push({ name: 'Other', group: 'Other', budget: 0, asset: false });
    }
    if (!s.config.groups.includes('Other')) s.config.groups.push('Other');
    if (!s.config.currency) s.config.currency = 'KES';
    if (!s.config.trackingStart) s.config.trackingStart = U.todayISO();
    if (s.config.graceDays == null) s.config.graceDays = 3;

    const seen = new Set();
    const uniqueId = (base, i) => {
      let id = base + (i + 1);
      while (seen.has(id)) id = base + (i + 1) + '-' + Math.random().toString(36).slice(2, 5);
      seen.add(id);
      return id;
    };
    s.income = (Array.isArray(s.income) ? s.income : []).map((t, i) => ({
      id: t.id || uniqueId('i', i), date: t.date || U.todayISO(), amount: Number(t.amount) || 0,
      source: t.source || '', account: t.account || '', notes: t.notes || '',
    }));
    s.spending = (Array.isArray(s.spending) ? s.spending : []).map((t, i) => ({
      id: t.id || uniqueId('s', i), date: t.date || U.todayISO(), amount: Number(t.amount) || 0,
      category: t.category || '', paidTo: t.paidTo || '', account: t.account || '',
      notes: t.notes || '', assetFlag: t.assetFlag || '', assetValue: t.assetValue == null ? null : Number(t.assetValue),
    }));
    s.loans = (Array.isArray(s.loans) ? s.loans : []).map((t, i) => ({
      id: t.id || uniqueId('l', i), date: t.date || U.todayISO(), amount: Number(t.amount) || 0,
      person: t.person || '', type: t.type || 'I lent', dueDate: t.dueDate || '',
      fee: Number(t.fee) || 0, repaid: Number(t.repaid) || 0, dateRepaid: t.dateRepaid || '',
      notes: t.notes || '',
    }));
    /* Assets logged directly, not derived from a spending row. */
    s.assets = (Array.isArray(s.assets) ? s.assets : []).map((t, i) => ({
      id: t.id || uniqueId('a', i), date: t.date || U.todayISO(),
      item: t.item || 'Untitled item', category: t.category || '',
      cost: Number(t.cost) || 0, value: t.value == null ? (Number(t.cost) || 0) : Number(t.value),
      status: t.status === 'Sold' ? 'Sold' : 'Owned', notes: t.notes || '',
      spendingId: t.spendingId || null,
    }));
    return s;
  }

  `;

s = s.slice(0, normalizeStart) + normalize + s.slice(normalizeEnd);

const emptyStart = s.indexOf('  /* A brand-new account');
const emptyEnd = s.indexOf('  function load(username) {');
if (emptyStart < 0 || emptyEnd < 0) {
  console.error('emptyData markers not found', { emptyStart, emptyEnd });
  process.exit(1);
}

const empty = `/* A brand-new account is a genuinely blank slate: no money, no balances,
     no history, and no inherited categories, groups, sources or accounts. The
     owner types their own in, and every value they type is remembered for
     future dropdowns on that account. */
  function emptyData(username) {
    const today = U.todayISO();
    return {
      config: {
        name: '',
        currency: 'KES',
        trackingStart: today,
        graceDays: 3,
        essentials: 0,
        goal: 0,
        incomeSources: [],
        accounts: [],
        groups: [],
        categories: [],
      },
      savings: { openingDate: today, openingBalance: 0 },
      income: [],
      spending: [],
      loans: [],
      assets: [],
      plan: {
        startYear: Number(today.slice(0, 4)),
        income: null, spending: null,
        incomeGrowth: 0, spendingGrowth: 0, returnRate: 0,
      },
    };
  }

  `;

s = s.slice(0, emptyStart) + empty + s.slice(emptyEnd);
fs.writeFileSync(p, s);
console.log('store.js updated');