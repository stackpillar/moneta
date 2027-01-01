/* Moneta — state, persistence and all automatic calculations */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const KEY = 'moneta.v1';
  const clone = (v) => JSON.parse(JSON.stringify(v));

function normalize(raw) {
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
      rollover: !!c.rollover,
    })).filter((c) => c.name) : [];
    /* Keep the "Other" catch-all for imported and unknown values. */
    if (!s.config.categories.some((c) => c.name === 'Other')) {
      s.config.categories.push({ name: 'Other', group: 'Other', budget: 0, asset: false });
    }
    if (!s.config.groups.includes('Other')) s.config.groups.push('Other');
    if (!s.config.currency) s.config.currency = 'KES';
    /* An account created before funds existed has none, and that is fine: the
       only option is then "Mine", which is what every loan was. */
    if (!Array.isArray(s.config.funds)) s.config.funds = [];
    if (!s.config.fundShares || typeof s.config.fundShares !== 'object') s.config.fundShares = {};
    /* The ledger is entered in one currency and read in one. Until someone
       says otherwise, those are the same currency. */
    if (!s.config.baseCurrency) s.config.baseCurrency = s.config.currency;
    if (!s.config.displayCurrency) s.config.displayCurrency = s.config.currency;
    /* A device's country is a guess about where you are, and it must never
       rewrite what money already in the ledger means. It is recorded for the
       dropdown's default — the reading currency is untouched by it. */
    if (!s.config.country && M.Countries && M.Countries.guess()) {
      s.config.country = M.Countries.guess();
    }
    if (!s.config.trackingStart) s.config.trackingStart = U.todayISO();
    if (s.config.graceDays == null) s.config.graceDays = 3;
    /* An account that never finished first-run setup is offered the wizard.
       Existing ledgers (and the workbook data) are considered set up. */
    if (s.config.setupDone == null) {
      const hasData = s.income.length || s.spending.length || s.loans.length
        || s.config.categories.some((c) => c.name !== 'Other')
        || s.config.groups.some((g) => g !== 'Other')
        || s.config.incomeSources.length || s.config.accounts.length;
      s.config.setupDone = !!hasData;
    }

    const seen = new Set();
    const uniqueId = (base, i) => {
      let id = base + (i + 1);
      while (seen.has(id)) id = base + (i + 1) + '-' + Math.random().toString(36).slice(2, 5);
      seen.add(id);
      return id;
    };
    s.income = (Array.isArray(s.income) ? s.income : []).map((t, i) => {
      /* Splits: when present with length > 1, they are the source of truth
         and the entry's top-level category/amount are ignored. */
      const hasSplits = Array.isArray(t.splits) && t.splits.length > 1;
      return {
        id: t.id || uniqueId('i', i), date: t.date || U.todayISO(), amount: Number(t.amount) || 0,
        source: t.source || '', account: t.account || '', notes: t.notes || '',
        /* Written by the loan that produced it, not by hand. Read-only in the
           ledger, and rebuilt whenever that loan changes. */
        auto: !!t.auto, loanId: t.loanId || '',
        /* The currency this entry was typed in. Rows written before entries
           carried their own fall back to the ledger's, which is what they were. */
        currency: String(t.currency || s.config.currency || '').toUpperCase(),
        /* Splits for multi-category income entries */
        ...(hasSplits ? { splits: t.splits.map((s) => ({
          source: s.source || '', account: s.account || '', amount: Number(s.amount) || 0,
          notes: s.notes || '',
        })) } : {}),
      };
    });
    s.spending = (Array.isArray(s.spending) ? s.spending : []).map((t, i) => {
      /* Splits: when present with length > 1, they are the source of truth
         and the entry's top-level category/amount are ignored. */
      const hasSplits = Array.isArray(t.splits) && t.splits.length > 1;
      return {
        id: t.id || uniqueId('s', i), date: t.date || U.todayISO(), amount: Number(t.amount) || 0,
        category: t.category || '', paidTo: t.paidTo || '', account: t.account || '',
        notes: t.notes || '', assetFlag: t.assetFlag || '', assetValue: t.assetValue == null ? null : Number(t.assetValue),
        auto: !!t.auto, loanId: t.loanId || '', payrollId: t.payrollId || '',
        currency: String(t.currency || s.config.currency || '').toUpperCase(),
        /* Splits for multi-category spending entries */
        ...(hasSplits ? { splits: t.splits.map((s) => ({
          category: s.category || '', paidTo: s.paidTo || '', amount: Number(s.amount) || 0,
          notes: s.notes || '',
        })) } : {}),
      };
    });
    s.loans = (Array.isArray(s.loans) ? s.loans : []).map((t, i) => ({
      id: t.id || uniqueId('l', i), date: t.date || U.todayISO(), amount: Number(t.amount) || 0,
      person: t.person || '', type: t.type || 'I lent', dueDate: t.dueDate || '',
      fee: Number(t.fee) || 0, repaid: Number(t.repaid) || 0, dateRepaid: t.dateRepaid || '',
      notes: t.notes || '', account: t.account || '',
      /* Who the money came from: "Mine" is the reader's own pocket, anything
         else is a group fund's. An old backup without the field is personal,
         which is what it always was. */
      fundedBy: String(t.fundedBy || 'Mine').trim() || 'Mine',
      currency: String(t.currency || s.config.currency || '').toUpperCase(),
    }));
    s.assets = (Array.isArray(s.assets) ? s.assets : []).map((t, i) => ({
      id: t.id || uniqueId('a', i), date: t.date || U.todayISO(),
      item: t.item || 'Untitled item', category: t.category || '',
      cost: Number(t.cost) || 0, value: t.value == null ? (Number(t.cost) || 0) : Number(t.value),
      status: t.status === 'Sold' ? 'Sold' : 'Owned', notes: t.notes || '',
      spendingId: t.spendingId || null,
      currency: String(t.currency || s.config.currency || '').toUpperCase(),
    }));
    /* Payroll: people paid on a schedule. Employees carry the amount and
       period; payments record what was actually paid, and for which due
       date. Kept entirely separate from the personal ledger — a wage paid
       is not automatically a spending entry here (the employer may log it
       in Spending too if they wish, as with any other money out). */
    s.payroll = {
      employees: (Array.isArray(s.payroll && s.payroll.employees) ? s.payroll.employees : []).map((t, i) => {
        const payType = ['daily', 'weekly', 'biweekly', 'monthly', 'casual'].includes(t.payType)
          ? t.payType
          : (['weekly', 'biweekly', 'monthly'].includes(t.period) ? t.period : 'monthly');
        const rawAmount = (t.amount === '' || t.amount == null) ? null : Number(t.amount);
        return {
          id: t.id || uniqueId('e', i), name: String(t.name || '').trim(),
          role: String(t.role || ''), phone: String(t.phone || ''),
          /* null amount = the pay varies, so nothing is ever demanded up front. */
          amount: (rawAmount == null || !isFinite(rawAmount) || rawAmount <= 0) ? null : rawAmount,
          payType, period: payType,
          firstDue: t.firstDue || U.todayISO(), account: String(t.account || ''),
          notes: String(t.notes || ''), active: t.active !== false,
          currency: String(t.currency || s.config.currency || '').toUpperCase(),
        };
      }).filter((t) => t.name),
      payments: (Array.isArray(s.payroll && s.payroll.payments) ? s.payroll.payments : []).map((t, i) => ({
        id: t.id || uniqueId('p', i), employeeId: t.employeeId || '',
        employeeName: String(t.employeeName || ''), date: t.date || U.todayISO(),
        amount: Number(t.amount) || 0, dueDate: t.dueDate || '',
        /* Payments recorded before the payment sheet existed settled their
           due date by construction; new rows choose explicitly. */
        settlesDue: t.settlesDue === true || (t.settlesDue !== false && !!t.dueDate),
        complete: !!t.complete,
        periodCovered: String(t.periodCovered || ''),
        method: String(t.method || t.account || ''),
        account: String(t.account || t.method || ''), notes: String(t.notes || ''),
        receipt: String(t.receipt || ''), expenseId: t.expenseId || '',
        currency: String(t.currency || s.config.currency || '').toUpperCase(),
      })),
      attendance: (Array.isArray(s.payroll && s.payroll.attendance) ? s.payroll.attendance : []).map((t, i) => ({
        id: t.id || uniqueId('a', i), employeeId: t.employeeId || '',
        employeeName: String(t.employeeName || ''), date: t.date || U.todayISO(),
        worked: t.worked === true,
      })),
    };
    /* Payments from before payroll expenses were linked get their single
       Spending entry here, once. Idempotent: the payrollId tag is the proof. */
    if (s.payroll.payments.length) {
      if (!s.config.categories.some((c) => c.name === 'Salaries & wages')) {
        s.config.categories.push({
          name: 'Salaries & wages', group: (s.config.groups[0] || 'Other'), budget: 0, asset: false, rollover: false,
        });
      }
      s.payroll.payments.forEach((p) => {
        const existing = s.spending.find((t) => t.payrollId === p.id);
        if (existing) { p.expenseId = existing.id; return; }
        const entry = {
          id: U.uid('s'), date: p.date, amount: Number(p.amount) || 0,
          category: 'Salaries & wages', paidTo: p.employeeName || '',
          account: p.method || p.account || '',
          notes: p.notes ? `Payroll: ${p.notes}` : 'Payroll payment',
          assetFlag: '', assetValue: null, auto: false, loanId: '', payrollId: p.id,
          currency: p.currency || String(s.config.currency || '').toUpperCase(),
        };
        s.spending.push(entry);
        p.expenseId = entry.id;
      });
    }
    /* Projects are private sheets and never feed the personal ledger. */
  s.projects = (Array.isArray(s.projects) ? s.projects : []).map((p) => ({
      id: p.id || uniqueId('p', Math.random()),
      name: String(p.name || 'Sheet').slice(0, 80) || 'Sheet',
      notes: p.notes || '',
      columns: Array.isArray(p.columns) ? p.columns.map((c) => ({
        name: String(c.name || 'Column').slice(0, 40) || 'Column',
        type: ['text', 'amount', 'number', 'date', 'list'].includes(c.type) ? c.type : 'text',
        total: !!c.total,
        options: Array.isArray(c.options) ? c.options.slice(0, 40) : undefined,
      })) : [],
      rows: Array.isArray(p.rows) ? p.rows.map((row) => (Array.isArray(row) ? row.slice() : [])) : [],
      widths: Array.isArray(p.widths) ? p.widths.map((w) => {
        const n = Number(w);
        return isFinite(n) && n >= 64 && n <= 720 ? Math.round(n) : null;
      }) : [],
    }));
    /* Layouts live with the account: rename, edit columns, add your own. */
    const templates = Array.isArray(s.projectTemplates) ? s.projectTemplates.filter((t) => t && t.name) : [];
    s.projectTemplates = templates.length ? templates.map((t) => ({
      id: t.id || U.uid('t'),
      name: String(t.name || 'Layout').slice(0, 60) || 'Layout',
      note: t.note || '',
      columns: Array.isArray(t.columns) ? t.columns.map((c) => ({
        name: String(c.name || 'Column').slice(0, 40) || 'Column',
        type: ['text', 'amount', 'number', 'date', 'list'].includes(c.type) ? c.type : 'text',
        total: !!c.total,
        options: Array.isArray(c.options) ? c.options.slice(0, 40) : undefined,
      })) : [],
    })) : defaultTemplates();
    return s;
  }

  function defaultTemplates() {
    return [
      {
        id: 'chama', name: 'Chama / merry-go-round',
        note: 'Contributions, payouts and balances for a savings group.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Member', type: 'text', total: false },
          { name: 'Contribution in', type: 'amount', total: true },
          { name: 'Payout out', type: 'amount', total: true },
          { name: 'Balance', type: 'amount', total: false },
          { name: 'Note', type: 'text', total: false },
        ],
      },
      {
        id: 'event', name: 'Event / fundraiser',
        note: 'Tickets sold, costs paid and money collected.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Item', type: 'text', total: false },
          { name: 'Type', type: 'list', options: ['Income', 'Expense'], total: false },
          { name: 'Amount', type: 'amount', total: true },
          { name: 'Who paid', type: 'text', total: false },
          { name: 'Receipt?', type: 'list', options: ['Yes', 'No'], total: false },
        ],
      },
      {
        id: 'collection', name: 'Church / mosque collection',
        note: 'Weekly offerings, tithes and building-fund giving.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Fund', type: 'text', total: false },
          { name: 'Offering', type: 'amount', total: true },
          { name: 'Tithe', type: 'amount', total: true },
          { name: 'Building', type: 'amount', total: true },
          { name: 'Counted by', type: 'text', total: false },
        ],
      },
      {
        id: 'budget', name: 'Project budget',
        note: 'Line items, budget versus actual, and who owns each.',
        columns: [
          { name: 'Item', type: 'text', total: false },
          { name: 'Budget', type: 'amount', total: true },
          { name: 'Actual', type: 'amount', total: true },
          { name: 'Variance', type: 'amount', total: true },
          { name: 'Owner', type: 'text', total: false },
          { name: 'Status', type: 'list', options: ['Not started', 'In progress', 'Done'], total: false },
        ],
      },
      {
        id: 'rentals', name: 'Rental / tenancy',
        note: 'Units, rent due, rent paid and arrears.',
        columns: [
          { name: 'Month', type: 'text', total: false },
          { name: 'Unit & tenant', type: 'text', total: false },
          { name: 'Rent due', type: 'amount', total: true },
          { name: 'Rent paid', type: 'amount', total: true },
          { name: 'Arrears', type: 'amount', total: false },
          { name: 'Paid on', type: 'date', total: false },
        ],
      },
      {
        id: 'wifi', name: 'Wifi reseller register',
        note: 'Customers on a wifi plan, what they pay, and who is behind.',
        columns: [
          { name: 'Customer', type: 'text', total: false },
          { name: 'Phone', type: 'text', total: false },
          { name: 'Plan', type: 'list', options: ['Daily', 'Weekly', 'Monthly'], total: false },
          { name: 'Rate', type: 'amount', total: true },
          { name: 'Paid', type: 'amount', total: true },
          { name: 'Balance', type: 'amount', total: true },
          { name: 'Last paid', type: 'date', total: false },
        ],
        rows: [
          ['Achieng Otieno', '07XX XXX XXX', 'Monthly', 3000, 3000, '=D2-E2', '2026-11-02'],
          ['Brian Mwangi', '07XX XXX XXX', 'Monthly', 2500, 1500, '=D3-E3', '2026-11-05'],
          ['Cynthia Wanjiru', '07XX XXX XXX', 'Weekly', 800, 800, '=D4-E4', '2026-11-20'],
        ],
      },
      {
        id: 'trucking', name: 'Trucking trips',
        note: 'Every trip: what it earned, what it burned, what it left.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Vehicle', type: 'text', total: false },
          { name: 'Route', type: 'text', total: false },
          { name: 'Income', type: 'amount', total: true },
          { name: 'Fuel', type: 'amount', total: true },
          { name: 'Driver', type: 'amount', total: true },
          { name: 'Other', type: 'amount', total: true },
          { name: 'Profit', type: 'amount', total: true },
        ],
        rows: [
          ['2026-11-03', 'KDG 123A', 'Mombasa to Nairobi', 95000, 38000, 12000, 4000, '=D2-E2-F2-G2'],
          ['2026-11-09', 'KDG 123A', 'Nairobi to Kisumu', 62000, 24000, 9000, 2500, '=D3-E3-F3-G3'],
        ],
      },
      {
        id: 'loanbook', name: 'Loan book',
        note: 'Who owes what, what it cost, and what is still out.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Borrower', type: 'text', total: false },
          { name: 'Principal', type: 'amount', total: true },
          { name: 'Interest', type: 'amount', total: true },
          { name: 'Due', type: 'date', total: false },
          { name: 'Repaid', type: 'amount', total: true },
          { name: 'Balance', type: 'amount', total: true },
        ],
        rows: [
          ['2026-10-01', 'Example borrower', 10000, 1000, '2026-12-01', 4000, '=C2+D2-F2'],
        ],
      },
      {
        id: 'stock', name: 'Stock and sales',
        note: 'What you bought, what you sold, and the margin on each line.',
        columns: [
          { name: 'Item', type: 'text', total: false },
          { name: 'Qty bought', type: 'number', total: true },
          { name: 'Unit cost', type: 'amount', total: false },
          { name: 'Qty sold', type: 'number', total: true },
          { name: 'Unit price', type: 'amount', total: false },
          { name: 'Sales', type: 'amount', total: true },
          { name: 'Cost', type: 'amount', total: true },
          { name: 'Profit', type: 'amount', total: true },
        ],
        rows: [
          ['Example item', 10, 500, 7, 800, '=D2*E2', '=B2*C2', '=F2-G2'],
        ],
      },
      {
        id: 'sacco', name: 'SACCO / savings club',
        note: 'Deposits, withdrawals and the running balance for each member.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Member', type: 'text', total: false },
          { name: 'Deposit', type: 'amount', total: true },
          { name: 'Withdrawal', type: 'amount', total: true },
          { name: 'Balance', type: 'amount', total: true },
          { name: 'Note', type: 'text', total: false },
        ],
        rows: [
          ['2026-11-01', 'Example member', 5000, 0, '=C2-D2', 'Opening'],
          ['2026-11-15', 'Example member', 2000, 0, '=E2+C3-D3', ''],
        ],
      },
      {
        id: 'fees', name: 'School fees planner',
        note: 'What each learner owes, what has been paid, and when it is due.',
        columns: [
          { name: 'Term', type: 'text', total: false },
          { name: 'Learner', type: 'text', total: false },
          { name: 'Fees due', type: 'amount', total: true },
          { name: 'Paid', type: 'amount', total: true },
          { name: 'Balance', type: 'amount', total: true },
          { name: 'Due date', type: 'date', total: false },
          { name: 'Paid on', type: 'date', total: false },
        ],
        rows: [
          ['Term 1', 'Example learner', 25000, 10000, '=C2-D2', '2027-01-10', '2026-12-05'],
        ],
      },
      {
        id: 'blank', name: 'Blank grid',
        note: 'Start from nothing and add exactly the columns you need.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Description', type: 'text', total: false },
          { name: 'Amount', type: 'amount', total: true },
        ],
      },
      /* A connected workbook, not four tables. Every sheet reads the others
         through formulas, so changing one customer's bill moves their balance,
         their outstanding total and the business's cash in one keystroke.
         Rows are laid out so A1 is the first data cell and the formulas that
         reference them can be read straight off the grid. */
      {
        id: 'biz-linked', name: 'Business book (linked sheets)',
        note: 'Customers, invoices, payments, costs and a live summary — all five sheets read each other.',
        columns: [
          { name: 'Date', type: 'date', total: false },
          { name: 'Description', type: 'text', total: false },
          { name: 'Amount', type: 'amount', total: true },
        ],
      },
    ];
  }

  /* The five sheets of the linked workbook, with their rows already carrying
     the cross-sheet formulas that make them one book. Rows are indexed from
     A1 of the first data row, so B2 = the first row's Amount column. */
  function linkedWorkbook() {
    const money = { name: 'Amount', type: 'amount', total: true };
    const text = (n) => ({ name: n, type: 'text', total: false });
    const date = { name: 'Date', type: 'date', total: false };
    const num = (n) => ({ name: n, type: 'number', total: false });

    const sheet = (name, note, columns, rows) => ({ id: undefined, name, note, columns, rows });

    return [
      sheet('Customers', 'Who you bill. Their balance is what they owe, read from Invoices.', [
        text('Name'), text('Phone'), num('Rate'), text('What for'),
      ], [
        ['Achieng Otieno', '+254 7XX XXX XXX', 15000, 'Wifi reseller'],
        ['Brian Mwangi', '+254 7XX XXX XXX', 12000, 'Monthly data'],
        ['Cynthia Wanjiru', '+254 7XX XXX XXX', 20000, 'Bulk wifi'],
        ['Dennis Kiprop', '+254 7XX XXX XXX', 15000, 'Wifi reseller'],
      ]),

      sheet('Invoices', 'One row per invoice. Balance is what the customer still owes.',
        [date, text('Customer'), money, num('Paid'), { name: 'Balance', type: 'amount', total: true }],
        [
          ['2026-11-02', 'Achieng Otieno', 15000, 5000, '=C2-D2'],
          ['2026-11-05', 'Brian Mwangi', 12000, 12000, '=C3-D3'],
          ['2026-11-11', 'Cynthia Wanjiru', 20000, 0, '=C4-D4'],
          ['2026-11-18', 'Dennis Kiprop', 15000, 10000, '=C5-D5'],
        ]),

      sheet('Payments', 'Money received. Each row points back at the customer it came from.',
        [date, text('Customer'), money],
        [
          ['2026-11-02', 'Achieng Otieno', 5000],
          ['2026-11-06', 'Brian Mwangi', 12000],
          ['2026-11-19', 'Dennis Kiprop', 10000],
        ]),

      sheet('Costs', 'What running the business costs. Total feeds the summary.',
        [date, text('What'), money],
        [
          ['2026-11-01', 'Bandwidth', 22000],
          ['2026-11-04', 'Mast rental', 9000],
          ['2026-11-15', 'Technician', 6000],
          ['2026-11-21', 'Fuel & sundries', 2500],
        ]),

      sheet('Summary', 'The whole book on one screen. Nothing is typed here.',
        [text('Measure'), text('Value')],
        [
          ['Invoiced', '=SUM(Invoices.C2:C5)'],
          ['Collected', '=SUM(Payments.C2:C4)'],
          ['Owed', '=SUM(Invoices.E2:E5)'],
          ['Costs', '=SUM(Costs.C2:C5)'],
          ['Cash in hand', '=Summary.B2-Summary.B5'],
          ['Customers', '=COUNT(Customers.C2:C5)'],
        ]),
    ];
  }

    let state = null;
  let dataKey = null;
  let accountName = null;
  let revision = 0;
  const listeners = new Set();

  const USERS_KEY = 'moneta.users.v1';
  const SESSION_KEY = 'moneta.session.v1';
  const DATA_PREFIX = 'moneta.data.v1.';

  function dataKeyFor(username) {
    return DATA_PREFIX + String(username || '').trim().toLowerCase();
  }

  function isAdminKey(key) {
    return key === dataKeyFor('Admin');
  }

  /* --------------------------------------------------------------- accounts */
  /* Account credentials live in auth.js; this store only opens, normalises and
     persists the ledger that belongs to the signed-in account. */
  function migrateLegacy() {
    try {
      const legacy = readJSON(KEY, null);
      if (legacy && localStorage.getItem(dataKeyFor('Admin')) == null) {
        localStorage.setItem(dataKeyFor('Admin'), JSON.stringify(legacy));
      }
    } catch (e) { /* storage unavailable — keep working in memory */ }
  }

  function currentUser() { return accountName; }

  /* Opens the ledger for a signed-in account. */
  function loadUser(username) {
    accountName = String(username || '').trim() || 'Admin';
    return load(accountName);
  }

/* A brand-new account is a genuinely blank slate: no money, no balances,
     no history, and no inherited categories, groups, sources or accounts. The
     owner types their own in, and every value they type is remembered for
     future dropdowns on that account. */
  /* Starter lists for a new account. They are deliberately ordinary — the point
     is that someone who has not configured anything still has sensible choices
     in every dropdown, and every one of them can be renamed or deleted in
     Settings, or simply overridden by typing a new value in any form. */
  const STARTER_SOURCES = [
    'Salary', 'Business income', 'Freelance / side hustle', 'Commission',
    'Rent received', 'Loan received', 'Gift / family support', 'Refund',
    'Sale of an asset', 'Loan interest', 'Interest', 'Other income',
  ];

  /* Where money lands. The wallets of the chosen country, plus the ones that
     work everywhere — because nobody should have to guess at "M-Pesa" when
     they live somewhere else, and a Kenyan being paid from abroad needs
     PayPal in the same list as M-Pesa. */
  const STARTER_ACCOUNTS = (function () {
    const picked = (M.Countries && M.Store.get && M.Store.get() && M.Store.get().config.country)
      ? M.Countries.wallets(M.Store.get().config.country)
      : (M.Countries ? M.Countries.wallets(M.Countries.guess()) : []);
    return (picked && picked.length ? picked : ['Bank account', 'Mobile money', 'Cash', 'Other']);
  })();

  const STARTER_GROUPS = [
    'Bills & fees', 'Personal & household', 'Transport', 'Health',
    'Family support', 'Staff & helpers', 'Business & projects',
    'Debt & loans', 'Entertainment', 'Other',
  ];

  const STARTER_CATEGORIES = [
    { name: 'Rent / housing', group: 'Bills & fees', asset: false },
    { name: 'Electricity & water', group: 'Bills & fees', asset: false },
    { name: 'Internet & TV', group: 'Bills & fees', asset: false },
    { name: 'Airtime & data', group: 'Bills & fees', asset: false },
    { name: 'Food & groceries', group: 'Personal & household', asset: false },
    { name: 'Clothing & accessories', group: 'Personal & household', asset: false },
    { name: 'Toiletries & household goods', group: 'Personal & household', asset: false },
    { name: 'Fare & fuel', group: 'Transport', asset: false },
    { name: 'Vehicle service', group: 'Transport', asset: false },
    { name: 'Hospital & pharmacy', group: 'Health', asset: false },
    { name: 'Insurance & NHIF', group: 'Health', asset: false },
    { name: 'Family support', group: 'Family support', asset: false },
    { name: 'School fees', group: 'Family support', asset: false },
    { name: 'Salaries & wages', group: 'Staff & helpers', asset: false },
    { name: 'House help', group: 'Staff & helpers', asset: false },
    { name: 'Business supplies', group: 'Business & projects', asset: false },
    { name: 'Project costs', group: 'Business & projects', asset: false },
    { name: 'Loan repayment', group: 'Debt & loans', asset: false },
    { name: 'Loan interest', group: 'Bills & fees', asset: false },
    { name: 'Money lent out', group: 'Debt & loans', asset: false },
    { name: 'Nights out & fun', group: 'Entertainment', asset: false },
    { name: 'Furniture', group: 'Household assets', asset: true },
    { name: 'House decor', group: 'Household assets', asset: true },
    { name: 'Kitchen wares', group: 'Household assets', asset: true },
    { name: 'Electronics & electricals', group: 'Household assets', asset: true },
    { name: 'Emergency', group: 'Other', asset: false },
    { name: 'Other', group: 'Other', asset: false },
  ];

  function emptyData(username) {
    const today = U.todayISO();
    return {
      config: {
        name: '',
        country: '',
        /* Nothing is decided for a brand-new account: it is walked through
           language, country and currency before it can be finished, and a
           typed entry is always stamped with the currency that was chosen at
           the moment it was typed. Anything that needs a currency before then
           falls back to the display default rather than writing one into the
           ledger. */
        currency: '',
        language: '',
        /* baseCurrency is the money that actually moved; displayCurrency is
           what the reader wants to read it in. They start equal. */
        baseCurrency: '',
        displayCurrency: '',
        rateOverrides: {},
        trackingStart: today,
        graceDays: 3,
        essentials: 0,
        goal: 0,
        setupDone: false,
        incomeSources: STARTER_SOURCES.slice(),
        accounts: STARTER_ACCOUNTS.slice(),
        groups: STARTER_GROUPS.slice(),
        /* Group funds a loan can be funded from, and the reader's share of
           each one's interest. A fund with no share takes none. */
        funds: [],
        fundShares: {},
        categories: STARTER_CATEGORIES.map((c) => ({ name: c.name, group: c.group, budget: 0, asset: c.asset })),
      },
      savings: { openingDate: today, openingBalance: 0 },
      income: [],
      spending: [],
      loans: [],
      assets: [],
      projects: [],
      projectTemplates: null,
      plan: {
        startYear: Number(today.slice(0, 4)),
        income: null, spending: null,
        incomeGrowth: 0, spendingGrowth: 0, returnRate: 0,
      },
    };
  }

    /* One-time, and then remembered on the account so it syncs instead of being
     decided again on every device: a loan that predates the fund field keeps
     the meaning it always had. "Sourced from <name> funds" in a note names the
     fund; everything else was personal money. It is idempotent, so a device
     that somehow runs it twice changes nothing the second time. */
  function migrateFunds(s) {
    if (!s || s.config.fundedByMigrated) return { ran: false, changed: [] };
    const changed = [];
    s.loans.forEach((l) => {
      const known = String(l.fundedBy || '').trim();
      /* A loan already pointed at a fund was migrated, or was created after
         the field existed. Either way it is left exactly as it is. */
      if (known && known !== 'Mine') return;
      const named = /sourced from\s+(.+?)\s+funds/i.exec(String(l.notes || ''));
      if (named) {
        l.fundedBy = named[1].trim();
        if (!s.config.funds.includes(l.fundedBy)) s.config.funds.push(l.fundedBy);
        changed.push({ id: l.id, person: l.person, amount: l.amount, fundedBy: l.fundedBy });
      } else {
        l.fundedBy = 'Mine';
      }
    });
    s.config.fundedByMigrated = true;
    /* The two lists the interest entries are written into. An account that
       already has a category of its own keeps it: only a missing one is added,
       so this never renames or reorders what the reader built. */
    if (!(s.config.categories || []).some((c) => c.name === 'Loan interest')) {
      s.config.categories.push({ name: 'Loan interest', group: 'Bills & fees', budget: 0, asset: false });
    }
    if (!(s.config.incomeSources || []).includes('Loan interest')) {
      s.config.incomeSources.push('Loan interest');
    }
    return { ran: true, changed };
  }

  function load(username) {
    accountName = String(username || '').trim() || 'Admin';
    dataKey = dataKeyFor(accountName);
    /* The admin account carries the real ledger, and its source of truth is
       the seed: an empty stored state must never replace it. Only a stored
       state that actually holds entries wins. */
    const real = isAdminKey(dataKey);
    const fresh = real ? null : emptyData(accountName);
    let saved = null;
    try { saved = localStorage.getItem(dataKey); }
    catch (e) { /* storage unavailable — keep working in memory */ }
    let parsed = null;
    if (saved) {
      try { parsed = JSON.parse(saved); } catch (e) { parsed = null; }
    }
    const hasStoredData = parsed && ((parsed.income || []).length || (parsed.spending || []).length
      || (parsed.loans || []).length || (parsed.assets || []).length);
    if (hasStoredData) {
      state = normalize(parsed);
    } else if (real) {
      state = normalize(null);   /* the seed is the ledger */
    } else {
      state = normalize(fresh);
    }
    /* The fund migration runs while the account is opening, and the save right
       after it is what pushes it to the other devices — so it is one change
       that travels, not one decision per device. */
    lastMigration = migrateFunds(state);
    if (lastMigration.ran) console.info('Fund migration applied:', lastMigration.changed);
    save();
    notify();
    return state;
  }

  function save() {
    if (!dataKey) return;
    try { localStorage.setItem(dataKey, JSON.stringify(state)); }
    catch (e) { console.warn('Could not save locally', e); }
  }

  /* Signs out without touching any saved ledger. */
  function clearState() {
    state = null;
    dataKey = null;
    accountName = null;
  }

  /* What the fund migration did the last time an account was opened, so a
     caller can report it without running it again. */
  let lastMigration = { ran: false, changed: [] };
  function migrationReport() { return lastMigration; }

  function notify() {
    revision += 1;
    listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });
  }

  function commit(mutator) {
    if (mutator) mutator(state);
    state = normalize(state);
    save();
    notify();
    return state;
  }

  function reset() {
    state = normalize(null);
    save();
    notify();
    return state;
  }

  function importData(obj) {
    state = normalize(obj);
    /* A ledger arriving from a backup or the cloud may predate the fund field.
       The same one-time rule then applies to it, so an old file never fails and
       never loses the meaning the notes carry. */
    migrateFunds(state);
    /* And its interest entries are rebuilt from its loans, so a pull from
       another device cannot leave this one holding orphaned or missing ones. */
    syncAllLoanEffects();
    save();
    notify();
    return state;
  }

  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  /* ------------------------------------------------------------ lookups */
  function categoryMap(s) {
    const map = {};
    (s || state).config.categories.forEach((c) => { map[c.name] = c.group; });
    return map;
  }

  function groupFor(category, s) {
    const map = categoryMap(s);
    return map[category] || 'Other';
  }

  function categoryInfo(category, s) {
    return (s || state).config.categories.find((c) => c.name === category) || null;
  }

  /* -------------------------------------------------------- month stats */
  function monthlyStats(key, s) {
    const base = monthlyStatsBase(key, s);
    /* Calculate rollover from previous month for categories with rollover enabled */
    const rollover = calculateRollover(key, s);
    return { ...base, rollover };
  }

  /* Internal helper: calculate basic monthly stats without rollover
     Used by both monthlyStats and calculateRollover to avoid circular calls. */
  function monthlyStatsBase(key, s) {
    s = s || state;
    const incomeRows = s.income.filter((t) => t.date.slice(0, 7) === key);
    const spendingRows = s.spending.filter((t) => t.date.slice(0, 7) === key);
    /* Sum amounts from splits if present, otherwise use the entry's amount */
    const income = U.sum(incomeRows, (t) => {
      if (t.splits && t.splits.length > 1) {
        return U.sum(t.splits, (s) => s.amount);
      }
      return M.Rates.displayAmount(t);
    });
    const spending = U.sum(spendingRows, (t) => {
      if (t.splits && t.splits.length > 1) {
        return U.sum(t.splits, (s) => s.amount);
      }
      return M.Rates.displayAmount(t);
    });
    const groups = {};
    s.config.groups.forEach((g) => { groups[g] = 0; });
    spendingRows.forEach((t) => {
      /* If entry has splits, distribute across categories; otherwise use single category */
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((split) => {
          const g = groupFor(split.category || 'Other', s);
          groups[g] = (groups[g] || 0) + split.amount;
        });
      } else {
        const g = groupFor(t.category, s);
        groups[g] = (groups[g] || 0) + t.amount;
      }
    });
    const categories = {};
    spendingRows.forEach((t) => {
      /* If entry has splits, distribute across categories; otherwise use single category */
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((split) => {
          const cat = split.category || 'Other';
          categories[cat] = (categories[cat] || 0) + split.amount;
        });
      } else {
        categories[t.category] = (categories[t.category] || 0) + t.amount;
      }
    });
    /* Loans that are the fund's business are not this month's personal money,
       so the same rule as savings applies: they are left out entirely. */
    const mine = s.loans.filter((l) => !(l.type === 'I lent' && l.fundedBy && l.fundedBy !== 'Mine'));
    const lent = U.sum(mine.filter((l) => l.type === 'I lent' && l.date.slice(0, 7) === key), (l) => M.Rates.displayAmount(l));
    const lentRepaid = U.sum(mine.filter((l) => l.type === 'I lent' && l.dateRepaid && l.dateRepaid.slice(0, 7) === key),
      (l) => Math.min(Number(l.repaid) || 0, Number(l.amount) || 0));
    const borrowed = U.sum(mine.filter((l) => l.type === 'I borrowed' && l.date.slice(0, 7) === key), (l) => M.Rates.displayAmount(l));
    const borrowedRepaid = U.sum(mine.filter((l) => l.type === 'I borrowed' && l.dateRepaid && l.dateRepaid.slice(0, 7) === key),
      (l) => Math.min(Number(l.repaid) || 0, Number(l.amount) || 0));
    const loansNet = -lent + lentRepaid + borrowed - borrowedRepaid;
    return {
      key, income, spending, net: income - spending, savingsRate: income > 0 ? (income - spending) / income : null,
      groups, categories, lent, lentRepaid, borrowed, borrowedRepaid, loansNet,
      cashNet: income - spending + loansNet,
      entries: incomeRows.length + spendingRows.length,
      incomeCount: incomeRows.length, spendingCount: spendingRows.length,
    };
  }

  /* Calculate rollover from categories that have rollover enabled
     The rollover is the unused budget from the previous month for categories
     with rollover: true. This is calculated separately because we need to
     look at past months' spending. */
  function calculateRollover(monthKey, s) {
    s = s || state;
    const prevKey = U.monthKeyAdd(monthKey, -1);
    const prevStats = monthlyStatsBase(prevKey, s);
    const rolloverByCategory = {};
    let totalRollover = 0;
    s.config.categories.forEach((c) => {
      if (!c.rollover || c.budget <= 0) return;
      const spent = prevStats.categories[c.name] || 0;
      const remainder = c.budget - spent;
      if (remainder > 0) {
        rolloverByCategory[c.name] = remainder;
        totalRollover += remainder;
      }
    });
    return { byCategory: rolloverByCategory, total: totalRollover };
  }

  function monthlyStats(key, s) {
    const base = monthlyStatsBase(key, s);
    /* Calculate rollover from previous month for categories with rollover enabled */
    const rollover = calculateRollover(key, s);
    return { ...base, rollover };
  }

  function monthlySeries(n, endKey, s) {
    s = s || state;
    const end = endKey || U.currentMonthKey();
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(monthlyStats(U.monthKeyAdd(end, -i), s));
    return out;
  }

  /* ----------------------------------------------------------- savings */
  function savingsBalance(asOf, s) {
    s = s || state;
    const end = asOf || U.todayISO();
    const start = s.savings.openingDate || '1900-01-01';
    const inRange = (d) => d && d > start && d <= end;
    const inc = U.sum(s.income.filter((t) => inRange(t.date)), (t) => M.Rates.displayAmount(t));
    const spd = U.sum(s.spending.filter((t) => inRange(t.date)), (t) => M.Rates.displayAmount(t));
    let loanNet = 0;
    s.loans.forEach((l) => {
      /* Money lent from a group's pot never touched personal savings. */
      if (l.type === 'I lent' && l.fundedBy && l.fundedBy !== 'Mine') return;
      /* Principal only. Interest is an entry of its own, counted once, so a
         repayment never brings interest into savings and an overpayment can
         never turn into income. */
      const principalPaid = Math.min(Number(l.repaid) || 0, Number(l.amount) || 0);
      if (l.type === 'I lent') {
        if (inRange(l.date)) loanNet -= (Number(l.amount) || 0);
        if (inRange(l.dateRepaid)) loanNet += principalPaid;
      } else {
        if (inRange(l.date)) loanNet += (Number(l.amount) || 0);
        if (inRange(l.dateRepaid)) loanNet -= principalPaid;
      }
    });
    return (Number(s.savings.openingBalance) || 0) + inc - spd + loanNet;
  }

  /* ------------------------------------------------------------- loans */
  function loanComputed(loan, s) {
    s = s || state;
    const today = U.todayISO();
    const amount = Number(loan.amount) || 0;
    const interest = Number(loan.fee) || 0;
    const repaid = Number(loan.repaid) || 0;
    /* Principal is the amount that was handed over, and a repayment pays that
       first: interest is only ever what is left after the principal is whole.
       That is why an overpayment cannot make a balance negative. */
    const principalPaid = Math.min(repaid, amount);
    const balance = Math.max(0, amount - principalPaid);
    const interestReceived = Math.min(Math.max(repaid - amount, 0), interest);
    /* Money lent from a group's pot is the fund's loan, not the reader's, so
       it carries that fact with it and every total can ask. */
    const groupFunded = loan.type === 'I lent' && !!loan.fundedBy && loan.fundedBy !== 'Mine';
    const total = amount + interest;
    const cleared = balance <= 0.005;
    let status = 'Open';
    if (cleared) status = 'Cleared';
    else if (loan.dueDate && loan.dueDate < today) status = 'Overdue';
    else if (loan.dueDate && loan.dueDate <= U.addDaysISO(today, 7)) status = 'Due soon';
    const daysOverdue = !cleared && loan.dueDate && loan.dueDate < today
      ? Math.max(0, U.daysBetween(loan.dueDate, today)) : 0;
    return {
      ...loan, amount, interest, total, principalPaid, interestReceived, balance,
      groupFunded, cleared, status, daysOverdue,
      progress: amount > 0 ? U.clamp(principalPaid / amount, 0, 1) : 0,
    };
  }

  function loansSummary(s) {
    s = s || state;
    const rows = s.loans.map((l) => loanComputed(l, s));
    /* Group-funded loans are the fund's business: they stay on this page, and
       they stay out of everything that adds up to *your* money. */
    const mine = rows.filter((l) => !l.groupFunded);
    const owedToMe = U.sum(mine.filter((l) => l.type === 'I lent' && l.balance > 0), (l) => l.balance);
    const iOwe = U.sum(mine.filter((l) => l.type === 'I borrowed' && l.balance > 0), (l) => l.balance);
    const overdue = mine.filter((l) => l.status === 'Overdue' && l.balance > 0);
    const dueSoon = mine.filter((l) => l.status === 'Due soon' && l.balance > 0);
    return {
      rows, owedToMe, iOwe, overdue, dueSoon,
      overdueCount: overdue.length, dueSoonCount: dueSoon.length,
      openCount: mine.filter((l) => l.balance > 0).length,
      overdueToMe: U.sum(overdue.filter((l) => l.type === 'I lent'), (l) => l.balance),
      overdueIOwe: U.sum(overdue.filter((l) => l.type === 'I borrowed'), (l) => l.balance),
      dueNext7: U.sum(dueSoon, (l) => l.balance),
      /* The fund ledger, by fund, for the People page and the fund filter. */
      funds: fundLedger(rows),
      groupCount: rows.filter((l) => l.groupFunded && l.balance > 0).length,
    };
  }

  /* What each fund is owed and what it has earned, read from the loans
     themselves so it can never drift from the ledger they came from. */
  function fundLedger(rows) {
    const byFund = {};
    rows.filter((l) => l.groupFunded).forEach((l) => {
      const f = byFund[l.fundedBy] = byFund[l.fundedBy] || {
        fund: l.fundedBy, given: 0, repaid: 0, interest: 0, open: 0, loans: 0, owed: 0, share: 0,
      };
      f.given += l.amount;             /* handed out on the fund's behalf */
      f.repaid += l.principalPaid;     /* principal that has come back */
      f.interest += l.interestReceived;
      f.loans += 1;
      if (l.balance > 0) f.open += l.balance;
      /* The fund is still owed the principal that has not come back, and the
         interest that has not been shared out. */
      f.owed += l.balance + (l.interest - l.interestReceived);
    });
    const s = state;
    Object.keys(byFund).forEach((name) => {
      const mine = Number((s && s.config && s.config.fundShares ? s.config.fundShares[name] : 0)) || 0;
      const row = byFund[name];
      row.myShare = mine;
      row.mine = Math.round(row.interest * mine) / 100;
      row.profitOwedToFund = row.interest - row.mine;
    });
    return Object.keys(byFund).map((k) => byFund[k]);
  }

  /* --------------------------------------------------- the loan's own entries
     A loan with interest writes it into the ledger for the reader, because
     interest is real money the app must count: a cost when borrowing, income
     when lending. Those entries are derived, so this one function removes the
     loan's previous ones and rebuilds them from the loan as it stands now.
     Editing, clearing, deleting or zeroing the interest all flow through it,
     so an entry can never be left behind or written twice. */
  function syncLoanEffects(loanId) {
    const s = state;
    if (!s) return { removed: 0, created: 0 };
    /* Every entry this loan ever made, on either side of the ledger. */
    const clear = (list) => list.filter((t) => !(t.auto && t.loanId === loanId));
    const before = {
      spending: s.spending.filter((t) => t.auto && t.loanId === loanId).length,
      income: s.income.filter((t) => t.auto && t.loanId === loanId).length,
    };
    s.spending = clear(s.spending);
    s.income = clear(s.income);
    const loan = s.loans.find((l) => l.id === loanId);
    if (!loan) return { removed: before.spending + before.income, created: 0 };

    const interest = Number(loan.fee) || 0;
    const c = loanComputed(loan, s);
    if (interest <= 0 || c.interestReceived <= 0) {
      return { removed: before.spending + before.income, created: 0 };
    }
    /* The interest lands on the day it was paid, or the day the loan was made
       when no repayment date has been set. */
    const date = (loan.dateRepaid && String(loan.dateRepaid).trim()) || loan.date || U.todayISO();
    const currency = String(loan.currency || s.config.currency || '').toUpperCase();
    let created = 0;

    if (loan.type === 'I borrowed') {
      /* Borrowing: the interest is a cost, counted once, through spending. */
      s.spending.push({
        id: U.uid('s'), date,
        amount: c.interestReceived, category: 'Loan interest',
        paidTo: loan.person || '', account: loan.account || '',
        notes: 'Interest on the loan from ' + (loan.person || 'the lender'),
        assetFlag: '', assetValue: null, currency,
        auto: true, loanId,
      });
      created += 1;
    } else if (!c.groupFunded) {
      /* Lending from your own money: the interest is income. */
      s.income.push({
        id: U.uid('i'), date,
        amount: c.interestReceived, source: 'Loan interest',
        account: loan.account || '',
        notes: 'Interest on the loan to ' + (loan.person || 'the borrower'),
        currency, auto: true, loanId,
      });
      created += 1;
    } else {
      /* Lending from a group's pot: your share is income, the rest stays the
         fund's. The share is read from Settings at the moment of creation, so
         changing it later rebuilds these entries rather than needing a rewrite
         of history. */
      const share = Number((s.config && s.config.fundShares ? s.config.fundShares[loan.fundedBy] : 0)) || 0;
      const mine = Math.round(c.interestReceived * share) / 100;
      if (mine > 0) {
        s.income.push({
          id: U.uid('i'), date,
          amount: mine, source: 'Loan interest',
          account: loan.account || '',
          notes: 'Your ' + share + '% share of the ' + (loan.fundedBy || 'fund') + ' interest on the loan to ' + (loan.person || 'the borrower'),
          currency, auto: true, loanId,
        });
        created += 1;
      }
      /* The fund's part never becomes an entry: it is owed to the fund, and
         the fund ledger reports it. */
    }
    return { removed: before.spending + before.income, created };
  }

  /* Every loan, once. Used after the migration and after a cloud pull, so the
     entries and the loans cannot disagree. */
  function syncAllLoanEffects() {
    const s = state;
    if (!s) return { removed: 0, created: 0 };
    let removed = 0;
    let created = 0;
    s.loans.forEach((l) => {
      const r = syncLoanEffects(l.id);
      removed += r.removed;
      created += r.created;
    });
    return { removed, created };
  }

  /* ------------------------------------------------------------ assets */
  function assetState(t, s) {
    s = s || state;
    if (t.assetFlag === 'Sold') return 'Sold';
    if (t.assetFlag === 'No') return 'None';
    if (t.assetFlag === 'Yes') return 'Owned';
    const info = categoryInfo(t.category, s);
    return info && info.asset ? 'Owned' : 'None';
  }

  function assetsSummary(s) {
    s = s || state;
    const fromSpending = s.spending
      .filter((t) => assetState(t, s) !== 'None')
      .map((t) => {
        const status = assetState(t, s);
        const value = status === 'Sold' ? 0 : (t.assetValue == null ? t.amount : t.assetValue);
        return {
          id: t.id, date: t.date, item: t.paidTo || t.category, category: t.category,
          cost: t.amount, value, status, notes: t.notes,
          gain: value - t.amount, origin: 'Spending',
        };
      });
    const standalone = (s.assets || []).map((a) => ({
      id: a.id, date: a.date, item: a.item, category: a.category,
      cost: a.cost, value: a.status === 'Sold' ? 0 : a.value,
      status: a.status, notes: a.notes,
      gain: (a.status === 'Sold' ? 0 : a.value) - a.cost, origin: 'Logged directly',
    }));
    const items = fromSpending.concat(standalone).sort((a, b) => b.date.localeCompare(a.date));
    const counted = U.sum(items, (i) => i.value);
    const ownedCost = U.sum(items.filter((i) => i.status === 'Owned'), (i) => i.cost);
    const ownedCount = items.filter((i) => i.status === 'Owned').length;
    const byCategory = {};
    items.forEach((i) => { byCategory[i.category] = (byCategory[i.category] || 0) + i.value; });
    return {
      items, counted, ownedCost, gain: counted - ownedCost, ownedCount,
      soldCount: items.filter((i) => i.status === 'Sold').length,
      byCategory,
    };
  }

  /* ---------------------------------------------------------- net worth */
  function netWorth(asOf, s) {
    s = s || state;
    const savings = savingsBalance(asOf, s);
    const assets = assetsSummary(s);
    const loans = loansSummary(s);
    return savings + assets.counted + loans.owedToMe - loans.iOwe;
  }

  function netWorthBreakdown(s) {
    s = s || state;
    const savings = savingsBalance(U.todayISO(), s);
    const assets = assetsSummary(s);
    const loans = loansSummary(s);
    return {
      savings, assets: assets.counted, owedToMe: loans.owedToMe, iOwe: -loans.iOwe,
      total: savings + assets.counted + loans.owedToMe - loans.iOwe,
    };
  }

  /* ------------------------------------------------------- loan clearance */
  /* "When will I be clear?" — the question a loan book should answer and
     never does.

     A loan carries only the running total repaid, not a history of repayments,
     so the pace is inferred from the loans that *did* clear: how much came back
     and over how many months. That average becomes the monthly rate, and every
     open loan's date follows from it. Where there is nothing to infer from, the
     app says so instead of inventing a rate. */
  function loanClearance(s) {
    s = s || state;
    const rows = loansSummary(s).rows;
    const pace = { 'I lent': [], 'I borrowed': [] };
    rows.forEach((l) => {
      if (!l.cleared || !l.date || !l.dateRepaid) return;
      const months = Math.max(1, U.daysBetween(l.date, l.dateRepaid) / 30.44);
      const paid = Number(l.total) || 0;
      if (paid > 0) pace[l.type] = pace[l.type].concat([paid / months]);
    });
    const rateOf = (type) => {
      const list = pace[type] || [];
      return list.length ? U.sum(list, (v) => v) / list.length : null;
    };
    const lent = rateOf('I lent');
    const borrowed = rateOf('I borrowed');
    const open = rows.filter((l) => l.balance > 0).map((l) => {
      const rate = l.type === 'I lent' ? lent : borrowed;
      const months = rate && rate > 0 ? Math.ceil(l.balance / rate) : null;
      return Object.assign({}, l, {
        rate,
        monthsToClear: months,
        clearDate: months != null ? U.addMonthsISO(U.todayISO(), months) : null,
      });
    });
    const dates = open.map((l) => l.clearDate).filter(Boolean).sort();
    return {
      open, lent, borrowed,
      allClearBy: dates.length ? dates[dates.length - 1] : null,
      knownPace: !!(lent || borrowed),
      clearedCount: rows.filter((l) => l.cleared).length,
      totalToComeBack: U.sum(open.filter((l) => l.type === 'I lent'), (l) => l.balance),
      totalToRepay: U.sum(open.filter((l) => l.type === 'I borrowed'), (l) => l.balance),
    };
  }

  /* ---------------------------------------------------------------- goal */
  /* A savings goal is measured on savings alone: the money actually kept
     after spending. A phone, furniture or a car are part of net worth, but
     they are not money you have saved, and money out on loan is not in your
     pocket either — so none of it may fast-forward the goal.

     One function answers this for every screen, so the dashboard, the Savings
     page, the alerts, the 5-year plan and the Excel export cannot drift apart. */
  function goalState(s) {
    s = s || state;
    const goal = Number(s.config.goal) || 0;
    const saved = savingsBalance(U.todayISO(), s);
    const worth = netWorth(U.todayISO(), s);
    return {
      goal,
      saved,
      progress: goal > 0 ? U.clamp(saved / goal, 0, 1) : null,
      remaining: goal > 0 ? Math.max(0, goal - saved) : 0,
      reached: goal > 0 && saved >= goal,
      /* What is still outside the goal: assets, money out on loan, and any
         loan you owe. Present for context, never added to the goal. */
      netWorth: worth,
      outside: worth - saved,
    };
  }

  /* ------------------------------------------------------------- health */
  function health(s) {
    s = s || state;
    const currentKey = U.currentMonthKey();
    const current = monthlyStats(currentKey, s);
    const previous = [];
    for (let i = 1; i <= 6; i++) previous.push(monthlyStats(U.monthKeyAdd(currentKey, -i), s));
    const incomeMonths = previous.filter((m) => m.income > 0);
    const spendingMonths = previous.filter((m) => m.spending > 0);
    const typicalIncome = incomeMonths.length ? U.sum(incomeMonths, (m) => m.income) / incomeMonths.length : 0;
    const typicalSpending = spendingMonths.length ? U.sum(spendingMonths, (m) => m.spending) / spendingMonths.length : 0;
    const savings = savingsBalance(U.todayISO(), s);
    const assets = assetsSummary(s);
    const loans = loansSummary(s);
    const worth = savings + assets.counted + loans.owedToMe - loans.iOwe;
    const goalInfo = goalState(s);
    const goal = goalInfo.goal;
    const goalProgress = goalInfo.progress;
    const lastIncome = s.income.length ? s.income.reduce((a, t) => t.date > a ? t.date : a, '') : '';
    const daysSinceIncome = lastIncome ? U.daysBetween(lastIncome, U.todayISO()) : null;
    const spentSinceLastIncome = lastIncome
      ? U.sum(s.spending.filter((t) => t.date > lastIncome && t.date <= U.todayISO()), (t) => M.Rates.displayAmount(t)) : 0;
    const essentials = Number(s.config.essentials) || 0;
    const essentialsCovered = essentials > 0 ? current.income >= essentials : null;
    const missingDates = s.income.concat(s.spending).filter((t) => !t.date).length;
    const missingCategory = s.spending.filter((t) => !t.category).length;
    const firstIssue = s.spending.find((t) => !t.date || !t.category) || s.income.find((t) => !t.date) || null;
    const dataQuality = missingDates + missingCategory;
    const cushion = typicalSpending > 0 ? savings / typicalSpending : null;
    return {
      current, typicalIncome, typicalSpending, savings, worth, goal, goalProgress,
      goalSaved: goalInfo.saved, goalRemaining: goalInfo.remaining,
      lastIncome, daysSinceIncome, spentSinceLastIncome, essentials, essentialsCovered,
      loans, assets, cushion, dataQuality, missingDates, missingCategory, firstIssueId: firstIssue ? firstIssue.id : '',
      cushionStatus: cushion == null ? 'Set up' : cushion >= 3 ? 'Healthy' : cushion >= 1 ? 'Watch' : 'Low',
      incomeStatus: daysSinceIncome == null ? 'No data' : daysSinceIncome <= 7 ? 'Fresh' : daysSinceIncome <= 14 ? 'Watch' : 'Stale',
      essentialsStatus: essentialsCovered == null ? 'Set up' : essentialsCovered ? 'Covered' : 'Short',
      qualityStatus: dataQuality === 0 ? 'Clean' : 'Fix',
    };
  }

  /* ---------------------------------------------------------- dashboard */
  function dashboardData(s) {
    s = s || state;
    const currentKey = U.currentMonthKey();
    const current = monthlyStats(currentKey, s);
    const prev = monthlyStats(U.monthKeyAdd(currentKey, -1), s);
    const h = health(s);
    const bd = netWorthBreakdown(s);
    const loans = loansSummary(s);
    const year = currentKey.slice(0, 4);
    const yearSpending = s.spending.filter((t) => t.date.slice(0, 4) === year);
    const yearIncome = s.income.filter((t) => t.date.slice(0, 4) === year);
    const groupTotals = {};
    s.config.groups.forEach((g) => { groupTotals[g] = 0; });
    yearSpending.forEach((t) => {
      const g = groupFor(t.category, s);
      groupTotals[g] = (groupTotals[g] || 0) + t.amount;
    });
    const catTotals = {};
    yearSpending.forEach((t) => { catTotals[t.category] = (catTotals[t.category] || 0) + t.amount; });
    const topCategories = Object.entries(catTotals)
      .map(([name, value]) => ({ name, value, group: groupFor(name, s) }))
      .sort((a, b) => b.value - a.value).slice(0, 8);
    const sourceTotals = {};
    yearIncome.forEach((t) => { sourceTotals[t.source] = (sourceTotals[t.source] || 0) + t.amount; });
    const incomeSources = Object.entries(sourceTotals)
      .map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    const dueSoon = loans.rows
      .filter((l) => l.balance > 0 && l.dueDate)
      .sort((a, b) => {
        const rank = { Overdue: 0, 'Due soon': 1, Open: 2, Cleared: 3 };
        return (rank[a.status] - rank[b.status]) || a.dueDate.localeCompare(b.dueDate);
      })
      .slice(0, 6);
    const goalInfo = goalState(s);
    return {
      current, prev, h, bd, loans,
      /* The goal itself, so the dashboard card can show the target and the
         progress without reaching back into the config. */
      goal: goalInfo.goal,
      goalSaved: goalInfo.saved,
      goalRemaining: goalInfo.remaining,
      goalReached: goalInfo.reached,
      netWorth: bd.total,
      savings: bd.savings,
      assets: bd.assets,
      owedToMe: loans.owedToMe,
      iOwe: loans.iOwe,
      incomeDelta: prev.income > 0 ? (current.income - prev.income) / prev.income : null,
      spendingDelta: prev.spending > 0 ? (current.spending - prev.spending) / prev.spending : null,
      netChange: current.net - prev.net,
      savingsChange: current.cashNet,
      goalProgress: goalInfo.progress,
      cushion: h.cushion,
      typicalIncome: h.typicalIncome,
      typicalSpending: h.typicalSpending,
      daysSinceIncome: h.daysSinceIncome,
      spentSinceLastIncome: h.spentSinceLastIncome,
      essentialsCovered: h.essentialsCovered,
      overdueCount: loans.overdueCount,
      dueSoonCount: loans.dueSoonCount,
      monthly: monthlySeries(12, currentKey, s),
      mix: Object.entries(groupTotals).map(([name, value]) => ({ name, value })).filter((x) => x.value > 0),
      topCategories, incomeSources, dueSoon,
      recent: recentTransactions(7, s),
      year,
    };
  }

  function recentTransactions(limit, s) {
    s = s || state;
    const rows = [];
    s.income.forEach((t) => rows.push({
      id: t.id, kind: 'income', date: t.date, amount: t.amount,
      title: t.source || 'Income', subtitle: t.account || 'Money in', notes: t.notes,
    }));
    s.spending.forEach((t) => rows.push({
      id: t.id, kind: 'spending', date: t.date, amount: -t.amount,
      title: t.paidTo || t.category, subtitle: t.category, notes: t.notes,
    }));
    rows.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    return rows.slice(0, limit || rows.length);
  }

  /* ------------------------------------------------------------- yearly */
  function yearlyStats(year, s) {
    s = s || state;
    const months = [];
    for (let m = 1; m <= 12; m++) months.push(monthlyStats(`${year}-${String(m).padStart(2, '0')}`, s));
    const income = U.sum(months, (m) => m.income);
    const spending = U.sum(months, (m) => m.spending);
    const net = income - spending;
    const loansNet = U.sum(months, (m) => m.loansNet);
    const assets = assetsSummary(s);
    const loans = loansSummary(s);
    const endWorth = savingsBalance(`${year}-12-31`, s) + assets.counted + loans.owedToMe - loans.iOwe;
    return {
      year, months, income, spending, net, loansNet,
      savingsRate: income > 0 ? net / income : null,
      entries: U.sum(months, (m) => m.entries),
      endWorth,
    };
  }

  /* -------------------------------------------------------------- daily */
  function dailyStats(key, s) {
    s = s || state;
    const total = U.daysInMonth(key);
    const days = [];
    let runningNet = 0, runningSpend = 0;
    for (let d = 1; d <= total; d++) {
      const date = `${key}-${String(d).padStart(2, '0')}`;
      const income = U.sum(s.income.filter((t) => t.date === date), (t) => M.Rates.displayAmount(t));
      const spending = U.sum(s.spending.filter((t) => t.date === date), (t) => M.Rates.displayAmount(t));
      runningNet += income - spending;
      runningSpend += spending;
      days.push({ date, day: d, weekday: U.weekdayShort(date), income, spending, net: income - spending, runningNet, runningSpend });
    }
    const bestIncome = days.reduce((a, b) => b.income > a.income ? b : a, days[0]);
    const highestSpend = days.reduce((a, b) => b.spending > a.spending ? b : a, days[0]);
    const withSpending = days.filter((d) => d.spending > 0);
    const totalSpending = U.sum(days, (d) => d.spending);
    return {
      key, days, bestIncome, highestSpend,
      daysWithSpending: withSpending.length,
      avgPerSpendingDay: withSpending.length ? totalSpending / withSpending.length : 0,
      totalIncome: U.sum(days, (d) => d.income),
      totalSpending,
      totalNet: U.sum(days, (d) => d.net),
    };
  }

  /* ------------------------------------------------------ people/projects */
  function peopleData(s) {
    s = s || state;
    const wanted = ['Family support', 'Staff & helpers', 'Business & projects'];
    const groups = s.config.groups.filter((g) => wanted.includes(g));
    const extra = wanted.filter((g) => !groups.includes(g));
    const allGroups = groups.concat(extra);
    const monthKey = U.currentMonthKey();
    const year = monthKey.slice(0, 4);
    return allGroups.map((group) => {
      const rows = s.spending.filter((t) => groupFor(t.category, s) === group);
      const byPerson = {};
      rows.forEach((t) => {
        const person = t.paidTo || 'Unspecified';
        const entry = byPerson[person] = byPerson[person] || {
          person, month: 0, year: 0, all: 0, count: 0, lastDate: '',
        };
        entry.all += t.amount;
        entry.count += 1;
        if (t.date.slice(0, 7) === monthKey) entry.month += t.amount;
        if (t.date.slice(0, 4) === year) entry.year += t.amount;
        if (t.date > entry.lastDate) entry.lastDate = t.date;
      });
      const recipients = Object.values(byPerson).sort((a, b) => b.year - a.year || b.all - a.all);
      return {
        group, recipients,
        totalMonth: U.sum(recipients, (r) => r.month),
        totalYear: U.sum(recipients, (r) => r.year),
        totalAll: U.sum(recipients, (r) => r.all),
        count: rows.length,
      };
    });
  }

  /* ---------------------------------------------------------- projection */
  function projection(overrides, s) {
    s = s || state;
    const plan = Object.assign({}, s.plan, overrides || {});
    const currentKey = U.currentMonthKey();
    const currentYear = Number(currentKey.slice(0, 4));
    const startYear = Number(plan.startYear) || currentYear;
    const startKey = `${startYear}-01`;
    const h = health(s);
    const expectedIncome = Number(plan.income) || h.typicalIncome || 0;
    const expectedSpending = Number(plan.spending) || h.typicalSpending || 0;
    const incomeGrowth = Number(plan.incomeGrowth) || 0;
    const spendingGrowth = Number(plan.spendingGrowth) || 0;
    const returnRate = Number(plan.returnRate) || 0;
    const assets = assetsSummary(s);
    const loans = loansSummary(s);
    const nonSavings = assets.counted + loans.owedToMe - loans.iOwe;
    let balance = savingsBalance(U.addDaysISO(U.monthStart(startKey), -1), s);
    /* How far ahead to project: the reader chooses, one to twenty years. It is
       the only number in the plan they ask to change about the plan itself. */
    const years = Math.max(1, Math.min(20, Number(plan.years) || 5));
    const span = years * 12;
    const months = [];
    for (let i = 0; i < span; i++) {
      const key = U.monthKeyAdd(startKey, i);
      const status = key < currentKey ? 'Actual' : key === currentKey ? 'Current' : 'Projected';
      let income, spending, net;
      if (status === 'Projected') {
        const offset = Math.floor(i / 12);
        income = expectedIncome * Math.pow(1 + incomeGrowth, offset);
        spending = expectedSpending * Math.pow(1 + spendingGrowth, offset);
        net = income - spending;
        balance = balance * (1 + returnRate / 12) + net;
      } else {
        const st = monthlyStats(key, s);
        income = st.income; spending = st.spending; net = st.net;
        balance = savingsBalance(U.monthEnd(key), s);
      }
      months.push({
        key, year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)),
        status, income, spending, net, balance, netWorth: balance + nonSavings,
      });
    }
    const projected = months.filter((m) => m.status === 'Projected');
    const totalIncome = U.sum(months, (m) => m.income);
    const totalSpending = U.sum(months, (m) => m.spending);
    const totalSaved = U.sum(months, (m) => m.net);
    const finalNetWorth = months[months.length - 1].netWorth;
    const goal = Number(s.config.goal) || 0;
    /* The goal is reached on savings, not net worth: a projected asset must
       not make the plan look finished. `balance` is the savings balance. */
    const goalMonth = goal > 0 ? months.find((m) => m.balance >= goal) : null;
    const yearly = [];
    months.forEach((m) => {
      let y = yearly.find((x) => x.year === m.year);
      if (!y) {
        y = { year: m.year, income: 0, spending: 0, net: 0, endBalance: 0, endNetWorth: 0, actual: 0, projected: 0 };
        yearly.push(y);
      }
      y.income += m.income; y.spending += m.spending; y.net += m.net;
      y.endBalance = m.balance; y.endNetWorth = m.netWorth;
      if (m.status === 'Projected') y.projected += 1; else y.actual += 1;
    });
    return {
      months, yearly, plan, expectedIncome, expectedSpending,
      incomeGrowth, spendingGrowth, returnRate,
      summary: {
        finalNetWorth, totalSaved, totalIncome, totalSpending,
        savingsRate: totalIncome > 0 ? totalSaved / totalIncome : 0,
        avgMonthlySurplus: projected.length ? U.sum(projected, (m) => m.net) / projected.length : 0,
        goalMonth,
        nonSavings,
        startBalance: months[0].balance,
      },
    };
  }

  /* Remembers a value typed into a form so it appears in future dropdowns.
     Keeps the lists small, alphabetical and free of duplicates. */
  function remember(kind, value) {
    const s = state;
    const clean = String(value == null ? '' : value).trim();
    if (!clean) return;
    const map = { source: 'incomeSources', account: 'accounts', group: 'groups', fund: 'funds' };
    if (kind === 'category') {
      if (!s.config.categories.some((c) => c.name === clean)) {
        s.config.categories.push({ name: clean, group: 'Other', budget: 0, asset: false });
      }
      return;
    }
    const list = map[kind];
    if (!list) return;
    if (!s.config[list].includes(clean)) s.config[list].push(clean);
  }

  function forget(kind, value) {
    const s = state;
    const clean = String(value == null ? '' : value).trim();
    const map = { source: 'incomeSources', account: 'accounts', group: 'groups', fund: 'funds' };
    if (kind === 'category') {
      s.config.categories = s.config.categories.filter((c) => c.name !== clean);
      s.spending.forEach((t) => { if (t.category === clean) t.category = 'Other'; });
      return;
    }
    const list = map[kind];
    if (!list) return;
    s.config[list] = s.config[list].filter((x) => x !== clean);
  }

  /* The linked workbook, as separate sheets a save can hold. Each sheet is a
     project in its own right, so the existing store, sync and export paths
     carry them without anything new to write — and the formulas inside them
     are just cell text. */
  function __linkedWorkbook() {
    return linkedWorkbook().map((s) => ({
      id: U.uid('p'),
      name: s.name,
      notes: s.note,
      columns: s.columns,
      rows: s.rows.map((r) => r.slice()),
    }));
  }

  M.Store = {
    get: () => state,
    commit, reset, importData, subscribe, clearState, remember, forget, migrationReport,
    load, loadUser, migrateLegacy, currentUser, dataKeyFor, emptyData,
    __linkedWorkbook,
    get revision() { return revision; },
    categoryMap, groupFor, categoryInfo,
    monthlyStats, monthlySeries,
    savingsBalance, loanComputed, loansSummary, loanClearance, assetState, assetsSummary,
    syncLoanEffects, syncAllLoanEffects,
    netWorth, netWorthBreakdown, health, dashboardData, recentTransactions,
    goalState,
    yearlyStats, dailyStats, peopleData, projection,
    KEY,
  };
})(window.M);
