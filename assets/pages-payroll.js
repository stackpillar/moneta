/**
 * Moneta — Payroll.
 *
 * Two jobs, kept distinct:
 *  - TRACKING: every payment actually made, whatever the amount — the
 *    payment sheet is an Excel-like ledger per employee (date, amount,
 *    period covered, method, note), editable inline, with week/month/range
 *    totals. Daily and casual workers live here: no schedule, no amount
 *    expected in advance.
 *  - SCHEDULING: weekly, fortnightly and monthly staff have due dates
 *    anchored on their first due date. A due date settles only when the
 *    user marks a payment as settling it — fixed amounts by reaching the
 *    total (part payments show the balance), variable amounts by marking
 *    the payment complete. Advances and extras never settle anything.
 *
 * Every recorded payment appears exactly once in Spending (category
 * “Salaries & wages”, tagged with the payment id): editing or deleting
 * the payment updates or removes that expense, so payroll totals and the
 * ledger can never disagree. Editing the expense itself is blocked in
 * Spending (it shows a “from payroll” badge).
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;

  const TYPES = {
    daily: { label: 'Daily', scheduled: false, step: null, perMonth: 0 },
    weekly: { label: 'Weekly', scheduled: true, step: (d) => U.addDaysISO(d, 7), perMonth: 52 / 12 },
    biweekly: { label: 'Fortnightly', scheduled: true, step: (d) => U.addDaysISO(d, 14), perMonth: 26 / 12 },
    monthly: { label: 'Monthly', scheduled: true, step: (d) => U.addMonthsISO(d, 1), perMonth: 1 },
    casual: { label: 'Casual / irregular', scheduled: false, step: null, perMonth: 0 },
  };
  const METHODS = ['Cash', 'M-Pesa', 'Bank', 'Other'];
  const EXPENSE_CATEGORY = 'Salaries & wages';

  function ensure(s) {
    if (!s.payroll || !Array.isArray(s.payroll.employees)) s.payroll = { employees: [], payments: [], attendance: [] };
    if (!Array.isArray(s.payroll.payments)) s.payroll.payments = [];
    if (!Array.isArray(s.payroll.attendance)) s.payroll.attendance = [];
    return s.payroll;
  }
  function isScheduled(emp) { return !!(TYPES[emp.payType] && TYPES[emp.payType].scheduled); }
  function fixedAmount(emp) { return emp.amount != null && Number(emp.amount) > 0 ? Number(emp.amount) : null; }
  function paymentsFor(s, employeeId) {
    return ensure(s).payments.filter((p) => p.employeeId === employeeId);
  }
  function settledInfo(emp, s, due) {
    const mine = paymentsFor(s, emp.id).filter((p) => p.settlesDue && p.dueDate === due);
    const total = U.sum(mine, (p) => p.amount);
    const fixed = fixedAmount(emp);
    const complete = mine.some((p) => p.complete) || (fixed != null && total >= fixed);
    return { total, complete, balance: fixed != null ? Math.max(0, fixed - total) : null, count: mine.length };
  }
  /* The earliest due date not yet completely settled, walking the anchored
     sequence. Only meaningful for scheduled types. */
  function nextUnsettled(emp, s) {
    if (!isScheduled(emp)) return null;
    const step = TYPES[emp.payType].step;
    let due = emp.firstDue || U.todayISO();
    let guard = 0;
    while (guard++ < 600) {
      if (!settledInfo(emp, s, due).complete) return due;
      due = step(due);
    }
    return due;
  }
  function dueInfo(emp, s) {
    const today = U.todayISO();
    const mine = paymentsFor(s, emp.id).slice().sort((a, b) => b.date.localeCompare(a.date));
    const fixed = fixedAmount(emp);
    const base = { fixed, lastPayment: mine[0] || null, paidCount: mine.length, partPaid: false, balance: null, settledTotal: 0 };
    if (emp.payType === 'daily') {
      const todayPays = mine.filter((p) => p.date === today);
      const paidToday = U.sum(todayPays, (p) => p.amount);
      return { ...base, due: null, days: null, status: paidToday > 0 ? 'Paid today' : 'Not yet today', paidToday };
    }
    if (emp.payType === 'casual') {
      return { ...base, due: null, days: null, status: mine.length ? 'Casual' : 'No payments yet' };
    }
    const due = nextUnsettled(emp, s);
    const info = settledInfo(emp, s, due);
    const days = U.daysBetween(today, due);
    let status = 'Scheduled';
    if (!emp.active) status = 'Inactive';
    else if (days < 0) status = 'Overdue';
    else if (days === 0) status = 'Due today';
    else if (days <= 7) status = 'Due soon';
    return { ...base, due, days, status, balance: info.balance, settledTotal: info.total, partPaid: info.total > 0 && !info.complete };
  }
  function toneFor(status) {
    return { Overdue: 'red', 'Due today': 'orange', 'Due soon': 'orange', Scheduled: 'teal', Inactive: 'gray',
      'Paid today': 'green', 'Not yet today': 'gray', Casual: 'teal', 'No payments yet': 'gray' }[status] || 'gray';
  }
  function weekRange(refISO) {
    const d = new Date(refISO + 'T12:00:00');
    const dow = (d.getDay() + 6) % 7; /* Monday = 0 */
    const monday = U.addDaysISO(refISO, -dow);
    return { from: monday, to: U.addDaysISO(monday, 6) };
  }
  function summary(s) {
    s = s || S.get();
    const pr = ensure(s);
    const today = U.todayISO();
    const monthKey = today.slice(0, 7);
    const rows = pr.employees.map((emp) => ({ emp, ...dueInfo(emp, s) }));
    const active = rows.filter((r) => r.emp.active);
    const scheduledActive = active.filter((r) => isScheduled(r.emp));
    const dueNow = scheduledActive.filter((r) => r.days <= 0);
    const overdue = scheduledActive.filter((r) => r.days < 0);
    const wk = weekRange(today);
    const inRange = (p, from, to) => p.date >= from && p.date <= to;
    return {
      rows,
      activeCount: active.length,
      inactiveCount: pr.employees.length - active.length,
      dueNow,
      dueNowTotal: U.sum(dueNow, (r) => r.balance || 0),
      dueVariableCount: dueNow.filter((r) => r.fixed == null).length,
      overdue,
      overdueTotal: U.sum(overdue, (r) => r.balance || 0),
      paidToday: U.sum(pr.payments.filter((p) => p.date === today), (p) => p.amount),
      paidThisMonth: U.sum(pr.payments.filter((p) => p.date.slice(0, 7) === monthKey), (p) => p.amount),
      paidWeek: U.sum(pr.payments.filter((p) => inRange(p, wk.from, wk.to)), (p) => p.amount),
      monthlyCostEstimate: U.sum(scheduledActive.filter((r) => r.fixed != null), (r) => r.fixed * TYPES[r.emp.payType].perMonth),
      nextDueDate: scheduledActive.length ? scheduledActive.map((r) => r.due).sort()[0] : '',
    };
  }

  /* ------------------------------------------------- expense synchronisation */
  function syncExpense(st, payment) {
    if (!st.config.categories.some((c) => c.name === EXPENSE_CATEGORY)) {
      st.config.categories.push({
        name: EXPENSE_CATEGORY, group: (st.config.groups[0] || 'Other'), budget: 0, asset: false, rollover: false,
      });
    }
    const fields = {
      date: payment.date, amount: Number(payment.amount) || 0,
      category: EXPENSE_CATEGORY, paidTo: payment.employeeName || '',
      account: payment.method || payment.account || '',
      notes: payment.notes ? `Payroll: ${payment.notes}` : 'Payroll payment',
      assetFlag: '', assetValue: null,
      currency: String(payment.currency || st.config.currency || '').toUpperCase(),
      payrollId: payment.id,
    };
    const existing = st.spending.find((t) => t.payrollId === payment.id || t.id === payment.expenseId);
    if (existing) {
      Object.assign(existing, fields);
      payment.expenseId = existing.id;
    } else {
      const entry = { id: U.uid('s'), receipt: payment.receipt || '', ...fields };
      st.spending.push(entry);
      payment.expenseId = entry.id;
    }
  }
  function removeExpense(st, paymentId) {
    st.spending = st.spending.filter((t) => t.payrollId !== paymentId);
  }
  function recordPayment(st, data) {
    const payroll = ensure(st);
    const payment = {
      id: U.uid('p'), employeeId: data.employeeId, employeeName: data.employeeName || '',
      date: data.date || U.todayISO(), amount: Number(data.amount) || 0,
      dueDate: data.dueDate || '', settlesDue: !!data.settlesDue, complete: !!data.complete,
      periodCovered: String(data.periodCovered || ''), method: String(data.method || ''),
      account: String(data.account || data.method || ''), notes: String(data.notes || ''),
      receipt: String(data.receipt || ''), expenseId: '',
      currency: String(st.config.currency || '').toUpperCase(),
    };
    payroll.payments.push(payment);
    syncExpense(st, payment);
    return payment;
  }

  M.Payroll = { ensure, nextUnsettled, dueInfo, summary, paymentsFor, PERIODS: TYPES, TYPES, isScheduled, fixedAmount, recordPayment, syncExpense, removeExpense, weekRange };

  /* --------------------------------------------------------------- helpers */
  function typeLabel(emp) { return (TYPES[emp.payType] || TYPES.monthly).label; }
  function amountText(emp) {
    const f = fixedAmount(emp);
    if (f != null) return money(f);
    return emp.payType === 'daily' ? 'Varies daily' : 'Amount varies';
  }
  function methodOptions(selected) {
    const extra = selected && !METHODS.includes(selected) ? [selected] : [];
    return ['', ...METHODS, ...extra].map((m) => `<option value="${U.esc(m)}"${m === selected ? ' selected' : ''}>${m === '' ? '—' : U.esc(m)}</option>`).join('');
  }
  function accountDatalist(selected) {
    const s = S.get();
    const names = [...new Set([
      selected || '',
      ...((s.config && s.config.accounts) || []),
      ...ensure(s).employees.map((e) => e.account).filter(Boolean),
    ].filter(Boolean))];
    return `<datalist id="payrollAccounts">${names.map((n) => `<option value="${U.esc(n)}">`).join('')}</datalist>`;
  }
  function refreshAndNotify(msg) {
    UI.refresh();
    if (msg) UI.toast(msg);
    if (M.Notify) M.Notify.checkNow();
  }

  /* ------------------------------------------------------------ emp form */
  function employeeModal(id) {
    const s = S.get();
    const emp = id ? ensure(s).employees.find((e) => e.id === id) : null;
    const isEdit = !!emp;
    const data = emp || { amount: null, payType: 'monthly', firstDue: U.todayISO(), account: '', role: '', phone: '', notes: '' };
    UI.openModal({
      title: isEdit ? `Edit ${emp.name}` : 'Add an employee',
      sub: 'Only a name and pay type are required. Amounts and dates are only asked for where they are predictable.',
      size: 'modal-lg',
      body: `<form id="payrollEmployeeForm" class="settings-form">
        <div class="form-grid">
          <div class="field"><label>Employee name *</label><input class="input" name="name" required value="${U.esc(emp ? emp.name : '')}" placeholder="e.g. Mary Wanjiru"></div>
          <div class="field"><label>Pay type *</label><select class="input" name="payType" id="payrollTypeSel">
            ${Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${data.payType === k ? ' selected' : ''}>${t.label}${t.scheduled ? ' (scheduled)' : ''}</option>`).join('')}
          </select></div>
          <div class="field"><label>Role <span class="opt">optional</span></label><input class="input" name="role" value="${U.esc(data.role)}" placeholder="e.g. Shop assistant"></div>
          <div class="field"><label>Phone <span class="opt">optional</span></label><input class="input" name="phone" type="tel" value="${U.esc(data.phone || '')}" placeholder="e.g. 0712 345 678"></div>
          <div class="field" id="payrollAmountField"><label>Usual amount <span class="opt">optional — leave blank if it varies</span></label><input class="input" name="amount" type="number" min="0" step="0.01" value="${data.amount == null ? '' : data.amount}" placeholder="e.g. 45000"></div>
          <div class="field" id="payrollDueField"><label>First due date *</label><input class="input" name="firstDue" type="date" value="${data.firstDue}"></div>
          <div class="field"><label>Paid from <span class="opt">optional</span></label><input class="input" name="account" list="payrollAccounts" value="${U.esc(data.account)}" placeholder="e.g. M-Pesa, KCB business">${accountDatalist(data.account)}</div>
          <div class="field full"><label>Notes <span class="opt">optional</span></label><input class="input" name="notes" value="${U.esc(data.notes)}" placeholder="Anything to remember about this arrangement"></div>
        </div>
        ${isEdit ? `<label class="check-row"><input type="checkbox" name="active" ${emp.active ? 'checked' : ''}> On the payroll (appears in due totals and alerts)</label>` : ''}
        <p class="form-error" id="payrollEmpError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="payroll-employee-save">${isEdit ? 'Save changes' : 'Add employee'}</button>`,
      onMount(modal) {
        const typeSel = modal.querySelector('#payrollTypeSel');
        const dueField = modal.querySelector('#payrollDueField');
        const amountField = modal.querySelector('#payrollAmountField');
        const paint = () => {
          const t = TYPES[typeSel.value];
          dueField.style.display = t.scheduled ? '' : 'none';
          amountField.querySelector('label').innerHTML = t.scheduled
            ? 'Usual amount <span class="opt">optional — leave blank if it varies</span>'
            : 'Usual amount <span class="opt">optional — most workers vary it</span>';
        };
        typeSel.addEventListener('change', paint);
        paint();
        modal.querySelector('[data-action="payroll-employee-save"]').addEventListener('click', () => {
          const d = Object.fromEntries(new FormData(modal.querySelector('#payrollEmployeeForm')).entries());
          const err = modal.querySelector('#payrollEmpError');
          const fail = (msg) => { err.textContent = msg; err.hidden = false; };
          const payType = TYPES[d.payType] ? d.payType : 'monthly';
          const scheduled = TYPES[payType].scheduled;
          if (!String(d.name || '').trim()) return fail('Give the employee a name.');
          const rawAmount = String(d.amount || '').trim();
          const amount = rawAmount === '' ? null : Number(rawAmount);
          if (amount != null && (!isFinite(amount) || amount <= 0)) return fail('The usual amount must be more than zero — or leave it blank if it varies.');
          if (scheduled && !d.firstDue) return fail('Pick the first due date for this schedule.');
          S.commit((st) => {
            const payroll = ensure(st);
            if (isEdit) {
              const target = payroll.employees.find((e) => e.id === emp.id);
              Object.assign(target, {
                name: String(d.name).trim(), role: String(d.role || ''), phone: String(d.phone || ''),
                amount, payType, period: payType,
                firstDue: scheduled ? d.firstDue : (target.firstDue || U.todayISO()),
                account: String(d.account || ''), notes: String(d.notes || ''),
              });
              if (modal.querySelector('[name="active"]')) target.active = !!modal.querySelector('[name="active"]').checked;
            } else {
              payroll.employees.push({
                id: U.uid('e'), name: String(d.name).trim(), role: String(d.role || ''),
                phone: String(d.phone || ''), amount, payType, period: payType,
                firstDue: scheduled ? d.firstDue : U.todayISO(),
                account: String(d.account || ''), notes: String(d.notes || ''), active: true,
                currency: String(st.config.currency || '').toUpperCase(),
              });
            }
          });
          UI.closeModal();
          refreshAndNotify(isEdit ? 'Employee updated' : `${String(d.name).trim()} added to payroll`);
        });
      },
    });
  }

  /* ------------------------------------------------ scheduled pay modal */
  function payModal(employeeId) {
    const s = S.get();
    const pr = ensure(s);
    const active = pr.employees.filter((e) => e.active && isScheduled(e));
    if (!active.length) { UI.toast('No scheduled employees — daily and casual pay is recorded on their payment sheet', 'info'); return; }
    const emp = active.find((e) => e.id === employeeId) || active[0];
    const info = dueInfo(emp, s);
    UI.openModal({
      title: `Pay ${emp.name}`,
      sub: 'Tick “settles” only when this money covers the scheduled due date. Advances stay recorded without settling anything.',
      body: `<form id="payrollPayForm" class="settings-form">
        <div class="form-grid">
          <div class="field"><label>Employee</label><select class="input" name="employeeId" id="payrollPayEmp">
            ${active.map((e) => `<option value="${U.esc(e.id)}"${e.id === emp.id ? ' selected' : ''}>${U.esc(e.name)} — ${amountText(e)}</option>`).join('')}
          </select></div>
          <div class="field"><label>Amount paid *</label><input class="input" name="amount" type="number" min="0" step="0.01" required value="${info.balance != null && info.balance > 0 ? info.balance : (fixedAmount(emp) || '')}" placeholder="Amount to be entered"></div>
          <div class="field"><label>Date paid *</label><input class="input" name="date" type="date" required value="${U.todayISO()}"></div>
          <div class="field"><label>Paid from <span class="opt">optional</span></label><input class="input" name="account" list="payrollAccounts" value="${U.esc(emp.account)}">${accountDatalist(emp.account)}</div>
          <div class="field full"><label>Notes <span class="opt">optional</span></label><input class="input" name="notes" placeholder="e.g. includes overtime, advance for next week"></div>
          <div class="field full"><label>Receipt ref <span class="opt">optional</span></label><input class="input" name="receipt" placeholder="Transaction code"></div>
        </div>
        <label class="check-row"><input type="checkbox" name="settlesDue" id="payrollSettles" checked> <span id="payrollSettlesLabel"></span></label>
        <label class="check-row" id="payrollCompleteRow"><input type="checkbox" name="complete"> This payment completes the amount due (for variable pay)</label>
        <p class="form-note" id="payrollPayHint"></p>
        <p class="form-error" id="payrollPayError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="payroll-pay-save">Record payment</button>`,
      onMount(modal) {
        const empSel = modal.querySelector('#payrollPayEmp');
        const amt = modal.querySelector('[name="amount"]');
        const settles = modal.querySelector('#payrollSettles');
        const settlesLabel = modal.querySelector('#payrollSettlesLabel');
        const completeRow = modal.querySelector('#payrollCompleteRow');
        const completeBox = modal.querySelector('[name="complete"]');
        const hint = modal.querySelector('#payrollPayHint');
        const paint = () => {
          const st = S.get();
          const e2 = ensure(st).employees.find((x) => x.id === empSel.value);
          if (!e2) return;
          const inf = dueInfo(e2, st);
          const fixed = fixedAmount(e2);
          const balText = fixed != null
            ? (inf.balance > 0 ? ` — ${money(inf.balance)} still to pay on it` : '')
            : ' — amount to be entered';
          settlesLabel.textContent = `This settles the ${U.fmtDate(inf.due, 'long')} payment${balText}`;
          hint.textContent = fixed != null
            ? (inf.partPaid ? `Part payment so far on this due date: ${money(inf.settledTotal)} of ${money(fixed)}.` : `Scheduled amount: ${money(fixed)} ${TYPES[e2.payType].label.toLowerCase()}.`)
            : 'Variable amount: tick “completes” when this payment finishes what is owed for that due date.';
          completeRow.style.display = fixed == null ? '' : 'none';
          if (document.activeElement !== amt) amt.value = inf.balance != null && inf.balance > 0 ? inf.balance : (fixed || '');
          return e2;
        };
        empSel.addEventListener('change', paint);
        paint();
        modal.querySelector('[data-action="payroll-pay-save"]').addEventListener('click', () => {
          const d = Object.fromEntries(new FormData(modal.querySelector('#payrollPayForm')).entries());
          const err = modal.querySelector('#payrollPayError');
          const amount = Number(d.amount);
          if (!isFinite(amount) || amount <= 0) { err.textContent = 'Enter the amount paid — it may vary, but it must be a number above zero.'; err.hidden = false; return; }
          const target = ensure(S.get()).employees.find((e) => e.id === d.employeeId);
          if (!target) return;
          const settles = !!d.settlesDue;
          const dueDate = settles ? nextUnsettled(target, S.get()) : '';
          S.commit((st) => {
            recordPayment(st, {
              employeeId: target.id, employeeName: target.name, date: d.date || U.todayISO(),
              amount, dueDate, settlesDue: settles, complete: settles && !!d.complete,
              method: String(d.account || ''), account: String(d.account || ''),
              notes: String(d.notes || ''), receipt: String(d.receipt || ''),
            });
          });
          UI.closeModal();
          refreshAndNotify(`${target.name} paid ${money(amount)}`);
        });
      },
    });
  }

  function payAllModal() {
    const s = S.get();
    const sum = summary(s);
    if (!sum.dueNow.length) { UI.toast('Nobody scheduled is due right now'); return; }
    const lines = sum.dueNow.map((r) => `<div class="pace-row"><span><strong>${U.esc(r.emp.name)}</strong> · due ${U.fmtDate(r.due, 'short')}${r.days < 0 ? ' · overdue' : ''}${r.partPaid ? ' · part paid' : ''}</span><span>${r.fixed != null ? money(r.balance) : 'amount to enter'}</span></div>`).join('');
    UI.openModal({
      title: 'Pay everyone due',
      sub: `Settles the scheduled amount for each of the ${sum.dueNow.length} employee(s) whose due date has arrived. Variable amounts are not guessed — pay those individually.`,
      body: `<div>${lines}</div>
        <p class="form-note">Fixed amounts settle in full (including any part-payment balance). Records appear once each in Spending under “Salaries &amp; wages”.</p>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="payroll-payall-confirm">Pay ${money(sum.dueNowTotal)}${sum.dueVariableCount ? ` · ${sum.dueVariableCount} to enter manually` : ''}</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="payroll-payall-confirm"]').addEventListener('click', () => {
          const today = U.todayISO();
          let count = 0;
          S.commit((st) => {
            const payroll = ensure(st);
            payroll.employees.filter((e) => e.active && isScheduled(e) && fixedAmount(e) != null).forEach((e) => {
              const due = nextUnsettled(e, st);
              if (!due || due > today) return;
              const bal = settledInfo(e, st, due).balance;
              if (bal <= 0) return;
              recordPayment(st, {
                employeeId: e.id, employeeName: e.name, date: today, amount: bal,
                dueDate: due, settlesDue: true, complete: false,
                method: e.account || '', account: e.account || '', notes: 'Paid via “pay all due”',
              });
              count++;
            });
          });
          UI.closeModal();
          refreshAndNotify(count ? `${count} scheduled payment${count === 1 ? '' : 's'} recorded` : 'Nothing fixed was due');
        });
      },
    });
  }

  /* -------------------------------------------------------- payment sheet */
  let openEmployeeId = null;
  let sheetNewRow = false;

  function sheetRange() {
    const f = UI.state.filters.payrollRange || {};
    const monthStart = U.monthStart ? U.monthStart(U.currentMonthKey()) : (U.currentMonthKey() + '-01');
    return { from: f.from || monthStart, to: f.to || U.todayISO() };
  }
  function rangeTotal(s, employeeId, from, to) {
    return U.sum(ensure(s).payments.filter((p) => p.employeeId === employeeId && p.date >= from && p.date <= to), (p) => p.amount);
  }

  function sheetHtml(emp) {
    const s = S.get();
    const pr = ensure(s);
    const info = dueInfo(emp, s);
    const wk = weekRange(U.todayISO());
    const range = sheetRange();
    const mine = pr.payments.filter((p) => p.employeeId === emp.id).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const sched = isScheduled(emp);
    const fixed = fixedAmount(emp);

    const rowFor = (p) => `<tr data-payment-row="${U.esc(p.id)}">
      <td><input type="date" data-f="date" value="${U.esc(p.date)}"></td>
      <td><input type="number" data-f="amount" min="0" step="0.01" inputmode="decimal" value="${p.amount}" aria-label="Amount"></td>
      <td><input type="text" data-f="periodCovered" value="${U.esc(p.periodCovered)}" placeholder="e.g. w/c 22 Dec">${p.settlesDue ? `<div class="cell-sub">settles ${U.fmtDate(p.dueDate, 'short')}${p.complete ? ' · completed' : ''}</div>` : ''}</td>
      <td><select data-f="method">${methodOptions(p.method || p.account || '')}</select></td>
      <td><input type="text" data-f="notes" value="${U.esc(p.notes)}" placeholder="Note"></td>
      <td class="row-actions-cell"><div class="row-actions">
        <button class="btn ghost sm" data-action="payroll-row-save" data-id="${U.esc(p.id)}">Save</button>
        <button class="icon-btn sm" data-action="payroll-payment-delete" data-id="${U.esc(p.id)}" title="Delete this payment">${I('trash', 14)}</button>
      </div></td>
    </tr>`;
    const newRow = sheetNewRow ? `<tr data-payment-new="1" class="sheet-new-row">
      <td><input type="date" data-f="date" value="${U.todayISO()}"></td>
      <td><input type="number" data-f="amount" min="0" step="0.01" inputmode="decimal" placeholder="Amount" aria-label="New amount"></td>
      <td><input type="text" data-f="periodCovered" placeholder="e.g. w/c 22 Dec"></td>
      <td><select data-f="method">${methodOptions(emp.account ? METHODS.includes(emp.account) ? emp.account : '' : '')}</select></td>
      <td><input type="text" data-f="notes" placeholder="Note"></td>
      <td class="row-actions-cell"><div class="row-actions">
        <button class="btn primary sm" data-action="payroll-row-save" data-new="1">Save row</button>
        <button class="btn ghost sm" data-action="payroll-row-cancel">Cancel</button>
      </div></td>
    </tr>` : '';

    const dueBanner = sched ? `<div class="budget-strip ${info.days < 0 ? 'over' : 'ok'}">
      <span class="budget-strip-icon">${I(info.days < 0 ? 'alert' : 'calendarDays', 16)}</span>
      <span>${info.partPaid
        ? `<strong>Part paid.</strong> ${money(info.settledTotal)} settled for the ${U.fmtDate(info.due, 'short')} due date${info.balance != null ? ` — <strong>${money(info.balance)} still to pay</strong>` : ''}.`
        : info.days < 0
          ? `<strong>Overdue since ${U.fmtDate(info.due, 'short')}.</strong> ${fixed != null ? `${money(info.balance)} outstanding.` : 'Amount to be entered when paid.'}`
          : `Next due <strong>${U.fmtDate(info.due, 'short')}</strong> — ${fixed != null ? `${money(fixed)} scheduled.` : 'amount to be entered when paid.'}`}</span>
      <button class="btn ghost sm" data-action="payroll-pay" data-id="${U.esc(emp.id)}">Record scheduled payment</button>
    </div>` : (emp.payType === 'daily' ? `<div class="budget-strip ok"><span class="budget-strip-icon">${I('calendarDays', 16)}</span><span>Daily pay: use <strong>Close of day</strong> on the Daily tab, or add rows below — any amount, any day, more than once a day if needed.</span></div>` : '');

    return `
      ${UI.pageHead({
        eyebrow: 'PAYROLL · PAYMENT SHEET', title: U.esc(emp.name),
        subtitle: `${U.esc(emp.role || TYPES[emp.payType].label)}${emp.phone ? ' · ' + U.esc(emp.phone) : ''} · ${fixed != null ? `usual pay ${money(fixed)} ${TYPES[emp.payType].label.toLowerCase()}` : 'amount varies — enter as you go'}${emp.account ? ' · paid from ' + U.esc(emp.account) : ''}`,
        actions: `<button class="btn ghost" data-action="payroll-back">${I('arrowRight', 14)} All staff</button>
          <button class="btn ghost" data-action="payroll-sheet-pdf">${I('download', 16)} PDF</button>
          <button class="btn ghost" data-action="payroll-edit" data-id="${U.esc(emp.id)}">${I('edit', 15)} Edit</button>`,
      })}
      ${dueBanner}
      <div class="kpi-grid three">
        ${UI.kpi({ label: 'Paid this week', value: money(U.sum(mine.filter((p) => p.date >= wk.from && p.date <= wk.to), (p) => p.amount)), icon: 'calendarDays', tone: 'teal', foot: `<span class="kpi-sub">Mon ${U.fmtDate(wk.from, 'short')} – Sun ${U.fmtDate(wk.to, 'short')}</span>` })}
        ${UI.kpi({ label: 'Paid this month', value: money(U.sum(mine.filter((p) => p.date.slice(0, 7) === U.currentMonthKey()), (p) => p.amount)), icon: 'wallet', tone: 'navy', foot: `<span class="kpi-sub">${mine.filter((p) => p.date.slice(0, 7) === U.currentMonthKey()).length} payment(s) this month</span>` })}
        ${UI.kpi({ label: 'Paid in selected range', value: money(rangeTotal(s, emp.id, range.from, range.to)), icon: 'filter', tone: 'purple', dark: true, foot: `<span class="kpi-sub" id="payrollRangeTotal">${U.fmtDate(range.from, 'short')} – ${U.fmtDate(range.to, 'short')}</span>` })}
      </div>
      ${UI.card({
        title: 'Payment sheet', sub: 'Press Enter in a row to save it · tap Save on a phone · past dates welcome',
        actions: `<button class="btn primary sm" data-action="payroll-row-add">${I('plus', 14)} Add row</button>`,
        body: `<div class="table-toolbar payroll-range-bar">
          <label>From <input type="date" class="input" id="payrollRangeFrom" value="${range.from}"></label>
          <label>To <input type="date" class="input" id="payrollRangeTo" value="${range.to}"></label>
          <span class="result-pill" id="payrollRangePill">${money(rangeTotal(s, emp.id, range.from, range.to))} in range</span>
        </div>
        <div class="table-wrap payroll-sheet"><table class="data-table">
          <thead><tr><th>Date</th><th class="num">Amount (${U.esc(String((s.config && s.config.currency) || ''))})</th><th>Period covered</th><th>Method</th><th>Note</th><th></th></tr></thead>
          <tbody id="payrollSheetBody">
            ${mine.map(rowFor).join('') || `<tr><td colspan="6"><div class="empty-inline">No payments recorded yet — use “Add row”.</div></td></tr>`}
            ${newRow}
          </tbody>
        </table></div>
        <p class="form-note">Each saved row also appears once in Spending under “${EXPENSE_CATEGORY}”. Editing or deleting a row here updates that expense immediately.</p>`,
      })}`;
  }

  function saveSheetRow(tr, emp) {
    const get = (f) => { const el = tr.querySelector(`[data-f="${f}"]`); return el ? el.value : ''; };
    const amount = Number(get('amount'));
    if (!isFinite(amount) || amount <= 0) { UI.toast('Enter an amount above zero to save the row', 'error'); return false; }
    const date = get('date') || U.todayISO();
    const data = {
      date, amount, periodCovered: String(get('periodCovered') || ''),
      method: String(get('method') || ''), notes: String(get('notes') || ''),
    };
    const paymentId = tr.dataset.paymentRow || '';
    S.commit((st) => {
      const payroll = ensure(st);
      if (paymentId) {
        const p = payroll.payments.find((x) => x.id === paymentId);
        if (!p) return;
        Object.assign(p, data, { account: data.method });
        syncExpense(st, p);
      } else {
        recordPayment(st, {
          employeeId: emp.id, employeeName: emp.name, ...data,
          settlesDue: false, dueDate: '', account: data.method,
        });
      }
    });
    sheetNewRow = false;
    refreshAndNotify('Payment saved');
    return true;
  }

  function flashPaymentRow(paymentId) {
    if (!paymentId) return;
    const esc = (window.CSS && CSS.escape) ? CSS.escape(String(paymentId)) : String(paymentId).replace(/"/g, '');
    const tr = document.querySelector(`[data-payment-row="${esc}"]`);
    if (!tr) return;
    try { tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { tr.scrollIntoView(); }
    tr.classList.add('target-flash');
    setTimeout(() => tr.classList.remove('target-flash'), 4000);
  }

  /* ------------------------------------------------------------ close of day */
  function closeOfDayCard(s) {
    const codDate = (UI.state.filters.payrollCodDate) || U.todayISO();
    const pr = ensure(s);
    const daily = pr.employees.filter((e) => e.payType === 'daily' && e.active);
    const rows = daily.map((e) => {
      const todays = pr.payments.filter((p) => p.employeeId === e.id && p.date === codDate);
      const total = U.sum(todays, (p) => p.amount);
      const markedOff = pr.attendance.some((a) => a.employeeId === e.id && a.date === codDate && !a.worked);
      if (todays.length) {
        return `<div class="cod-row recorded">
          <span class="cod-name"><strong><a href="#/payroll?employee=${U.esc(encodeURIComponent(e.id))}&payment=${U.esc(encodeURIComponent(todays[0].id))}" title="Open this payment on the sheet">${U.esc(e.name)}</a></strong><small>${U.esc(e.role || '')}</small></span>
          <span class="cod-done">${I('check', 14)} Recorded ${money(total)}${todays.length > 1 ? ` (${todays.length} payments)` : ''}</span>
        </div>`;
      }
      return `<div class="cod-row" data-cod-row="${U.esc(e.id)}">
        <span class="cod-name"><strong>${U.esc(e.name)}</strong><small>${U.esc(e.role || '')}${e.account ? ' · ' + U.esc(e.account) : ''}</small></span>
        <input type="number" min="0" step="0.01" inputmode="decimal" class="input cod-amount" placeholder="${U.esc(String((s.config && s.config.currency) || ''))} amount" aria-label="Amount for ${U.esc(e.name)}">
        <label class="cod-off"><input type="checkbox" class="cod-didnotwork" ${markedOff ? 'checked' : ''}> Did not work</label>
      </div>`;
    }).join('');
    return UI.card({
      title: 'Close of day', sub: 'Daily workers: enter today’s amount beside each name, or tick “did not work”. Blank boxes save nothing.',
      body: `<div class="table-toolbar">
        <label>Day <input type="date" class="input" id="codDate" value="${codDate}"></label>
        <span class="toolbar-spacer"></span>
        <button class="btn primary" data-action="payroll-cod-save">${I('check', 16)} Save all</button>
      </div>
      ${daily.length ? rows : '<div class="empty-inline">No active daily workers. Add one with pay type “Daily”.</div>'}
      <p class="form-note">Anyone already recorded for this date is shown above and skipped, so running Close of day twice cannot double-enter a payment. A second payment the same day can always be added on their payment sheet.</p>`,
    });
  }

  /* ------------------------------------------------------------------ page */
  M.Pages.payroll = function () {
    const s = S.get();
    const pr = ensure(s);
    const q = UI.state.query || {};
    if (!openEmployeeId && q.employee) {
      const found = pr.employees.find((e) => e.id === q.employee);
      if (found) openEmployeeId = found.id;
    }
    if (q.type && TYPES[q.type]) UI.state.filters.payrollTab = q.type;
    if (openEmployeeId) {
      const emp = pr.employees.find((e) => e.id === openEmployeeId);
      if (emp) {
        return {
          html: sheetHtml(emp),
          after() {
            bindSheet(emp);
            flashPaymentRow(q.payment);
          },
        };
      }
      openEmployeeId = null;
    }

    const tab = UI.state.filters.payrollTab || 'all';
    const sum = summary(s);
    const tabDefs = [
      ['all', 'All'], ['daily', 'Daily'], ['weekly', 'Weekly'],
      ['biweekly', 'Fortnightly'], ['monthly', 'Monthly'], ['casual', 'Casual / irregular'],
    ];
    const counts = { all: sum.activeCount };
    Object.keys(TYPES).forEach((k) => { counts[k] = pr.employees.filter((e) => e.active && e.payType === k).length; });
    const tabs = tabDefs.map(([k, label]) => `<button class="sub-tab${tab === k ? ' active' : ''}" type="button" data-action="payroll-tab" data-tab="${k}">${label} <span class="muted">${counts[k] || 0}</span></button>`).join('');

    const shown = sum.rows.filter((r) => tab === 'all' || r.emp.payType === tab);
    const empRows = shown.map((r) => {
      const e = r.emp;
      const sched = isScheduled(e);
      const fixed = fixedAmount(e);
      const dueCell = !e.active ? '<span class="muted">Paused</span>'
        : e.payType === 'daily'
          ? (r.paidToday > 0 ? `<div class="cell-main">Paid today ${money(r.paidToday)}</div><div class="cell-sub">add more on the sheet</div>` : '<div class="cell-main">Not yet today</div><div class="cell-sub">Close of day records it</div>')
          : e.payType === 'casual'
            ? (r.lastPayment ? `<div class="cell-main">Last ${U.fmtDate(r.lastPayment.date, 'short')}</div><div class="cell-sub">${money(r.lastPayment.amount)}</div>` : '<span class="muted">No schedule</span>')
            : `<div class="cell-main">${U.fmtDate(r.due, 'short')}</div><div class="cell-sub">${r.days < 0 ? `${-r.days}d overdue` : r.days === 0 ? 'due today' : `in ${r.days}d`}${r.partPaid ? ` · ${money(r.settledTotal)} paid, ${r.balance != null ? money(r.balance) + ' left' : 'more to enter'}` : ''}</div>`;
      const statusCell = e.payType === 'casual' && !r.lastPayment
        ? PH.badge('No payments yet', 'gray')
        : PH.badge(r.partPaid && sched ? 'Part paid' : r.status, toneFor(r.status));
      return `<tr>
        <td><button type="button" class="link-button emp-open" data-action="payroll-open" data-id="${U.esc(e.id)}"><strong>${U.esc(e.name)}</strong></button><div class="cell-sub">${U.esc(e.role || TYPES[e.payType].label)}${e.phone ? ' · ' + U.esc(e.phone) : ''}</div></td>
        <td>${PH.badge(TYPES[e.payType].label, 'gray')}</td>
        <td class="num">${fixed != null ? money(fixed) : '<span class="muted">Amount varies</span>'}${fixed != null && sched ? `<div class="cell-sub">${TYPES[e.payType].label.toLowerCase()}</div>` : ''}</td>
        <td>${dueCell}</td>
        <td>${statusCell}</td>
        <td>${r.lastPayment ? `<div class="cell-main">${money(r.lastPayment.amount)}</div><div class="cell-sub">${U.fmtDate(r.lastPayment.date, 'short')}</div>` : '<span class="muted">Not yet paid</span>'}</td>
        <td class="row-actions-cell"><div class="row-actions">
          ${sched && e.active ? `<button class="btn primary sm" data-action="payroll-pay" data-id="${U.esc(e.id)}">Pay</button>` : ''}
          <button class="btn ghost sm" data-action="payroll-open" data-id="${U.esc(e.id)}">Payments</button>
          <button class="btn ghost sm" data-action="payroll-toggle" data-id="${U.esc(e.id)}">${e.active ? 'Pause' : 'Resume'}</button>
          <button class="icon-btn sm" data-action="payroll-delete" data-id="${U.esc(e.id)}" title="Remove employee">${I('trash', 14)}</button>
        </div></td>
      </tr>`;
    }).join('');

    const payments = pr.payments.filter((p) => tab === 'all' || pr.employees.some((e) => e.id === p.employeeId && e.payType === tab))
      .slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25);
    const payRows = payments.map((p) => `<tr data-payment-row="${U.esc(p.id)}">
      <td>${PH.dateCell(p.date)}</td>
      <td><div class="cell-main"><a href="#/payroll?employee=${U.esc(encodeURIComponent(p.employeeId))}&payment=${U.esc(encodeURIComponent(p.id))}" title="Open this payment on the employee's sheet">${U.esc(p.employeeName || 'Employee')}</a></div>${p.notes ? `<div class="cell-sub">${U.esc(p.notes)}</div>` : ''}${p.periodCovered ? `<div class="cell-sub">${U.esc(p.periodCovered)}</div>` : ''}</td>
      <td class="muted">${p.settlesDue ? 'for ' + U.fmtDate(p.dueDate, 'short') : ''}</td>
      <td class="num amount-neg"><a href="#/spending?row=${U.esc(encodeURIComponent(p.expenseId || p.id))}" title="Show its expense in Spending">−${money(p.amount)}</a></td>
      <td>${U.esc(p.method || p.account || '—')}</td>
      <td class="row-actions-cell"><button class="icon-btn sm" data-action="payroll-payment-delete" data-id="${U.esc(p.id)}" title="Delete this payment record">${I('trash', 14)}</button></td>
    </tr>`).join('');

    const overdueStrip = sum.overdue.length ? `<div class="budget-strip over">
      <span class="budget-strip-icon">${I('alert', 16)}</span>
      <span><strong>${sum.overdue.length} scheduled payment${sum.overdue.length === 1 ? ' is' : 's are'} overdue</strong> — <a href="#/payroll?employee=${U.esc(encodeURIComponent(sum.overdue[0].emp.id))}" title="Open ${U.esc(sum.overdue[0].emp.name)}'s payment sheet">${U.esc(sum.overdue[0].emp.name)}</a>${sum.overdue.length > 1 ? ` and ${sum.overdue.length - 1} more` : ''}.</span>
      <button class="btn ghost sm" data-action="payroll-payall">Pay all due</button>
    </div>` : '';

    const html = `
      ${UI.pageHead({
        eyebrow: 'PEOPLE YOU PAY', title: 'Payroll',
        subtitle: 'Track every payment made — scheduled staff, daily workers after closing, and casuals whenever they work.',
        actions: `${UI.downloadMenu('payroll')}
          ${sum.dueNow.length ? `<button class="btn ghost" data-action="payroll-payall">${I('banknote', 16)} Pay all due</button>` : ''}
          <button class="btn primary" data-action="payroll-add">${I('plus', 16)} Add employee</button>`,
      })}
      <div class="sub-tabs payroll-tabs" role="tablist" aria-label="Payroll staff types">${tabs}</div>
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Staff on payroll', value: String(sum.activeCount), icon: 'briefcase', tone: 'navy', dark: true, foot: `<span class="kpi-sub">${sum.inactiveCount ? sum.inactiveCount + ' paused' : 'everyone active'} · est. ${money(sum.monthlyCostEstimate)}/month*</span>` })}
        ${UI.kpi({ label: 'Paid today', value: money(sum.paidToday), icon: 'check', tone: 'green', foot: `<span class="kpi-sub">from actual payment records</span>` })}
        ${UI.kpi({ label: 'Paid this month', value: money(sum.paidThisMonth), icon: 'wallet', tone: 'purple', foot: `<span class="kpi-sub">all pay types, from records</span>` })}
        ${UI.kpi({ label: 'Due now', value: sum.dueNowTotal > 0 ? money(sum.dueNowTotal) : (sum.dueVariableCount ? 'Amount to enter' : money(0)), icon: 'clock', tone: sum.overdue.length ? 'red' : 'orange', foot: `<span class="kpi-sub">${sum.dueNow.length} scheduled due${sum.dueVariableCount ? ` · ${sum.dueVariableCount} variable (amount to enter, not counted above)` : ''}</span>` })}
      </div>
      ${overdueStrip}
      ${tab === 'daily' ? closeOfDayCard(s) : ''}
      ${shown.length || pr.employees.length ? UI.card({
        title: tab === 'all' ? 'Employees' : `${TYPES[tab].label} staff`,
        sub: 'Click a name for their payment sheet · fixed amounts show a balance when part-paid',
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Employee</th><th>Type</th><th class="num">Usual amount</th><th>Next due / today</th><th>Status</th><th>Last paid</th><th></th></tr></thead>
          <tbody>${empRows || `<tr><td colspan="7"><div class="empty-inline">No ${TYPES[tab].label} staff yet.</div></td></tr>`}</tbody>
        </table></div>
        <p class="form-note">* Monthly wage bill is an estimate from fixed scheduled amounts only — variable, daily and casual pay is excluded because it is not known in advance.</p>`,
      }) : UI.card({
        title: 'Employees', sub: 'Nobody registered yet',
        body: `<div class="budget-empty"><span class="goal-empty-icon">${I('briefcase', 22)}</span>
          <div><strong>No employees yet.</strong>
          <p>Add the first person you pay — a name and their pay type is all that is required. Daily workers are paid after closing with whatever they earned that day; weekly, fortnightly and monthly staff get a schedule with due dates; casuals are recorded whenever they work, with no schedule and no overdue nags.</p></div></div>`,
      })}
      ${pr.payments.length ? UI.card({
        title: 'Recent payments', sub: 'Latest recorded payments across the filtered staff · each also appears once in Spending',
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date paid</th><th>Employee</th><th>For due</th><th class="num">Amount</th><th>Method</th><th></th></tr></thead>
          <tbody>${payRows}</tbody>
        </table></div>`,
      }) : ''}
      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>How scheduling works.</strong><p>Scheduled due dates step exactly from each person&rsquo;s first due date — weekly pays every 7 days, fortnightly every 14, monthly on the same day. A due date settles only when you mark a payment as settling it: fixed amounts when the settled total reaches the amount (part payments show the balance), variable amounts when you tick “completes”. Advances never settle a due date by accident. Daily and casual workers have no schedule and no overdue alerts — their sheet is simply the record.</p></div>
      </div>`;

    return {
      html,
      after() {
        const codDate = document.getElementById('codDate');
        if (codDate) {
          codDate.addEventListener('change', () => {
            UI.state.filters.payrollCodDate = codDate.value || U.todayISO();
            UI.refresh();
          });
          document.querySelectorAll('.cod-row').forEach((row) => {
            const box = row.querySelector('.cod-amount');
            const off = row.querySelector('.cod-didnotwork');
            if (box && off) off.addEventListener('change', () => { box.disabled = off.checked; if (off.checked) box.value = ''; });
            if (box && off && off.checked) box.disabled = true;
          });
        }
      },
    };
  };

  function bindSheet(emp) {
    const from = document.getElementById('payrollRangeFrom');
    const to = document.getElementById('payrollRangeTo');
    const syncRange = () => {
      const f = from.value || U.todayISO();
      const t = to.value || U.todayISO();
      UI.state.filters.payrollRange = { from: f, to: t };
      const s = S.get();
      const total = rangeTotal(s, emp.id, f, t);
      const pill = document.getElementById('payrollRangePill');
      if (pill) pill.textContent = `${money(total)} in range`;
      const foot = document.getElementById('payrollRangeTotal');
      if (foot) foot.textContent = `${U.fmtDate(f, 'short')} – ${U.fmtDate(t, 'short')}`;
    };
    if (from && to) { from.addEventListener('change', syncRange); to.addEventListener('change', syncRange); }
    const body = document.getElementById('payrollSheetBody');
    if (body) {
      body.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const tr = e.target.closest('tr[data-payment-row], tr[data-payment-new]');
        if (!tr || !document.contains(tr)) return;
        e.preventDefault();
        saveSheetRow(tr, emp);
      });
    }
    if (sheetNewRow) {
      const field = document.querySelector('[data-payment-new] [data-f="amount"]');
      if (field) field.focus();
    }
  }

  /* -------------------------------------------------------------- actions */
  UI.action('payroll-add', () => employeeModal());
  UI.action('payroll-edit', (el) => employeeModal(el.dataset.id));
  UI.action('payroll-pay', (el) => payModal(el.dataset.id));
  UI.action('payroll-payall', () => payAllModal());
  UI.action('payroll-open', (el) => {
    openEmployeeId = el.dataset.id;
    sheetNewRow = false;
    UI.refresh();
  });
  UI.action('payroll-back', () => {
    openEmployeeId = null;
    sheetNewRow = false;
    UI.refresh();
  });
  UI.action('payroll-tab', (el) => {
    UI.state.filters.payrollTab = el.dataset.tab;
    UI.refresh();
  });
  UI.action('payroll-sheet-pdf', () => {
    const emp = ensure(S.get()).employees.find((e) => e.id === openEmployeeId);
    if (!emp || !M.PdfReport) return;
    const range = sheetRange();
    M.PdfReport.downloadEmployee(emp.id, range.from, range.to);
  });
  UI.action('payroll-row-add', () => {
    sheetNewRow = true;
    UI.refresh();
  });
  UI.action('payroll-row-cancel', () => {
    sheetNewRow = false;
    UI.refresh();
  });
  UI.action('payroll-row-save', (el) => {
    const emp = ensure(S.get()).employees.find((e) => e.id === openEmployeeId);
    if (!emp) return;
    const tr = el.closest('tr');
    if (tr) saveSheetRow(tr, emp);
  });
  UI.action('payroll-cod-save', () => {
    const codDate = document.getElementById('codDate');
    const date = (codDate && codDate.value) || U.todayISO();
    let paid = 0, off = 0, skipped = 0;
    S.commit((st) => {
      const payroll = ensure(st);
      document.querySelectorAll('[data-cod-row]').forEach((row) => {
        const empId = row.dataset.codRow;
        const emp = payroll.employees.find((e) => e.id === empId);
        if (!emp || !emp.active) return;
        const already = payroll.payments.some((p) => p.employeeId === empId && p.date === date);
        if (already) { skipped++; return; }
        const offBox = row.querySelector('.cod-didnotwork');
        const amtBox = row.querySelector('.cod-amount');
        const amount = amtBox ? Number(amtBox.value) : 0;
        payroll.attendance = payroll.attendance.filter((a) => !(a.employeeId === empId && a.date === date));
        if (offBox && offBox.checked) {
          payroll.attendance.push({ id: U.uid('a'), employeeId: empId, employeeName: emp.name, date, worked: false });
          off++;
        } else if (isFinite(amount) && amount > 0) {
          recordPayment(st, {
            employeeId: empId, employeeName: emp.name, date, amount,
            settlesDue: false, dueDate: '', method: emp.account || '', account: emp.account || '',
            periodCovered: 'Daily pay', notes: 'Close of day',
          });
          paid++;
        } else {
          skipped++;
        }
      });
    });
    UI.state.filters.payrollCodDate = date;
    refreshAndNotify(paid || off ? `Close of day saved: ${paid} paid${off ? `, ${off} did not work` : ''}${skipped ? ` · ${skipped} skipped` : ''}` : 'Nothing to save — blank boxes save nothing');
  });
  UI.action('payroll-toggle', (el) => {
    const s = S.get();
    const emp = ensure(s).employees.find((e) => e.id === el.dataset.id);
    if (!emp) return;
    S.commit((st) => {
      const target = ensure(st).employees.find((e) => e.id === emp.id);
      if (target) target.active = !target.active;
    });
    refreshAndNotify(`${emp.name} ${emp.active ? 'paused — no longer due or counted' : 'resumed on the payroll'}`);
  });
  UI.action('payroll-delete', async (el) => {
    const s = S.get();
    const emp = ensure(s).employees.find((e) => e.id === el.dataset.id);
    if (!emp) return;
    const ok = await UI.confirmDialog({
      title: `Remove ${emp.name}?`,
      message: 'They will leave the payroll list and stop appearing in due totals and alerts. Their payment history stays on record (and in Spending) — open their sheet first if you want it as a PDF.',
      confirmLabel: 'Remove employee',
    });
    if (!ok) return;
    S.commit((st) => {
      const payroll = ensure(st);
      payroll.employees = payroll.employees.filter((e) => e.id !== emp.id);
    });
    if (openEmployeeId === emp.id) openEmployeeId = null;
    refreshAndNotify(`${emp.name} removed from payroll`);
  });
  UI.action('payroll-payment-delete', async (el) => {
    const s = S.get();
    const p = ensure(s).payments.find((x) => x.id === el.dataset.id);
    if (!p) return;
    const ok = await UI.confirmDialog({
      title: 'Delete this payment record?',
      message: 'It will also remove the matching expense from Spending. If it had settled a due date, that date becomes outstanding again.',
      confirmLabel: 'Delete record',
    });
    if (!ok) return;
    S.commit((st) => {
      const payroll = ensure(st);
      payroll.payments = payroll.payments.filter((x) => x.id !== p.id);
      removeExpense(st, p.id);
    });
    refreshAndNotify('Payment deleted — totals and Spending updated');
  });

  UI.action('export-payroll', async () => {
    const s = S.get();
    const pr = ensure(s);
    const typeOf = (p) => { const e = pr.employees.find((x) => x.id === p.employeeId); return e ? TYPES[e.payType].label : ''; };
    const roleOf = (p) => { const e = pr.employees.find((x) => x.id === p.employeeId); return e ? (e.role || '') : ''; };
    const rows = pr.payments.slice().sort((a, b) => a.date.localeCompare(b.date)).map((p) => [
      p.date, p.employeeName || '', roleOf(p), typeOf(p), p.periodCovered || '',
      p.settlesDue ? p.dueDate : '', p.amount, p.method || p.account || '', p.notes || '', p.receipt || '',
    ]);
    const range = UI.state.filters.payrollRange;
    const filtered = range && range.from && range.to
      ? rows.filter((r) => r[0] >= range.from && r[0] <= range.to)
      : rows;
    if (await UI.exportCSV(`moneta-payroll-${U.todayISO()}.csv`,
      ['Date paid', 'Employee', 'Role', 'Pay type', 'Period covered', 'For due date', 'Amount', 'Method', 'Notes', 'Receipt'], filtered)) UI.toast('Payroll CSV downloaded');
  });
})(window.M);
