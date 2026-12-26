/**
 * Moneta — Payroll.
 *
 * For anyone who pays other people: staff, casual workers, household help.
 * Register an employee with the amount they should be paid and how often
 * (weekly, every two weeks, or monthly). Moneta then tracks the next due
 * date per person, flags who is paid and who is overdue, totals the wage
 * bill per cycle, and alerts when a payment is due or missed. Recording a
 * payment settles that due date and advances the schedule — early or late,
 * the dates never drift, because the sequence is anchored on the first
 * due date and stepping is exact calendar arithmetic.
 *
 * Payroll is deliberately separate from Spending: paying a wage does not
 * silently write a spending entry. An employer who wants wages in their
 * own ledger can log them in Spending as usual.
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;

  const PERIODS = {
    weekly: { label: 'Weekly', step: (d) => U.addDaysISO(d, 7), perMonth: 52 / 12 },
    biweekly: { label: 'Every 2 weeks', step: (d) => U.addDaysISO(d, 14), perMonth: 26 / 12 },
    monthly: { label: 'Monthly', step: (d) => U.addMonthsISO(d, 1), perMonth: 1 },
  };

  function ensure(s) {
    if (!s.payroll || !Array.isArray(s.payroll.employees)) s.payroll = { employees: [], payments: [] };
    if (!Array.isArray(s.payroll.payments)) s.payroll.payments = [];
    return s.payroll;
  }
  function paymentsFor(s, employeeId) {
    return ensure(s).payments.filter((p) => p.employeeId === employeeId);
  }
  /* The next unsettled due date: walk the anchored sequence past every
     due date that already has a payment recorded against it. */
  function nextDue(emp, s) {
    const settled = new Set(paymentsFor(s, emp.id).map((p) => p.dueDate));
    let due = emp.firstDue || U.todayISO();
    const step = PERIODS[emp.period].step;
    let guard = 0;
    while (settled.has(due) && guard++ < 600) due = step(due);
    return due;
  }
  function dueInfo(emp, s) {
    const today = U.todayISO();
    const due = nextDue(emp, s);
    const days = U.daysBetween(today, due);
    const mine = paymentsFor(s, emp.id).slice().sort((a, b) => b.date.localeCompare(a.date));
    let status = 'Scheduled';
    if (!emp.active) status = 'Inactive';
    else if (days < 0) status = 'Overdue';
    else if (days === 0) status = 'Due today';
    else if (days <= 7) status = 'Due soon';
    return { due, days, status, lastPayment: mine[0] || null, paidCount: mine.length };
  }
  function toneFor(status) {
    return { Overdue: 'red', 'Due today': 'orange', 'Due soon': 'orange', Scheduled: 'teal', Inactive: 'gray' }[status] || 'gray';
  }
  function summary(s) {
    s = s || S.get();
    const pr = ensure(s);
    const today = U.todayISO();
    const monthKey = U.currentMonthKey();
    const rows = pr.employees.map((emp) => ({ emp, ...dueInfo(emp, s) }));
    const active = rows.filter((r) => r.emp.active);
    const dueNow = active.filter((r) => r.days <= 0);
    const overdue = active.filter((r) => r.days < 0);
    const thisMonth = pr.payments.filter((p) => p.date.slice(0, 7) === monthKey);
    return {
      rows,
      activeCount: active.length,
      inactiveCount: pr.employees.length - active.length,
      dueNow,
      dueNowTotal: U.sum(dueNow, (r) => r.emp.amount),
      overdue,
      overdueTotal: U.sum(overdue, (r) => r.emp.amount),
      monthlyCost: U.sum(active, (r) => r.emp.amount * PERIODS[r.emp.period].perMonth),
      paidThisMonth: U.sum(thisMonth, (p) => p.amount),
      paidThisMonthCount: thisMonth.length,
      nextDueDate: active.length ? active.map((r) => r.due).sort()[0] : '',
    };
  }

  M.Payroll = { ensure, nextDue, dueInfo, summary, paymentsFor, PERIODS };

  /* --------------------------------------------------------------- forms */
  function accountOptions(selected) {
    const s = S.get();
    const names = [...new Set([
      selected || '',
      ...((s.config && s.config.accounts) || []),
      ...ensure(s).employees.map((e) => e.account).filter(Boolean),
      ...ensure(s).payments.map((p) => p.account).filter(Boolean),
    ].filter(Boolean))];
    return names.map((n) => `<option value="${U.esc(n)}"${n === selected ? ' selected' : ''}>`).join('');
  }

  function employeeModal(id) {
    const s = S.get();
    const pr = ensure(s);
    const emp = id ? pr.employees.find((e) => e.id === id) : null;
    const isEdit = !!emp;
    const data = emp || { amount: '', period: 'monthly', firstDue: U.todayISO(), account: '', role: '', notes: '' };
    UI.openModal({
      title: isEdit ? `Edit ${emp.name}` : 'Add an employee',
      sub: 'The amount and rhythm stay fixed until you change them — due dates then track themselves.',
      size: 'modal-lg',
      body: `<form id="payrollEmployeeForm" class="settings-form">
        <div class="form-grid">
          <div class="field"><label>Employee name *</label><input class="input" name="name" required value="${U.esc(emp ? emp.name : '')}" placeholder="e.g. Mary Wanjiru"></div>
          <div class="field"><label>Role <span class="opt">optional</span></label><input class="input" name="role" value="${U.esc(data.role)}" placeholder="e.g. Shop assistant"></div>
          <div class="field"><label>Amount per period *</label><input class="input" name="amount" type="number" min="0" step="0.01" required value="${emp ? emp.amount : ''}" placeholder="e.g. 45000"></div>
          <div class="field"><label>Paid how often</label><select class="input" name="period">
            ${Object.entries(PERIODS).map(([k, p]) => `<option value="${k}"${data.period === k ? ' selected' : ''}>${p.label}</option>`).join('')}
          </select></div>
          <div class="field"><label>First due date *</label><input class="input" name="firstDue" type="date" required value="${data.firstDue}"></div>
          <div class="field"><label>Paid from <span class="opt">optional</span></label><input class="input" name="account" list="payrollAccounts" value="${U.esc(data.account)}" placeholder="e.g. M-Pesa, KCB business"><datalist id="payrollAccounts">${accountOptions(data.account)}</datalist></div>
          <div class="field full"><label>Notes <span class="opt">optional</span></label><input class="input" name="notes" value="${U.esc(data.notes)}" placeholder="Anything to remember about this arrangement"></div>
        </div>
        ${isEdit ? `<label class="check-row"><input type="checkbox" name="active" ${emp.active ? 'checked' : ''}> On the payroll (appears in due totals and alerts)</label>` : ''}
        <p class="form-error" id="payrollEmpError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="payroll-employee-save">${isEdit ? 'Save changes' : 'Add employee'}</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="payroll-employee-save"]').addEventListener('click', () => {
          const d = Object.fromEntries(new FormData(modal.querySelector('#payrollEmployeeForm')).entries());
          const err = modal.querySelector('#payrollEmpError');
          const amount = Number(d.amount);
          if (!String(d.name || '').trim()) { err.textContent = 'Give the employee a name.'; err.hidden = false; return; }
          if (!isFinite(amount) || amount <= 0) { err.textContent = 'The amount per period must be more than zero.'; err.hidden = false; return; }
          if (!d.firstDue) { err.textContent = 'Pick the first due date.'; err.hidden = false; return; }
          S.commit((st) => {
            const payroll = ensure(st);
            if (isEdit) {
              const target = payroll.employees.find((e) => e.id === emp.id);
              Object.assign(target, {
                name: String(d.name).trim(), role: String(d.role || ''), amount,
                period: PERIODS[d.period] ? d.period : 'monthly', firstDue: d.firstDue,
                account: String(d.account || ''), notes: String(d.notes || ''),
              });
              if (modal.querySelector('[name="active"]')) target.active = !!modal.querySelector('[name="active"]').checked;
            } else {
              payroll.employees.push({
                id: U.uid('e'), name: String(d.name).trim(), role: String(d.role || ''),
                amount, period: PERIODS[d.period] ? d.period : 'monthly', firstDue: d.firstDue,
                account: String(d.account || ''), notes: String(d.notes || ''), active: true,
                currency: String(st.config.currency || '').toUpperCase(),
              });
            }
          });
          UI.closeModal();
          UI.refresh();
          UI.toast(isEdit ? 'Employee updated' : `${String(d.name).trim()} added to payroll`);
          if (M.Notify) M.Notify.checkNow();
        });
      },
    });
  }

  function payModal(employeeId) {
    const s = S.get();
    const pr = ensure(s);
    const active = pr.employees.filter((e) => e.active);
    if (!active.length) { UI.toast('Add an employee first', 'error'); return; }
    const emp = active.find((e) => e.id === employeeId) || active[0];
    UI.openModal({
      title: `Pay ${emp.name}`,
      sub: 'Records the payment and settles the due date it covers. The next due date advances by one period.',
      body: `<form id="payrollPayForm" class="settings-form">
        <div class="form-grid">
          <div class="field"><label>Employee</label><select class="input" name="employeeId" id="payrollPayEmp">
            ${active.map((e) => `<option value="${U.esc(e.id)}"${e.id === emp.id ? ' selected' : ''}>${U.esc(e.name)} — ${money(e.amount)} ${PERIODS[e.period].label.toLowerCase()}</option>`).join('')}
          </select></div>
          <div class="field"><label>Settles due date</label><input class="input" id="payrollPayDue" value="${U.fmtDate(nextDue(emp, s), 'long')}" readonly></div>
          <div class="field"><label>Amount paid *</label><input class="input" name="amount" type="number" min="0" step="0.01" required value="${emp.amount}"></div>
          <div class="field"><label>Date paid *</label><input class="input" name="date" type="date" required value="${U.todayISO()}"></div>
          <div class="field"><label>Paid from <span class="opt">optional</span></label><input class="input" name="account" list="payrollAccounts" value="${U.esc(emp.account)}"><datalist id="payrollAccounts">${accountOptions(emp.account)}</datalist></div>
          <div class="field"><label>Receipt ref <span class="opt">optional</span></label><input class="input" name="receipt" placeholder="Transaction code"></div>
          <div class="field full"><label>Notes <span class="opt">optional</span></label><input class="input" name="notes" placeholder="e.g. includes overtime"></div>
        </div>
        <p class="form-error" id="payrollPayError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="payroll-pay-save">Record payment</button>`,
      onMount(modal) {
        const empSel = modal.querySelector('#payrollPayEmp');
        const amt = modal.querySelector('[name="amount"]');
        const dueBox = modal.querySelector('#payrollPayDue');
        empSel.addEventListener('change', () => {
          const st = S.get();
          const e2 = ensure(st).employees.find((x) => x.id === empSel.value);
          if (!e2) return;
          amt.value = e2.amount;
          dueBox.value = U.fmtDate(nextDue(e2, st), 'long');
          const acc = modal.querySelector('[name="account"]');
          if (acc) acc.value = e2.account || '';
        });
        modal.querySelector('[data-action="payroll-pay-save"]').addEventListener('click', () => {
          const d = Object.fromEntries(new FormData(modal.querySelector('#payrollPayForm')).entries());
          const err = modal.querySelector('#payrollPayError');
          const amount = Number(d.amount);
          if (!isFinite(amount) || amount <= 0) { err.textContent = 'The amount paid must be more than zero.'; err.hidden = false; return; }
          let paidName = '';
          S.commit((st) => {
            const payroll = ensure(st);
            const target = payroll.employees.find((e) => e.id === d.employeeId);
            if (!target) return;
            paidName = target.name;
            payroll.payments.push({
              id: U.uid('p'), employeeId: target.id, employeeName: target.name,
              date: d.date || U.todayISO(), amount, dueDate: nextDue(target, st),
              account: String(d.account || ''), notes: String(d.notes || ''),
              receipt: String(d.receipt || ''),
              currency: String(st.config.currency || '').toUpperCase(),
            });
          });
          if (!paidName) return;
          UI.closeModal();
          UI.refresh();
          UI.toast(`${paidName} paid ${money(amount)}`);
          if (M.Notify) M.Notify.checkNow();
        });
      },
    });
  }

  function payAllModal() {
    const s = S.get();
    const sum = summary(s);
    if (!sum.dueNow.length) { UI.toast('Nobody is due right now'); return; }
    const lines = sum.dueNow.map((r) => `<div class="pace-row"><span><strong>${U.esc(r.emp.name)}</strong> · due ${U.fmtDate(r.due, 'short')}${r.days < 0 ? ' · overdue' : ''}</span><span>${money(r.emp.amount)}</span></div>`).join('');
    UI.openModal({
      title: 'Pay everyone due',
      sub: `Records a payment for each of the ${sum.dueNow.length} employee(s) whose due date has arrived — one tap instead of many.`,
      body: `<div>${lines}<div class="pace-row"><span><strong>Total</strong></span><span><strong>${money(sum.dueNowTotal)}</strong></span></div></div>
        <p class="form-note">Each person can still be paid individually afterwards (for example a different amount); this settles their scheduled amount for the due date shown.</p>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="payroll-payall-confirm">Pay ${money(sum.dueNowTotal)}</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="payroll-payall-confirm"]').addEventListener('click', () => {
          const today = U.todayISO();
          let count = 0;
          S.commit((st) => {
            const payroll = ensure(st);
            payroll.employees.filter((e) => e.active).forEach((e) => {
              const due = nextDue(e, st);
              if (due > today) return;
              payroll.payments.push({
                id: U.uid('p'), employeeId: e.id, employeeName: e.name, date: today,
                amount: e.amount, dueDate: due, account: e.account || '', notes: 'Paid via “pay all due”',
                receipt: '', currency: String(st.config.currency || '').toUpperCase(),
              });
              count++;
            });
          });
          UI.closeModal();
          UI.refresh();
          UI.toast(count ? `${count} payment${count === 1 ? '' : 's'} recorded` : 'Nobody was due');
          if (M.Notify) M.Notify.checkNow();
        });
      },
    });
  }

  /* ---------------------------------------------------------------- page */
  M.Pages.payroll = function () {
    const s = S.get();
    const pr = ensure(s);
    const sum = summary(s);
    const today = U.todayISO();

    const empRows = sum.rows.map((r) => {
      const e = r.emp;
      const last = r.lastPayment;
      return `<tr>
        <td><div class="cell-main">${U.esc(e.name)}</div><div class="cell-sub">${U.esc(e.role || PERIODS[e.period].label)}${e.account ? ' · ' + U.esc(e.account) : ''}</div></td>
        <td class="num">${money(e.amount)}<div class="cell-sub">${PERIODS[e.period].label.toLowerCase()}</div></td>
        <td><div class="cell-main">${e.active ? U.fmtDate(r.due, 'short') : '—'}</div><div class="cell-sub">${e.active ? (r.days < 0 ? `${-r.days}d overdue` : r.days === 0 ? 'today' : `in ${r.days}d`) : 'paused'}</div></td>
        <td>${PH.badge(r.status, toneFor(r.status))}</td>
        <td>${last ? `<div class="cell-main">${money(last.amount)}</div><div class="cell-sub">${U.fmtDate(last.date, 'short')}</div>` : '<span class="muted">Not yet paid</span>'}</td>
        <td class="row-actions-cell"><div class="row-actions">
          ${e.active ? `<button class="btn primary sm" data-action="payroll-pay" data-id="${U.esc(e.id)}">Pay</button>` : ''}
          <button class="btn ghost sm" data-action="payroll-edit" data-id="${U.esc(e.id)}">Edit</button>
          <button class="btn ghost sm" data-action="payroll-toggle" data-id="${U.esc(e.id)}">${e.active ? 'Pause' : 'Resume'}</button>
          <button class="icon-btn sm" data-action="payroll-delete" data-id="${U.esc(e.id)}" title="Remove employee">${I('trash', 14)}</button>
        </div></td>
      </tr>`;
    }).join('');

    const payments = pr.payments.slice().sort((a, b) => b.date.localeCompare(a.date));
    const payRows = payments.map((p) => `<tr>
      <td>${PH.dateCell(p.date)}</td>
      <td><div class="cell-main">${U.esc(p.employeeName || 'Employee')}</div>${p.notes ? `<div class="cell-sub">${U.esc(p.notes)}</div>` : ''}</td>
      <td class="muted">${U.fmtDate(p.dueDate, 'short')}</td>
      <td class="num amount-neg">−${money(p.amount)}</td>
      <td>${p.account ? U.esc(p.account) : '—'}</td>
      <td>${p.receipt ? U.esc(p.receipt) : '—'}</td>
      <td class="row-actions-cell"><button class="icon-btn sm" data-action="payroll-payment-delete" data-id="${U.esc(p.id)}" title="Delete this payment record">${I('trash', 14)}</button></td>
    </tr>`).join('');

    const overdueStrip = sum.overdue.length ? `<div class="budget-strip over">
      <span class="budget-strip-icon">${I('alert', 16)}</span>
      <span><strong>${sum.overdue.length} payment${sum.overdue.length === 1 ? ' is' : 's are'} overdue</strong> — ${U.esc(sum.overdue[0].emp.name)} (${money(sum.overdue[0].emp.amount)}, due ${U.fmtDate(sum.overdue[0].due, 'short')})${sum.overdue.length > 1 ? ` and ${sum.overdue.length - 1} more` : ''}. Total overdue ${money(sum.overdueTotal)}.</span>
      <button class="btn ghost sm" data-action="payroll-payall">Pay all due</button>
    </div>` : '';

    const html = `
      ${UI.pageHead({
        eyebrow: 'PEOPLE YOU PAY', title: 'Payroll',
        subtitle: 'Register who you pay, how much and how often — Moneta tracks who is paid, who is due and who is overdue.',
        actions: `${UI.downloadMenu('payroll')}
          ${sum.dueNow.length ? `<button class="btn ghost" data-action="payroll-payall">${I('banknote', 16)} Pay all due (${money(sum.dueNowTotal)})</button>` : ''}
          <button class="btn primary" data-action="payroll-add">${I('plus', 16)} Add employee</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Staff on payroll', value: String(sum.activeCount), icon: 'briefcase', tone: 'navy', dark: true, foot: `<span class="kpi-sub">${sum.inactiveCount ? sum.inactiveCount + ' paused' : 'everyone active'}</span>` })}
        ${UI.kpi({ label: 'Payroll cost / month', value: money(sum.monthlyCost), icon: 'wallet', tone: 'purple', foot: `<span class="kpi-sub">weekly and fortnightly rates normalised</span>` })}
        ${UI.kpi({ label: 'Due now', value: money(sum.dueNowTotal), icon: 'clock', tone: sum.overdue.length ? 'red' : 'orange', foot: `<span class="kpi-sub">${sum.dueNow.length} employee(s)${sum.nextDueDate && !sum.dueNow.length ? ` · next ${U.fmtDate(sum.nextDueDate, 'short')}` : ''}</span>` })}
        ${UI.kpi({ label: 'Paid this month', value: money(sum.paidThisMonth), icon: 'check', tone: 'green', foot: `<span class="kpi-sub">${sum.paidThisMonthCount} payment(s) recorded</span>` })}
      </div>
      ${overdueStrip}
      ${pr.employees.length ? UI.card({
        title: 'Employees', sub: 'Next due date settles only when a payment is recorded against it',
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Employee</th><th class="num">Amount</th><th>Next due</th><th>Status</th><th>Last paid</th><th></th></tr></thead>
          <tbody>${empRows}</tbody>
        </table></div>`,
      }) : UI.card({
        title: 'Employees', sub: 'Nobody registered yet',
        body: `<div class="budget-empty"><span class="goal-empty-icon">${I('briefcase', 22)}</span>
          <div><strong>No employees yet.</strong>
          <p>Add the first person you pay regularly — name, amount and how often (weekly, every two weeks or monthly). From then on Moneta shows exactly who has been paid, who is due today, and who is overdue, and warns you in the bell when a payment is missed. It never writes to your Spending ledger unless you log it there yourself.</p></div></div>`,
      })}
      ${pr.payments.length ? UI.card({
        title: 'Payment history', sub: `${pr.payments.length} payment(s) recorded · due date shown is the scheduled date each one settled`,
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date paid</th><th>Employee</th><th>For due</th><th class="num">Amount</th><th>Paid from</th><th>Receipt</th><th></th></tr></thead>
          <tbody>${payRows}</tbody>
        </table></div>`,
      }) : ''}
      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>How scheduling works.</strong><p>Each employee&rsquo;s dates step exactly from their first due date — weekly pays every 7 days, fortnightly every 14, monthly on the same day each month. Paying early or a few days late never shifts the rhythm: a payment settles the earliest outstanding due date, and Moneta alerts you when a due date passes unpaid.</p></div>
      </div>`;

    return {
      html,
      after() {
        const q = UI.state.query || {};
        if (q.employee) {
          const id = q.employee;
          delete UI.state.query.employee;
          setTimeout(() => payModal(id), 60);
        }
        void today;
      },
    };
  };

  /* -------------------------------------------------------------- actions */
  UI.action('payroll-add', () => employeeModal());
  UI.action('payroll-edit', (el) => employeeModal(el.dataset.id));
  UI.action('payroll-pay', (el) => payModal(el.dataset.id));
  UI.action('payroll-payall', () => payAllModal());
  UI.action('payroll-toggle', (el) => {
    const s = S.get();
    const emp = ensure(s).employees.find((e) => e.id === el.dataset.id);
    if (!emp) return;
    S.commit((st) => {
      const target = ensure(st).employees.find((e) => e.id === emp.id);
      if (target) target.active = !target.active;
    });
    UI.refresh();
    UI.toast(`${emp.name} ${emp.active ? 'paused — no longer due or counted' : 'resumed on the payroll'}`);
    if (M.Notify) M.Notify.checkNow();
  });
  UI.action('payroll-delete', async (el) => {
    const s = S.get();
    const emp = ensure(s).employees.find((e) => e.id === el.dataset.id);
    if (!emp) return;
    const ok = await UI.confirmDialog({
      title: `Remove ${emp.name}?`,
      message: 'They will leave the payroll list and stop appearing in due totals and alerts. Payments already recorded stay in the payment history.',
      confirmLabel: 'Remove employee',
    });
    if (!ok) return;
    S.commit((st) => {
      const payroll = ensure(st);
      payroll.employees = payroll.employees.filter((e) => e.id !== emp.id);
    });
    UI.refresh();
    UI.toast(`${emp.name} removed from payroll`);
    if (M.Notify) M.Notify.checkNow();
  });
  UI.action('payroll-payment-delete', async (el) => {
    const ok = await UI.confirmDialog({
      title: 'Delete this payment record?',
      message: 'The employee’s due date returns to unpaid for the date this payment settled.',
      confirmLabel: 'Delete record',
    });
    if (!ok) return;
    S.commit((st) => {
      const payroll = ensure(st);
      payroll.payments = payroll.payments.filter((p) => p.id !== el.dataset.id);
    });
    UI.refresh();
    UI.toast('Payment record deleted');
    if (M.Notify) M.Notify.checkNow();
  });

  UI.action('export-payroll', () => {
    const s = S.get();
    const pr = ensure(s);
    const rows = pr.payments.slice().sort((a, b) => a.date.localeCompare(b.date)).map((p) => {
      const emp = pr.employees.find((e) => e.id === p.employeeId);
      return [p.date, p.employeeName || (emp && emp.name) || '', emp ? (emp.role || '') : '',
        emp ? PERIODS[emp.period].label : '', p.dueDate, p.amount, p.account, p.notes, p.receipt];
    });
    UI.exportCSV(`moneta-payroll-${U.todayISO()}.csv`,
      ['Date paid', 'Employee', 'Role', 'Period', 'For due date', 'Amount', 'Paid from', 'Notes', 'Receipt'], rows);
    UI.toast('Payroll CSV downloaded');
  });
})(window.M);
