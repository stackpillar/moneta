/**
 * Moneta — PDF reports.
 *
 * A small, dependency-free PDF writer: the app must export offline (desktop
 * and phone builds have no network guarantee), so nothing is fetched from a
 * CDN. The writer lays out A4 pages with a branded header, section tables
 * with wrapped cells and page breaks, totals rows, and page numbers.
 *
 * `M.PdfReport.download(kind)` — kind is 'income', 'spending', 'loans',
 * 'assets' or 'all' (a summary page followed by every section). CSV remains
 * the machine-readable export; this is the human-readable one.
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store;

  /* ---------------------------------------------------------- formatting */
  function num(n) {
    const v = Number(n) || 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function byDate(a, b) { return String(a.date || '').localeCompare(String(b.date || '')); }
  function currencyCode() {
    const s = S.get();
    return String((s.config && s.config.currency) || U.currency() || '').toUpperCase();
  }
  function accountName() {
    const s = S.get();
    return (s.config && s.config.name) || (S.currentUser && S.currentUser()) || '';
  }

  /* ------------------------------------------------------------- sections */
  /* One small chart per report, drawn from the same monthly series the app
     charts: income vs spending for the combined report, one series for the
     income and spending reports. Calm, colour-matched, never crowded. */
  function sixMonthChart(kind, title) {
    const series = S.monthlySeries(6, U.currentMonthKey()).slice(-6);
    const labels = series.map((m) => U.monthShort(m.key));
    if (kind === 'both') {
      return { title, labels, series: [
        { name: 'Income', color: BAR_TEAL, values: series.map((m) => Number(m.income) || 0) },
        { name: 'Spending', color: BAR_ORANGE, values: series.map((m) => Number(m.spending) || 0) },
      ] };
    }
    return { title, labels, series: [
      { name: kind === 'income' ? 'Income' : 'Spending',
        color: kind === 'income' ? BAR_TEAL : BAR_ORANGE,
        values: series.map((m) => Number(m[kind]) || 0) },
    ] };
  }

  function incomeSection() {
    const s = S.get();
    const rows = [];
    let total = 0;
    s.income.slice().sort(byDate).forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((sp) => {
          total += Number(sp.amount) || 0;
          rows.push([t.date, sp.source || '', sp.account || '', num(sp.amount),
            [sp.notes || '', '(split)'].filter(Boolean).join(' '), sp.receipt || '']);
        });
      } else {
        total += Number(t.amount) || 0;
        rows.push([t.date, t.source || '', t.account || '', num(t.amount), t.notes || '', t.receipt || '']);
      }
    });
    return {
      heading: 'Money in — income',
      sub: `${rows.length} entries · amounts in ${currencyCode()}`,
      columns: [
        { label: 'Date', w: 58 }, { label: 'Source', w: 100 }, { label: 'Received into', w: 88 },
        { label: 'Amount', w: 82, right: true }, { label: 'Notes', w: 150 }, { label: 'Receipt', w: 45 },
      ],
      rows,
      totalRow: ['Total income', '', '', num(total), '', ''],
      chart: sixMonthChart('income', 'Monthly income — last 6 months'),
    };
  }

  function spendingSection() {
    const s = S.get();
    const rows = [];
    let total = 0;
    s.spending.slice().sort(byDate).forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((sp) => {
          total += Number(sp.amount) || 0;
          rows.push([t.date, sp.category || '', sp.paidTo || '', sp.account || '', num(sp.amount),
            [sp.notes || '', '(split)'].filter(Boolean).join(' ')]);
        });
      } else {
        total += Number(t.amount) || 0;
        rows.push([t.date, t.category || '', t.paidTo || '', t.account || '', num(t.amount), t.notes || '']);
      }
    });
    return {
      heading: 'Money out — spending',
      sub: `${rows.length} entries · amounts in ${currencyCode()}`,
      columns: [
        { label: 'Date', w: 58 }, { label: 'Category', w: 92 }, { label: 'Paid to / for', w: 105 },
        { label: 'Paid from', w: 88 }, { label: 'Amount', w: 80, right: true }, { label: 'Notes', w: 100 },
      ],
      rows,
      totalRow: ['Total spending', '', '', '', num(total), ''],
      chart: sixMonthChart('spending', 'Monthly spending — last 6 months'),
    };
  }

  function loansSection() {
    const s = S.get();
    const rows = (s.loans || []).slice().sort(byDate).map((raw) => {
      const l = S.loanComputed(raw, s);
      return [l.date || '', l.person || '', l.type || '', num(l.amount), num(l.repaid),
        num(l.balance), l.dueDate || '—', l.status || ''];
    });
    const sum = S.loansSummary(s);
    return {
      heading: 'Loans',
      sub: `${rows.length} loans · owed to me ${num(sum.owedToMe)} · I owe ${num(sum.iOwe)} (${currencyCode()})`,
      columns: [
        { label: 'Date', w: 55 }, { label: 'Person', w: 92 }, { label: 'Type', w: 62 },
        { label: 'Amount', w: 70, right: true }, { label: 'Repaid', w: 64, right: true },
        { label: 'Balance', w: 70, right: true }, { label: 'Due', w: 58 }, { label: 'Status', w: 52 },
      ],
      rows,
      totalRow: ['Net outstanding', '', '', '', '', num(sum.owedToMe - sum.iOwe), '', ''],
    };
  }

  function assetsSection() {
    const a = S.assetsSummary();
    const rows = a.items.slice().sort(byDate).map((i) => [
      i.date || '', i.item || '', i.category || '', num(i.cost), num(i.value), num(i.gain), i.status || '',
    ]);
    return {
      heading: 'Assets',
      sub: `${rows.length} items · value now ${num(a.counted)} (${currencyCode()})`,
      columns: [
        { label: 'Date', w: 56 }, { label: 'Item', w: 132 }, { label: 'Category', w: 88 },
        { label: 'Cost', w: 72, right: true }, { label: 'Value now', w: 74, right: true },
        { label: 'Gain / loss', w: 72, right: true }, { label: 'Status', w: 49 },
      ],
      rows,
      totalRow: ['Total value now', '', '', '', num(a.counted), '', ''],
    };
  }

  function summarySection() {
    const s = S.get();
    const bd = S.netWorthBreakdown();
    const cur = S.monthlyStats(U.currentMonthKey());
    const incTotal = U.sum(s.income, (t) => t.amount);
    const spdTotal = U.sum(s.spending, (t) => t.amount);
    const loans = S.loansSummary(s);
    const assets = S.assetsSummary();
    const rows = [
      ...(accountName() ? [['Prepared for', accountName()]] : []),
      ['Total money in (all time)', num(incTotal)],
      ['Total money out (all time)', num(spdTotal)],
      ['Net kept (in − out)', num(incTotal - spdTotal)],
      ['This month in', num(cur.income)],
      ['This month out', num(cur.spending)],
      ['Opening balance', num((s.savings && s.savings.openingBalance) || 0)],
      ['Savings balance now', num(bd.savings)],
      ['Assets value now', num(assets.counted)],
      ['Owed to me (loans)', num(loans.owedToMe)],
      ['I owe (loans)', num(loans.iOwe)],
      ...(M.Payroll ? (() => { const ps = M.Payroll.summary(s); return ps.activeCount ? [
        ['Payroll cost / month (estimate, fixed only)', num(ps.monthlyCostEstimate)],
        ['Payroll due now', num(ps.dueNowTotal)],
      ] : []; })() : []),
      ['Net worth', num(bd.total)],
      ['Entries — income / spending / loans / assets',
        `${s.income.length} / ${s.spending.length} / ${(s.loans || []).length} / ${assets.items.length}`],
    ];
    return {
      heading: 'Summary',
      sub: `All amounts in ${currencyCode()} unless stated`,
      columns: [{ label: 'Item', w: 360 }, { label: 'Amount', w: 163, right: true }],
      rows,
      chart: sixMonthChart('both', 'Income vs spending — last 6 months'),
    };
  }

  /* ------------------------------------------------------------------ *
   * Analysis: plain-language observations and gentle, specific advice
   * computed from the reader's own entries. Every number in a sentence is
   * derived live; sentences only appear when the data supports them.     */
  function analysisSection(kind) {
    const s = S.get();
    const cur = currencyCode();
    const name = accountName();
    const dates = []
      .concat(s.income.map((t) => t.date), s.spending.map((t) => t.date),
        (s.loans || []).map((l) => l.date), (s.assets || []).map((a) => a.date))
      .filter(Boolean).sort();
    const period = dates.length ? `${dates[0]} to ${U.todayISO()}` : 'no entries yet';
    const heading = name ? `Analysis for ${name}` : 'Analysis & observations';
    const sub = `Prepared for ${name || 'the account holder'} · ${period} · amounts in ${cur} · observations from your own entries, not financial advice`;
    const P = [];
    const incTotal = U.sum(s.income, (t) => t.amount);
    const spdTotal = U.sum(s.spending, (t) => t.amount);
    if (!incTotal && !spdTotal) {
      return { heading, sub, paragraphs: ['- No income or spending has been recorded yet, so there is nothing to analyse. Add entries and every future report will include observations like savings rate, spending pace and goal progress.'] };
    }
    const kept = incTotal - spdTotal;
    const rate = incTotal > 0 ? kept / incTotal : null;
    if (rate != null) {
      P.push(rate >= 0.2
        ? `- Savings rate: you kept ${num(kept)} ${cur} of the ${num(incTotal)} ${cur} that came in (${U.pct(rate, 0)}). That is a strong rate — everything above roughly 20% is generally considered healthy, and it is exactly the habit that builds a cushion.`
        : rate >= 0
          ? `- Savings rate: you kept ${num(kept)} ${cur} of the ${num(incTotal)} ${cur} that came in (${U.pct(rate, 0)}). Positive, but thin — lifting it toward 20% is usually the single biggest lever, and it rarely needs drastic cuts: one category trimmed by a fifth often gets there.`
          : `- Savings rate: spending (${num(spdTotal)} ${cur}) has exceeded income (${num(incTotal)} ${cur}) by ${num(-kept)} ${cur} overall. The first lever is usually the single largest category (see below); cutting it by a fifth typically matters more than small daily trims.`);
    }
    /* trends, last 3 months vs the 3 before */
    const series = S.monthlySeries(6, U.currentMonthKey());
    const avg = (rows, f) => (rows.length ? U.sum(rows, f) / rows.length : 0);
    const last3 = series.slice(-3), prev3 = series.slice(0, 3);
    const incNow = avg(last3, (m) => m.income), incPrev = avg(prev3, (m) => m.income);
    const spdNow = avg(last3, (m) => m.spending), spdPrev = avg(prev3, (m) => m.spending);
    if (incPrev > 0 && incNow > 0) {
      const d = (incNow - incPrev) / incPrev;
      P.push(`- Income trend: averaging ${num(incNow)} ${cur}/month over the last 3 months, ${d >= 0 ? 'up' : 'down'} ${U.pct(Math.abs(d), 0)} from ${num(incPrev)} ${cur}/month before that.`);
    }
    if (spdPrev > 0 && spdNow > 0) {
      const d = (spdNow - spdPrev) / spdPrev;
      P.push(`- Spending trend: averaging ${num(spdNow)} ${cur}/month lately, ${d >= 0 ? 'up' : 'down'} ${U.pct(Math.abs(d), 0)} on the previous 3 months (${num(spdPrev)} ${cur}/month). ${d > 0.1 ? 'If the recent rise is lifestyle rather than one-offs, reversing half of it frees about ' + num((spdNow - spdPrev) / 2) + ' ' + cur + ' every month.' : ''}`.trim());
    }
    /* largest category */
    const catTotals = {};
    s.spending.forEach((t) => { catTotals[t.category || 'Other'] = (catTotals[t.category || 'Other'] || 0) + (Number(t.amount) || 0); });
    const topEntries = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
    if (topEntries.length && spdTotal > 0) {
      const [topName, topVal] = topEntries[0];
      const share = topVal / spdTotal;
      P.push(`- Largest category: ${topName} accounts for ${num(topVal)} ${cur} (${U.pct(share, 0)} of all spending). ${share > 0.35 ? `A 10% trim there would free roughly ${num(topVal * 0.10 / Math.max(1, series.filter((m) => m.spending > 0).length))} ${cur} per active month — usually the least painful big win.` : 'No single category dominates, which is a healthy spread.'}`);
    }
    /* cushion + goal */
    const h = S.health();
    if (h.cushion != null) {
      P.push(h.cushion < 1
        ? `- Safety cushion: savings cover about ${h.cushion.toFixed(1)} month(s) of typical spending. Building toward one month of buffer is a sensible first milestone before extra investing or larger goals.`
        : h.cushion < 3
          ? `- Safety cushion: savings cover about ${h.cushion.toFixed(1)} months of typical spending. You are partway to the commonly suggested 3-month buffer — directing any monthly surplus here first keeps flexibility high.`
          : `- Safety cushion: savings cover about ${h.cushion.toFixed(1)} months of typical spending, comfortably inside the healthy 3+ month range. Surplus above that can go to goals or longer-term plans with less risk.`);
    }
    const goal = S.goalState();
    if (goal.goal > 0) {
      const avgNet = avg(last3, (m) => m.cashNet);
      if (goal.reached) {
        P.push(`- Savings goal: reached (${num(goal.saved)} ${cur} saved against a ${num(goal.goal)} ${cur} goal). Consider raising the target or redirecting the monthly surplus to the next goal.`);
      } else if (avgNet > 0) {
        const months = Math.ceil(goal.remaining / avgNet);
        const eta = U.monthLabel(U.monthKeyAdd(U.currentMonthKey(), months), true);
        const per6 = goal.remaining / 6;
        P.push(`- Savings goal: ${U.pct(goal.progress, 0)} there (${num(goal.saved)} of ${num(goal.goal)} ${cur}). At your recent average saving of ${num(avgNet)} ${cur}/month you would reach it around ${eta}; saving ${num(per6)} ${cur}/month gets there in 6 months.`);
      } else {
        P.push(`- Savings goal: ${U.pct(goal.progress, 0)} there (${num(goal.saved)} of ${num(goal.goal)} ${cur}), but the last 3 months averaged ${num(avgNet)} ${cur}/month net, so the goal is not currently being approached. Even a small positive monthly surplus reverses that maths.`);
      }
    }
    /* loans */
    const loans = S.loansSummary();
    if (loans.overdueCount > 0) {
      const ownPart = loans.overdueIOwe > 0;
      P.push(`- Loans need attention: ${loans.overdueCount} overdue balance(s) totalling ${num(loans.overdueToMe + loans.iOwe)} ${cur} (${num(loans.overdueToMe)} owed to you, ${num(loans.iOwe)} you owe). ${ownPart ? 'Clearing your own overdue balances first stops penalties growing, and politely chasing what is owed to you usually improves cash flow faster than any spending trim.' : 'Politely chasing what is owed to you usually improves cash flow faster than any spending trim.'}`);
    } else if (loans.owedToMe > 0 || loans.iOwe > 0) {
      P.push(`- Loans: ${num(loans.owedToMe)} ${cur} is owed to you and ${num(loans.iOwe)} ${cur} is owed by you, with nothing overdue. Keeping due dates in the Loans page current protects both sides.`);
    }
    /* largest single expense */
    if (s.spending.length) {
      const big = s.spending.reduce((a, t) => (Number(t.amount) || 0) > (Number(a.amount) || 0) ? t : a, s.spending[0]);
      P.push(`- Largest single expense: ${num(big.amount)} ${cur} on ${big.date} (${big.paidTo || big.category || 'spending'}). One-off large purchases are normal; they only matter if they repeat monthly.`);
    }
    /* kind-specific extras */
    if (kind === 'income' && s.income.length) {
      const bySource = {};
      s.income.forEach((t) => { bySource[t.source || 'Income'] = (bySource[t.source || 'Income'] || 0) + (Number(t.amount) || 0); });
      const top = Object.entries(bySource).sort((a, b) => b[1] - a[1])[0];
      P.unshift(`- Income detail: ${s.income.length} entries from ${Object.keys(bySource).length} source(s). The largest, ${top[0]}, provides ${U.pct(incTotal ? top[1] / incTotal : 0, 0)} of all income${top[1] / Math.max(incTotal, 1) > 0.7 ? ' — concentrated, so a change there would be felt immediately; a second income stream is cheap insurance.' : '.'}`);
    }
    if (kind === 'spending' && s.spending.length) {
      const curStats = S.monthlyStats(U.currentMonthKey());
      const dayNum = Number(U.todayISO().slice(8, 10)) || 1;
      P.unshift(`- Spending detail: ${s.spending.length} entries, average ${num(spdTotal / s.spending.length)} ${cur} each. This month so far: ${num(curStats.spending)} ${cur} across ${curStats.spendingCount} entries — about ${num(curStats.spending / dayNum)} ${cur} per day.`);
    }
    if (kind === 'loans' && (s.loans || []).length) {
      const open = loans.rows.filter((l) => l.balance > 0);
      const next = open.filter((l) => l.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      P.unshift(`- Loans detail: ${open.length} open loan(s) of ${(s.loans || []).length} total.${next ? ` Next due: ${num(next.balance)} ${cur} (${next.person || 'loan'}) on ${next.dueDate}.` : ''}`);
    }
    if (kind === 'assets') {
      const a = S.assetsSummary();
      P.unshift(`- Assets detail: ${a.items.length} item(s) tracked (${a.ownedCount} owned, ${a.soldCount} sold), worth ${num(a.counted)} ${cur} now against ${num(a.ownedCost)} ${cur} cost for items still owned — a ${a.gain >= 0 ? 'gain' : 'loss'} of ${num(Math.abs(a.gain))} ${cur}.`);
    }
    if (kind === 'payroll' && M.Payroll) {
      const sum = M.Payroll.summary(s);
      P.unshift(`- Payroll detail: ${sum.activeCount} active employee(s) at an estimated ${num(sum.monthlyCostEstimate)} ${cur} per month (fixed scheduled amounts only). ${sum.dueNow.length ? `${sum.dueNow.length} payment(s) totalling ${num(sum.dueNowTotal)} ${cur} are due now${sum.overdue.length ? `, of which ${sum.overdue.length} overdue (${num(sum.overdueTotal)} ${cur}) — settling those reduces the risk of staff problems before it grows.` : '.'}` : 'Nobody is currently due.'} Paid this month so far: ${num(sum.paidThisMonth)} ${cur} across ${sum.paidThisMonthCount} payment(s).`);
    }
    return { heading, sub, paragraphs: P };
  }

  function payrollEmployeesSection() {
    const s = S.get();
    const sum = (M.Payroll && M.Payroll.summary) ? M.Payroll.summary(s) : { rows: [], monthlyCostEstimate: 0, activeCount: 0 };
    const rows = sum.rows.slice().sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999'))).map((r) => [
      r.emp.name || '', r.emp.role || '',
      r.fixed != null ? num(r.fixed) : 'Varies',
      M.Payroll.TYPES[r.emp.payType].label,
      r.emp.payType === 'daily' ? (r.paidToday > 0 ? `Paid today ${num(r.paidToday)}` : 'Not yet today')
        : r.emp.payType === 'casual' ? (r.lastPayment ? `Last ${r.lastPayment.date}` : 'No schedule')
        : (r.emp.active ? r.due : 'Paused'),
      r.emp.active ? r.status : 'Inactive',
      r.lastPayment ? `${num(r.lastPayment.amount)} on ${r.lastPayment.date}` : 'Not yet paid',
    ]);
    return {
      heading: 'Payroll — employees',
      sub: `${sum.activeCount} active employee(s) · estimated monthly cost ${num(sum.monthlyCostEstimate)} ${currencyCode()} (fixed amounts only) · due now ${num(sum.dueNowTotal)} ${currencyCode()}`,
      columns: [
        { label: 'Employee', w: 110 }, { label: 'Role', w: 66 }, { label: 'Amount', w: 72, right: true },
        { label: 'Period', w: 78 }, { label: 'Next due', w: 72 }, { label: 'Status', w: 58 }, { label: 'Last paid', w: 67 },
      ],
      rows,
      totalRow: ['Monthly cost estimate*', '', num(sum.monthlyCostEstimate), '', '', '', ''],
    };
  }

  function payrollPaymentsSection(opts) {
    const s = S.get();
    const o = opts || {};
    const pr = (M.Payroll && M.Payroll.ensure) ? M.Payroll.ensure(s) : { payments: [] };
    const list = pr.payments.filter((p) => (!o.employeeId || p.employeeId === o.employeeId)
      && (!o.from || p.date >= o.from) && (!o.to || p.date <= o.to));
    const rows = list.slice().sort(byDate).map((p) => [
      p.date || '', p.employeeName || '', p.periodCovered || '', p.settlesDue ? (p.dueDate || '') : '',
      num(p.amount), p.method || p.account || '', p.receipt || '',
    ]);
    const rangeNote = (o.from || o.to) ? ` · ${o.from || '…'} to ${o.to || '…'}` : '';
    return {
      heading: o.employeeId ? 'Payments made' : 'Payroll — payments made',
      sub: `${rows.length} payment(s) recorded${rangeNote} · amounts in ${currencyCode()} · each also appears once in Spending`,
      columns: [
        { label: 'Date paid', w: 62 }, { label: 'Employee', w: 108 }, { label: 'Period covered', w: 86 },
        { label: 'For due date', w: 70 }, { label: 'Amount', w: 74, right: true }, { label: 'Method', w: 62 }, { label: 'Receipt', w: 61 },
      ],
      rows,
      totalRow: ['Total paid out', '', '', '', num(U.sum(list, (p) => p.amount)), '', ''],
    };
  }

  const BUILDERS = { income: incomeSection, spending: spendingSection, loans: loansSection, assets: assetsSection, payroll: payrollEmployeesSection };
  const TITLES = {
    income: 'Income report', spending: 'Spending report', loans: 'Loans report',
    assets: 'Assets report', payroll: 'Payroll report', all: 'Full financial report',
  };

  /* ------------------------------------------------------------ PDF writer */
  const PAGE_W = 595, PAGE_H = 842, MARGIN = 36;
  const USABLE = PAGE_W - MARGIN * 2;
  const SITE = 'https://stackpillar.github.io/moneta/';
  const NAVY = [0.10, 0.23, 0.36], TEAL = [0.05, 0.62, 0.60];
  const GREY_BG = [0.95, 0.97, 0.98], LINE = [0.82, 0.87, 0.91];
  const BAR_TEAL = [0.05, 0.62, 0.60], BAR_ORANGE = [0.95, 0.60, 0.30];

  function sanitize(text) {
    return String(text == null ? '' : text)
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2022/g, '-')
      .replace(/[\u2192]/g, '->').replace(/[^\x09\x20-\x7E\xA0-\xFF]/g, '?');
  }
  function esc(text) {
    return sanitize(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  function charW(ch) {
    if (ch === ' ') return 0.30;
    if ('ilj.,:;|!'.indexOf(ch) >= 0) return 0.30;
    if ('mwMW'.indexOf(ch) >= 0) return 0.85;
    if (ch >= 'A' && ch <= 'Z') return 0.66;
    return 0.52;
  }
  function textW(text, size) {
    let w = 0;
    const str = sanitize(text);
    for (let i = 0; i < str.length; i++) w += charW(str[i]);
    return w * size;
  }
  /* Word-wrap into lines that fit width at size; hard-break very long words. */
  function wrap(text, size, width) {
    const words = sanitize(text).split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const lines = [];
    let line = '';
    words.forEach((word) => {
      let w = word;
      while (textW(w, size) > width && w.length > 1) {
        const fit = Math.max(1, Math.floor(width / (size * 0.55)));
        lines.push(w.slice(0, fit));
        w = w.slice(fit);
      }
      const trial = line ? line + ' ' + w : w;
      if (line && textW(trial, size) > width) { lines.push(line); line = w; }
      else line = trial;
    });
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }
  function f(n) { return Number(n).toFixed(2); }

  function buildPdf(title, sections) {
    const pages = [];           /* each: array of content-stream lines */
    let page = null, y = PAGE_H;
    const TOP = PAGE_H - MARGIN;       /* 806 */
    const BOTTOM = MARGIN + 22;        /* above footer */
    function newPage(first) {
      page = [];
      pages.push(page);
      if (first) {
        /* Brand band: navy bar, teal rule, white title block */
        page.push('0.10 0.23 0.36 rg', `0 ${PAGE_H - 64} ${PAGE_W} 64 re f`,
          '0.05 0.62 0.60 rg', `0 ${PAGE_H - 64} ${PAGE_W} 3 re f`, '1 1 1 rg');
        page.push(`BT /F2 20 Tf ${MARGIN} ${PAGE_H - 40} Td (MONETA) Tj ET`);
        page.push(`BT /F1 11 Tf ${MARGIN} ${PAGE_H - 56} Td (${esc(title)}) Tj ET`);
        const gen = `Generated ${U.fmtDate(U.todayISO(), 'long')}`;
        const gw = textW(gen, 10);
        page.push(`BT /F1 10 Tf ${f(PAGE_W - MARGIN - gw)} ${PAGE_H - 40} Td (${esc(gen)}) Tj ET`);
        const acct = accountName();
        if (acct) {
          const label = `Prepared for ${acct}`;
          const aw = textW(label, 10);
          page.push(`BT /F1 10 Tf ${f(PAGE_W - MARGIN - aw)} ${PAGE_H - 54} Td (${esc(label)}) Tj ET`);
        }
        page.push('0 0 0 rg');
        y = PAGE_H - 64 - 26;
      } else {
        page.push('0.45 0.52 0.60 rg', `BT /F1 9 Tf ${MARGIN} ${PAGE_H - 24} Td (${esc('Moneta — ' + title + ' (continued)')}) Tj ET`, '0 0 0 rg');
        y = PAGE_H - 40;
      }
    }
    function ensure(space) { if (y - space < BOTTOM) newPage(false); }
    function headerRow(columns, rowH) {
      const x0 = MARGIN;
      page.push('0.10 0.23 0.36 rg', `${f(x0)} ${f(y - rowH)} ${f(USABLE)} ${f(rowH)} re f`, '1 1 1 rg');
      let x = x0;
      columns.forEach((col) => {
        const label = col.label;
        const tw = textW(label, 7.5);
        const tx = col.right ? x + col.w - 6 - tw : x + 6;
        page.push(`BT /F2 7.5 Tf ${f(tx)} ${f(y - rowH + 4)} Td (${esc(label)}) Tj ET`);
        x += col.w;
      });
      page.push('0 0 0 rg');
      y -= rowH;
    }
    function drawRow(cells, columns, opts) {
      opts = opts || {};
      const size = 8, lineH = 10, padV = 3;
      const wrapped = columns.map((col, i) => wrap(cells[i] == null ? '' : cells[i], opts.bold ? 8 : size, col.w - 12));
      const lines = Math.max(1, ...wrapped.map((w) => w.length));
      const rowH = lines * lineH + padV * 2 + 1;
      if (y - rowH < BOTTOM) {
        newPage(false);
        if (opts.repeat) headerRow(opts.repeat, 15);
      }
      if (opts.shade) page.push(`${f(opts.shade[0])} ${f(opts.shade[1])} ${f(opts.shade[2])} rg`,
        `${f(MARGIN)} ${f(y - rowH)} ${f(USABLE)} ${f(rowH)} re f`, '0 0 0 rg');
      let x = MARGIN;
      columns.forEach((col, i) => {
        wrapped[i].forEach((ln, li) => {
          const tw = textW(ln, size);
          const tx = col.right ? x + col.w - 6 - tw : x + 6;
          const ty = y - padV - 8 - li * lineH + (lines - 1) * 0;
          page.push(`BT ${opts.bold ? '/F2' : '/F1'} ${size} Tf ${f(tx)} ${f(ty)} Td (${esc(ln)}) Tj ET`);
        });
        x += col.w;
      });
      /* cell separators */
      page.push(`${f(LINE[0])} ${f(LINE[1])} ${f(LINE[2])} RG 0.5 w`);
      let vx = MARGIN;
      columns.forEach((col) => {
        page.push(`${f(vx)} ${f(y - rowH)} m ${f(vx)} ${f(y)} l S`);
        vx += col.w;
      });
      page.push(`${f(MARGIN + USABLE)} ${f(y - rowH)} m ${f(MARGIN + USABLE)} ${f(y)} l S`,
        `${f(MARGIN)} ${f(y - rowH)} m ${f(MARGIN + USABLE)} ${f(y - rowH)} l S`, '0 0 0 rg');
      y -= rowH;
    }
    /* A quiet grouped bar chart: one chart per report at most, so pages stay
       open and calm. Colours match the app's own charts. */
    function drawChart(spec) {
      const chartH = 98;
      ensure(chartH + 44);
      page.push(`BT /F2 9.5 Tf ${MARGIN} ${f(y - 10)} Td (${esc(spec.title)}) Tj ET`);
      /* legend, right aligned */
      let lx = MARGIN + USABLE;
      for (let si = spec.series.length - 1; si >= 0; si--) {
        const ser = spec.series[si];
        const tw = textW(ser.name, 7.5);
        lx -= tw;
        page.push(`BT /F1 7.5 Tf ${f(lx)} ${f(y - 10)} Td (${esc(ser.name)}) Tj ET`);
        lx -= 12;
        page.push(`${ser.color.map(f).join(' ')} rg ${f(lx)} ${f(y - 10)} 7 7 re f 0 0 0 rg`);
        lx -= 12;
      }
      y -= 18;
      const base = y - chartH;
      const allVals = spec.series.flatMap((s) => s.values.map((v) => Math.abs(Number(v) || 0)));
      const maxV = Math.max(1e-9, ...allVals);
      const n = Math.max(1, spec.labels.length);
      const groupW = USABLE / n;
      const barGap = 3;
      const barW = Math.max(3.5, Math.min(16, (groupW * 0.72 - barGap * (spec.series.length - 1)) / spec.series.length));
      /* one soft gridline at the top */
      const topY = base + chartH;
      page.push('0.88 0.91 0.94 RG 0.5 w', `${f(MARGIN)} ${f(topY)} m ${f(MARGIN + USABLE)} ${f(topY)} l S`);
      spec.labels.forEach((lab, i) => {
        const gx = MARGIN + i * groupW;
        const totalW = spec.series.length * barW + (spec.series.length - 1) * barGap;
        let bx = gx + (groupW - totalW) / 2;
        spec.series.forEach((ser) => {
          const v = Math.max(0, Number(ser.values[i]) || 0);
          const bh = maxV > 0 ? (v / maxV) * chartH : 0;
          if (bh > 0.5) page.push(`${ser.color.map(f).join(' ')} rg ${f(bx)} ${f(base)} ${f(barW)} ${f(bh)} re f`);
          bx += barW + barGap;
        });
        page.push('0.45 0.52 0.60 rg',
          `BT /F1 6.5 Tf ${f(gx + groupW / 2 - textW(lab, 6.5) / 2)} ${f(base - 9)} Td (${esc(lab)}) Tj ET`, '0 0 0 rg');
      });
      page.push('0.70 0.76 0.82 RG 0.8 w', `${f(MARGIN)} ${f(base)} m ${f(MARGIN + USABLE)} ${f(base)} l S`, '0 0 0 rg');
      y = base - 20;
    }
    function compactTick(v) {
      const abs = Math.abs(v);
      if (abs >= 1e6) return (v / 1e6).toFixed(1) + 'M';
      if (abs >= 1e3) return (v / 1e3).toFixed(0) + 'k';
      return String(Math.round(v));
    }
    function section(sec, first) {
      /* Keep heading + sub + table header + first row together: never
         strand a heading at the foot of a page with its table overleaf. */
      ensure(sec.paragraphs ? 46 : 84);
      if (!first) y -= 8;
      page.push(`BT /F2 13 Tf ${MARGIN} ${f(y - 14)} Td (${esc(sec.heading)}) Tj ET`);
      y -= 20;
      if (sec.sub) {
        page.push('0.45 0.52 0.60 rg', `BT /F1 8.5 Tf ${MARGIN} ${f(y - 9)} Td (${esc(sec.sub)}) Tj ET`, '0 0 0 rg');
        page.push('0.05 0.62 0.60 rg', `${f(MARGIN)} ${f(y - 15)} ${f(USABLE)} 1.2 re f`, '0 0 0 rg');
        y -= 21;
      }
      if (sec.paragraphs) {
        /* Analysis-style section: wrapped prose paragraphs, page-safe. */
        sec.paragraphs.forEach((para) => {
          wrap(para, 9.5, USABLE - 6).forEach((ln) => {
            ensure(16);
            page.push(`BT /F1 9.5 Tf ${f(MARGIN + 3)} ${f(y - 10)} Td (${esc(ln)}) Tj ET`);
            y -= 13.5;
          });
          y -= 5;
        });
        y -= 8;
        return;
      }
      if (sec.chart) {
        drawChart(sec.chart);
        y -= 6;
      }
      const rowH = 15;
      const needHead = () => { ensure(rowH + 12); headerRow(sec.columns, rowH); };
      needHead();
      if (!sec.rows.length) {
        drawRow(['No entries yet.', ...sec.columns.slice(1).map(() => '')], sec.columns, {});
      }
      sec.rows.forEach((row, i) => {
        drawRow(row, sec.columns, { shade: i % 2 ? GREY_BG : null, repeat: sec.columns });
      });
      if (sec.totalRow) drawRow(sec.totalRow, sec.columns, { bold: true, shade: [0.90, 0.94, 0.96], repeat: sec.columns });
      y -= 14;
    }

    newPage(true);
    sections.forEach((sec, i) => section(sec, i === 0));

    /* Footer on every page, stamped now that the page count is known
       (before stream lengths are computed below). */
    const totalPages = pages.length;
    pages.forEach((lines, idx) => {
      const left = `Moneta  ·  stackpillar.github.io/moneta  ·  generated ${U.todayISO()}`;
      const right = `Page ${idx + 1} of ${totalPages}`;
      lines.push('0.45 0.52 0.60 rg',
        `${f(MARGIN)} ${f(MARGIN - 4)} m ${f(PAGE_W - MARGIN)} ${f(MARGIN - 4)} l S`,
        `BT /F1 7.5 Tf ${MARGIN} ${f(MARGIN - 14)} Td (${esc(left)}) Tj ET`,
        `BT /F1 7.5 Tf ${f(PAGE_W - MARGIN - textW(right, 7.5))} ${f(MARGIN - 14)} Td (${esc(right)}) Tj ET`,
        '0 0 0 rg');
    });

    /* ------------------------------------------------ assemble objects */
    const objects = [];   /* index+1 = object number; value = body string */
    function addObj(body) { objects.push(body); return objects.length; }
    const fontReg = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const fontBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
    const fontOblique = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>');
    const pageObjNums = [];
    const contentObjNums = [];
    /* One clickable link per page, over the footer's website address. */
    const footerLabel = `Moneta  ·  stackpillar.github.io/moneta  ·  generated ${U.todayISO()}`;
    const footerW = textW(footerLabel, 7.5);
    const annotNums = pages.map(() => addObj(
      `<< /Type /Annot /Subtype /Link /Rect [${f(MARGIN - 2)} ${f(MARGIN - 17)} ${f(MARGIN + footerW + 2)} ${f(MARGIN - 5)}] /Border [0 0 0] /A << /S /URI /URI (${SITE}) >> >>`));
    pages.forEach((lines, idx) => {
      const stream = lines.join('\n');
      const cNum = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const pNum = addObj(`<< /Type /Page /Parent 0 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontReg} 0 R /F2 ${fontBold} 0 R /F3 ${fontOblique} 0 R >> >> /Annots [${annotNums[idx]} 0 R] /Contents ${cNum} 0 R >>`);
      contentObjNums.push(cNum); pageObjNums.push(pNum);
    });
    const pagesNum = addObj(`<< /Type /Pages /Kids [${pageObjNums.map((n) => n + ' 0 R').join(' ')}] /Count ${pageObjNums.length} >>`);
    const catalogNum = addObj(`<< /Type /Catalog /Pages ${pagesNum} 0 R >>`);
    /* patch parents now that the Pages object number is known */
    pageObjNums.forEach((n) => { objects[n - 1] = objects[n - 1].replace('/Parent 0 0 R', `/Parent ${pagesNum} 0 R`); });

    /* ------------------------------------------------------------- xref */
    let out = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xrefPos = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }

  async function download(kind) {
    const s = S.get();
    if (!s) return;
    const builder = BUILDERS[kind];
    let sections;
    if (kind === 'all') {
      sections = [summarySection(), analysisSection('all'), incomeSection(), spendingSection(), loansSection()];
      const pr = (M.Payroll && M.Payroll.ensure) ? M.Payroll.ensure(s) : null;
      if (pr && (pr.employees.length || pr.payments.length)) {
        sections.push(payrollEmployeesSection(), payrollPaymentsSection());
      }
      sections.push(assetsSection());
    }
    else if (kind === 'payroll') {
      const f = (M.UI && M.UI.state && M.UI.state.filters && M.UI.state.filters.payrollRange) || {};
      sections = [analysisSection('payroll'), payrollEmployeesSection(), payrollPaymentsSection({ from: f.from, to: f.to })];
    }
    else if (builder) sections = [analysisSection(kind), builder()];
    else return;
    const bytes = buildPdf(TITLES[kind] || 'Moneta report', sections);
    const stamp = U.todayISO();
    const name = kind === 'all' ? `moneta-report-${stamp}.pdf` : `moneta-${kind}-${stamp}.pdf`;
    if (await M.UI.downloadFile(name, bytes, 'application/pdf')) {
      M.UI.toast('PDF report downloaded');
      if (M.Aura) M.Aura.award('report', 'PDF report downloaded', 15);
    }
  }

  M.PdfReport = { download, build: buildPdf, sections: (kind) => {
    if (kind === 'all') {
      const out = [summarySection(), analysisSection('all'), incomeSection(), spendingSection(), loansSection()];
      const pr = (M.Payroll && M.Payroll.ensure) ? M.Payroll.ensure(S.get()) : null;
      if (pr && (pr.employees.length || pr.payments.length)) out.push(payrollEmployeesSection(), payrollPaymentsSection());
      out.push(assetsSection());
      return out;
    }
    if (kind === 'payroll') return [analysisSection('payroll'), payrollEmployeesSection(), payrollPaymentsSection({})];
    return [analysisSection(kind), BUILDERS[kind]()];
  } };

  /* One employee's payment sheet as a standalone PDF, optionally ranged. */
  async function downloadEmployee(employeeId, from, to) {
    const s = S.get();
    if (!s || !M.Payroll) return;
    const pr = M.Payroll.ensure(s);
    const emp = pr.employees.find((e) => e.id === employeeId);
    if (!emp) return;
    const bytes = buildPdf(`${emp.name} — payroll`, [payrollPaymentsSection({ employeeId, from, to })]);
    const slug = String(emp.name || 'employee').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'employee';
    if (await M.UI.downloadFile(`moneta-payroll-${slug}-${U.todayISO()}.pdf`, bytes, 'application/pdf')) {
      M.UI.toast(`PDF report for ${emp.name} downloaded`);
      if (M.Aura) M.Aura.award('report', 'PDF report downloaded', 15);
    }
  }
  M.PdfReport.downloadEmployee = downloadEmployee;
})(window.M);
