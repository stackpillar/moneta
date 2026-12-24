/* Moneta — shared page helpers, entry forms and CRUD actions */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, UI = M.UI;
  const PH = M.PH = M.PH || {};
  M.Pages = M.Pages || {};

  PH.money = (n, opts) => U.fmtMoney(n, opts);
  PH.dash = (n) => (n ? U.fmtMoney(n) : '—');
  PH.pct = U.pct;
  PH.status = UI.statusBadge;
  PH.badge = UI.badge;
  PH.empty = UI.emptyState;

  PH.tableEmpty = function (cols, title, text, action) {
    return `<tr><td colspan="${cols}" class="table-empty-cell">${UI.emptyState({ title, text, action, icon: 'sparkles' })}</td></tr>`;
  };

  PH.amountClass = function (n) { return n >= 0 ? 'amount-pos' : 'amount-neg'; };

  PH.dateCell = function (iso) {
    return `<div class="date-cell"><strong>${U.fmtDate(iso, 'short')}</strong><span>${U.parseISO(iso) ? U.parseISO(iso).getFullYear() : ''}</span></div>`;
  };

  PH.rowActions = function (kind, id, opts) {
    /* Duplicating is offered on income and spending rows only — entries a
       caller passes {duplicate: true} for. A loan- or asset-backed row has
       nothing sensible to copy into a fresh one. */
    const duplicate = opts && opts.duplicate
      ? `<button class="icon-btn sm" data-action="duplicate-entry" data-kind="${U.esc(kind)}" data-id="${U.esc(id)}" title="Duplicate entry">${I('copy', 15)}</button>`
      : '';
    return `<div class="row-actions">
      <button class="icon-btn sm" data-action="edit-${kind}" data-id="${U.esc(id)}" title="Edit">${I('edit', 15)}</button>
      ${duplicate}<button class="icon-btn sm danger" data-action="delete-${kind}" data-id="${U.esc(id)}" title="Delete">${I('trash', 15)}</button>
    </div>`;
  };

  PH.monthInput = function (value) {
    return `<input type="month" class="input" value="${U.esc(value)}">`;
  };

  PH.sumBy = function (rows, fn) { return U.sum(rows, fn); };

  PH.defaultEntryType = function () {
    const r = UI.state.route;
    if (r === 'spending' || r === 'assets') return 'spending';
    if (r === 'loans') return 'loan';
    return 'income';
  };

  PH.defaultsForType = function (type) {
    if (type === 'spending' && UI.state.route === 'assets') return { assetFlag: 'Yes' };
    return {};
  };

  /* ------------------------------------------------------------- entry modal */
  function field(label, control, hint, className) {
    return `<div class="field ${className || ''}">
      <label>${label}</label>${control}${hint ? `<span class="hint">${hint}</span>` : ''}
    </div>`;
  }

  /* Adding the same entry twice (a double tap, or a form sent again) would
     quietly double a number, so a likely twin is named and confirmed first.
     A twin shares the date, the amount, and the source (income) or category
     (spending). For split entries, a duplicate matches if date + total amount +
     any split category/source matches an existing entry's category/source or its splits. */
  async function confirmDuplicate(type, payload, amount) {
    const list = ((S.get() || {})[type === 'income' ? 'income' : 'spending']) || [];
    const label = type === 'income' ? payload.source : payload.category;
    const isSplit = payload.splits && payload.splits.length > 1;
    /* Check for duplicate considering splits: a split entry matches any entry
       that has the same date, total amount, and shares at least one category
       (spending) or source (income) with the entry being checked. */
    const twin = list.find((t) => {
      if (t.date !== payload.date) return false;
      if (Number(t.amount) !== amount) return false;
      /* Check if the new entry being saved has splits */
      if (isSplit) {
        const payloadCategories = new Set(payload.splits.map((s) => s.category || s.source));
        return (type === 'income' && payload.source)
          ? (t.source && payloadCategories.has(t.source))
          : (t.category && payloadCategories.has(t.category));
      }
      /* For non-split entries, check for exact match */
      const tIsSplit = t.splits && t.splits.length > 1;
      if (tIsSplit) {
        const tCategories = new Set(t.splits.map((s) => s.category || s.source));
        return type === 'income'
          ? t.source && payload.source && tCategories.has(payload.source)
          : t.category && payload.category && tCategories.has(payload.category);
      }
      return (type === 'income' ? t.source : t.category) === label;
    });
    if (!twin) return true;
    return UI.confirmDialog({
      title: 'Looks like a duplicate',
      message: `There is already ${type === 'income' ? 'income' : 'spending'} of ${PH.money(amount)} on ${U.fmtDate(payload.date, 'short')}${label ? ` (${label})` : ''}. Add it anyway?`,
      confirmLabel: 'Add it anyway',
    });
  }

  PH.openEntry = function (type, id, defaults) {
    defaults = defaults || {};
    const s = S.get();
    let record = null;
    if (id) {
      if (type === 'income') record = s.income.find((t) => t.id === id);
      if (type === 'spending') record = s.spending.find((t) => t.id === id);
      if (type === 'loan') record = s.loans.find((t) => t.id === id);
    }
    const isEdit = !!record;
    const data = Object.assign({}, defaults, record || {});
    const title = isEdit ? 'Edit ' + type : (type === 'income' ? 'Add income' : type === 'spending' ? 'Add spending' : 'Add loan');
    const subtitle = type === 'income' ? 'Money coming in — the dashboard updates instantly.'
      : type === 'spending' ? 'Money going out — grouped automatically by category.'
      : 'Money you lent or borrowed, with a due date and repayment tracking.';

    let body = '';
  /* The currency this entry is recorded in. Shown on every entry form because
     it decides what the number *means*: a typed 5,000 stays 5,000 in whatever
     is picked here, and the app converts from that currency when the reader
     asks to see another one. */
  function currencyField(data) {
    const chosen = (data && data.currency) || M.Rates.base();
    return `<select class="input" name="currency">${M.Currency.options(chosen)}</select>
      <span class="hint">Amounts are stored exactly as typed in this currency.</span>`;
  }
    if (type === 'income') {
      const isSplit = data.splits && data.splits.length > 1;
      const splitRowsHtml = isSplit ? data.splits.map((split, idx) => `
        <div class="split-row" data-idx="${idx}">
          ${UI.picker({ name: 'splits[${idx}].source', value: split.source, kind: 'source', placeholder: 'Source' })}
          ${UI.picker({ name: 'splits[${idx}].account', value: split.account, kind: 'account', placeholder: 'Account' })}
          <input class="input" type="number" name="splits[${idx}].amount" min="0.01" step="0.01" value="${split.amount}" placeholder="Amount" required>
          <input class="input" type="text" name="splits[${idx}].notes" value="${U.esc(split.notes || '')}" placeholder="Notes">
          <input class="input" type="text" name="splits[${idx}].receipt" value="${U.esc(split.receipt || '')}" placeholder="Receipt">
          <button type="button" class="icon-btn sm danger split-remove" title="Remove">${I('trash', 14)}</button>
        </div>`).join('') : '';
      body = `<form id="entryForm" class="form-grid" novalidate>
        ${field('Date', `<input class="input" type="date" name="date" value="${U.esc(data.date || U.todayISO())}" required>`)}
        ${field('Amount', `<input class="input" type="number" name="amount" min="0.01" step="0.01" value="${data.amount != null ? data.amount : ''}" placeholder="0" required>`)}
        ${field('Currency', currencyField(data))}
        <div class="field split-toggle-field">
          <label>Split entry</label>
          <label class="checkline"><input type="checkbox" name="isSplit" ${isSplit ? 'checked' : ''} id="isSplitToggle"> This entry has multiple sources</label>
        </div>
        <div id="singleSourceField" class="${isSplit ? 'hidden' : ''}">
          ${field('Source', UI.picker({ name: 'source', value: data.source, kind: 'source', placeholder: 'Salary, freelance… or type your own' }))}
          ${field('Received into', UI.picker({ name: 'account', value: data.account, kind: 'account', placeholder: 'M-Pesa, bank, cash…' }))}
        </div>
        <div id="splitFields" class="${isSplit ? '' : 'hidden'}" style="margin-top: 8px;">
          <div class="split-header-row" style="display: flex; gap: 8px; margin-bottom: 4px; font-size: 12px; color: var(--muted);">
            <div style="flex: 1;">Source</div>
            <div style="flex: 1;">Account</div>
            <div style="width: 100px;">Amount</div>
            <div style="flex: 1;">Notes</div>
            <div style="width: 32px;"></div>
          </div>
          <div id="splitRows">${splitRowsHtml}</div>
          <button type="button" class="btn ghost sm" id="addSplitRow">${I('plus', 14)} Add split</button>
          <div class="split-total" style="margin-top: 8px; font-size: 13px;">
            Split total: <strong id="splitTotal">${isSplit ? U.fmtMoney(data.splits.reduce((s, x) => s + x.amount, 0)) : '0'}</strong>
            <span class="split-total-status" id="splitTotalStatus">${isSplit && data.splits.reduce((s, x) => s + x.amount, 0) !== Number(data.amount || 0) ? ' ⚠ Does not match entry amount' : ''}</span>
          </div>
        </div>
        ${field('Notes', `<textarea class="input" name="notes" rows="3" placeholder="Optional note">${U.esc(data.notes || '')}</textarea>`, '', 'full')}
        ${field('Receipt', `<input class="input" type="text" name="receipt" value="${U.esc(data.receipt || '')}" placeholder="Invoice, photo, or file path">`, 'Optional receipt reference or file path', 'receipt-field')}
        <div class="form-error full" id="formError"></div>
      </form>`;
    } else if (type === 'spending') {
      const assetFlag = data.assetFlag || '';
      const defaultCategory = data.category
        || ((assetFlag === 'Yes' && !record) ? ((s.config.categories.find((c) => c.asset) || {}).name || '') : '')
        || '';
      const isSplit = data.splits && data.splits.length > 1;
      const splitRowsHtml = isSplit ? data.splits.map((split, idx) => `
        <div class="split-row" data-idx="${idx}">
          ${UI.picker({ name: 'splits[${idx}].category', value: split.category, kind: 'category', placeholder: 'Category' })}
          <input class="input" type="text" name="splits[${idx}].paidTo" value="${U.esc(split.paidTo || '')}" placeholder="Paid to">
          <input class="input" type="number" name="splits[${idx}].amount" min="0.01" step="0.01" value="${split.amount}" placeholder="Amount" required>
          <input class="input" type="text" name="splits[${idx}].notes" value="${U.esc(split.notes || '')}" placeholder="Notes">
          <input class="input" type="text" name="splits[${idx}].receipt" value="${U.esc(split.receipt || '')}" placeholder="Receipt">
          <button type="button" class="icon-btn sm danger split-remove" title="Remove">${I('trash', 14)}</button>
        </div>`).join('') : '';
      body = `<form id="entryForm" class="form-grid" novalidate>
        ${field('Date', `<input class="input" type="date" name="date" value="${U.esc(data.date || U.todayISO())}" required>`)}
        ${field('Amount', `<input class="input" type="number" name="amount" min="0.01" step="0.01" value="${data.amount != null ? data.amount : ''}" placeholder="0" required>`)}
        ${field('Currency', currencyField(data))}
        <div class="field split-toggle-field">
          <label>Split entry</label>
          <label class="checkline"><input type="checkbox" name="isSplit" ${isSplit ? 'checked' : ''} id="isSplitToggle"> This entry has multiple categories</label>
        </div>
        <div id="singleCategoryField" class="${isSplit ? 'hidden' : ''}">
          ${field('Category', UI.picker({ name: 'category', id: 'entryCategory', value: defaultCategory, kind: 'category', placeholder: 'Rent, transport… or type your own' }))}
          ${field('Paid to / for', `<input class="input" type="text" name="paidTo" value="${U.esc(data.paidTo || '')}" placeholder="Person, shop or project">`)}
          ${field('Paid from', UI.picker({ name: 'account', value: data.account, kind: 'account', placeholder: 'M-Pesa, bank, cash…' }))}
        </div>
        <div id="splitFields" class="${isSplit ? '' : 'hidden'}" style="margin-top: 8px;">
          <div class="split-header-row" style="display: flex; gap: 8px; margin-bottom: 4px; font-size: 12px; color: var(--muted);">
            <div style="flex: 1;">Category</div>
            <div style="flex: 1;">Paid to</div>
            <div style="width: 100px;">Amount</div>
            <div style="flex: 1;">Notes</div>
            <div style="width: 32px;"></div>
          </div>
          <div id="splitRows">${splitRowsHtml}</div>
          <button type="button" class="btn ghost sm" id="addSplitRow">${I('plus', 14)} Add split</button>
          <div class="split-total" style="margin-top: 8px; font-size: 13px;">
            Split total: <strong id="splitTotal">${isSplit ? U.fmtMoney(data.splits.reduce((s, x) => s + x.amount, 0)) : '0'}</strong>
            <span class="split-total-status" id="splitTotalStatus">${isSplit && data.splits.reduce((s, x) => s + x.amount, 0) !== Number(data.amount || 0) ? ' ⚠ Does not match entry amount' : ''}</span>
          </div>
        </div>
        ${field('Asset?', `<select class="input" name="assetFlag" id="assetFlag">
          <option value=""${!assetFlag ? ' selected' : ''}>Automatic — use category setting</option>
          <option value="Yes"${assetFlag === 'Yes' ? ' selected' : ''}>Yes — keep it as an asset</option>
          <option value="No"${assetFlag === 'No' ? ' selected' : ''}>No — keep it out of assets</option>
          <option value="Sold"${assetFlag === 'Sold' ? ' selected' : ''}>Sold</option>
        </select>`, 'Asset categories are counted automatically. Override here when needed.')}
        ${field('Value now (optional)', `<input class="input" type="number" name="assetValue" min="0" step="0.01" value="${data.assetValue != null ? data.assetValue : ''}" placeholder="Defaults to what you paid" id="assetValue">`, 'Leave blank to use what you paid.', 'asset-value-field')}
        ${field('Receipt', `<input class="input" type="text" name="receipt" value="${U.esc(data.receipt || '')}" placeholder="Invoice, photo, or file path">`, 'Optional receipt reference or file path', 'receipt-field')}
        ${field('Notes', `<textarea class="input" name="notes" rows="3" placeholder="Optional note">${U.esc(data.notes || '')}</textarea>`, '', 'full')}
        <div class="form-error full" id="formError"></div>
      </form>`;
    } else if (type === 'loan') {
      body = `<form id="entryForm" class="form-grid" novalidate>
        ${field('Date', `<input class="input" type="date" name="date" value="${U.esc(data.date || U.todayISO())}" required>`)}
        ${field('Amount', `<input class="input" type="number" name="amount" min="0.01" step="0.01" value="${data.amount != null ? data.amount : ''}" placeholder="0" required>`)}
        ${field('Currency', currencyField(data))}
        ${field('Person', UI.picker({ name: 'person', value: data.person, kind: 'person', placeholder: 'Who is it with? Pick a name or type a new one' }))}
        ${field('Type', `<select class="input" name="type">
          <option value="I lent"${data.type !== 'I borrowed' ? ' selected' : ''}>I lent — they owe me</option>
          <option value="I borrowed"${data.type === 'I borrowed' ? ' selected' : ''}>I borrowed — I owe them</option>
        </select>`)}
        ${field('Due date', `<input class="input" type="date" name="dueDate" value="${U.esc(data.dueDate || '')}">`)}
        ${field('Paid from / into', UI.picker({ name: 'account', value: data.account, kind: 'account', placeholder: 'M-Pesa, bank, cash…' }))}
        ${field('Funded by', UI.picker({ name: 'fundedBy', value: data.fundedBy || 'Mine', kind: 'fund', placeholder: 'Mine, or pick a group fund' }))}
        <div class="form-note full" id="fundNote" hidden></div>
        ${field('Interest / fee', `<input class="input" type="number" name="fee" min="0" step="0.01" value="${data.fee != null ? data.fee : 0}" placeholder="0">`)}
        ${field('Repaid so far', `<input class="input" type="number" name="repaid" min="0" step="0.01" value="${data.repaid != null ? data.repaid : 0}" placeholder="0">`)}
        ${field('Date repaid', `<input class="input" type="date" name="dateRepaid" value="${U.esc(data.dateRepaid || '')}">`)}
        ${field('Receipt', `<input class="input" type="text" name="receipt" value="${U.esc(data.receipt || '')}" placeholder="Invoice, photo, or file path">`, 'Optional receipt reference or file path', 'receipt-field')}
        ${field('Notes', `<textarea class="input" name="notes" rows="3" placeholder="Optional note">${U.esc(data.notes || '')}</textarea>`, '', 'full')}
        <div class="form-error full" id="formError"></div>
      </form>`;
    }

    UI.openModal({
      title, subtitle, body,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" type="submit" form="entryForm">${isEdit ? 'Save changes' : 'Add ' + type}</button>`,
      onMount(modal) {
        const form = modal.querySelector('#entryForm');
        UI.bindPickers(modal);
        const assetFlag = modal.querySelector('#assetFlag');
        const assetValue = modal.querySelector('#assetValue');
        const assetWrap = modal.querySelector('.asset-value-field');
        const catSelect = modal.querySelector('#entryCategory');
        const catAsset = {};
        s.config.categories.forEach((c) => { catAsset[c.name] = !!c.asset; });
        function assetShown() {
          const flag = assetFlag ? assetFlag.value : '';
          if (flag === 'Sold' || flag === 'No') return false;
          if (flag === 'Yes') return true;
          return !!(catSelect && catAsset[catSelect.value]);
        }
        function syncAsset() {
          if (!assetWrap) return;
          const show = assetShown();
          assetWrap.style.display = show ? '' : 'none';
          if (!show && assetValue) assetValue.value = '';
        }
        if (assetFlag) { assetFlag.addEventListener('change', syncAsset); syncAsset(); }
        if (catSelect) {
          ['change', 'input'].forEach((evt) => catSelect.addEventListener(evt, syncAsset));
        }

        /* Quick date chips: Today / Yesterday — appear beside the date input in
           income, spending and loan forms so the most common dates are one tap. */
        const dateInput = modal.querySelector('input[name="date"]');
        if (dateInput) {
          const wrap = dateInput.closest('.field') || dateInput.parentElement;
          if (wrap && !wrap.querySelector('.date-chips')) {
            const chips = document.createElement('div');
            chips.className = 'date-chips';
            chips.style.marginTop = '6px';
            chips.style.display = 'flex';
            chips.style.gap = '6px';
            const todayBtn = document.createElement('button');
            todayBtn.type = 'button';
            todayBtn.className = 'btn ghost sm';
            todayBtn.textContent = 'Today';
            todayBtn.addEventListener('click', () => {
              dateInput.value = U.todayISO();
              dateInput.dispatchEvent(new Event('input', { bubbles: true }));
              dateInput.dispatchEvent(new Event('change', { bubbles: true }));
            });
            const yesterdayBtn = document.createElement('button');
            yesterdayBtn.type = 'button';
            yesterdayBtn.className = 'btn ghost sm';
            yesterdayBtn.textContent = 'Yesterday';
            yesterdayBtn.addEventListener('click', () => {
              dateInput.value = U.addDaysISO(U.todayISO(), -1);
              dateInput.dispatchEvent(new Event('input', { bubbles: true }));
              dateInput.dispatchEvent(new Event('change', { bubbles: true }));
            });
            chips.appendChild(todayBtn);
            chips.appendChild(yesterdayBtn);
            wrap.appendChild(chips);
          }
        }

        /* Split entry UI handlers */
        const isSplitToggle = modal.querySelector('#isSplitToggle');
        const singleField = modal.querySelector('#singleSourceField') || modal.querySelector('#singleCategoryField');
        const splitFields = modal.querySelector('#splitFields');
        const splitRows = modal.querySelector('#splitRows');
        const addSplitRow = modal.querySelector('#addSplitRow');
        const splitTotalEl = modal.querySelector('#splitTotal');
        const splitTotalStatus = modal.querySelector('#splitTotalStatus');
        const amountInput = modal.querySelector('input[name="amount"]');
        const isIncomeType = type === 'income';

        function recalcSplitTotal() {
          if (!splitRows) return;
          const rows = splitRows.querySelectorAll('.split-row');
          let total = 0;
          rows.forEach((row) => {
            const amtInput = row.querySelector('input[type="number"][name*="amount"]');
            if (amtInput) total += Number(amtInput.value) || 0;
          });
          if (splitTotalEl) splitTotalEl.textContent = U.fmtMoney(total);
          if (splitTotalStatus) {
            const diff = Math.abs(total - (Number(amountInput?.value) || 0));
            splitTotalStatus.textContent = diff > 0.005 ? ' \u26a0 Does not match entry amount' : '';
            splitTotalStatus.style.color = diff > 0.005 ? 'var(--danger)' : 'inherit';
          }
        }

        function toggleSplit(enabled) {
          if (singleField) singleField.classList.toggle('hidden', enabled);
          if (splitFields) splitFields.classList.toggle('hidden', !enabled);
          if (enabled && splitRows && splitRows.children.length === 0) {
            addSplitRowClick();
            addSplitRowClick();
          }
          recalcSplitTotal();
        }

        function addSplitRowClick() {
          if (!splitRows) return;
          const idx = splitRows.children.length;
          const row = document.createElement('div');
          row.className = 'split-row';
          row.dataset.idx = idx;
          const pickerHtml = isIncomeType
            ? UI.picker({ name: 'splits[' + idx + '].source', value: '', kind: 'source', placeholder: 'Source' })
            : UI.picker({ name: 'splits[' + idx + '].category', value: '', kind: 'category', placeholder: 'Category' });
          row.innerHTML = pickerHtml + (isIncomeType
            ? '<input class="input" type="text" name="splits[' + idx + '].account" value="" placeholder="Account">'
            : '<input class="input" type="text" name="splits[' + idx + '].paidTo" value="" placeholder="Paid to">') + `
            <input class="input" type="number" name="splits[${idx}].amount" min="0.01" step="0.01" value="" placeholder="Amount" required>
            <input class="input" type="text" name="splits[${idx}].notes" value="" placeholder="Notes">
            <input class="input" type="text" name="splits[${idx}].receipt" value="" placeholder="Receipt">
            <button type="button" class="icon-btn sm danger split-remove" title="Remove">${I('trash', 14)}</button>`;
          splitRows.appendChild(row);
          UI.bindPickers(row);
          row.querySelectorAll('input[type="number"]').forEach((inp) => {
            inp.addEventListener('input', recalcSplitTotal);
            inp.addEventListener('change', recalcSplitTotal);
          });
          row.querySelector('.split-remove').addEventListener('click', () => {
            row.remove();
            splitRows.querySelectorAll('.split-row').forEach((r, i) => {
              r.dataset.idx = i;
              r.querySelectorAll('[name]').forEach((el) => {
                el.name = el.name.replace(/\[\d+\]/, '[' + i + ']');
              });
            });
            recalcSplitTotal();
          });
          recalcSplitTotal();
        }

        if (isSplitToggle) {
          isSplitToggle.addEventListener('change', () => toggleSplit(isSplitToggle.checked));
          toggleSplit(isSplitToggle.checked);
        }
        if (addSplitRow) addSplitRow.addEventListener('click', addSplitRowClick);
        if (amountInput) amountInput.addEventListener('input', recalcSplitTotal);
        if (splitRows) {
          splitRows.querySelectorAll('input[type="number"]').forEach((inp) => {
            inp.addEventListener('input', recalcSplitTotal);
            inp.addEventListener('change', recalcSplitTotal);
          });
          splitRows.querySelectorAll('.split-remove').forEach((btn) => {
            btn.addEventListener('click', () => {
              const row = btn.closest('.split-row');
              if (row) {
                row.remove();
                splitRows.querySelectorAll('.split-row').forEach((r, i) => {
                  r.dataset.idx = i;
                  r.querySelectorAll('[name]').forEach((el) => {
                    el.name = el.name.replace(/\[\d+\]/, '[' + i + ']');
                  });
                });
                recalcSplitTotal();
              }
            });
          });
        }

        /* The fund choice changes what the loan *means*, so the form says so
           while the choice is being made rather than after the fact. */
        const fundInput = modal.querySelector('[name="fundedBy"]');
        const fundNote = modal.querySelector('#fundNote');
        function syncFund() {
          if (!fundInput || !fundNote) return;
          const name = (fundInput.value || '').trim();
          if (!name || name === 'Mine') { fundNote.hidden = true; fundNote.textContent = ''; return; }
          const share = Number((s.config.fundShares || {})[name]) || 0;
          fundNote.hidden = false;
          fundNote.textContent = share > 0
            ? `Group-funded. It stays out of your savings, net worth and totals; ${share}% of the interest is yours.`
            : 'Group-funded. It stays out of your savings, net worth and totals; the interest all belongs to the fund.';
        }
        if (fundInput) { ['change', 'input'].forEach((evt) => fundInput.addEventListener(evt, syncFund)); syncFund(); }

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const d = Object.fromEntries(fd.entries());
          const err = modal.querySelector('#formError');
          const fail = (msg) => { err.textContent = msg; err.classList.add('show'); };
          err.classList.remove('show');
          if (!d.date) return fail('Please choose a date.');
          const amount = Number(d.amount);
          if (!isFinite(amount) || amount <= 0) return fail('Enter an amount greater than zero.');

          /* Every entry carries the currency it was typed in.
               That is what makes conversion safe: the number never moves, and
               the app converts it *from its own currency* whenever the reader
               asks to see another one. A book typed half in USD and half in
               KES therefore reads correctly in either. */
            const stamp = () => ({ currency: (d.currency || M.Rates.base()).trim().toUpperCase() });

            /* Helper to parse split rows from form data */
            const parseSplits = (prefix, isIncome) => {
              const splits = [];
              const keys = Object.keys(d).filter((k) => k.startsWith(prefix));
              const indices = new Set(keys.map((k) => k.match(/\[(\d+)\]/)?.[1]).filter(Boolean));
              indices.forEach((idx) => {
                const split = {};
                if (isIncome) {
                  split.source = d[`${prefix}[${idx}].source`] || '';
                  split.account = d[`${prefix}[${idx}].account`] || '';
                } else {
                  split.category = d[`${prefix}[${idx}].category`] || '';
                  split.paidTo = d[`${prefix}[${idx}].paidTo`] || '';
                }
                split.amount = Number(d[`${prefix}[${idx}].amount`]) || 0;
                split.notes = d[`${prefix}[${idx}].notes`] || '';
                split.receipt = d[`${prefix}[${idx}].receipt`] || '';
                if (isIncome ? split.source : split.category) {
                  splits.push(split);
                }
              });
              return splits;
            };

            if (type === 'income') {
            const isSplit = d.isSplit === 'on';
            let payload;
            if (isSplit) {
              const splits = parseSplits('splits', true);
              if (splits.length < 2) return fail('Add at least 2 split rows, or uncheck "Split entry".');
              const splitTotal = splits.reduce((s, x) => s + x.amount, 0);
              if (Math.abs(splitTotal - amount) > 0.005) return fail(`Split amounts (${U.fmtMoney(splitTotal)}) must equal entry amount (${U.fmtMoney(amount)}).`);
              payload = Object.assign({ date: d.date, amount, splits, notes: (d.notes || '').trim(), receipt: (d.receipt || '').trim() }, stamp());
            } else {
              if (!d.source) return fail('Choose an income source.');
              payload = Object.assign({ date: d.date, amount, source: d.source, account: d.account || '', notes: (d.notes || '').trim(), receipt: (d.receipt || '').trim() }, stamp());
            }
            /* A new entry that matches one already there asks first; a cancelled
               answer reopens the form with what was typed, so nothing is lost. */
            if (!isEdit && !(await confirmDuplicate('income', payload, amount))) {
              PH.openEntry(type, id, Object.assign({}, d, { amount }));
              return;
            }
            S.commit((st) => {
              /* Remember anything typed fresh so it shows up in future dropdowns. */
              if (!isSplit) { S.remember('source', d.source); S.remember('account', d.account); }
              else { splits.forEach((sp) => { if (sp.source) S.remember('source', sp.source); if (sp.account) S.remember('account', sp.account); }); }
              if (isEdit) Object.assign(st.income.find((t) => t.id === id), payload);
              else st.income.push(Object.assign({ id: U.uid('i') }, payload));
            });
            UI.closeModal(); UI.refresh(); UI.toast(isEdit ? 'Income updated' : 'Income added — dashboard updated');
          } else if (type === 'spending') {
            const isSplit = d.isSplit === 'on';
            let payload;
            if (isSplit) {
              const splits = parseSplits('splits', false);
              if (splits.length < 2) return fail('Add at least 2 split rows, or uncheck "Split entry".');
              const splitTotal = splits.reduce((s, x) => s + x.amount, 0);
              if (Math.abs(splitTotal - amount) > 0.005) return fail(`Split amounts (${U.fmtMoney(splitTotal)}) must equal entry amount (${U.fmtMoney(amount)}).`);
              const flag = d.assetFlag || '';
              const categoryAsset = !!(s.config.categories.find((c) => c.name === splits[0].category) || {}).asset;
              const keepAsset = flag === 'Yes' || (flag === '' && categoryAsset);
              payload = Object.assign({
                date: d.date, amount, splits,
                assetFlag: flag, assetValue: keepAsset && d.assetValue !== '' ? Number(d.assetValue) : null,
                notes: (d.notes || '').trim(), receipt: (d.receipt || '').trim(),
              }, stamp());
            } else {
              if (!d.category) return fail('Choose a category.');
              const flag = d.assetFlag || '';
              const categoryAsset = !!(s.config.categories.find((c) => c.name === d.category) || {}).asset;
              const keepAsset = flag === 'Yes' || (flag === '' && categoryAsset);
              payload = Object.assign({
                date: d.date, amount, category: d.category, paidTo: (d.paidTo || '').trim(),
                account: d.account || '', notes: (d.notes || '').trim(),
                assetFlag: flag, assetValue: keepAsset && d.assetValue !== '' ? Number(d.assetValue) : null,
                receipt: (d.receipt || '').trim(),
              }, stamp());
            }
            /* Same guard for money going out: the category stands in for the source. */
            if (!isEdit && !(await confirmDuplicate('spending', payload, amount))) {
              PH.openEntry(type, id, Object.assign({}, d, { amount }));
              return;
            }
            S.commit((st) => {
              if (!isSplit) { S.remember('category', d.category); S.remember('account', d.account); }
              else { splits.forEach((sp) => { if (sp.category) S.remember('category', sp.category); if (sp.paidTo) S.remember('source', sp.paidTo); S.remember('account', d.account); }); }
              if (isEdit) Object.assign(st.spending.find((t) => t.id === id), payload);
              else st.spending.push(Object.assign({ id: U.uid('s') }, payload));
            });
            UI.closeModal(); UI.refresh(); UI.toast(isEdit ? 'Spending updated' : 'Spending added — dashboard updated');
          } else if (type === 'loan') {
            if (!d.person.trim()) return fail('Enter the person or business name.');
            const payload = Object.assign({
              date: d.date, amount, person: d.person.trim(), type: d.type,
              dueDate: d.dueDate || '', fee: Number(d.fee) || 0, repaid: Number(d.repaid) || 0,
              dateRepaid: d.dateRepaid || '', notes: (d.notes || '').trim(), receipt: (d.receipt || '').trim(),
              account: (d.account || '').trim(),
              fundedBy: (d.fundedBy || 'Mine').trim() || 'Mine',
            }, stamp());
            S.commit((st) => {
              if (isEdit) Object.assign(st.loans.find((t) => t.id === id), payload);
              else st.loans.push(Object.assign({ id: U.uid('l') }, payload));
              /* A fund typed here becomes a real fund, so the next loan can
                 pick it rather than type it again. */
              if (payload.fundedBy && payload.fundedBy !== 'Mine') S.remember('fund', payload.fundedBy);
              /* The interest entries follow the loan, whatever just changed. */
              S.syncLoanEffects(isEdit ? id : st.loans[st.loans.length - 1].id);
            });
            UI.closeModal(); UI.refresh(); UI.toast(isEdit ? 'Loan updated' : 'Loan added — dashboard updated');
          }
        });
      },
    });
  };

  PH.openOpening = function () {
    const s = S.get();
    UI.openModal({
      title: 'Opening savings balance',
      subtitle: 'The starting point. Everything dated after this is added automatically.',
      body: `<form id="openingForm" class="form-grid" novalidate>
        ${field('Savings balance as at', `<input class="input" type="date" name="openingDate" value="${U.esc(s.savings.openingDate || U.todayISO())}" required>`)}
        ${field('Balance on that date', `<input class="input" type="number" name="openingBalance" step="0.01" value="${s.savings.openingBalance || 0}" required>`)}
        <p class="form-note full">Only entries dated after this day are counted toward today's savings balance.</p>
        <div class="form-error full" id="formError"></div>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" type="submit" form="openingForm">Save opening balance</button>`,
      onMount(modal) {
        modal.querySelector('#openingForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const d = Object.fromEntries(fd.entries());
          if (!d.openingDate) return;
          S.commit((st) => { st.savings.openingDate = d.openingDate; st.savings.openingBalance = Number(d.openingBalance) || 0; });
          UI.closeModal(); UI.refresh(); UI.toast('Opening balance saved');
        });
      },
    });
  };

  PH.openCategory = function (name) {
    const s = S.get();
    const existing = name ? s.config.categories.find((c) => c.name === name) : null;
    UI.openModal({
      title: existing ? 'Edit category' : 'Add spending category',
      subtitle: 'Categories drive the group totals, budgets and asset list.',
      body: `<form id="categoryForm" class="form-grid" novalidate>
        ${field('Category name', `<input class="input" type="text" name="name" value="${U.esc(existing ? existing.name : '')}" placeholder="e.g. School fees" required>`)}
        ${field('Belongs to group', UI.picker({ name: 'group', value: existing ? existing.group : (s.config.groups[0] || ''), kind: 'group', placeholder: 'Pick a group or type a new one' }))}
        ${field('Monthly budget (optional)', `<input class="input" type="number" name="budget" min="0" step="0.01" value="${existing ? existing.budget || '' : ''}" placeholder="0">`)}
        ${field('Asset category?', `<label class="checkline"><input type="checkbox" name="asset" ${existing && existing.asset ? 'checked' : ''}> Purchases in this category are kept as assets</label>`, '', 'full')}
        ${field('Rollover unused to next month?', `<label class="checkline"><input type="checkbox" name="rollover" ${existing && existing.rollover ? 'checked' : ''}> Unused budget carries over to the next month (envelope budget)</label>`, '', 'full')}
        <div class="form-error full" id="formError"></div>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" type="submit" form="categoryForm">${existing ? 'Save category' : 'Add category'}</button>`,
      onMount(modal) {
        modal.querySelector('#categoryForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const d = Object.fromEntries(new FormData(e.target).entries());
          const name = (d.name || '').trim();
          const err = modal.querySelector('#formError');
          if (!name) { err.textContent = 'Give the category a name.'; err.classList.add('show'); return; }
          if (!existing && s.config.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
            err.textContent = 'A category with that name already exists.'; err.classList.add('show'); return;
          }
          const payload = { name, group: d.group, budget: Number(d.budget) || 0, asset: !!d.asset, rollover: !!d.rollover };
          S.commit((st) => {
            if (existing) {
              const cat = st.config.categories.find((c) => c.name === existing.name);
              if (existing.name !== name) {
                st.spending.forEach((t) => { if (t.category === existing.name) t.category = name; });
              }
              Object.assign(cat, payload);
            } else {
              /* A group typed here becomes a real group: it shows up in Settings and in
                 every filter, not just on this one category. */
              if (payload.group && !st.config.groups.includes(payload.group)) st.config.groups.push(payload.group);
              st.config.categories.push(payload);
            }
          });
          UI.closeModal(); UI.refresh(); UI.toast(existing ? 'Category updated' : 'Category added');
        });
      },
    });
  };

  /* --------------------------------------------------------------- deletes */
  /* Every delete asks first, and every single-entry delete can be undone for
     a few seconds. The undo snapshot is a deep copy of exactly the store
     lists the delete is about to mutate, taken after the reader confirms and
     before anything commits: putting those lists back brings the side effects
     with them — a deleted loan's interest entries included. */
  function snapshotLists(names) {
    const s = S.get();
    const snap = {};
    (names || []).forEach((name) => { snap[name] = JSON.parse(JSON.stringify(s[name] || [])); });
    return snap;
  }

  PH.confirmDelete = async function (opts) {
    const ok = await UI.confirmDialog({
      title: opts.title || 'Delete this entry?',
      message: opts.message || 'This cannot be undone.',
      confirmLabel: opts.confirmLabel || 'Delete',
      tone: 'danger',
    });
    if (!ok) return false;
    const snapshot = opts.snapshot ? snapshotLists(opts.snapshot) : null;
    S.commit(opts.commit);
    UI.refresh();
    if (snapshot) {
      /* undoToast refreshes and confirms once restore() has put the
         snapshot lists back. */
      UI.undoToast(opts.toast || 'Deleted', () => {
        S.commit((st) => {
          Object.keys(snapshot).forEach((name) => {
            st[name] = JSON.parse(JSON.stringify(snapshot[name]));
          });
        });
      });
    } else {
      UI.toast(opts.toast || 'Deleted');
    }
    return true;
  };

  /* --------------------------------------------------------------- actions */
  UI.action('add-entry', () => PH.openEntry(PH.defaultEntryType(), null, PH.defaultsForType(PH.defaultEntryType())));
  UI.action('add-income', () => PH.openEntry('income'));
  UI.action('add-spending', () => PH.openEntry('spending'));
  UI.action('add-loan', () => PH.openEntry('loan'));
  UI.action('add-asset', () => PH.openAsset());
  UI.action('edit-income', (el) => PH.openEntry('income', el.dataset.id));
  UI.action('edit-spending', (el) => PH.openEntry('spending', el.dataset.id));
  /* Duplicate: a new entry dated today, prefilled from the source. The id and
     anything tying the entry to a loan (auto, loanId) stay behind, so the copy
     is an ordinary entry of its own — and if a same-day twin is already
     there, the usual duplicate guard asks on save rather than assuming. */
  UI.action('duplicate-entry', (el) => {
    const type = el.dataset.kind;
    if (type !== 'income' && type !== 'spending') return;
    const source = (S.get()[type] || []).find((t) => t.id === el.dataset.id);
    if (!source) return;
    const fields = type === 'income'
      ? ['source', 'account', 'notes', 'amount']
      : ['category', 'paidTo', 'account', 'notes', 'amount', 'assetFlag', 'assetValue'];
    const defaults = Object.assign({}, PH.defaultsForType(type));
    fields.forEach((f) => { if (source[f] != null) defaults[f] = source[f]; });
    /* Include splits if present */
    if (source.splits && source.splits.length > 1) {
      defaults.splits = source.splits.map((s) => ({ ...s }));
    }
    defaults.date = U.todayISO();
    PH.openEntry(type, null, defaults);
  });
  UI.action('edit-loan', (el) => PH.openEntry('loan', el.dataset.id));
  UI.action('edit-asset', (el) => {
    const standalone = S.get().assets.find((a) => a.id === el.dataset.id);
    if (standalone) PH.openAsset(el.dataset.id);
    else PH.openEntry('spending', el.dataset.id);
  });
  UI.action('edit-opening', () => PH.openOpening());
  UI.action('add-category', () => PH.openCategory());
  UI.action('edit-category', (el) => PH.openCategory(el.dataset.name));

  /* Log an asset directly — no spending row needed. */
  PH.openAsset = function (id) {
    const s = S.get();
    const record = s.assets.find((a) => a.id === id) || null;
    const isEdit = !!record;
    const data = record || { date: U.todayISO(), cost: '', value: '', item: '', category: '', status: 'Owned' };
    const preferredCategory = s.config.categories.find((c) => c.asset) || null;
    const existingCategory = data.category || (preferredCategory ? preferredCategory.name : '');
    UI.openModal({
      title: isEdit ? 'Edit asset' : 'Log an asset',
      subtitle: 'Something you own that was not entered as a spending entry. It counts straight into your net worth.',
      body: `<form id="assetForm" class="form-grid" novalidate>
        ${field('What is it?', `<input class="input" type="text" name="item" value="${U.esc(data.item)}" placeholder="e.g. Samsung TV, sofa set" required>`)}
        ${field('Category', UI.picker({ name: 'category', value: existingCategory, kind: 'category', placeholder: 'Pick a category or type a new one' }))}
        ${field('Date acquired', `<input class="input" type="date" name="date" value="${U.esc(data.date || U.todayISO())}" required>`)}
        ${field('What it cost', `<input class="input" type="number" name="cost" min="0" step="0.01" value="${data.cost != null ? data.cost : ''}" placeholder="0" required>`)}
        ${field('Value now', `<input class="input" type="number" name="value" min="0" step="0.01" value="${data.value != null ? data.value : ''}" placeholder="Defaults to what it cost">`)}
        ${field('Status', `<select class="input" name="status">
          <option value="Owned"${data.status !== 'Sold' ? ' selected' : ''}>Owned — counts towards net worth</option>
          <option value="Sold"${data.status === 'Sold' ? ' selected' : ''}>Sold — no longer counts</option>
        </select>`)}
        ${field('Notes', `<textarea class="input" name="notes" rows="3" placeholder="Optional note">${U.esc(data.notes || '')}</textarea>`, '', 'full')}
        ${field('Receipt', `<input class="input" type="text" name="receipt" value="${U.esc(data.receipt || '')}" placeholder="Invoice, photo, or file path">`, 'Optional receipt reference or file path', 'receipt-field')}
        <div class="form-error full" id="formError"></div>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" type="submit" form="assetForm">${isEdit ? 'Save changes' : 'Add asset'}</button>`,
      onMount(modal) {
        const form = modal.querySelector('#assetForm');
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const d = Object.fromEntries(new FormData(form).entries());
          const err = modal.querySelector('#formError');
          const fail = (m) => { err.textContent = m; err.classList.add('show'); };
          err.classList.remove('show');
          const item = (d.item || '').trim();
          const cost = Number(d.cost);
          const value = d.value === '' || d.value == null ? cost : Number(d.value);
          if (!item) return fail('Give the asset a name.');
          if (!isFinite(cost) || cost < 0) return fail('Enter what it cost.');
          if (!isFinite(value) || value < 0) return fail('Enter a value, or leave it blank.');
          const payload = {
            item, category: d.category || '', date: d.date || U.todayISO(),
            cost, value, status: d.status === 'Sold' ? 'Sold' : 'Owned', notes: (d.notes || '').trim(), receipt: (d.receipt || '').trim(),
          };
          S.commit((st) => {
            S.remember('category', payload.category);
            if (isEdit) Object.assign(st.assets.find((a) => a.id === id), payload);
            else st.assets.push(Object.assign({ id: U.uid('a') }, payload));
          });
          UI.closeModal(); UI.refresh();
          UI.toast(isEdit ? 'Asset updated' : 'Asset logged — net worth updated');
        });
      },
    });
  };

  /* Each snapshot names exactly the lists its commit mutates. A loan's
     commit also runs syncLoanEffects, which rewrites the interest entries
     it made in income and spending, so all three lists are snapshotted and
     an undo brings the loan and its entries back together. Spending-backed
     assets live in the spending list itself (the asset register reads them
     from there), so spending alone is the whole story for those. */
  UI.action('delete-income', (el) => PH.confirmDelete({
    title: 'Delete this income entry?',
    message: 'The entry will be removed and every total will recalculate. You can undo straight after.',
    snapshot: ['income'],
    commit: (st) => { st.income = st.income.filter((t) => t.id !== el.dataset.id); },
    toast: 'Income entry deleted',
  }));
  UI.action('delete-spending', (el) => PH.confirmDelete({
    title: 'Delete this spending entry?',
    message: 'The entry will be removed, including any asset value it created.',
    snapshot: ['spending'],
    commit: (st) => { st.spending = st.spending.filter((t) => t.id !== el.dataset.id); },
    toast: 'Spending entry deleted',
  }));
  UI.action('delete-loan', (el) => PH.confirmDelete({
    title: 'Delete this loan?',
    message: 'The loan and its repayment history will be removed.',
    snapshot: ['loans', 'income', 'spending'],
    commit: (st) => {
        /* The loan goes first: with it gone, the sync can only remove the
           entries it made, never rebuild them. */
        st.loans = st.loans.filter((t) => t.id !== el.dataset.id);
        S.syncLoanEffects(el.dataset.id);
      },
    toast: 'Loan deleted',
  }));
  UI.action('delete-asset-standalone', (el) => PH.confirmDelete({
    title: 'Delete this asset?',
    message: 'The asset stops counting towards your net worth.',
    snapshot: ['assets'],
    commit: (st) => { st.assets = st.assets.filter((a) => a.id !== el.dataset.id); },
    toast: 'Asset deleted',
  }));
  UI.action('delete-asset', (el) => PH.confirmDelete({
    title: 'Remove this asset?',
    message: 'This removes the original spending entry and its asset value.',
    snapshot: ['spending'],
    commit: (st) => { st.spending = st.spending.filter((t) => t.id !== el.dataset.id); },
    toast: 'Asset removed',
  }));
  UI.action('delete-category', (el) => {
    const name = el.dataset.name;
    const used = S.get().spending.some((t) => t.category === name);
    return PH.confirmDelete({
      title: 'Delete this category?',
      message: used ? 'Entries using this category will be moved to “Other”.' : 'This category is not used by any entries.',
      commit: (st) => {
        st.config.categories = st.config.categories.filter((c) => c.name !== name);
        st.spending.forEach((t) => { if (t.category === name) t.category = 'Other'; });
      },
      toast: 'Category deleted',
    });
  });

/* ================================================================== page renderers */

/* Landing page — shown when #/landing is visited (or the SPA entry point
   when no hash is present and the user is already signed in). */
  M.Pages.landing = function () {
    const s = S.get();
    const name = s.config.name ? `, ${U.esc(s.config.name)}` : '';
    return {
      html: `
        ${UI.pageHead({
          eyebrow: 'MONETA',
          title: M.I18n && M.I18n.t('page.landing', 'Moneta'),
          subtitle: 'Personal finance tracker with encrypted cloud sync',
          actions: `<button class="btn ghost" data-action="add-entry">${I('plus', 16)} Add entry</button>`,
        })}
        <div class="landing-wrapper">
          <h2>Welcome to Moneta</h2>
          <p>Your personal finance tracker with automatic dashboard, encrypted cloud sync, and support for multiple languages and currencies.</p>
          ${name ? `<p class="sub">Signed in as ${U.esc(name)}</p>` : ''}
          <div class="landing-features">
            <div class="feature">
              <h3>Track income &amp; spending</h3>
              <p>Add entries by source or category, automatically grouped for dashboards and reports.</p>
            </div>
            <div class="feature">
              <h3>Savings goals</h3>
              <p>Set targets and track progress toward your financial goals.</p>
            </div>
            <div class="feature">
              <h3>Cloud sync</h3>
              <p>Sync your ledger across devices with end-to-end encrypted vaults.</p>
            </div>
          </div>
          ${s && s.income && s.income.length > 0 ? `<p>You have ${s.income.length} income entries.</p>` : ''}
          ${s && s.spending && s.spending.length > 0 ? `<p>You have ${s.spending.length} spending entries.</p>` : ''}
        </div>`,
      after() {
        // Landing page doesn't need post-render initialization
      },
    };
  };

/* About page — shown when #/about is visited. */
  M.Pages.about = function () {
    const s = S.get();
    const name = s.config.name ? `, ${U.esc(s.config.name)}` : '';
    return {
      html: `
        ${UI.pageHead({
          eyebrow: 'ABOUT',
          title: M.I18n && M.I18n.t('page.about', 'About Moneta'),
          subtitle: 'Learn about Moneta personal finance tracker',
          actions: `<button class="btn ghost" data-action="close-modal">Close</button>`,
        })}
        <div class="about-wrapper">
          <h2>About Moneta</h2>
          <p>Moneta is a personal finance tracker designed to help you understand where your money goes and where it comes from.</p>
          <h3>Key Principles</h3>
          <ul>
            <li><strong>Privacy first.</strong> Your data is encrypted and stays under your control.</li>
            <li><strong>Offline-first.</strong> Everything works without an internet connection; sync is optional.</li>
            <li><strong>International.</strong> Available in 15+ languages and multiple currencies.</li>
            <li><strong>Auto-signout.</strong> Your session expires after 5 minutes of inactivity.</li>
          </ul>
          <h3>Features</h3>
          <ul>
            <li>Income and spending tracking with categories and sources</li>
            <li>Loan and asset management</li>
            <li>Savings goals and progress tracking</li>
            <li>Recurring entry automation</li>
            <li>Cloud sync via Supabase with encrypted vault</li>
            <li>Internationalization in 15+ languages</li>
          </ul>
          <h3>Privacy</h3>
          <p>Your data stays on your device. Moneta uses end-to-end encryption for cloud sync, and your password never leaves your device. The server only handles encrypted sync bundles.</p>
          ${name ? `<p class="sub">Signed in as ${U.esc(name)}</p>` : ''}
          <p>© 2026 Moneta. All rights reserved.</p>
          <button class="btn ghost" data-action="close-modal">Close</button>
        </div>`,
      after() {
        // About page doesn't need post-render initialization
      },
    };
  };

/* Sign-in / sign-up page — shown when the user is not signed in.
   This renderer is used by the render() guard: if (!S.get()) { M.Auth.renderAuth('signin'); return; }.
   Kept here for reference and for cases where an explicit page render is needed. */
  M.Pages.signin = function () {
    return {
      html: M.Auth.renderAuth('signin'),
      after() {
        // Auth screen post-render handled by auth.js itself
      },
    };
  };

})(window.M);
