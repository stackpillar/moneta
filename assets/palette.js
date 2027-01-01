/* Moneta — find anything, go anywhere.

   One box (Ctrl+K, or /, or the button in the top bar) searches every
   transaction, person, category and project at once, and jumps to the page that
   holds the answer. It also runs the app: type "add spending" or "toggle theme"
   and it does that instead. Results are grouped, ranked by how well they match,
   and the keyboard drives the whole thing. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  let open = false;
  let results = [];
  let cursor = 0;
  let input = null;
  let list = null;
  let box = null;

  /* ------------------------------------------------------------- the index */
  /* Flattened once per opening: the ledger is small enough that rebuilding a
     few hundred rows is faster than keeping an index in sync. */
  function buildIndex() {
    const s = S.get();
    if (!s) return [];
    const items = [];
    const money = (v) => U.fmtMoney(v);

    /* Below, each searchable kind's deep link now also OPENS the thing the
     item is about — the editor for an entry, the history for a loan, the
     payment sheet for an employee — not just a page + highlight. */
  s.income.forEach((t) => items.push({
      kind: 'Income', route: 'income', query: 'row=' + encodeURIComponent(t.id) + '&open=1', id: t.id, date: t.date,
      title: `${money(t.amount)} · ${U.esc(t.source || 'Income')} · ${U.fmtDate(t.date, 'medium')}`,
      sub: [t.account, t.notes].filter(Boolean).join(' · '),
      haystack: [t.source, t.account, t.notes, t.date, t.amount, money(t.amount), U.fmtDate(t.date, 'medium')].join(' ').toLowerCase(),
    }));
    s.spending.forEach((t) => items.push({
      kind: 'Spending', route: 'spending', query: 'row=' + encodeURIComponent(t.id) + (t.auto || t.payrollId ? '' : '&open=1'), id: t.id, date: t.date,
      title: `${money(t.amount)} · ${U.esc(t.category || 'Spending')} · ${U.fmtDate(t.date, 'medium')}`,
      sub: [t.paidTo, t.account, t.notes].filter(Boolean).join(' · '),
      haystack: [t.category, t.paidTo, t.account, t.notes, t.date, t.amount, money(t.amount), U.fmtDate(t.date, 'medium')].join(' ').toLowerCase(),
    }));
    s.loans.forEach((l) => items.push({
      kind: 'Loan', route: 'loans', query: 'loan=' + encodeURIComponent(l.id) + '&openLoan=' + encodeURIComponent(l.id), id: l.id, date: l.date,
      title: `${money(l.balance != null ? l.balance : l.amount)} · ${U.esc(l.person || 'Loan')} · ${U.fmtDate(l.date, 'medium')}`,
      sub: [l.type, l.notes, l.dueDate ? 'due ' + U.fmtDate(l.dueDate, 'short') : 'no date'].filter(Boolean).join(' · '),
      haystack: [l.person, l.type, l.notes, l.account, l.dueDate, l.date, l.amount, money(l.amount), l.balance, l.balance != null ? money(l.balance) : '', U.fmtDate(l.date, 'medium')].join(' ').toLowerCase(),
    }));
    /* Assets deep-link like income and spending do: the asset register rows
       carry data-entity-id, so row= lands the highlight on the row. */
    (s.assets || []).forEach((a) => items.push({
      kind: 'Asset', route: 'assets', query: 'row=' + encodeURIComponent(a.id), id: a.id, date: a.date,
      title: `${U.esc(a.item || 'Asset')} · ${money(a.value != null ? a.value : a.cost)}`,
      sub: [a.category, a.status, U.fmtDate(a.date, 'short')].filter(Boolean).join(' · '),
      haystack: [a.item, a.category, a.notes, a.date, a.cost, a.value].join(' ').toLowerCase(),
    }));
    (s.projects || []).forEach((p) => items.push({
      kind: 'Project', route: 'projects', id: p.id, date: '',
      title: U.esc(p.name || 'Sheet'),
      sub: `${(p.rows || []).length} rows · ${(p.columns || []).length} columns`,
      haystack: [p.name, p.notes].join(' ').toLowerCase(),
    }));
    /* Employees, so "pay Mary" is one search away from her sheet. */
    ((s.payroll && s.payroll.employees) || []).forEach((e) => items.push({
      kind: 'Employee', route: 'payroll', query: 'employee=' + encodeURIComponent(e.id), id: e.id, date: '',
      title: U.esc(e.name),
      sub: [e.role, e.amount != null ? money(e.amount) : 'amount varies', (M.Payroll && M.Payroll.TYPES && M.Payroll.TYPES[e.payType] ? M.Payroll.TYPES[e.payType].label : e.payType) + (e.active ? '' : ' · paused')].filter(Boolean).join(' · '),
      haystack: [e.name, e.role, e.phone, e.notes].join(' ').toLowerCase(),
    }));
    /* The lists themselves, so "how do I spell that category" is answerable. */
    (s.config.categories || []).forEach((c) => items.push({
      kind: 'Category', route: 'settings', id: c.name, date: '',
      title: U.esc(c.name), sub: c.group || 'Ungrouped',
      haystack: (c.name + ' ' + (c.group || '')).toLowerCase(),
    }));
    (s.config.accounts || []).forEach((a) => items.push({
      kind: 'Account', route: 'settings', id: a, date: '',
      title: U.esc(a), sub: 'Account or wallet',
      haystack: a.toLowerCase(),
    }));
    (s.config.incomeSources || []).forEach((x) => items.push({
      kind: 'Source', route: 'settings', id: x, date: '',
      title: U.esc(x), sub: 'Income source',
      haystack: x.toLowerCase(),
    }));
    /* People, gathered from loans and spending. */
    const people = {};
    s.loans.forEach((l) => { if (l.person) people[l.person] = (people[l.person] || 0) + (l.balance || 0); });
    s.spending.forEach((t) => { if (t.paidTo) people[t.paidTo] = true; });
    Object.keys(people).forEach((who) => items.push({
      kind: 'Person', route: 'people', id: who, date: '',
      title: U.esc(who),
      sub: typeof people[who] === 'number' ? U.fmtMoney(Math.abs(people[who])) + ' outstanding' : 'in your spending',
      haystack: who.toLowerCase(),
    }));
    return items;
  }

  /* Commands, so the palette is also a launcher. */
  function commands() {
    return [
      { id: 'go-dashboard', label: 'Go to Today', hint: 'page', icon: 'dashboard', run: () => M.UI.go('dashboard') },
      { id: 'go-flow', label: 'Go to Money flow', hint: 'page', icon: 'flow', run: () => M.UI.go('flow') },
      { id: 'forex', label: 'Currency calculator — convert any amount', hint: 'tool', icon: 'banknote', run: () => M.Forex.open() },
      { id: 'go-income', label: 'Go to Money in', hint: 'page', icon: 'income', run: () => M.UI.go('income') },
      { id: 'go-spending', label: 'Go to Money out', hint: 'page', icon: 'spending', run: () => M.UI.go('spending') },
      { id: 'go-savings', label: 'Go to Savings & goals', hint: 'page', icon: 'savings', run: () => M.UI.go('savings') },
      { id: 'go-loans', label: 'Go to Loans', hint: 'page', icon: 'loans', run: () => M.UI.go('loans') },
      { id: 'go-assets', label: 'Go to Assets & net worth', hint: 'page', icon: 'assets', run: () => M.UI.go('assets') },
      { id: 'go-trends', label: 'Go to Trends (month, day or year)', hint: 'page', icon: 'trends', run: () => M.UI.go('trends') },
      { id: 'go-people', label: 'Go to People & projects', hint: 'page', icon: 'people', run: () => M.UI.go('people') },
      { id: 'go-plan', label: 'Go to the 5-year plan', hint: 'page', icon: 'plan', run: () => M.UI.go('plan') },
      { id: 'go-projects', label: 'Go to Projects', hint: 'page', icon: 'layers', run: () => M.UI.go('projects') },
      { id: 'go-settings', label: 'Go to Settings', hint: 'page', icon: 'settings', run: () => M.UI.go('settings') },
      { id: 'country', label: 'Set your country and currency', hint: 'page', icon: 'user', run: () => { M.UI.go('settings'); setTimeout(() => { const c = document.getElementById('countrySelect'); if (c) { c.focus(); c.scrollIntoView({ block: 'center' }); } }, 250); } },
      { id: 'add-income', label: 'Add an income entry', hint: 'action', icon: 'plus', run: () => { M.UI.go('income'); setTimeout(() => M.PH && M.PH.openEntry && M.PH.openEntry('income'), 60); } },
      { id: 'add-spending', label: 'Add a spending entry', hint: 'action', icon: 'plus', run: () => { M.UI.go('spending'); setTimeout(() => M.PH && M.PH.openEntry && M.PH.openEntry('spending'), 60); } },
      { id: 'add-loan', label: 'Record a loan', hint: 'action', icon: 'plus', run: () => M.UI.go('loans') },
      { id: 'add-asset', label: 'Log an asset', hint: 'action', icon: 'plus', run: () => M.UI.go('assets') },
      { id: 'toggle-mask', label: 'Hide or show amounts', hint: 'action', icon: 'eyeOff', run: () => M.Privacy && M.Privacy.toggle() },
      { id: 'check-updates', label: 'Check for updates', hint: 'action', icon: 'refresh', run: () => { M.UI.go('settings'); setTimeout(() => { const b = document.querySelector('[data-action="check-updates"]'); if (b) b.click(); }, 200); } },
      { id: 'backup', label: 'Download a JSON backup', hint: 'action', icon: 'download', run: () => { M.UI.go('settings'); setTimeout(() => { const b = document.querySelector('[data-action="export-json"]'); if (b) b.click(); }, 200); } },
      { id: 'workbook', label: 'Export the whole ledger as an Excel workbook', hint: 'action', icon: 'layers', run: () => { M.UI.go('settings'); setTimeout(() => { const b = document.querySelector('[data-action="export-workbook"]'); if (b) b.click(); }, 200); } },
    ];
  }

  /* ------------------------------------------------------------------ rank */
  function score(item, q) {
    const h = item.haystack;
    const i = h.indexOf(q);
    if (i < 0) return -1;
    if (h.startsWith(q)) return 100 - i;
    if (i === 0) return 90;
    /* A word boundary hit beats one buried mid-word. */
    const wordStart = i === 0 || /[\s·/(]/.test(h[i - 1]);
    return (wordStart ? 70 : 40) - i;
  }

  function search(q) {
    const query = String(q || '').trim().toLowerCase();
    if (!query) { results = commands().slice(0, 8).map((c) => ({ kind: 'command', cmd: c })); cursor = 0; return results; }
    const scored = [];
    buildIndex().forEach((item) => {
      const s = score(item, query);
      if (s >= 0) scored.push(Object.assign({}, item, { score: s }));
    });
    commands().forEach((c) => {
      if (c.label.toLowerCase().indexOf(query) >= 0) {
        scored.push({ kind: 'command', cmd: c, score: 200 });
      }
    });
    scored.sort((a, b) => b.score - a.score);
    results = scored.slice(0, 24);
    cursor = 0;
    return results;
  }

  /* ------------------------------------------------------------------- dom */
  function paint() {
    if (!list) return;
    if (!results.length) {
      list.innerHTML = `<div class="palette-empty">Nothing matches that. Try a name, an amount, a date or a category.</div>`;
      return;
    }
    const groups = {};
    results.forEach((r, i) => {
      const key = r.kind === 'command' ? 'Actions and pages' : r.kind;
      if (!groups[key]) groups[key] = [];
      groups[key].push(Object.assign({ index: i }, r));
    });
    list.innerHTML = Object.keys(groups).map((key) => `<div class="palette-group">
      <p class="palette-group-title">${U.esc(key)}</p>
      ${groups[key].map((r) => `<button type="button" class="palette-row${r.index === cursor ? ' on' : ''}" data-index="${r.index}">
        <span class="palette-row-icon">${M.Icon(r.cmd ? r.cmd.icon : iconFor(r.kind), 15)}</span>
        <span class="palette-row-copy"><strong>${r.title || r.cmd.label}</strong><small>${r.sub || (r.cmd && r.cmd.hint) || ''}</small></span>
        <span class="palette-row-meta">${r.kind === 'command' ? '' : U.esc(r.kind)}</span>
      </button>`).join('')}
    </div>`).join('');
    list.querySelectorAll('[data-index]').forEach((btn) => {
      btn.addEventListener('click', () => { cursor = Number(btn.dataset.index); choose(); });
      btn.addEventListener('mousemove', () => {
        const next = Number(btn.dataset.index);
        if (next !== cursor) { cursor = next; paint(); }
      });
    });
    const active = list.querySelector('.palette-row.on');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  function iconFor(kind) {
    return { Income: 'income', Spending: 'spending', Loan: 'loans', Asset: 'assets', Employee: 'briefcase',
      Project: 'layers', Category: 'sparkles', Account: 'wallet', Source: 'income',
      Person: 'people' }[kind] || 'dot';
  }

  function choose() {
    const item = results[cursor];
    if (!item) return;
    if (item.kind === 'command') {
      close();
      item.cmd.run();
      return;
    }
    close();
    /* Entries carry a deep-link query (row= / loan=): the page opens itself
       and the highlight lands on the row, month bands and all. The rest keep
       the old path — open the page, then let it settle before highlighting. */
    const route = item.route || 'dashboard';
    if (item.query) { M.UI.go(route, item.query); return; }
    M.UI.go(route);
    setTimeout(() => {
      const row = document.querySelector(`[data-id="${CSS.escape(item.id)}"]`);
      if (row) {
        row.classList.add('palette-highlight');
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => row.classList.remove('palette-highlight'), 2600);
      }
    }, 260);
  }

  /* ------------------------------------------------------------------ show */
  function render() {
    if (!M.UI || !M.UI.openModal) return;
    M.UI.openModal({
      title: 'Find anything',
      sub: 'Type a name, an amount, a date or a command. Ctrl+K anywhere in the app.',
      size: 'modal-lg',
      className: 'palette-modal',
      body: `<div class="palette">
        <div class="palette-input">
          <span class="palette-input-icon">${M.Icon('search', 17)}</span>
          <input class="palette-field" id="paletteField" type="text" autocomplete="off" spellcheck="false"
            placeholder="Search transactions, people, accounts… or type a command">
          <kbd class="palette-esc">esc</kbd>
        </div>
        <div class="palette-list" id="paletteList"></div>
      </div>`,
      footer: `<span class="palette-footer-hint">
          <kbd>↑</kbd><kbd>↓</kbd> move · <kbd>enter</kbd> open · <kbd>esc</kbd> close
        </span>`,
      onMount(modal) {
        box = modal;
        input = modal.querySelector('#paletteField');
        list = modal.querySelector('#paletteList');
        search('');
        paint();
        setTimeout(() => input && input.focus(), 40);
        input.addEventListener('input', () => { search(input.value); paint(); });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); cursor = Math.min(results.length - 1, cursor + 1); paint(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); cursor = Math.max(0, cursor - 1); paint(); }
          else if (e.key === 'Enter') { e.preventDefault(); choose(); }
          else if (e.key === 'Escape') { e.preventDefault(); close(); }
        });
      },
      onClose() { open = false; },
    });
    open = true;
  }

  function close() {
    /* Clear the flag here, not in onClose: closing can come from esc, a
       backdrop click or the close button, none of which run that hook. */
    open = false;
    results = [];
    cursor = 0;
    input = null;
    list = null;
    box = null;
    if (M.UI && M.UI.closeModal) M.UI.closeModal();
  }

  function toggle() { open ? close() : render(); }

  function init() {
    if (!M.UI || !M.UI.action) return;
    M.UI.action('open-palette', () => toggle());
    document.addEventListener('keydown', (e) => {
      const key = e.key;
      const combo = (e.ctrlKey || e.metaKey) && key.toLowerCase() === 'k';
      const slash = key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!combo && !slash) return;
      const tag = (document.activeElement || {}).tagName || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag) && !combo) return;
      if (!M.Store || !M.Store.get()) return;   /* only inside a workspace */
      e.preventDefault();
      if (combo) { toggle(); }
      else if (!document.querySelector('.modal')) { render(); }
    });
  }

  M.Palette = { init, toggle, render, close, search, buildIndex, commands };
})(window.M);