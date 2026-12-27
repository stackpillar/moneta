/* Moneta — Money flow.

   The page for the person who earns well and cannot say where it went. Not
   another table: the ledger turned into a sentence. What came in, what went
   out, what was kept, and the handful of places it leaked to.

   Everything here is derived. There is nothing to type. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, C = M.Charts, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;

  /* Which months back the "leak" table looks at: enough to be honest, short
     enough to still be this year's reality. */
  const WINDOW_DAYS = 180;

  M.Pages.flow = function () {
    const s = S.get();
    const h = S.health();
    const bd = S.netWorthBreakdown();
    const goal = S.goalState();
    const now = U.currentMonthKey();
    const since = U.addDaysISO(U.todayISO(), -WINDOW_DAYS);

    /* --- the set ------------------------------------------------------- */
    const income = s.income.filter((t) => t.date >= since);
    const spending = s.spending.filter((t) => t.date >= since);
    const totalIn = U.sum(income, (t) => t.amount);
    const totalOut = U.sum(spending, (t) => t.amount);
    const kept = totalIn - totalOut;
    const keepRate = totalIn > 0 ? kept / totalIn : null;
    const daysUp = Math.max(1, U.daysBetween(since, U.todayISO()));

    /* --- where it went, by group, then by category --------------------- */
    const groupRows = {};
    spending.forEach((t) => {
      const g = S.groupFor(t.category, s);
      groupRows[g] = groupRows[g] || { name: g, value: 0, count: 0 };
      groupRows[g].value += t.amount;
      groupRows[g].count += 1;
    });
    const groupList = Object.values(groupRows).sort((a, b) => b.value - a.value);
    const groupMax = Math.max(1, groupList[0] ? groupList[0].value : 1);

    const catRows = {};
    spending.forEach((t) => {
      const key = t.category || 'Uncategorised';
      catRows[key] = catRows[key] || { name: key, value: 0, count: 0, last: '', first: '', dates: [] };
      catRows[key].value += t.amount;
      catRows[key].count += 1;
      catRows[key].dates.push(t.date);
      if (t.date > (catRows[key].last || '')) catRows[key].last = t.date;
      if (!catRows[key].first || t.date < catRows[key].first) catRows[key].first = t.date;
    });
    /* How often a category comes round, and what one visit costs. Both tables
       read these, so a category row can never say "undefined · avg —". */
    const cadenceOf = (row) => {
      const span = U.daysBetween(row.first, row.last);
      const gap = span > 0 ? span / Math.max(1, row.dates.length) : 0;
      return gap > 0 && gap < 40 ? (gap < 12 ? 'Looks weekly-ish' : 'Looks monthly-ish') : 'One-off';
    };
    Object.values(catRows).forEach((row) => {
      row.cadence = cadenceOf(row);
      row.avg = row.value / Math.max(1, row.count);
    });
    const catList = Object.values(catRows).sort((a, b) => b.value - a.value).slice(0, 12);
    const catMax = Math.max(1, catList[0] ? catList[0].value : 1);

    /* --- the month-by-month story ------------------------------------- */
    const months = S.monthlySeries(14, now, s);
    const keptRows = months.map((m) => ({ key: m.key, income: m.income, spending: m.spending, kept: m.net }));

    /* --- the leaks ---------------------------------------------------- */
    /* A leak is not "money spent". It is a category that grew, a big single
       payment, or a subscription you forgot about. */
    const half = Math.floor(months.length / 2);
    const recent = months.slice(half);
    const earlier = months.slice(0, half);
    const spendOf = (list) => U.sum(list, (m) => m.spending);
    const recentSpend = spendOf(recent);
    const earlierSpend = spendOf(earlier);
    const recentMonths = Math.max(1, recent.length);
    /* A month with nothing in it is not a month of data: dividing by the
       window's length turns one quiet month into a pace thousands of percent
       away from nothing, which reads as an alarm rather than a measurement. */
    const earlierMonths = Math.max(1, earlier.filter((m) => m.income > 0 || m.spending > 0).length);
    const recentRate = recentSpend / recentMonths;
    const earlierRate = earlierMonths >= 3 ? earlierSpend / earlierMonths : null;
    const shift = earlierRate > 0 ? (recentRate - earlierRate) / earlierRate : null;
    const leaks = catList
      .filter((c) => c.value > 0)
      .map((c) => {
        const dates = (c.dates || []).slice().sort();
        const span = dates.length ? U.daysBetween(dates[0], dates[dates.length - 1]) : 0;
        const gap = span > 0 ? span / dates.length : 0;
        return {
          name: c.name, value: c.value, share: totalOut > 0 ? c.value / totalOut : 0,
          count: c.count, last: c.last,
          cadence: c.cadence,
          avg: c.avg,
        };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);

    /* --- the single sentence ------------------------------------------ */
    const verdict = keepRate == null
      ? 'Add an income entry to view your cash-flow position.'
      : (keepRate >= 0.3
        ? `${U.pct(keepRate, 1)} of income was retained — a strong position.`
        : keepRate >= 0.1
          ? `${U.pct(keepRate, 1)} of income was retained. Reducing the largest expenditure category below would improve this most.`
          : keepRate >= 0
            ? `Only ${U.pct(keepRate, 1)} of income was retained. The largest expenditure categories are identified below.`
            : `Expenditure exceeded income by ${money(-kept)}. Begin with the largest category below.`);

    const groupBar = (g) => `
      <div class="flow-row">
        <div class="flow-row-top">
          <span class="flow-row-name">${I('pieChart', 14)} ${U.esc(g.name)}</span>
          <strong class="amount-neg">${money(g.value)}</strong>
        </div>
        <div class="comp-track"><span style="width:${Math.min(100, g.value / groupMax * 100).toFixed(1)}%;background:${groupColor(g.name)}"></span></div>
        <div class="flow-row-foot">
          <span>${g.count} entries</span>
          <span>${totalOut > 0 ? U.pct(g.value / totalOut, 1) + ' of expenditure' : '—'}</span>
        </div>
      </div>`;

    const catRow = (c) => {
      const daysAgo = c.last ? U.daysBetween(c.last, U.todayISO()) : null;
      return `<tr>
        <td><div class="cell-main">${U.esc(c.name)}</div><div class="cell-sub">${c.cadence} · avg ${money(c.avg)}</div></td>
        <td class="num"><strong>${money(c.value)}</strong></td>
        <td class="num">${totalOut > 0 ? U.pct(c.value / totalOut, 1) : '—'}</td>
        <td class="num">${c.count}</td>
        <td>${daysAgo == null ? '—' : (daysAgo === 0 ? 'Today' : daysAgo + ' days ago')}</td>
      </tr>`;
    };

    const leakRow = (l) => `<tr>
        <td><div class="cell-main">${U.esc(l.name)}</div><div class="cell-sub">${U.pct(l.share, 1)} of total expenditure</div></td>
        <td class="num"><strong>${money(l.value)}</strong></td>
        <td>${PH.badge(l.cadence, l.cadence === 'One-off' ? 'gray' : 'purple')}</td>
        <td class="num">${money(l.avg)}</td>
      </tr>`;

    /* A label only fits inside its segment when the segment is wide enough;
       narrow slivers would clip (the bar hides its overflow). The amounts
       are repeated in the note below whenever a label is suppressed. */
    const keepPct = totalIn > 0 ? Math.max(0, Math.min(1, kept / totalIn)) * 100 : 0;
    const keptLabel = keepPct >= 20 ? `<em>${money(kept)} retained</em>` : '';
    const goneLabel = (100 - keepPct) >= 20 ? `<em>${money(totalOut)} spent</em>` : '';
    const segNote = (!keptLabel || !goneLabel)
      ? ` Retained <strong>${money(kept)}</strong> · spent <strong>${money(totalOut)}</strong>.`
      : '';

    return {
      html: `
        ${UI.pageHead({
          eyebrow: 'CASH FLOW', title: 'Money flow',
          subtitle: 'Income, expenditure and retained balance for the last 180 days, calculated automatically from your ledger.',
          actions: `<button class="btn ghost" data-action="flow-month">${I('calendarDays', 16)} Trends</button>
            <button class="btn ghost" data-action="export-flow">${I('download', 16)} CSV</button>`,
        })}

        <section class="flow-hero">
          <div class="flow-hero-main">
            <p class="hero-eyebrow">INCOME · EXPENDITURE · RETAINED</p>
            <div class="flow-verdict">${verdict}</div>
            <div class="hero-tags">
              <span class="hero-tag">${money(totalIn)} received</span>
              <span class="hero-tag ghost">${money(totalOut)} spent</span>
              <span class="hero-tag ${kept >= 0 ? '' : 'ghost'}">${kept >= 0 ? '+' : ''}${money(kept)} retained</span>
            </div>
          </div>
          <div class="flow-hero-side">
            <div class="hero-stat"><span>Retention rate</span><strong>${keepRate == null ? '—' : U.pct(keepRate, 1)}</strong>${UI.progress(keepRate == null ? 0 : Math.max(0, keepRate), 'light')}</div>
            <div class="hero-stat"><span>Savings balance</span><strong>${money(bd.savings)}</strong></div>
            <div class="hero-stat"><span>Net worth</span><strong>${money(bd.total)}</strong></div>
          </div>
        </section>

        <div class="flow-scale">
          <div class="flow-bar">
            <span class="flow-seg in" style="width:100%"><em>${money(totalIn)} received</em></span>
          </div>
          <div class="flow-bar out" style="--keep:${keepPct.toFixed(1)}%">
            <span class="flow-seg kept">${keptLabel}</span>
            <span class="flow-seg gone">${goneLabel}</span>
          </div>
          <p class="flow-scale-note">The upper bar shows total income. The lower bar separates the amount retained from the amount spent. A retention rate above 30% indicates a strong position.${segNote}</p>
        </div>

        <div class="kpi-grid four">
          ${UI.kpi({ label: 'Income', value: money(totalIn), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">${daysUp} days · ${income.length} entries</span>` })}
          ${UI.kpi({ label: 'Expenditure', value: money(totalOut), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">${money(daysUp ? totalOut / daysUp : 0)} a day</span>` })}
          ${UI.kpi({ label: 'Retained after expenditure', value: money(kept), icon: 'savings', tone: kept >= 0 ? 'teal' : 'red', foot: `<span class="kpi-sub">${U.pct(keepRate == null ? 0 : keepRate, 1)} retention rate</span>` })}
          ${UI.kpi({ label: 'Expenditure pace', value: money(recentRate) + '/mo', icon: 'wallet', tone: 'purple', foot: `<span class="kpi-sub">${shift == null ? '—' : (shift >= 0 ? '+' : '') + U.pct(shift, 0) + ' vs earlier'}</span>` })}
        </div>

        <div class="dashboard-grid">
          ${UI.card({
            title: 'Monthly income and expenditure', sub: 'Fourteen months of income against expenditure',
            className: 'chart-card',
            body: `<div class="chart-wrap tall" id="flowChart"></div>${C.chartLegend([{ name: 'In', color: C.P.teal }, { name: 'Out', color: C.P.orange }])}`,
          })}
          ${UI.card({
            title: 'Expenditure by group', sub: 'Spending groups ranked by total',
            body: groupList.length ? groupList.slice(0, 7).map(groupBar).join('')
              : `<div class="empty-inline">No spending yet in this window.</div>`,
          })}
        </div>

        ${UI.card({
          title: 'Expenditure by category', sub: 'All categories, last 180 days, ranked by total expenditure',
          actions: `<span class="card-pill">${I('filter', 14)} Largest 12</span>`,
          body: `<div class="table-wrap scroll-y"><table class="data-table">
            <thead><tr><th>Category</th><th class="num">Total</th><th class="num">Share of out</th><th class="num">Entries</th><th>Last seen</th></tr></thead>
            <tbody>${catList.map(catRow).join('')}</tbody>
          </table></div>`,
        })}

        ${UI.card({
          title: 'Largest expenditure categories', sub: 'The six largest categories: total, frequency and average cost',
          actions: `<span class="card-pill">${I('target', 14)} Ranked by total</span>`,
          body: `<div class="table-wrap"><table class="data-table">
            <thead><tr><th>Category</th><th class="num">Total</th><th>Rhythm</th><th class="num">Average entry</th></tr></thead>
            <tbody>${leaks.map(leakRow).join('')}</tbody>
          </table></div>
          <p class="form-note">Rhythm is read off the gaps between the entries, so a weekly and a monthly cost are not compared as one lump.</p>`,
        })}

        <div class="callout subtle">
          <span class="callout-icon">${I('sparkles', 18)}</span>
          <div><strong>Reading this page.</strong><p>Begin with the retention rate, then the largest group. If one category exceeds a quarter of total expenditure, it is the most effective place to reduce spending. All figures update immediately when an entry is added.</p></div>
        </div>`,
      after() {
        C.barChart(document.getElementById('flowChart'), {
          labels: keptRows.map((m) => U.monthShort(m.key)),
          series: [
            { name: 'In', values: keptRows.map((m) => m.income), color: C.P.teal },
            { name: 'Out', values: keptRows.map((m) => m.spending), color: C.P.orange },
          ],
          format: (v) => U.fmtCompact(v), height: 300,
        });
      },
    };
  };

  UI.action('flow-month', () => { UI.state.trendsGrain = 'month'; UI.go('trends'); });
  UI.action('export-flow', async () => {
    const s = S.get();
    const since = U.addDaysISO(U.todayISO(), -WINDOW_DAYS);
    const rows = s.spending.filter((t) => t.date >= since).map((t) => [t.date, t.amount, t.category || 'Uncategorised', t.paidTo || '']);
    if (await UI.exportCSV(`moneta-flow-${since}.csv`, ['Date', 'Amount', 'Category', 'Paid to'], rows)) UI.toast('Flow CSV downloaded');
  });

  /* A palette per group, so the bars read as a set rather than noise. */
  function groupColor(name) {
    const palette = [C.P.teal, C.P.orange, C.P.purple, C.P.navy, C.P.green, C.P.red, C.P.blue];
    let h = 0;
    for (let i = 0; i < name.length; i++) h += name.charCodeAt(i);
    return palette[h % palette.length];
  }
})(window.M);