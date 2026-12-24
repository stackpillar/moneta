/* Moneta — printing.

   Somebody will want paper: a year-end Statements page for a bank, a loan
   table for a lawyer, the dashboard for a spouse. That has to work on the
   whole page and on one table, on a PC and a phone, without a second app.

   The browser's own print dialog is doing the work. What this module adds is
   the decision about *what* to print: the page in front of you, or one card
   you asked for, rendered as a clean document rather than a screenshot of the
   interface. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;

  /* One hidden host. Whatever is printed goes in there, and the print
     stylesheet shows only it — so nothing else on screen can leak onto the
     page. */
  function host() {
    let root = document.getElementById('printRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'printRoot';
      document.body.appendChild(root);
    }
    return root;
  }

  function stamp(title) {
    const when = U.fmtDate(U.todayISO(), 'long');
    const name = (M.Store && M.Store.get() ? M.Store.get().config.name : '') || '';
    return `<header class="print-head">
        <div><strong>Moneta</strong>${name ? ` · ${U.esc(name)}` : ''}</div>
        <div class="print-sub">${U.esc(title || document.title)} · ${when}</div>
      </header>`;
  }

  /* The whole page as it stands. */
  function page() {
    const content = document.getElementById('content');
    if (!content) return;
    host().innerHTML = `<div class="print-doc">${stamp()}<div class="print-body">${content.innerHTML}</div></div>`;
    document.body.classList.add('printing');
    after();
  }

  /* Generate an Income Statement */
  function incomeStatement() {
    const s = M.Store && M.Store.get ? M.Store.get() : null;
    if (!s) return;
    const currentKey = M.U.currentMonthKey();
    const current = M.Store && M.Store.monthlyStats ? M.Store.monthlyStats(currentKey) : { income: 0, spending: 0, net: 0 };
    const year = currentKey.slice(0, 4);
    const yearIncome = (s.income || []).filter((t) => t.date.slice(0, 4) === year);
    const yearSpending = (s.spending || []).filter((t) => t.date.slice(0, 4) === year);
    const totalIncome = M.U.sum(yearIncome, (t) => t.amount);
    const totalSpending = M.U.sum(yearSpending, (t) => t.amount);
    const net = totalIncome - totalSpending;
    const sourceTotals = {};
    yearIncome.forEach((t) => { sourceTotals[t.source] = (sourceTotals[t.source] || 0) + t.amount; });
    const categoryTotals = {};
    yearSpending.forEach((t) => { categoryTotals[t.category] = (categoryTotals[t.category] || 0) + t.amount; });

    const sourceRows = Object.entries(sourceTotals).map(([name, value]) => `<tr><td>${M.U.esc(name)}</td><td class="num">${M.U.fmtMoney(value)}</td></tr>`).join('');
    const categoryRows = Object.entries(categoryTotals).map(([name, value]) => `<tr><td>${M.U.esc(name)}</td><td class="num">${M.U.fmtMoney(value)}</td></tr>`).join('');

    host().innerHTML = `<div class="print-doc">${stamp('Income Statement')}
      <div class="print-body">
        <h2>Income Statement for ${year}</h2>
        <p style="color: #666; margin-bottom: 1em;">Generated on ${M.U.fmtDate(M.U.todayISO(), 'long')}</p>

        <h3>Income</h3>
        <table class="data-table">
          <thead><tr><th>Source</th><th class="num">Amount</th></tr></thead>
          <tbody>${sourceRows || '<tr><td colspan="2" class="muted">No income entries</td></tr>'}</tbody>
        </table>
        <p class="print-note"><strong>Total Income: </strong><span class="num">${M.U.fmtMoney(totalIncome)}</span></p>

        <h3>Spending</h3>
        <table class="data-table">
          <thead><tr><th>Category</th><th class="num">Amount</th></tr></thead>
          <tbody>${categoryRows || '<tr><td colspan="2" class="muted">No spending entries</td></tr>'}</tbody>
        </table>
        <p class="print-note"><strong>Total Spending: </strong><span class="num amount-neg">${M.U.fmtMoney(totalSpending)}</span></p>

        <hr style="margin: 1.5em 0; border: none; border-top: 1px solid #ddd;">

        <h3>Summary</h3>
        <table class="data-table compact">
          <tr><td>Total Income</td><td class="num">${M.U.fmtMoney(totalIncome)}</td></tr>
          <tr><td>Total Spending</td><td class="num amount-neg">${M.U.fmtMoney(totalSpending)}</td></tr>
          <tr><td><strong>Net Income</strong></td><td class="num ${net >= 0 ? 'amount-pos' : 'amount-neg'}"><strong>${net >= 0 ? '+' : ''}${M.U.fmtMoney(net)}</strong></td></tr>
        </table>
      </div>
    </div>`;
    document.body.classList.add('printing');
    after();
  }

  /* Generate a Balance Sheet with running totals */
  function balanceSheet() {
    const s = M.Store && M.Store.get ? M.Store.get() : null;
    if (!s) return;
    const year = M.U.currentMonthKey().slice(0, 4);
    const bd = M.Store && M.Store.netWorthBreakdown ? M.Store.netWorthBreakdown() : { savings: 0, assets: 0, owedToMe: 0, iOwe: 0, total: 0 };

    host().innerHTML = `<div class="print-doc">${stamp('Balance Sheet')}
      <div class="print-body">
        <h2>Balance Sheet as of ${M.U.fmtDate(M.U.todayISO(), 'long')}</h2>

        <h3>Assets</h3>
        <table class="data-table">
          <thead><tr><th>Account</th><th class="num">Balance</th></tr></thead>
          <tbody>
            <tr><td>Savings Account</td><td class="num amount-pos">${M.U.fmtMoney(bd.savings)}</td></tr>
            <tr><td>Owned Assets</td><td class="num amount-pos">${M.U.fmtMoney(bd.assets)}</td></tr>
          </tbody>
        </table>

        <h3>Liabilities</h3>
        <table class="data-table">
          <thead><tr><th>Account</th><th class="num">Balance</th></tr></thead>
          <tbody>
            <tr><td>Amt owed to me</td><td class="num amount-pos">${M.U.fmtMoney(bd.owedToMe)}</td></tr>
            <tr><td>I owe</td><td class="num amount-neg">${M.U.fmtMoney(bd.iOwe)}</td></tr>
          </tbody>
        </table>

        <hr style="margin: 1.5em 0; border: none; border-top: 1px solid #ddd;">

        <h3>Summary</h3>
        <table class="data-table compact">
          <tr><td>Networth</td><td class="num ${bd.total >= 0 ? 'amount-pos' : 'amount-neg'}"><strong>${M.U.fmtMoney(bd.total)}</strong></td></tr>
        </table>
      </div>
    </div>`;
    document.body.classList.add('printing');
    after();
  }

  /* Generate an Income Statement with running totals */
  function incomeStatement() {
    const s = M.Store && M.Store.get ? M.Store.get() : null;
    if (!s) return;
    const currentKey = M.U.currentMonthKey();
    const current = M.Store && M.Store.monthlyStats ? M.Store.monthlyStats(currentKey) : { income: 0, spending: 0, net: 0 };
    const year = currentKey.slice(0, 4);
    const yearIncome = (s.income || []).filter((t) => t.date.slice(0, 4) === year);
    const yearSpending = (s.spending || []).filter((t) => t.date.slice(0, 4) === year);
    const totalIncome = M.U.sum(yearIncome, (t) => t.amount);
    const totalSpending = M.U.sum(yearSpending, (t) => t.amount);
    const net = totalIncome - totalSpending;
    const sourceTotals = {};
    yearIncome.forEach((t) => { sourceTotals[t.source] = (sourceTotals[t.source] || 0) + t.amount; });
    const categoryTotals = {};
    yearSpending.forEach((t) => { categoryTotals[t.category] = (categoryTotals[t.category] || 0) + t.amount; });

    /* Calculate running totals */
    const runningIncome = yearIncome.sort((a, b) => a.date.localeCompare(b.date)).map((t, i) => ({
      ...t, runningTotal: M.U.sum(yearIncome.slice(0, i + 1), (x) => x.amount)
    }));
    const runningSpending = yearSpending.sort((a, b) => a.date.localeCompare(b.date)).map((t, i) => ({
      ...t, runningTotal: M.U.sum(yearSpending.slice(0, i + 1), (x) => x.amount)
    }));

    const sourceRows = Object.entries(sourceTotals).map(([name, value]) => `<tr><td>${M.U.esc(name)}</td><td class="num">${M.U.fmtMoney(value)}</td></tr>`).join('');
    const categoryRows = Object.entries(categoryTotals).map(([name, value]) => `<tr><td>${M.U.esc(name)}</td><td class="num">${M.U.fmtMoney(value)}</td></tr>`).join('');

    host().innerHTML = `<div class="print-doc">${stamp('Income Statement')}
      <div class="print-body">
        <h2>Income Statement for ${year}</h2>
        <p style="color: #666; margin-bottom: 1em;">Generated on ${M.U.fmtDate(M.U.todayISO(), 'long')}</p>

        <h3>Income</h3>
        <table class="data-table">
          <thead><tr><th>Source</th><th class="num">Amount</th></tr></thead>
          <tbody>${sourceRows || '<tr><td colspan="2" class="muted">No income entries</td></tr>'}</tbody>
        </table>
        <p class="print-note"><strong>Total Income: </strong><span class="num">${M.U.fmtMoney(totalIncome)}</span></p>

        <div class="callout subtle">
          <span class="callout-icon">${M.Icon('trendUp', 14)}</span>
          <div><strong>Running income total</strong><p>${M.U.fmtMoney(M.U.sum(runningIncome, (r) => r.runningTotal))} accumulated across ${runningIncome.length} entries</p></div>
        </div>

        <h3>Spending</h3>
        <table class="data-table">
          <thead><tr><th>Category</th><th class="num">Amount</th></tr></thead>
          <tbody>${categoryRows || '<tr><td colspan="2" class="muted">No spending entries</td></tr>'}</tbody>
        </table>
        <p class="print-note"><strong>Total Spending: </strong><span class="num amount-neg">${M.U.fmtMoney(totalSpending)}</span></p>

        <div class="callout subtle">
          <span class="callout-icon">${M.Icon('spending', 14)}</span>
          <div><strong>Running spending total</strong><p>${M.U.fmtMoney(M.U.sum(runningSpending, (r) => r.runningTotal))} across ${runningSpending.length} entries</p></div>
        </div>

        <hr style="margin: 1.5em 0; border: none; border-top: 1px solid #ddd;">

        <h3>Summary</h3>
        <table class="data-table compact">
          <tr><td>Total Income</td><td class="num">${M.U.fmtMoney(totalIncome)}</td></tr>
          <tr><td>Total Spending</td><td class="num amount-neg">${M.U.fmtMoney(totalSpending)}</td></tr>
          <tr><td><strong>Net Income</strong></td><td class="num ${net >= 0 ? 'amount-pos' : 'amount-neg'}"><strong>${net >= 0 ? '+' : ''}${M.U.fmtMoney(net)}</strong></td></tr>
        </table>
      </div>
    </div>`;
    document.body.classList.add('printing');
    after();
  }

  /* One card, table or section. The node is cloned as-is, so what is on paper
     is exactly what was on screen — including the numbers you selected. */
  function node(el, title) {
    if (!el) return;
    const label = title || (el.querySelector('.card-title, h3, h2') || {}).textContent || 'Section';
    host().innerHTML = `<div class="print-doc">${stamp(label.trim())}<div class="print-body">${el.outerHTML}</div></div>`;
    document.body.classList.add('printing');
    after();
  }

  function after() {
    const done = () => {
      document.body.classList.remove('printing');
      host().innerHTML = '';
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    /* A browser without afterprint would otherwise leave the sheet up. */
    setTimeout(done, 4000);
    try { window.print(); } catch (e) { done(); }
  }

  /* Put the button where the reader already looks. Called after every render,
     because the page rebuilds its own top bar. */
  function mount() {
    /* The sheet is created up front, so nothing has to be built at the moment
       the print dialog is already waiting. */
    host();
    const right = document.querySelector('.topbar-right');
    if (!right || right.querySelector('[data-action="print-page"]')) return;
    const btn = document.createElement('button');
    /* A real button that says "Print" with a printer on it, because a control
       labelled with a document glyph leads people to expect a document. */
    btn.className = 'btn ghost sm print-btn';
    btn.dataset.action = 'print-page';
    btn.title = 'Print this page (Ctrl+P)';
    btn.setAttribute('aria-label', 'Print this page');
    btn.innerHTML = `${M.Icon('printer', 15)}<span class="print-label">Print</span>`;
    right.insertBefore(btn, right.querySelector('.date-pill') || right.firstChild);
  }

  /* Every element marked [data-print] prints itself. A table inside a card
     marks the card, so the heading travels with the numbers. */
  function bind(root) {
    (root || document).querySelectorAll('[data-print]').forEach((el) => {
      if (el.__printBound) return;
      el.__printBound = true;
      el.setAttribute('data-action', el.getAttribute('data-action') || 'print-node');
      const holder = el.closest('.card, section') || el;
      el.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        node(holder, el.getAttribute('data-print'));
      });
    });
    decorate(root);
  }

  /* A print button in the corner of every card, so any section of the app can
     be put on paper without a menu. Added to the live page rather than to
     twenty templates, so it appears everywhere at once. */
  function decorate(root) {
    const scope = root || document;
    scope.querySelectorAll('.card').forEach((card) => {
      if (card.querySelector('.card-print')) return;
      const head = card.querySelector('.card-head');
      if (!head) return;
      const title = (card.querySelector('.card-title') || {}).textContent || 'Section';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-btn sm card-print no-print';
      btn.title = `Print “${title.trim()}”`;
      btn.setAttribute('aria-label', `Print ${title.trim()}`);
      btn.dataset.print = title.trim();
      btn.innerHTML = M.Icon('printer', 14);
      head.appendChild(btn);
    });
    /* Buttons never belong on paper. */
    scope.querySelectorAll('button, .btn, .tabs, .table-toolbar, .search-box, .head-actions')
      .forEach((el) => { if (!el.classList.contains('card-print')) el.classList.add('no-print'); });
  }

  document.addEventListener('click', (e) => {
    const hit = e.target.closest('[data-print]');
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    const holder = hit.closest('.card, section') || hit;
    node(holder, hit.getAttribute('data-print'));
  });

  /* Keyboard, for the PC where that is faster than reaching for the mouse. */
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    if (e.key === 'p' || e.key === 'P') {
      /* Let the browser print the page, but stop the app from also reacting. */
      e.preventDefault();
      page();
      return;
    }
    const keys = {
      b: 'export-json',        /* backup */
      e: 'export-workbook',    /* whole ledger as Excel */
      i: 'open-import',        /* bring a spreadsheet in */
      m: 'toggle-mask',        /* hide the numbers */
      '1': 'print-income-statement', /* Income statement */
      '2': 'print-balance-sheet',     /* Balance sheet */
      '3': 'print-dashboard',     /* Dashboard overview */
      ',': 'open-palette',      /* settings */
    };
    const action = keys[e.key.toLowerCase()];
    if (!action) return;
    e.preventDefault();
    const btn = document.querySelector(`[data-action="${action}"]`);
    if (btn) btn.click();
  });

  M.Print = { page, node, incomeStatement, balanceSheet, mount, bind };
  M.UI && M.UI.action && M.UI.action('print-page', () => page());
  M.UI && M.UI.action && M.UI.action('print-node', (el) => node(el.closest('.card, section') || el, el.getAttribute('data-print')));
  M.UI && M.UI.action && M.UI.action('print-income-statement', () => incomeStatement());
  M.UI && M.UI.action && M.UI.action('print-balance-sheet', () => balanceSheet());
  M.UI && M.UI.action && M.UI.action('print-dashboard', () => {
    const content = document.getElementById('content');
    if (!content) return;
    host().innerHTML = `<div class="print-doc">${stamp('Dashboard')}<div class="print-body">${content.innerHTML}</div></div>`;
    document.body.classList.add('printing');
    after();
  });
})(window.M);