/* Moneta — loans and assets pages */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, C = M.Charts, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;

  /* =================================================================== loans */
  /* The search text belongs to this page, not to UI.state.filters: a loan a
     notification or the palette links to must never arrive already filtered
     out by words typed on an earlier visit. Each fresh page render (a
     navigation, a refresh, a deep link) starts unfiltered — unless the deep
     link itself carries the words, as a People row's q= does — see
     M.Pages.loans below, where the text is seeded as the page is built. */
  let loanSearch = '';

  function filteredLoans() {
    const f = UI.state.filters.loans;
    const q = loanSearch.toLowerCase();
    let rows = S.loansSummary().rows.slice();
    if (f.tab === 'open') rows = rows.filter((l) => l.balance > 0);
    if (f.tab === 'overdue') rows = rows.filter((l) => l.status === 'Overdue');
    if (f.tab === 'due') rows = rows.filter((l) => l.status === 'Due soon');
    if (f.tab === 'cleared') rows = rows.filter((l) => l.cleared);
    /* "All funds" is the default; picking one shows only what it paid for. */
    const fund = f.fund || 'all';
    if (fund === 'mine') rows = rows.filter((l) => !l.groupFunded);
    else if (fund !== 'all') rows = rows.filter((l) => l.groupFunded && l.fundedBy === fund);
    if (q) rows = rows.filter((l) => [l.person, l.type, l.notes, l.receipt, l.account, l.dueDate, l.status, l.amount, l.balance, U.fmtMoney(l.amount), U.fmtMoney(l.balance), l.fundedBy].join(' ').toLowerCase().includes(q));
    /* Sorting is a reading order, not a filter: every row stays in the DOM
       whichever way round they are painted, so a deep link to one loan
       lands the same under any sort. Open-ended due dates sort last because
       '9999' is later than any real date. */
    const byNewest = (a, b) => (b.date || '').localeCompare(a.date || '');
    const byDue = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
    return rows.sort((a, b) => {
      switch (f.sort || 'urgency') {
        case 'due':
          return byDue(a, b) || byNewest(a, b);
        case 'amount-desc':
          return (b.balance - a.balance) || byDue(a, b) || byNewest(a, b);
        case 'amount-asc':
          return (a.balance - b.balance) || byDue(a, b) || byNewest(a, b);
        case 'newest':
          return byNewest(a, b);
        default: {
          const rank = { Overdue: 0, 'Due soon': 1, Open: 2, Cleared: 3 };
          return (rank[a.status] - rank[b.status]) || byDue(a, b) || byNewest(a, b);
        }
      }
    });
  }

  function loanRow(l) {
    /* A loan from a group's pot says so on the row, because it is the one kind
       that is not the reader's own money. */
    const fundTag = l.groupFunded
      ? `<span class="cell-fund" title="Funded by ${U.esc(l.fundedBy)} — outside your personal totals">${I('users', 11)} ${U.esc(l.fundedBy)}</span>`
      : '';
    return `<tr data-entity-id="${U.esc(l.id)}">
      <td><div class="cell-main">${U.esc(l.person)} ${fundTag}</div><div class="cell-sub">${l.notes ? U.esc(l.notes) : U.fmtDate(l.date, 'short')}</div></td>
      <td>${PH.badge(l.type, l.type === 'I lent' ? 'teal' : 'orange')}</td>
      <td class="num">${money(l.amount)}${l.interest ? `<div class="cell-sub">+ ${money(l.interest)} ${l.interestReceived
          ? M.I18n.say('interest') : M.I18n.say('interest due')}</div>` : ''}</td>
      <td class="num"><strong>${money(l.balance)}</strong>${UI.progress(l.progress, 'teal')}<span class="cell-sub">${U.pct(l.progress, 0)} repaid</span></td>
      <td class="num">${l.dueDate ? U.fmtDate(l.dueDate, 'short') : '—'}${l.daysOverdue ? `<div class="cell-sub danger-text">${l.daysOverdue} days late</div>` : ''}</td>
      <td>${PH.status(l.status)}</td>
      <td class="receipt-cell">${l.receipt ? `<button class="btn ghost sm receipt-badge" title="Receipt: ${U.esc(l.receipt)}">${M.Icon('receipt', 14)} ${U.shorten(l.receipt, 20)}</button>` : '—'}</td>
      <td><div class="row-actions">
        <button class="icon-btn sm" data-action="view-loan" data-id="${U.esc(l.id)}" title="View loan history">${I('eye', 15)}</button>
        <button class="icon-btn sm" data-action="repay-loan" data-id="${U.esc(l.id)}" title="Record repayment">${I('check', 15)}</button>
        <button class="icon-btn sm" data-action="edit-loan" data-id="${U.esc(l.id)}" title="Edit">${I('edit', 15)}</button>
        <button class="icon-btn sm danger" data-action="delete-loan" data-id="${U.esc(l.id)}" title="Delete">${I('trash', 15)}</button>
      </div></td>
    </tr>`;
  }

  /* Only shown when a fund actually exists: an account with no funds has
     nothing to choose between, and an empty dropdown is just noise. */
  function fundPicker() {
    const funds = (S.get().config.funds || []).filter((x) => x && x !== 'Mine');
    if (!funds.length) return '';
    const cur = UI.state.filters.loans.fund || 'all';
    const opts = [['all', 'All funds'], ['mine', 'My own money']]
      .concat(funds.map((f) => [f, f]));
    return `<select class="input sm" data-action="set-loan-fund" aria-label="Filter by fund">
      ${opts.map(([v, label]) => `<option value="${U.esc(v)}"${v === cur ? ' selected' : ''}>${U.esc(label)}</option>`).join('')}
    </select>`;
  }

  UI.action('set-loan-fund', (el) => {
    UI.state.filters.loans.fund = el.value;
    renderLoanRows();
    /* The picker is rebuilt with the page, so the choice has to survive the
       redraw the same way the search text does. */
    const picker = document.querySelector('[data-action="set-loan-fund"]');
    if (picker) picker.value = el.value;
  });

  /* The reading order is the reader's to pick, and it is kept with the other
     loans filters so it survives leaving the page and coming back. */
  const LOAN_SORTS = [
    ['urgency', 'Urgency'],
    ['due', 'Due date'],
    ['amount-desc', 'Largest balance'],
    ['amount-asc', 'Smallest balance'],
    ['newest', 'Newest first'],
  ];

  function loanSortPicker() {
    const cur = UI.state.filters.loans.sort || 'urgency';
    return `<select class="select" id="loanSort" data-action="set-loan-sort" aria-label="Sort loans">
      ${LOAN_SORTS.map(([v, label]) => `<option value="${U.esc(v)}"${v === cur ? ' selected' : ''}>${U.esc(label)}</option>`).join('')}
    </select>`;
  }

  /* Repainting the rows alone (never a full refresh) keeps the page-local
     search text alive while the order changes under it. */
  function applyLoanSort(value) {
    UI.state.filters.loans.sort = value;
    renderLoanRows();
    /* The picker is rebuilt with the page, so the choice has to survive the
       redraw the same way the search text does. */
    const picker = document.querySelector('[data-action="set-loan-sort"]');
    if (picker) picker.value = value;
  }

  UI.action('set-loan-sort', (el) => applyLoanSort(el.value));

  function renderLoanRows() {
    const rows = filteredLoans();
    const body = document.getElementById('loanRows');
    const foot = document.getElementById('loanFooter');
    if (!body) return;
    body.innerHTML = rows.length ? rows.map(loanRow).join('')
      : loanSearch.trim()
        ? PH.tableEmpty(7, 'No loans match', 'No loan matches that search. Try different words, or clear it to see every loan.', '<button class="btn ghost sm" data-action="clear-loan-filters">Clear filters</button>')
        : PH.tableEmpty(7, 'No loans in this view', 'Try another tab or clear the search.', '<button class="btn ghost sm" data-action="clear-loan-filters">Clear filters</button>');
    if (foot) foot.innerHTML = `<span>Showing <strong>${rows.length}</strong> loans</span><span>Open balance <strong>${money(U.sum(rows.filter((l) => l.balance > 0), (l) => l.balance))}</strong></span>`;
    document.querySelectorAll('[data-loan-tab]').forEach((el) => el.classList.toggle('active', el.dataset.loanTab === UI.state.filters.loans.tab));
  }

  M.Pages.loans = function () {
    /* A fresh page instance starts unfiltered, so a deep link to a loan
       always finds it (see loanSearch above) — except a q= deep link, which
       a People row sends with the person's name already in it. Ordinary
       navigation and loan= links carry no q, so they start unfiltered. */
    loanSearch = String((UI.state.query || {}).q || '');
    const deepStatus = ((UI.state.query || {}).status || '').toLowerCase();
    if (['overdue', 'due', 'open', 'cleared', 'all'].includes(deepStatus)) UI.state.filters.loans.tab = deepStatus;
    const sum = S.loansSummary();
    const clear = S.loanClearance();
    const clearanceBody = !clear.knownPace
      ? `<div class="callout subtle">
          <span class="callout-icon">${I('info', 18)}</span>
          <div><strong>No pace to project from yet.</strong><p>Clear one loan with a repayment date and Moneta reads how long it took, then projects the rest from that.</p></div>
        </div>`
      : `<div class="kpi-grid four" style="margin-bottom:14px">
          ${UI.kpi({ label: 'Everything clear by', value: clear.allClearBy ? U.monthLabel(clear.allClearBy.slice(0, 7), true) : 'Nothing open', icon: 'target', tone: 'purple', foot: `<span class="kpi-sub">${clear.open.length} loan${clear.open.length === 1 ? '' : 's'} still open</span>` })}
          ${UI.kpi({ label: 'Money coming back', value: money(clear.totalToComeBack), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">People still owe you</span>` })}
          ${UI.kpi({ label: 'Money to repay', value: money(clear.totalToRepay), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">You still owe</span>` })}
          ${UI.kpi({ label: 'Repayment pace', value: money(Math.max(clear.lent || 0, clear.borrowed || 0)) + '/mo', icon: 'wallet', tone: 'teal', foot: `<span class="kpi-sub">Read from cleared loans</span>` })}
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Person</th><th>Type</th><th class="num">Balance</th><th class="num">Cleared in</th><th>Projected date</th></tr></thead>
          <tbody>${clear.open.map((l) => `<tr>
            <td><div class="cell-main">${U.esc(l.person || '—')}</div><div class="cell-sub">${l.status}</div></td>
            <td>${U.esc(l.type)}</td>
            <td class="num">${money(l.balance)}</td>
            <td class="num">${l.monthsToClear == null ? '—' : l.monthsToClear + ' month' + (l.monthsToClear === 1 ? '' : 's')}</td>
            <td>${l.clearDate ? U.fmtDate(l.clearDate, 'month') : 'No pace yet'}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        <p class="form-note">Each row assumes the balance keeps moving at the rate that person's cleared loans moved at. Add a repayment date when a loan clears and the projection gets sharper.</p>`;
    const tabs = [
      { id: 'all', label: 'All', count: sum.rows.length },
      { id: 'open', label: 'Open', count: sum.openCount },
      { id: 'overdue', label: 'Overdue', count: sum.overdueCount },
      { id: 'due', label: 'Due soon', count: sum.dueSoonCount },
      { id: 'cleared', label: 'Cleared', count: sum.rows.filter((l) => l.cleared).length },
    ];

    const html = `
      ${UI.pageHead({
        eyebrow: 'COMMITMENTS', title: 'Loans',
        subtitle: 'Money you lent or borrowed — balances, due dates and repayments calculate themselves.',
        actions: `${UI.downloadMenu('loans')}
          <button class="btn primary" data-action="add-loan">${I('plus', 16)} Add loan</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Owed to me', value: money(sum.owedToMe), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">${sum.rows.filter((l) => l.type === 'I lent' && l.balance > 0).length} open loans</span>` })}
        ${UI.kpi({ label: 'I owe', value: money(sum.iOwe), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">${sum.rows.filter((l) => l.type === 'I borrowed' && l.balance > 0).length} open loans</span>` })}
        ${UI.kpi({ label: 'Overdue', value: String(sum.overdueCount), icon: 'alert', tone: 'red', foot: `<span class="kpi-sub">${money(sum.overdueToMe + sum.overdueIOwe)} in overdue balances</span>` })}
        ${UI.kpi({ label: 'Due in next 7 days', value: money(sum.dueNext7), icon: 'calendarDays', tone: 'purple', foot: `<span class="kpi-sub">${sum.dueSoonCount} loan${sum.dueSoonCount === 1 ? '' : 's'} coming up</span>` })}
      </div>

      ${UI.card({
        title: 'When will this be clear?', sub: 'Projected from the pace your cleared loans actually moved at',
        actions: `<span class="card-pill">${I('trendUp', 14)} ${clear.clearedCount} cleared loans read</span>`,
        body: clearanceBody,
      })}

      ${UI.card({
        title: 'Loan book', sub: 'Sorted by urgency — overdue first',
        actions: fundPicker(),
        body: `<div class="table-toolbar">
          <div class="tabs">${tabs.map((t) => `<button class="tab" data-action="set-loan-tab" data-loan-tab="${t.id}" data-tab="${t.id}">${t.label}<span>${t.count}</span></button>`).join('')}</div>
          <span class="toolbar-spacer"></span>
          ${loanSortPicker()}
          <div class="search-box">${I('search', 16)}<input id="loanSearch" data-search placeholder="Search loans…" value="${U.esc(loanSearch)}"></div>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Person</th><th>Type</th><th class="num">Amount</th><th class="num">Balance</th><th class="num">Due</th><th>Status</th><th></th></tr></thead>
          <tbody id="loanRows"></tbody>
        </table></div>
        <div class="table-foot" id="loanFooter"></div>`,
      })}

      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>One row per loan.</strong><p>Choose “I lent” when someone owes you, or “I borrowed” when you owe someone. Add a due date to get overdue and due-soon warnings. Repayments reduce the balance automatically.</p></div>
      </div>`;

    return {
      html,
      after() {
        renderLoanRows();
        const q = document.getElementById('loanSearch');
        q.addEventListener('input', () => { loanSearch = q.value; renderLoanRows(); });
        const sort = document.getElementById('loanSort');
        if (sort) sort.addEventListener('change', (e) => applyLoanSort(e.target.value));
      },
    };
  };

  /* Repainting the rows alone keeps the page (and its search text) alive:
     a full refresh would build a fresh page instance and lose both. */
  UI.action('set-loan-tab', (el) => {
    UI.setFilter('loans', 'tab', el.dataset.tab);
    renderLoanRows();
  });
  UI.action('clear-loan-filters', () => {
    loanSearch = '';
    UI.state.filters.loans = { q: '', tab: 'all', fund: 'all', sort: 'urgency' };
    UI.refresh();
  });
  /* A repayment is not a separate kind of entry: a loan carries the running
     total repaid, so recording one is editing that total. This opens the
     loan form the edit button opens, with "Repaid so far" focused and
     selected — the save, and the interest entries it rebuilds, are the
     form's own. */
  UI.action('repay-loan', (el) => {
    PH.openEntry('loan', el.dataset.id);
    const focusRepaid = () => {
      const field = document.querySelector('#entryForm [name="repaid"]');
      if (!field) return;
      field.focus();
      try { field.select(); } catch (e) { /* a number field that will not select still takes the focus */ }
    };
    focusRepaid();
    /* The modal moves focus to its first field a beat after opening; put
       it back on the repaid amount once that has happened. */
    setTimeout(focusRepaid, 80);
  });
  /* The entries a loan wrote into the ledger are the ones carrying its id —
     syncLoanEffects stamps every one it rebuilds with loanId — so history is
     a scan of both sides of the ledger, newest first, not a second list the
     loan would have to keep in step. */
  function loanHistoryEntries(loanId) {
    const s = S.get();
    const entries = (s.income || [])
      .filter((t) => t.loanId === loanId)
      .map((t) => ({ kind: 'Money in', entry: t }))
      .concat((s.spending || [])
        .filter((t) => t.loanId === loanId)
        .map((t) => ({ kind: 'Money out', entry: t })));
    return entries.sort((a, b) => String(b.entry.date || '').localeCompare(String(a.entry.date || '')));
  }

  /* Reading a loan, not editing it: the summary is the computed row the page
     already shows, and the entries below it are everything in the ledger
     that belongs to this loan. Nothing here writes. */
  function openLoanHistory(id) {
    const loan = S.loansSummary().rows.find((l) => l.id === id);
    if (!loan) return;
    const entries = loanHistoryEntries(loan.id);
    const entryRows = entries.map(({ kind, entry }) => `<tr>
      <td>${PH.badge(kind, kind === 'Money in' ? 'green' : 'orange')}</td>
      <td>${U.fmtDate(entry.date, 'short')}</td>
      <td><a href="#/${kind === 'Money in' ? 'income' : 'spending'}?row=${U.esc(encodeURIComponent(entry.id))}" title="Show this entry in the ledger">${U.esc(kind === 'Money in' ? (entry.source || '—') : (entry.category || '—'))}</a></td>
      <td class="num">${money(entry.amount)}</td>
      <td>${U.esc(entry.notes || '—')}</td>
    </tr>`).join('');

    /* Calculate expected payoff date based on repayment pace */
    const paceInfo = loan.paceInfo || {};
    const expectedClear = paceInfo.expectedClearBy;
    const pacePerMonth = paceInfo.pacePerMonth;

    UI.openModal({
      title: 'Loan history',
      subtitle: `${U.esc(loan.person || '')}${loan.type ? ' · ' + U.esc(loan.type) : ''}`,
      size: 'modal-lg',
      body: `<div class="data-stats">
          <div><span>Person</span><strong>${U.esc(loan.person || '—')}</strong></div>
          <div><span>Type</span><strong>${U.esc(loan.type || '—')}</strong></div>
          <div><span>Principal</span><strong>${money(loan.amount)}</strong></div>
          <div><span>Fee</span><strong>${money(loan.interest)}</strong></div>
          <div><span>Repaid so far</span><strong>${money(loan.repaid)}</strong></div>
          <div><span>Outstanding balance</span><strong>${money(loan.balance)}</strong></div>
          <div><span>Due date</span><strong>${loan.dueDate ? U.fmtDate(loan.dueDate, 'short') : '—'}</strong></div>
          <div><span>Funded by</span><strong>${U.esc(loan.fundedBy || 'Mine')}</strong></div>
          <div><span>Account</span><strong>${U.esc(loan.account || '—')}</strong></div>
          <div><span>Status</span><strong>${U.esc(loan.status || '—')}</strong></div>
          ${pacePerMonth ? `<div class="data-stats-subtle"><span>Pace</span><strong>${money(pacePerMonth)}/mo ${paceInfo.fromMonth ? 'from ' + U.monthLabel(paceInfo.fromMonth, true) : ''}</strong></div>` : ''}
          ${expectedClear ? `<div class="data-stats-subtle"><span>Expected clear</span><strong>${U.fmtDate(expectedClear, 'short')}</strong></div>` : ''}
        </div>
        <div class="settings-sub">Ledger entries</div>
        ${entries.length ? `<div class="table-wrap compact"><table class="data-table compact">
          <thead><tr><th>Kind</th><th>Date</th><th>Source / category</th><th class="num">Amount</th><th>Notes</th></tr></thead>
          <tbody>${entryRows}</tbody>
        </table></div>` : '<p class="empty-inline">No ledger entries for this loan yet.</p>'}`,
      footer: `<button class="btn primary" data-action="close-modal">Close</button>`,
    });
  }
  UI.action('view-loan', (el) => openLoanHistory(el.dataset.id));
  UI.action('export-loans', async () => {
    const rows = S.get().loans.slice().sort((a, b) => a.date.localeCompare(b.date));
    if (await UI.exportCSV(`moneta-loans-${U.todayISO()}.csv`,
      ['Date', 'Person', 'Type', 'Amount', 'Fee', 'Repaid', 'Due date', 'From fund', 'Account', 'Notes', 'Receipt'],
      rows.map((l) => [l.date, l.person, l.type, l.amount, l.fee, l.repaid, l.dueDate, l.fundedBy, l.account, l.notes, l.receipt]))) UI.toast('Loans CSV downloaded');
  });

  /* ================================================================== assets */
  /* The search text belongs to this page, not to UI.state.filters: an asset
     the palette links to must never arrive already filtered out by words
     typed on an earlier visit. Each fresh page render (a navigation, a
     refresh, a deep link) starts unfiltered — see M.Pages.assets below,
     where the text is cleared as the page is built. */
  let assetSearch = '';

  function filteredAssets() {
    const q = assetSearch.toLowerCase();
    /* The register is a computed view: an asset flagged on Spending keeps
       its account on that entry, so the search reads it from there. */
    const s = S.get();
    const accountById = {};
    (s.spending || []).forEach((t) => { accountById[t.id] = t.account || ''; });
    (s.assets || []).forEach((t) => { accountById[t.id] = t.account || accountById[t.id] || ''; });
    const rows = S.assetsSummary().items.filter((a) => !q
      || [a.item, a.category, accountById[a.id], a.notes, a.receipt, a.status, a.cost, a.value, a.gain, U.fmtMoney(a.cost), U.fmtMoney(a.value), U.fmtMoney(a.gain)].join(' ').toLowerCase().includes(q));
    /* Sorting is a reading order, not a filter: every row stays in the DOM
       whichever way round they are painted, so a deep link to one asset
       lands the same under any sort. Newest is the register's own order, so
       it stays the default. */
    const byNewest = (a, b) => (b.date || '').localeCompare(a.date || '');
    return rows.sort((a, b) => {
      switch ((UI.state.filters.assets || {}).sort || 'newest') {
        case 'oldest':
          return (a.date || '').localeCompare(b.date || '') || byNewest(a, b);
        case 'value-desc':
          return (b.value - a.value) || byNewest(a, b);
        case 'value-asc':
          return (a.value - b.value) || byNewest(a, b);
        case 'name':
          return String(a.item || '').localeCompare(String(b.item || '')) || byNewest(a, b);
        default:
          return byNewest(a, b);
      }
    });
  }

  /* The reading order is the reader's to pick, and it is kept with the other
     assets filters so it survives leaving the page and coming back. */
  const ASSET_SORTS = [
    ['newest', 'Newest first'],
    ['oldest', 'Oldest first'],
    ['value-desc', 'Highest value'],
    ['value-asc', 'Lowest value'],
    ['name', 'Name A-Z'],
  ];

  function assetSortPicker() {
    const cur = (UI.state.filters.assets || {}).sort || 'newest';
    return `<select class="select" id="assetSort" data-action="set-asset-sort" aria-label="Sort assets">
      ${ASSET_SORTS.map(([v, label]) => `<option value="${U.esc(v)}"${v === cur ? ' selected' : ''}>${U.esc(label)}</option>`).join('')}
    </select>`;
  }

  /* Repainting the rows alone (never a full refresh) keeps the page-local
     search text alive while the order changes under it. */
  function applyAssetSort(value) {
    UI.state.filters.assets = UI.state.filters.assets || {};
    UI.state.filters.assets.sort = value;
    renderAssetRows();
    /* The picker is rebuilt with the page, so the choice has to survive the
       redraw the same way the search text does. */
    const picker = document.querySelector('[data-action="set-asset-sort"]');
    if (picker) picker.value = value;
  }

  UI.action('set-asset-sort', (el) => applyAssetSort(el.value));

  function assetRow(a) {
    const gainClass = a.gain > 0 ? 'amount-pos' : a.gain < 0 ? 'amount-neg' : 'muted';
    const standalone = a.origin === 'Logged directly';
    const receipt = a.receipt ? `<a class="btn ghost sm receipt-badge" href="#/assets?row=${U.esc(encodeURIComponent(a.id))}" title="Receipt: ${U.esc(a.receipt)} — locate this asset">${M.Icon('receipt', 14)} ${U.shorten(a.receipt, 20)}</a>` : '';
    const actions = standalone
      ? `<div class="row-actions">
          <button class="icon-btn sm" data-action="edit-asset" data-id="${U.esc(a.id)}" title="Edit">${I('edit', 15)}</button>
          <button class="icon-btn sm danger" data-action="delete-asset-standalone" data-id="${U.esc(a.id)}" title="Delete">${I('trash', 15)}</button>
        </div>`
      : PH.rowActions('asset', a.id);
    return `<tr data-entity-id="${U.esc(a.id)}">
      <td>${PH.dateCell(a.date)}</td>
      <td><div class="cell-main">${U.esc(a.item)}</div><div class="cell-sub">${a.notes ? U.esc(a.notes) : U.esc(a.category)}</div></td>
      <td>${PH.badge(a.category || '—', 'gray')}</td>
      <td class="num">${money(a.cost)}</td>
      <td class="num"><strong>${money(a.value)}</strong></td>
      <td class="num ${gainClass}">${a.status === 'Sold' ? '—' : (a.gain >= 0 ? '+' : '') + money(a.gain)}</td>
      <td>${PH.status(a.status)}</td>
      <td>${standalone ? PH.badge('Logged', 'teal') : `<a class="muted small origin-link" href="#/spending?row=${U.esc(encodeURIComponent(a.id))}" title="Show the spending entry this asset came from">Spending</a>`}</td>
      <td class="receipt-cell">${receipt}</td>
      <td>${actions}</td>
    </tr>`;
  }

  function renderAssetRows() {
    const rows = filteredAssets();
    const body = document.getElementById('assetRows');
    const foot = document.getElementById('assetFooter');
    if (!body) return;
    body.innerHTML = rows.length ? rows.map(assetRow).join('')
      : assetSearch.trim()
        ? PH.tableEmpty(10, 'No assets match', 'No asset matches that search. Try different words, or clear it to see every asset.', '<button class="btn ghost sm" data-action="clear-asset-filters">Clear filters</button>')
        : PH.tableEmpty(10, 'No assets yet', 'Log something you own, or flag a spending entry as an asset.', '<button class="btn ghost sm" data-action="add-asset">Log an asset</button>');
    if (foot) foot.innerHTML = `<span>Showing <strong>${rows.length}</strong> assets</span><span>Counted value <strong>${money(U.sum(rows, (a) => a.value))}</strong></span>`;
  }

  M.Pages.assets = function () {
    /* A fresh page instance starts unfiltered, so a deep link to an asset
       always finds it (see assetSearch above) — except a ?category= link,
       which seeds the search with that category. */
    const deepCat = ((UI.state.query || {}).category || '').trim();
    assetSearch = deepCat;
    const a = S.assetsSummary();
    const html = `
      ${UI.pageHead({
        eyebrow: 'WHAT YOU OWN', title: 'Assets',
        subtitle: 'Things you bought and still own — their value counts toward net worth.',
        actions: `${UI.downloadMenu('assets')}
          <button class="btn primary" data-action="add-asset">${I('plus', 16)} Log an asset</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Assets owned', value: money(a.counted), icon: 'assets', tone: 'navy', dark: true, foot: `<span class="kpi-sub">${a.ownedCount} items counted</span>` })}
        ${UI.kpi({ label: 'Total paid', value: money(a.ownedCost), icon: 'wallet', tone: 'teal', foot: `<span class="kpi-sub">Cost of items still owned</span>` })}
        ${UI.kpi({ label: 'Gain / loss vs cost', value: (a.gain >= 0 ? '+' : '') + money(a.gain), icon: a.gain >= 0 ? 'trendUp' : 'trendDown', tone: a.gain >= 0 ? 'green' : 'red', foot: `<span class="kpi-sub">Value now minus what you paid</span>` })}
        ${UI.kpi({ label: 'Sold items', value: String(a.soldCount), icon: 'check', tone: 'purple', foot: `<span class="kpi-sub">Excluded from net worth</span>` })}
      </div>

      ${UI.card({
        title: 'Asset register', sub: 'Assets logged directly, plus purchases flagged as assets',
        body: `<div class="table-toolbar">
          <div class="search-box">${I('search', 16)}<input id="assetSearch" data-search placeholder="Search assets…" value="${U.esc(assetSearch)}"></div>
          <span class="toolbar-spacer"></span>
          ${assetSortPicker()}
          <span class="result-pill">${a.items.length} assets</span>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date bought</th><th>Item</th><th>Category</th><th class="num">Cost</th><th class="num">Value now</th><th class="num">Gain / loss</th><th>Status</th><th>Source</th><th>Receipt</th><th></th></tr></thead>
          <tbody id="assetRows"></tbody>
        </table></div>
        <div class="table-foot" id="assetFooter"></div>`,
      })}

      <div class="callout">
        <span class="callout-icon">${I('sparkles', 18)}</span>
        <div><strong>Two ways in.</strong><p>Use <button class="link-button" data-action="add-asset">Log an asset</button> for anything you own outright, with no spending row needed. Purchases still flow in from Spending when you switch “Asset?” to “Yes”. Both count towards net worth.</p></div>
      </div>`;

    return {
      html,
      after() {
        renderAssetRows();
        const q = document.getElementById('assetSearch');
        q.addEventListener('input', () => { assetSearch = q.value; renderAssetRows(); });
        const sort = document.getElementById('assetSort');
        if (sort) sort.addEventListener('change', (e) => applyAssetSort(e.target.value));
      },
    };
  };

  UI.action('export-assets', async () => {
    /* The register the page shows: standalone assets plus purchases flagged
       as assets in Spending, valued as the page values them. */
    const rows = S.assetsSummary().items.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (await UI.exportCSV(`moneta-assets-${U.todayISO()}.csv`,
      ['Date', 'Item', 'Category', 'Cost', 'Value', 'Status', 'Notes'],
      rows.map((a) => [a.date, a.item, a.category, a.cost, a.value, a.status, a.notes]))) UI.toast('Assets CSV downloaded');
  });
  UI.action('clear-asset-filters', () => {
    assetSearch = '';
    UI.state.filters.assets = { q: '', sort: 'newest' };
    UI.refresh();
  });
})(window.M);
