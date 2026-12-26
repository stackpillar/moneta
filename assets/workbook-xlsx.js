/**
 * Moneta — the formatted Excel workbook (moneta-<date>.xlsx).
 *
 * Mirrors the PDF report: a summary sheet, an insights sheet with the same
 * plain-language analysis, the ledger sheets (income, spending, loans,
 * assets, payroll when present), a monthly sheet, and a Charts sheet with
 * native Excel charts that stay live — edit a number and Excel redraws.
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store;

  function tabs() {
    const s = S.get();
    if (!s) return [];
    const cfg = s.config || {};
    const cur = String(cfg.currency || '').toUpperCase();
    const out = [];
    const bd = S.netWorthBreakdown(s);
    const loans = S.loansSummary(s);
    const monthKey = U.currentMonthKey();
    const month = S.monthlyStats(monthKey, s);
    const series = S.monthlySeries(12, monthKey).slice(-12);
    const who = cfg.name ? `Prepared for ${cfg.name}` : 'Prepared for you';
    const stamp = U.fmtDate(U.todayISO(), 'long');

    out.push({
      name: 'Summary', title: 'Moneta — Summary',
      subtitle: `${who} · ${stamp} · amounts in ${cur}`,
      columns: [{ label: 'Measure', kind: 'text', width: 38 }, { label: 'Amount', kind: 'money', width: 18 }],
      rows: [
        ['Net worth', bd.total],
        ['Savings balance', bd.savings],
        ['Assets (value now)', bd.assets],
        ['Owed to me (loans)', loans.owedToMe],
        ['I owe (loans)', loans.iOwe],
        ['Goal', Number(cfg.goal) || 0],
        ['Saved toward goal', bd.savings],
        ['Progress to goal', cfg.goal ? U.clamp(bd.savings / cfg.goal, 0, 1) * 100 : ''],
        [`Income · ${U.monthLabel(monthKey)}`, month.income],
        [`Spending · ${U.monthLabel(monthKey)}`, month.spending],
        ['Net this month', month.net],
        ['Income entries', s.income.length],
        ['Spending entries', s.spending.length],
        ['Loans', s.loans.length],
        ['Assets tracked', S.assetsSummary(s).items.length],
      ],
    });

    /* Insights: the same analysis paragraphs the PDF prints. */
    try {
      if (M.PdfReport && M.PdfReport.sections) {
        const analysis = M.PdfReport.sections('all')[1];
        if (analysis && analysis.paragraphs) {
          out.push({
            name: 'Insights', title: `Analysis${cfg.name ? ' for ' + cfg.name : ''}`,
            subtitle: analysis.sub,
            columns: [{ label: 'Observation', kind: 'text', width: 120 }],
            rows: analysis.paragraphs.map((p) => [String(p).replace(/^- /, '')]),
          });
        }
      }
    } catch (e) { /* the workbook still exports without the insights sheet */ }

    const incomeRows = [];
    s.income.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((sp) => incomeRows.push([t.date, sp.source || '', sp.account || '', Number(sp.amount) || 0, sp.notes || '', 'split']));
      } else {
        incomeRows.push([t.date, t.source || '', t.account || '', Number(t.amount) || 0, t.notes || '', '']);
      }
    });
    out.push({
      name: 'Income', title: 'Moneta — Money in',
      subtitle: `${incomeRows.length} entries · amounts in ${cur}`,
      columns: [{ label: 'Date', kind: 'text', width: 13 }, { label: 'Source', kind: 'text' }, { label: 'Received into', kind: 'text', width: 22 },
        { label: 'Amount', kind: 'money', width: 14 }, { label: 'Notes', kind: 'text', width: 30 }, { label: 'Receipt', kind: 'text', width: 14 }],
      rows: incomeRows,
      total: ['Total income', '', '', U.sum(incomeRows, (r) => r[3]), '', ''],
    });

    const spendingRows = [];
    s.spending.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((sp) => spendingRows.push([t.date, sp.category || '', sp.paidTo || '', sp.account || '', Number(sp.amount) || 0, sp.notes || '', 'split']));
      } else {
        spendingRows.push([t.date, t.category || '', t.paidTo || '', t.account || '', Number(t.amount) || 0, t.notes || '', '']);
      }
    });
    out.push({
      name: 'Spending', title: 'Moneta — Money out',
      subtitle: `${spendingRows.length} entries · amounts in ${cur}`,
      columns: [{ label: 'Date', kind: 'text', width: 13 }, { label: 'Category', kind: 'text', width: 22 }, { label: 'Paid to / for', kind: 'text', width: 22 },
        { label: 'Paid from', kind: 'text', width: 22 }, { label: 'Amount', kind: 'money', width: 14 }, { label: 'Notes', kind: 'text', width: 28 }, { label: 'Split', kind: 'text', width: 8 }],
      rows: spendingRows,
      total: ['Total spending', '', '', '', U.sum(spendingRows, (r) => r[4]), '', ''],
    });

    out.push({
      name: 'Loans', title: 'Moneta — Loans',
      subtitle: `${loans.rows.length} loans · owed to me ${U.fmtMoney(loans.owedToMe)} · I owe ${U.fmtMoney(loans.iOwe)}`,
      columns: [{ label: 'Date', kind: 'text', width: 13 }, { label: 'Person', kind: 'text' }, { label: 'Type', kind: 'text', width: 12 },
        { label: 'Amount', kind: 'money', width: 14 }, { label: 'Repaid', kind: 'money', width: 14 }, { label: 'Balance', kind: 'money', width: 14 },
        { label: 'Due', kind: 'text', width: 13 }, { label: 'Status', kind: 'text', width: 12 }, { label: 'Notes', kind: 'text', width: 26 }],
      rows: loans.rows.map((l) => [l.date || '', l.person || '', l.type || '', Number(l.amount) || 0, Number(l.repaid) || 0,
        Number(l.balance) || 0, l.dueDate || '', l.status || '', l.notes || '']),
      total: ['Net outstanding', '', '', '', '', loans.owedToMe - loans.iOwe, '', '', ''],
    });

    const assets = S.assetsSummary(s);
    out.push({
      name: 'Assets', title: 'Moneta — Assets',
      subtitle: `${assets.items.length} items · value now ${U.fmtMoney(assets.counted)}`,
      columns: [{ label: 'Date', kind: 'text', width: 13 }, { label: 'Item', kind: 'text', width: 26 }, { label: 'Category', kind: 'text', width: 20 },
        { label: 'Cost', kind: 'money', width: 14 }, { label: 'Value now', kind: 'money', width: 14 }, { label: 'Gain / loss', kind: 'money', width: 14 },
        { label: 'Status', kind: 'text', width: 10 }],
      rows: assets.items.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map((a) => [
        a.date || '', a.item || '', a.category || '', Number(a.cost) || 0, Number(a.value) || 0,
        (Number(a.value) || 0) - (Number(a.cost) || 0), a.status || '']),
      total: ['Total value now', '', '', '', assets.counted, assets.gain, ''],
    });

    if (M.Payroll && s.payroll && (s.payroll.employees || []).length) {
      const sorted = M.Payroll.summary(s);
      out.push({
        name: 'Payroll', title: 'Moneta — Payroll',
        subtitle: `${sorted.activeCount} active employee(s) · normalised cost ${U.fmtMoney(sorted.monthlyCost)}/month`,
        columns: [{ label: 'Employee', kind: 'text', width: 20 }, { label: 'Role', kind: 'text', width: 16 }, { label: 'Amount', kind: 'money', width: 14 },
          { label: 'Period', kind: 'text', width: 14 }, { label: 'Next due', kind: 'text', width: 13 }, { label: 'Status', kind: 'text', width: 12 }],
        rows: sorted.rows.map((r) => [r.emp.name, r.emp.role || '', Number(r.emp.amount) || 0,
          M.Payroll.PERIODS[r.emp.period].label, r.emp.active ? r.due : '—', r.emp.active ? r.status : 'Inactive']),
        total: ['Monthly cost (normalised)', '', sorted.monthlyCost, '', '', ''],
      });
    }

    const monthlyRows = series.map((m) => [
      U.monthLabel(m.key, true), Number(m.income) || 0, Number(m.spending) || 0, Number(m.net) || 0,
      Number(m.cashNet) || 0, Number(S.savingsBalance(U.monthEnd(m.key)) || 0),
    ]);
    out.push({
      name: 'Monthly', title: 'Moneta — Monthly',
      subtitle: 'Last 12 months · income, spending, net and savings balance',
      columns: [{ label: 'Month', kind: 'text', width: 14 }, { label: 'Income', kind: 'money', width: 14 }, { label: 'Spending', kind: 'money', width: 14 },
        { label: 'Net', kind: 'money', width: 14 }, { label: 'Loans net', kind: 'money', width: 14 }, { label: 'Savings balance', kind: 'money', width: 16 }],
      rows: monthlyRows,
    });

    /* Charts sheet last; refs point into Monthly (rows start at 5). */
    const n = monthlyRows.length;
    const firstRow = 5, lastRow = 4 + n;
    const cats = monthlyRows.map((r) => r[0]);
    const label = `Monthly!$A$${firstRow}:$A$${lastRow}`;
    out.push({
      name: 'Charts', title: 'Moneta — Charts', subtitle: 'Live charts: they redraw themselves when the Monthly sheet changes.',
      charts: [
        {
          type: 'bar', title: 'Income vs spending — last 12 months',
          cats, catRef: label,
          series: [
            { name: 'Income', nameRef: 'Monthly!$B$4', valuesRef: `Monthly!$B$${firstRow}:$B$${lastRow}`, values: monthlyRows.map((r) => r[1]), color: '0E9F9A' },
            { name: 'Spending', nameRef: 'Monthly!$C$4', valuesRef: `Monthly!$C$${firstRow}:$C$${lastRow}`, values: monthlyRows.map((r) => r[2]), color: 'F2994A' },
          ],
        },
        {
          type: 'line', title: 'Savings balance — last 12 months',
          cats, catRef: label,
          series: [
            { name: 'Savings balance', nameRef: 'Monthly!$F$4', valuesRef: `Monthly!$F$${firstRow}:$F$${lastRow}`, values: monthlyRows.map((r) => r[5]), color: '7C5CFC' },
          ],
        },
      ],
    });
    return out;
  }

  function download(name) {
    const list = tabs();
    const filename = name || `Moneta-${U.todayISO()}.xlsx`;
    M.Xlsx.save(filename, list);
    return list.length;
  }

  M.XlsxWorkbook = { tabs, download };
})(window.M);
