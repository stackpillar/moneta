/* Moneta — monthly, daily, yearly, people and 5-year plan pages */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, C = M.Charts, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;
  const currentYear = Number(U.currentMonthKey().slice(0, 4));

  function yearOptions(selected) {
    const years = [];
    for (let y = currentYear + 1; y >= currentYear - 6; y--) years.push(y);
    if (!years.includes(Number(selected))) years.push(Number(selected));
    return years.sort((a, b) => b - a).map((y) => `<option value="${y}"${Number(selected) === y ? ' selected' : ''}>${y}</option>`).join('');
  }

  /* ================================================================= monthly */
  function monthlyView() {
    const year = Number(UI.state.monthlyYear) || currentYear;
    const ys = S.yearlyStats(year);
    const groups = S.get().config.groups;
    const maxGroup = Math.max.apply(null, groups.map((g) => U.sum(ys.months, (m) => m.groups[g] || 0)).concat([1]));

    const tableRows = ys.months.map((m) => {
      const isCurrent = m.key === U.currentMonthKey();
      return `<tr class="clickable${isCurrent ? ' current-row' : ''}" data-action="open-month" data-month="${m.key}">
        <td><div class="cell-main">${U.monthLabel(m.key, true)}${isCurrent ? ' <span class="tiny-dot"></span>' : ''}</div><div class="cell-sub">${m.entries} entries</div></td>
        <td class="num amount-pos">${money(m.income)}</td>
        <td class="num amount-neg">${money(m.spending)}</td>
        <td class="num ${m.net >= 0 ? 'amount-pos' : 'amount-neg'}">${m.net >= 0 ? '+' : ''}${money(m.net)}</td>
        <td class="num">${m.savingsRate == null ? '—' : U.pct(m.savingsRate)}</td>
        ${groups.map((g) => `<td class="num muted">${m.groups[g] ? money(m.groups[g]) : '—'}</td>`).join('')}
        <td class="num ${m.loansNet >= 0 ? 'amount-pos' : 'amount-neg'}">${m.loansNet ? (m.loansNet > 0 ? '+' : '') + money(m.loansNet) : '—'}</td>
      </tr>`;
    }).join('');

    const totalRow = `<tr class="total-row">
      <td>Total ${year}</td>
      <td class="num">${money(ys.income)}</td>
      <td class="num">${money(ys.spending)}</td>
      <td class="num">${ys.net >= 0 ? '+' : ''}${money(ys.net)}</td>
      <td class="num">${ys.savingsRate == null ? '—' : U.pct(ys.savingsRate)}</td>
      ${groups.map((g) => `<td class="num">${money(U.sum(ys.months, (m) => m.groups[g] || 0))}</td>`).join('')}
      <td class="num">${money(U.sum(ys.months, (m) => m.loansNet))}</td>
    </tr>`;

    const head = {
      eyebrow: 'INSIGHTS', title: 'Monthly',
      subtitle: 'Every month of the year, with spending groups and net cash flow.',
      actions: `<select class="select year-select" id="monthlyYear">${yearOptions(year)}</select>
          <button class="btn ghost" data-action="export-monthly">${I('download', 16)} CSV</button>`,
    };
    const html = `
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Income', value: money(ys.income), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">${year} total</span>` })}
        ${UI.kpi({ label: 'Spending', value: money(ys.spending), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">${year} total</span>` })}
        ${UI.kpi({ label: 'Net cash flow', value: money(ys.net), icon: 'wallet', tone: ys.net >= 0 ? 'teal' : 'red', foot: `<span class="kpi-sub">Income minus spending</span>` })}
        ${UI.kpi({ label: 'Savings rate', value: ys.savingsRate == null ? '—' : U.pct(ys.savingsRate), icon: 'target', tone: 'purple', foot: `<span class="kpi-sub">${ys.entries} entries this year</span>` })}
      </div>

      <div class="dashboard-grid">
        ${UI.card({
          title: 'Income vs spending', sub: `Month by month in ${year}`,
          className: 'chart-card',
          body: `<div class="chart-wrap tall" id="monthlyBars"></div>${C.chartLegend([{ name: 'Income', color: C.P.teal }, { name: 'Spending', color: C.P.orange }])}`,
        })}
        ${UI.card({
          title: 'Net cash flow', sub: 'What was left after spending each month',
          className: 'chart-card',
          body: `<div class="chart-wrap tall" id="monthlyNet"></div>`,
        })}
      </div>

      ${UI.card({
        title: `${year} ledger`, sub: 'Click any month to open the day-by-day view',
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Month</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Net</th><th class="num">Rate</th>${groups.map((g) => `<th class="num">${U.esc(g)}</th>`).join('')}<th class="num">Loans net</th></tr></thead>
          <tbody>${tableRows}${totalRow}</tbody>
        </table></div>`,
      })}

      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>Group totals are calculated automatically.</strong><p>Each spending group is assigned from Settings, so this table shows the group totals for the year. The current month is highlighted.</p></div>
      </div>`;

    return {
      html,
      head,
      after() {
        C.barChart(document.getElementById('monthlyBars'), {
          labels: ys.months.map((m) => U.monthShort(m.key)),
          series: [
            { name: 'Income', values: ys.months.map((m) => m.income), color: C.P.teal },
            { name: 'Spending', values: ys.months.map((m) => m.spending), color: C.P.orange },
          ],
          format: (v) => U.fmtCompact(v), height: 300,
        });
        C.lineChart(document.getElementById('monthlyNet'), {
          labels: ys.months.map((m) => U.monthShort(m.key)),
          series: [{ name: 'Net', values: ys.months.map((m) => m.net), color: C.P.navy }],
          format: (v) => U.fmtCompact(v), height: 300,
        });
        document.getElementById('monthlyYear').addEventListener('change', (e) => {
          UI.state.monthlyYear = Number(e.target.value);
          UI.refresh();
        });
      },
    };
  };

  UI.action('open-month', (el) => {
    UI.state.dailyMonth = el.dataset.month;
    UI.state.trendsGrain = 'day';
    UI.go('trends');
  });
  UI.action('export-monthly', async () => {
    const year = Number(UI.state.monthlyYear) || currentYear;
    const ys = S.yearlyStats(year);
    const groups = S.get().config.groups;
    if (await UI.exportCSV(`moneta-monthly-${year}.csv`,
      ['Month', 'Income', 'Spending', 'Net', 'Savings rate', ...groups, 'Loans net'],
      ys.months.map((m) => [m.key, m.income, m.spending, m.net, m.savingsRate == null ? '' : m.savingsRate, ...groups.map((g) => m.groups[g] || 0), m.loansNet]))) UI.toast('Monthly CSV downloaded');
  });

  /* =================================================================== daily */
  function dailyView() {
    const key = UI.state.dailyMonth || U.currentMonthKey();
    const d = S.dailyStats(key);
    const head = {
      eyebrow: 'INSIGHTS', title: 'Daily',
      subtitle: 'A day-by-day view of any month, with a running balance.',
      actions: `<button class="btn icon-btn-lg" data-action="daily-prev" title="Previous month">${I('chevronDown', 16, 'rotate-90')}</button>
          <input type="month" class="input month-input" id="dailyMonth" value="${U.esc(key)}">
          <button class="btn icon-btn-lg" data-action="daily-next" title="Next month">${I('chevronDown', 16, 'rotate-270')}</button>
          <button class="btn ghost" data-action="export-daily">${I('download', 16)} CSV</button>`,
    };
    const html = `
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Income this month', value: money(d.totalIncome), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">${U.monthLabel(key)}</span>` })}
        ${UI.kpi({ label: 'Spending this month', value: money(d.totalSpending), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">${d.daysWithSpending} days with spending</span>` })}
        ${UI.kpi({ label: 'Net this month', value: money(d.totalNet), icon: 'wallet', tone: d.totalNet >= 0 ? 'teal' : 'red', foot: `<span class="kpi-sub">Income minus spending</span>` })}
        ${UI.kpi({ label: 'Avg per spending day', value: money(d.avgPerSpendingDay), icon: 'calendarDays', tone: 'purple', foot: `<span class="kpi-sub">Across ${d.daysWithSpending} days</span>` })}
      </div>

      ${UI.card({
        title: 'Daily rhythm', sub: 'Spending bars with the running net line',
        className: 'chart-card',
        body: `<div class="chart-wrap tall" id="dailyChart"></div>${C.chartLegend([{ name: 'Daily spending', color: C.P.orange }, { name: 'Running net', color: C.P.navy }])}`,
      })}

      ${UI.card({
        title: U.monthLabel(key), sub: 'Every day, including empty ones',
        body: `<div class="table-wrap scroll-y"><table class="data-table">
          <thead><tr><th>Date</th><th>Day</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Net</th><th class="num">Running net</th></tr></thead>
          <tbody>${d.days.map((day) => `<tr class="${day.income || day.spending ? '' : 'muted-row'}">
            <td>${U.fmtDate(day.date, 'short')}</td>
            <td>${day.weekday}</td>
            <td class="num ${day.income ? 'amount-pos' : 'muted'}">${day.income ? money(day.income) : '—'}</td>
            <td class="num ${day.spending ? 'amount-neg' : 'muted'}">${day.spending ? money(day.spending) : '—'}</td>
            <td class="num ${day.net > 0 ? 'amount-pos' : day.net < 0 ? 'amount-neg' : 'muted'}">${day.net ? (day.net > 0 ? '+' : '') + money(day.net) : '—'}</td>
            <td class="num">${money(day.runningNet)}</td>
          </tr>`).join('')}</tbody>
        </table></div>`,
      })}

      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>Select any month.</strong><p>Use the month picker or the arrows to move through time. This page shows every day of the month with the running net balance.</p></div>
      </div>`;

    return {
      html,
      head,
      after() {
        C.comboChart(document.getElementById('dailyChart'), {
          labels: d.days.map((day) => String(day.day)),
          bars: { name: 'Daily spending', values: d.days.map((day) => day.spending), color: C.P.orange },
          line: { name: 'Running net', values: d.days.map((day) => day.runningNet), color: C.P.navy },
          format: (v) => U.fmtCompact(v), height: 300,
        });
        document.getElementById('dailyMonth').addEventListener('change', (e) => {
          if (e.target.value) { UI.state.dailyMonth = e.target.value; UI.refresh(); }
        });
      },
    };
  };

  UI.action('daily-prev', () => { UI.state.dailyMonth = U.monthKeyAdd(UI.state.dailyMonth, -1); UI.refresh(); });
  UI.action('daily-next', () => { UI.state.dailyMonth = U.monthKeyAdd(UI.state.dailyMonth, 1); UI.refresh(); });
  UI.action('export-daily', async () => {
    const key = UI.state.dailyMonth || U.currentMonthKey();
    const d = S.dailyStats(key);
    if (await UI.exportCSV(`moneta-daily-${key}.csv`,
      ['Date', 'Day', 'Income', 'Spending', 'Net', 'Running net'],
      d.days.map((day) => [day.date, day.weekday, day.income, day.spending, day.net, day.runningNet]))) UI.toast('Daily CSV downloaded');
  });

  /* ================================================================== yearly */
  function yearlyView() {
    const years = [];
    for (let y = currentYear; y >= currentYear - 4; y--) years.push(y);
    const stats = years.map((y) => S.yearlyStats(y));
    const totalIncome = U.sum(stats, (s) => s.income);
    const totalSpending = U.sum(stats, (s) => s.spending);
    const totalNet = totalIncome - totalSpending;
    const avgRate = totalIncome ? totalNet / totalIncome : null;
    const maxAbsNet = Math.max.apply(null, years.map((y, i) => Math.max.apply(null, stats[i].months.map((m) => Math.abs(m.net)))).concat([1]));

    const metricRows = [
      ['Income', (s) => money(s.income), 'amount-pos'],
      ['Spending', (s) => money(s.spending), 'amount-neg'],
      ['Net cash flow', (s) => (s.net >= 0 ? '+' : '') + money(s.net), ''],
      ['Savings rate', (s) => s.savingsRate == null ? '—' : U.pct(s.savingsRate), ''],
      ['Net worth at year end', (s) => money(s.endWorth), ''],
      ['Entries logged', (s) => String(s.entries), ''],
    ].map(([label, fn, cls]) => `<tr><td>${label}</td>${stats.map((s) => `<td class="num ${cls}">${fn(s)}</td>`).join('')}</tr>`).join('');

    const heatRows = Array.from({ length: 12 }, (_, i) => {
      const month = i + 1;
      return `<tr><td>${U.MONTHS_SHORT[i]}</td>${stats.map((s) => {
        const v = s.months[i].net;
        const alpha = v === 0 ? 0 : 0.08 + 0.52 * Math.min(1, Math.abs(v) / maxAbsNet);
        const bg = v > 0 ? `rgba(14,159,154,${alpha})` : v < 0 ? `rgba(229,72,77,${alpha})` : 'transparent';
        return `<td class="heat-cell" style="background:${bg}" title="${U.monthLabel(s.months[i].key)} · ${money(v)}">${v ? U.fmtCompact(v) : '—'}</td>`;
      }).join('')}</tr>`;
    }).join('');

    const head = {
      eyebrow: 'INSIGHTS', title: 'Yearly Analysis',
      subtitle: 'Year vs year, month vs month — and the net worth line behind it.',
      actions: `<button class="btn ghost" data-action="export-yearly">${I('download', 16)} CSV</button>`,
    };
    const html = `
      <div class="kpi-grid four">
        ${UI.kpi({ label: '5-year income', value: money(totalIncome), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">${years[years.length - 1]}–${currentYear}</span>` })}
        ${UI.kpi({ label: '5-year spending', value: money(totalSpending), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">Across ${years.length} years</span>` })}
        ${UI.kpi({ label: '5-year net', value: money(totalNet), icon: 'wallet', tone: totalNet >= 0 ? 'teal' : 'red', foot: `<span class="kpi-sub">Income minus spending</span>` })}
        ${UI.kpi({ label: 'Average savings rate', value: avgRate == null ? '—' : U.pct(avgRate), icon: 'target', tone: 'purple', foot: `<span class="kpi-sub">Blended across the period</span>` })}
      </div>

      ${UI.card({
        title: 'Year vs year', sub: 'The same numbers, side by side',
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Metric</th>${years.map((y) => `<th class="num">${y}</th>`).join('')}</tr></thead>
          <tbody>${metricRows}</tbody>
        </table></div>`,
      })}

      <div class="grid-2">
        ${UI.card({
          title: 'Income vs spending', sub: 'A five-year view',
          className: 'chart-card',
          body: `<div class="chart-wrap" id="yearBars"></div>${C.chartLegend([{ name: 'Income', color: C.P.teal }, { name: 'Spending', color: C.P.orange }])}`,
        })}
        ${UI.card({
          title: 'Net worth at year end', sub: 'Savings + assets + loans',
          className: 'chart-card',
          body: `<div class="chart-wrap" id="yearWorth"></div>`,
        })}
      </div>

      ${UI.card({
        title: 'Monthly net heatmap', sub: 'Darker green means a stronger surplus; red means a deficit',
        body: `<div class="table-wrap"><table class="data-table heatmap">
          <thead><tr><th></th>${years.map((y) => `<th class="num">${y}</th>`).join('')}</tr></thead>
          <tbody>${heatRows}</tbody>
        </table></div>
        <div class="heat-legend"><span>Deficit</span><i class="heat-swatch red"></i><i class="heat-swatch light"></i><i class="heat-swatch green"></i><span>Surplus</span></div>`,
      })}

      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>Built from the same ledger.</strong><p>Every year is derived from your dated entries, so the comparison stays consistent. Net worth at year end uses the savings balance on 31 December plus current assets and open loan balances.</p></div>
      </div>`;

    return {
      html,
      head,
      after() {
        C.barChart(document.getElementById('yearBars'), {
          labels: years.map(String),
          series: [
            { name: 'Income', values: stats.map((s) => s.income), color: C.P.teal },
            { name: 'Spending', values: stats.map((s) => s.spending), color: C.P.orange },
          ],
          format: (v) => U.fmtCompact(v), height: 280,
        });
        C.lineChart(document.getElementById('yearWorth'), {
          labels: years.map(String),
          series: [{ name: 'Net worth', values: stats.map((s) => s.endWorth), color: C.P.navy }],
          format: (v) => U.fmtCompact(v), height: 280,
        });
      },
    };
  };

  UI.action('export-yearly', async () => {
    const years = [];
    for (let y = currentYear; y >= currentYear - 4; y--) years.push(y);
    const stats = years.map((y) => S.yearlyStats(y));
    if (await UI.exportCSV(`moneta-yearly-${currentYear}.csv`,
      ['Metric', ...years.map(String)],
      [
        ['Income', ...stats.map((s) => s.income)],
        ['Spending', ...stats.map((s) => s.spending)],
        ['Net', ...stats.map((s) => s.net)],
        ['Savings rate', ...stats.map((s) => s.savingsRate == null ? '' : s.savingsRate)],
        ['Net worth at year end', ...stats.map((s) => s.endWorth)],
        ['Entries', ...stats.map((s) => s.entries)],
      ])) UI.toast('Yearly CSV downloaded');
  });

  /* ================================================================= trends */
  /* Trends hub: Overview (month/day/year grain), Trend Strength and
     Correlation are sub-tabs inside Trends — they exist, but they are
     deliberately not separate items in the nav panel. */
  const TREND_SUB = {
    overview: { label: 'Overview', icon: 'trends' },
    strength: { label: 'Trend Strength', icon: 'trendUp' },
    correlation: { label: 'Correlation', icon: 'trendUp' },
  };
  const TREND_VIEWS = {
    month: () => monthlyView(),
    day: () => dailyView(),
    year: () => yearlyView(),
  };
  const TREND_LABELS = { month: 'Month', day: 'Day', year: 'Year' };

  M.Pages.trends = function () {
    /* Deep links: ?view=month|day|year selects the grain, ?view=strength|
       correlation the sub-view, ?month=YYYY-MM focuses that month. */
    const q = UI.state.query || {};
    if (q.view === 'strength' || q.view === 'correlation') UI.state.trendsSub = q.view;
    else if (['month', 'day', 'year'].includes(q.view)) { UI.state.trendsGrain = q.view; UI.state.trendsSub = 'overview'; }
    if (/^\d{4}-\d{2}$/.test(q.month || '')) UI.state.dailyMonth = q.month;
    if (/^\d{4}$/.test(q.year || '')) { UI.state.yearlyYear = Number(q.year); UI.state.monthlyYear = Number(q.year); }
    const grain = UI.state.trendsGrain || 'month';
    const sub = UI.state.trendsSub || 'overview';
    const view = (TREND_VIEWS[grain] || TREND_VIEWS.month)();
    const activeSub = sub === 'strength' ? trendStrength() : sub === 'correlation' ? correlationHeatmap() : null;
    const dial = ['month', 'day', 'year'].map((g) => `<button class="dial-btn${grain === g ? ' active' : ''}"
        type="button" role="tab" aria-selected="${grain === g}" data-action="trends-grain" data-grain="${g}">${TREND_LABELS[g]}</button>`).join('');
    const subTabs = Object.entries(TREND_SUB).map(([key, item]) => `
      <button class="sub-tab${sub === key ? ' active' : ''}" type="button" data-action="trends-sub" data-sub="${key}">
        ${I(item.icon, 14)} ${item.label}
      </button>`).join('');
    return {
      html: `
        ${UI.pageHead({
          eyebrow: 'FORWARD & BACK', title: 'Trends',
          subtitle: 'The same ledger at three sizes — month by month, day by day, year by year.',
          actions: `<div class="dial" role="tablist" aria-label="Time span">${dial}</div>
            <div class="sub-tabs" role="tablist" aria-label="Trend views">${subTabs}</div>`,
        })}
        ${sub === 'overview' && view.head ? `<div class="trend-caption">
            <strong>${TREND_LABELS[grain]} view</strong>
            <span>${view.head.subtitle}</span>
          </div>
          <div class="trend-actions">${view.head.actions || ''}</div>` : ''}
        ${sub === 'overview' ? view.html : activeSub ? activeSub.html : ''}`,
      after() {
        if (sub === 'overview') { if (view.after) view.after(); }
        else if (activeSub && activeSub.after) activeSub.after();
      },
    };
  };

  function correlationAfter() { /* heatmap is static table; nothing to init */ }

  UI.action('trends-grain', (el) => {
    UI.state.trendsGrain = el.dataset.grain;
    UI.refresh();
  });

  UI.action('trends-sub', (el) => {
    UI.state.trendsSub = el.dataset.sub;
    UI.refresh();
  });

  /* Old bookmarks and old links keep working. */
  M.Pages.monthly = function () { UI.state.trendsGrain = 'month'; UI.state.trendsSub = 'overview'; return M.Pages.trends(); };
  M.Pages.daily = function () { UI.state.trendsGrain = 'day'; UI.state.trendsSub = 'overview'; return M.Pages.trends(); };
  M.Pages.yearly = function () { UI.state.trendsGrain = 'year'; UI.state.trendsSub = 'overview'; return M.Pages.trends(); };

  /* ================================================================== people */
  /* The fund ledger. A fund's money is not the reader's, so this section says
     what the fund has out, what has come back, and what it is owed — and none
     of it touches the numbers above, which are personal. */
  function fundsCard() {
    const funds = S.loansSummary().funds || [];
    if (!funds.length) return '';
    const rows = funds.map((f) => {
      const shareLine = f.myShare > 0
        ? M.I18n.say(`${f.myShare}% of the interest is yours (${money(f.mine)})`)
        : M.I18n.say('No interest share set');
      const say = (t) => M.I18n.say(t);
      return `<div class="fund-row">
        <div class="fund-row-main">
          <div class="fund-row-name" data-keep-language>${I('users', 13)} ${U.esc(f.fund)}</div>
          <div class="fund-row-sub">${say(`${f.loans} loan${f.loans === 1 ? '' : 's'}`)} · ${shareLine}</div>
        </div>
        <div class="fund-row-figs">
          <div class="fund-fig">${say('Given out')}<strong>${money(f.given)}</strong></div>
          <div class="fund-fig">${say('Repaid')}<strong>${money(f.repaid)}</strong></div>
          <div class="fund-fig">${say('Still out')}<strong>${money(f.open)}</strong></div>
          <div class="fund-fig">${say('Interest earned')}<strong>${money(f.interest)}</strong></div>
          <div class="fund-fig">${say('Owed to fund')}<strong>${money(f.profitOwedToFund)}</strong></div>
        </div>
      </div>`;
    }).join('');
    return UI.card({
      icon: 'layers',
      title: 'Group funds',
      sub: 'Loans funded from a group’s money — tracked here, never in your personal totals',
      body: `<div class="fund-list">${rows}</div>`,
    });
  }

  M.Pages.people = function () {
    const groups = S.peopleData();
    const totalYear = U.sum(groups, (g) => g.totalYear);
    const totalMonth = U.sum(groups, (g) => g.totalMonth);

    const groupCards = groups.map((g, idx) => {
      const top = g.recipients.slice(0, 5).map((r) => ({ name: r.person, value: r.year, color: [C.P.purple, C.P.teal, C.P.orange, C.P.blue, C.P.green][idx % 5] }));
      const rows = g.recipients.length ? g.recipients.map((r) => `<tr>
        <td><a href="#/loans?q=${U.esc(encodeURIComponent(r.person))}" title="Show loans for ${U.esc(r.person)}"><span class="cell-main">${U.esc(r.person)}</span></a><div class="cell-sub">${r.count} entr${r.count === 1 ? 'y' : 'ies'} · last ${U.fmtDate(r.lastDate, 'short')}</div></td>
        <td class="num"><a href="#/income?q=${U.esc(encodeURIComponent(r.person))}" title="Income from ${U.esc(r.person)}">${money(r.month)}</a></td>
        <td class="num"><a href="#/spending?q=${U.esc(encodeURIComponent(r.person))}" title="Spending for ${U.esc(r.person)}">${money(r.year)}</a></td>
        <td class="num muted">${money(r.all)}</td>
        <td class="num">${g.totalYear ? U.pct(r.year / g.totalYear, 0) : '—'}</td>
      </tr>`).join('') : `<tr><td colspan="5"><div class="empty-inline">No entries in this group yet.</div></td></tr>`;
      return UI.card({
        title: g.group,
        sub: `${g.count} entries · ${money(g.totalYear)} this year`,
        className: 'people-card',
        body: `<div class="people-summary">
          <div><span>This month</span><strong>${money(g.totalMonth)}</strong></div>
          <div><span>This year</span><strong>${money(g.totalYear)}</strong></div>
          <div><span>All time</span><strong>${money(g.totalAll)}</strong></div>
        </div>
        <div id="peopleChart${idx}" class="people-chart"></div>
        <div class="table-wrap compact"><table class="data-table compact">
          <thead><tr><th>Recipient</th><th class="num">Month</th><th class="num">Year</th><th class="num">All</th><th class="num">%</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`,
      });
    }).join('');

    const html = `
      ${UI.pageHead({
        eyebrow: 'INSIGHTS', title: 'People & Projects',
        subtitle: 'Where family, staff and project money actually goes — names fill in by themselves.',
        actions: `<button class="btn ghost" data-action="export-people">${I('download', 16)} CSV</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Family support', value: money((groups.find((g) => g.group === 'Family support') || {}).totalYear || 0), icon: 'people', tone: 'purple', foot: `<span class="kpi-sub">This year</span>` })}
        ${UI.kpi({ label: 'Staff & helpers', value: money((groups.find((g) => g.group === 'Staff & helpers') || {}).totalYear || 0), icon: 'briefcase', tone: 'teal', foot: `<span class="kpi-sub">This year</span>` })}
        ${UI.kpi({ label: 'Business & projects', value: money((groups.find((g) => g.group === 'Business & projects') || {}).totalYear || 0), icon: 'layers', tone: 'orange', foot: `<span class="kpi-sub">This year</span>` })}
        ${UI.kpi({ label: 'This month', value: money(totalMonth), icon: 'calendarDays', tone: 'green', foot: `<span class="kpi-sub">${money(totalYear)} this year</span>` })}
      </div>
      <div class="people-grid">${groupCards}</div>
      ${fundsCard()}
      <div class="callout subtle">
        <span class="callout-icon">${I('sparkles', 18)}</span>
        <div><strong>No separate list to maintain.</strong><p>Names come from “Paid to / for” on each spending entry. Type a new name once and it appears here automatically, with month, year and all-time totals.</p></div>
      </div>`;

    return {
      html,
      after() {
        /* A person is a shortcut to their loans: the row lands on Loans with
           the name already in its search (see loanSearch in
           pages-commitments.js). Inner buttons, if a row ever grows any,
           keep their own clicks — bindJumps holds that guard. */
        UI.bindJumps();
        groups.forEach((g, idx) => {
          const el = document.getElementById('peopleChart' + idx);
          if (!el) return;
          C.hBarList(el, g.recipients.slice(0, 5).map((r) => ({ name: r.person, value: r.year })), { format: (v) => U.fmtMoney(v) });
        });
      },
    };
  };

  UI.action('export-people', async () => {
    const groups = S.peopleData();
    const rows = [];
    groups.forEach((g) => g.recipients.forEach((r) => rows.push([g.group, r.person, r.month, r.year, r.all, r.count, r.lastDate])));
    if (await UI.exportCSV(`moneta-people-${U.todayISO()}.csv`,
      ['Group', 'Recipient', 'This month', 'This year', 'All time', 'Entries', 'Last paid'], rows)) UI.toast('People & Projects CSV downloaded');
  });

  /* ==================================================================== plan */
  M.Pages.plan = function () {
    const proj = S.projection(UI.state.plan);
    const sum = proj.summary;
    const goal = Number(S.get().config.goal) || 0;
    const plan = proj.plan;
    const spanYears = Math.max(1, Math.min(20, Number(plan.years) || 5));
    const monthlyRows = proj.months.map((m) => `<tr class="${m.status === 'Projected' ? 'projected-row' : ''}" data-entity-id="month-${U.esc(m.key)}">
      <td><div class="cell-main">${m.status !== 'Projected' ? `<a href="#/trends?view=month&month=${U.esc(m.key)}" title="See ${U.esc(U.monthLabel(m.key))} in Trends">${U.monthLabel(m.key, true)}</a>` : U.monthLabel(m.key, true)}</div><div class="cell-sub">${m.year}</div></td>
      <td>${PH.status(m.status)}</td>
      <td class="num">${money(m.income)}</td>
      <td class="num">${money(m.spending)}</td>
      <td class="num ${m.net >= 0 ? 'amount-pos' : 'amount-neg'}">${m.net >= 0 ? '+' : ''}${money(m.net)}</td>
      <td class="num">${money(m.balance)}</td>
      <td class="num"><strong>${money(m.netWorth)}</strong></td>
    </tr>`).join('');

    const yearlyRows = proj.yearly.map((y) => `<tr>
      <td><strong>${y.actual ? `<a href="#/trends?view=year&year=${y.year}" title="See ${y.year} in Trends">${y.year}</a>` : y.year}</strong></td>
      <td class="num">${money(y.income)}</td>
      <td class="num">${money(y.spending)}</td>
      <td class="num ${y.net >= 0 ? 'amount-pos' : 'amount-neg'}">${y.net >= 0 ? '+' : ''}${money(y.net)}</td>
      <td class="num">${money(y.endBalance)}</td>
      <td class="num"><strong>${money(y.endNetWorth)}</strong></td>
      <td>${y.projected ? PH.badge(y.actual ? 'Mixed' : 'Projected', y.actual ? 'teal' : 'purple') : PH.badge('Actual', 'green')}</td>
    </tr>`).join('');

    const html = `
      ${UI.pageHead({
        eyebrow: 'FORWARD VIEW', title: `${spanYears}-Year Plan`,
        subtitle: 'A living projection. Actual months use what you logged; future months use your assumptions.',
        actions: `<div class="dial" role="group" aria-label="Plan length">
            ${[1, 2, 3, 5, 7, 10, 15, 20].map((y) => `<button class="dial-btn${spanYears === y ? ' active' : ''}" type="button" data-action="plan-years" data-years="${y}">${y}${M.I18n.yearShort()}</button>`).join('')}
          </div>
          <button class="btn ghost" data-action="reset-plan">${I('refresh', 16)} Reset to auto</button>
          <button class="btn ghost" data-action="export-plan">${I('download', 16)} CSV</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Projected net worth', value: money(sum.finalNetWorth), icon: 'trendUp', tone: 'navy', dark: true, foot: `<span class="kpi-sub">By ${proj.months[proj.months.length - 1].key.slice(0, 4)}</span>` })}
        ${UI.kpi({ label: `Total saved over ${spanYears} years`, value: money(sum.totalSaved), icon: 'savings', tone: 'teal', foot: `<span class="kpi-sub">${U.pct(sum.savingsRate)} savings rate</span>` })}
        ${UI.kpi({ label: 'Avg monthly surplus ahead', value: money(sum.avgMonthlySurplus), icon: 'wallet', tone: 'green', foot: `<span class="kpi-sub">Projected months only</span>` })}
        ${UI.kpi({ label: 'Goal reached', value: sum.goalMonth ? U.monthLabel(sum.goalMonth.key, true) : (goal ? 'Beyond 5 years' : 'Set a goal'), icon: 'target', tone: 'purple', foot: `<span class="kpi-sub">${goal ? money(goal) + ' target' : 'Add a savings goal in Settings'}</span>` })}
      </div>

      ${UI.card({
        title: 'Assumptions', sub: 'Change a number and the projection recalculates instantly',
        body: `<form id="planForm" class="plan-form">
          <div class="field"><label>Plan length (years)</label>
            <input class="input" type="number" id="planYears" min="1" max="20" step="1" value="${spanYears}">
            <span class="hint">One to twenty. Pick a preset above or type your own — the whole page re-projects.</span></div>
          <div class="field"><label>Plan start year</label><input class="input" type="number" id="planStart" min="2000" max="2100" value="${plan.startYear || currentYear}"></div>
          <div class="field"><label>Expected monthly income</label><input class="input" type="number" id="planIncome" min="0" step="100" value="${plan.income != null ? plan.income : ''}" placeholder="Auto · ${money(proj.expectedIncome)}"></div>
          <div class="field"><label>Expected monthly spending</label><input class="input" type="number" id="planSpend" min="0" step="100" value="${plan.spending != null ? plan.spending : ''}" placeholder="Auto · ${money(proj.expectedSpending)}"></div>
          <div class="field"><label>Income growth / year</label><div class="input-suffix"><input class="input" type="number" id="planIncomeGrowth" step="0.1" value="${(proj.incomeGrowth * 100).toFixed(1)}"><span>%</span></div></div>
          <div class="field"><label>Spending growth / year</label><div class="input-suffix"><input class="input" type="number" id="planSpendGrowth" step="0.1" value="${(proj.spendingGrowth * 100).toFixed(1)}"><span>%</span></div></div>
          <div class="field"><label>Savings return / year</label><div class="input-suffix"><input class="input" type="number" id="planReturn" step="0.1" value="${(proj.returnRate * 100).toFixed(1)}"><span>%</span></div></div>
        </form>
        <p class="form-note">Blank income or spending fields use your recent averages: ${money(proj.expectedIncome)} income and ${money(proj.expectedSpending)} spending per month.</p>`,
      })}

      ${UI.card({
        title: 'Projected net worth', sub: 'Sixty months from the plan start',
        className: 'chart-card',
        body: `<div class="chart-wrap tall" id="planChart"></div>`,
      })}

      <div class="grid-2">
        ${UI.card({
          title: 'Yearly summary', sub: 'The big picture, one row per year',
          body: `<div class="table-wrap"><table class="data-table">
            <thead><tr><th>Year</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Net</th><th class="num">Savings</th><th class="num">Net worth</th><th>Status</th></tr></thead>
            <tbody>${yearlyRows}</tbody>
          </table></div>`,
        })}
        ${UI.card({
          title: 'How the projection works', sub: 'A simple, transparent model',
          body: `<div class="explain-list">
            <div><span class="explain-num">1</span><div><strong>Actual months stay actual.</strong><p>Months already logged use your real income, spending and savings balance.</p></div></div>
            <div><span class="explain-num">2</span><div><strong>Future months use averages.</strong><p>Expected income and spending are grown once a year by the percentages you set.</p></div></div>
            <div><span class="explain-num">3</span><div><strong>Savings compounds monthly.</strong><p>The return rate is applied to the running balance, then net cash flow is added.</p></div></div>
            <div><span class="explain-num">4</span><div><strong>Assets and loans stay in the picture.</strong><p>Net worth adds current assets and open loan balances to projected savings.</p></div></div>
          </div>`,
        })}
      </div>

      ${UI.card({
        title: '60-month ledger', sub: 'Every month in the plan, actual and projected',
        body: `<div class="table-wrap scroll-y tall-scroll"><table class="data-table">
          <thead><tr><th>Month</th><th>Status</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Net</th><th class="num">Savings</th><th class="num">Net worth</th></tr></thead>
          <tbody>${monthlyRows}</tbody>
        </table></div>`,
      })}

      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>This is a plan, not a promise.</strong><p>It is intentionally simple and fully editable. Use it to see the direction of travel, then revisit the assumptions when your income or spending changes.</p></div>
      </div>`;

    return {
      html,
      after() {
        C.lineChart(document.getElementById('planChart'), {
          labels: proj.months.map((m) => `${U.monthShort(m.key)} ${String(m.year).slice(2)}`),
          series: [{ name: 'Net worth', values: proj.months.map((m) => m.netWorth), color: C.P.teal }],
          format: (v) => U.fmtCompact(v), height: 330,
        });
        const form = document.getElementById('planForm');
        form.addEventListener('change', () => {
          const v = (id) => document.getElementById(id).value;
          UI.state.plan = {
            years: v('planYears') ? Number(v('planYears')) : null,
            startYear: Number(v('planStart')) || currentYear,
            income: v('planIncome') ? Number(v('planIncome')) : null,
            spending: v('planSpend') ? Number(v('planSpend')) : null,
            incomeGrowth: U.percentInput(v('planIncomeGrowth')),
            spendingGrowth: U.percentInput(v('planSpendGrowth')),
            returnRate: U.percentInput(v('planReturn')),
          };
          UI.refresh();
        });
      },
    };
  };

  UI.action('reset-plan', () => { UI.state.plan = {}; UI.refresh(); UI.toast('Plan assumptions reset to auto'); });
  UI.action('plan-years', (el) => {
    const years = Math.max(1, Math.min(20, Number(el.dataset.years) || 5));
    UI.state.plan = Object.assign({}, UI.state.plan, { years });
    UI.refresh();
  });
  UI.action('export-plan', async () => {
    const proj = S.projection(UI.state.plan);
    const years = Math.max(1, Math.min(20, Number(UI.state.plan.years) || 5));
    if (await UI.exportCSV(`moneta-${years}-year-plan-${U.todayISO()}.csv`,
      ['Month', 'Status', 'Income', 'Spending', 'Net', 'Savings balance', 'Net worth'],
      proj.months.map((m) => [m.key, m.status, m.income, m.spending, m.net, m.balance, m.netWorth]))) UI.toast(`${years}-Year Plan CSV downloaded`);
  });

  /* ================================================================= correlation heatmap */
  /* Correlation matrix: how financial metrics move together over time.
     Clean diverging scale — teal for positive, red for negative, neutral
     for near zero — with the strongest relationship called out above. */
  function correlationHeatmap() {
    const stats = S.get();
    const monthly = S.monthlySeries(12, U.currentMonthKey(), stats) || [];
    if (!monthly.length || monthly.length < 3) return { html: `<div class="callout subtle"><span class="callout-icon">${I('info', 18)}</span><div><strong>Not enough data yet.</strong><p>Correlation needs at least 3 months of entries. Keep tracking and this view will fill in.</p></div></div>`, head: { eyebrow: 'INSIGHTS', title: 'Correlation', subtitle: '' }, after() {} };

    /* Calculate correlations between different metrics */
    const metrics = ['income', 'spending', 'net', 'savingsRate', 'entries'];
    const labels = ['Income', 'Spending', 'Net', 'Savings Rate', 'Entries'];
    const data = {};

    metrics.forEach((m1, i) => {
      metrics.forEach((m2, j) => {
        const key = `${m1}-vs-${m2}`;
        if (m1 === m2) {
          data[key] = 1;
        } else {
          const vals1 = monthly.map((x) => x[m1]);
          const vals2 = monthly.map((x) => x[m2]);
          data[key] = M.Analysis && M.Analysis.correlation ? M.Analysis.correlation(vals1, vals2) : 0;
        }
      });
    });

    /* Diverging color class for a correlation coefficient. */
    const corrClass = (c) => {
      if (c === 1) return 'corr-self';
      if (c >= 0.7) return 'corr-strong-pos';
      if (c >= 0.3) return 'corr-mid-pos';
      if (c > 0) return 'corr-weak-pos';
      if (c > -0.3) return 'corr-neutral';
      if (c > -0.7) return 'corr-mid-neg';
      return 'corr-strong-neg';
    };

    /* Find the strongest off-diagonal relationship. */
    let strongest = { a: 0, b: 1, c: 0 };
    metrics.forEach((_, i) => {
      metrics.forEach((_, j) => {
        if (i < j && Math.abs(data[`${metrics[i]}-vs-${metrics[j]}`]) > Math.abs(strongest.c)) {
          strongest = { a: i, b: j, c: data[`${metrics[i]}-vs-${metrics[j]}`] };
        }
      });
    });

    const metricHref = (m) => (m === 'income' ? '#/income?month=current' : m === 'spending' ? '#/spending?month=current' : '#/trends?view=month');
    const rows = metrics.map((m, i) => {
      const cells = metrics.map((m2, j) => {
        const key = `${m}-vs-${m2}`;
        const corr = data[key];
        const val = corr !== null ? corr.toFixed(2) : '—';
        return `<td class="${corrClass(corr === null ? 0 : corr)}" title="${labels[i]} vs ${labels[j]}: ${(corr * 100).toFixed(1)}%"><a href="${metricHref(m)}" title="Open ${labels[i]}">${val}</a></td>`;
      }).join('');
      return `<tr><th class="row-label"><a href="${metricHref(m)}" title="Open ${labels[i]}">${labels[i]}</a></th>${cells}</tr>`;
    }).join('');

    const head = {
      eyebrow: 'INSIGHTS',
      title: 'Correlation',
      subtitle: 'How your financial metrics move together over the last 12 months.',
    };

    const insight =
      strongest.c >= 0.5
        ? `<strong>${labels[strongest.a]} and ${labels[strongest.b]}</strong> move together (${(strongest.c * 100).toFixed(0)}% correlation). When one goes up, the other tends to follow.`
        : strongest.c <= -0.5
        ? `<strong>${labels[strongest.a]} and ${labels[strongest.b]}</strong> move in opposite directions (${(strongest.c * 100).toFixed(0)}% correlation). When one rises, the other tends to fall.`
        : 'No single pair of metrics shows a strong relationship — your income, spending, savings and entries move fairly independently.';

    return {
      html: `
        <div class="insight-strip">
          <span class="insight-icon">${I('link', 16)}</span>
          <div class="insight-copy">
            <strong>Strongest relationship.</strong> ${insight}
          </div>
          <button class="btn ghost sm" data-action="export-correlation">${I('download', 14)} CSV</button>
        </div>

        <div class="card">
          <div class="chart-wrap corr-container">
            <table class="corr-table">
              <thead>
                <tr><th class="corr-th-empty"></th>${metrics.map((m) => `<th class="corr-th"><a href="${metricHref(m)}" title="Open ${labels[metrics.indexOf(m)]}">${labels[metrics.indexOf(m)]}</a></th>`).join('')}</tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>

        <div class="callout subtle">
          <span class="callout-icon">${I('info', 18)}</span>
          <div>
            <strong>How to read this.</strong>
            <p>Each cell shows the correlation coefficient between two metrics over the past 12 months. Values close to 1.0 mean they move together; values close to -1.0 mean they move in opposite directions. Values near 0 mean there is no clear relationship.</p>
          </div>
        </div>
      `,
      head,
      after() {
        /* Nothing to init — the table is static markup. */
      },
    };
  }

  M.Pages.correlation = function () {
    const c = correlationHeatmap();
    return { html: c.html, head: c.head, after: c.after };
  };

  UI.action('export-correlation', async () => {
    const stats = S.get();
    const monthly = S.monthlySeries(12, U.currentMonthKey(), stats) || [];
    if (!monthly.length) return;

    const metrics = ['income', 'spending', 'net', 'savingsRate', 'entries'];
    const labels = ['Income', 'Spending', 'Net', 'Savings Rate', 'Entries'];

    if (await UI.exportCSV('moneta-correlation-matrix.csv',
      ['Metric', ...labels],
      metrics.map((m, i) => {
        const row = [labels[i]];
        metrics.forEach((m2, j) => {
          if (i === j) {
            row.push('1.00');
          } else {
            const vals1 = monthly.map((x) => x[m]);
            const vals2 = monthly.map((x) => x[m2]);
            const corr = M.Analysis && M.Analysis.correlation ? M.Analysis.correlation(vals1, vals2) : 0;
            row.push(corr !== null ? corr.toFixed(2) : '0.00');
          }
        });
        return row;
      }))) UI.toast('Correlation matrix downloaded');
  });

  /* ================================================================= trend strength */
  /* Trend strength: direction and momentum of income, spending and net
     over the last 6 months, drawn as a line chart with per-metric
     summaries. */
  function trendStrength() {
    const stats = S.get();
    const monthly = S.monthlySeries(6, U.currentMonthKey(), stats) || [];
    if (!monthly.length || monthly.length < 3) return { html: `<div class="callout subtle"><span class="callout-icon">${I('info', 18)}</span><div><strong>Not enough data yet.</strong><p>Trend strength needs at least 3 months of entries. Keep tracking and this view will fill in.</p></div></div>`, head: { eyebrow: 'INSIGHTS', title: 'Trend Strength', subtitle: '' }, after() {} };

    let totalIncome = 0, totalSpending = 0, totalNet = 0;
    let incomeCount = 0, spendingCount = 0;

    monthly.forEach((m) => {
      if (m.income > 0) { totalIncome += m.income; incomeCount++; }
      if (m.spending > 0) { totalSpending += m.spending; spendingCount++; }
      totalNet += m.net;
    });

    const avgIncome = incomeCount > 0 ? totalIncome / incomeCount : 0;
    const avgSpending = spendingCount > 0 ? totalSpending / spendingCount : 0;
    const avgNet = totalNet / monthly.length;

    const incomeTrend = M.Analysis && M.Analysis.forecast ? M.Analysis.forecast(monthly.map((m) => ({ ...m, amount: m.income })), null, 1) : null;
    const spendingTrend = M.Analysis && M.Analysis.forecast ? M.Analysis.forecast(monthly.map((m) => ({ ...m, amount: m.spending })), null, 1) : null;

    const trendDir = (t) => {
      if (!t) return { word: '—', tone: 'gray', sign: '' };
      return t.trend > 0 ? { word: 'Rising', tone: 'green', sign: '+' }
        : t.trend < 0 ? { word: 'Falling', tone: 'red', sign: '−' }
        : { word: 'Stable', tone: 'teal', sign: '' };
    };
    const iDir = trendDir(incomeTrend);
    const sDir = trendDir(spendingTrend);
    const netDir = avgNet >= 0 ? { word: 'Surplus', tone: 'teal', sign: '+' }
      : { word: 'Shortfall', tone: 'red', sign: '−' };

    const confidence = Math.min(100, Math.round((monthly.length / 6) * 100));

    const head = {
      eyebrow: 'INSIGHTS',
      title: 'Trend Strength',
      subtitle: 'Direction and momentum of your money over the last 6 months.',
    };

    return {
      html: `
        <div class="trend-summary">
          <div class="trend-metric">
            <div class="trend-metric-label">Income</div>
            <div class="trend-metric-value">${U.fmtMoney(avgIncome)} <span class="trend-dir ${iDir.tone}">${iDir.sign}${Math.abs(incomeTrend ? incomeTrend.trend : 0).toFixed(0)}/mo · ${iDir.word}</span></div>
          </div>
          <div class="trend-metric">
            <div class="trend-metric-label">Spending</div>
            <div class="trend-metric-value">${U.fmtMoney(avgSpending)} <span class="trend-dir ${sDir.tone}">${sDir.sign}${Math.abs(spendingTrend ? spendingTrend.trend : 0).toFixed(0)}/mo · ${sDir.word}</span></div>
          </div>
          <div class="trend-metric">
            <div class="trend-metric-label">Net</div>
            <div class="trend-metric-value">${U.fmtMoney(Math.abs(avgNet))} <span class="trend-dir ${netDir.tone}">${netDir.sign}${Math.abs(avgNet).toFixed(0)}/mo · ${netDir.word}</span></div>
          </div>
        </div>

        <div class="card">
          <div class="chart-wrap"><div id="trendChart" style="width:100%;height:260px"></div></div>
        </div>

        <div class="kpi-grid two">
          ${UI.kpi({ label: 'Data points', value: String(monthly.length), icon: 'barChart', tone: 'navy', foot: `${monthly.length} months tracked` })}
          ${UI.kpi({ label: 'Confidence', value: `${confidence}%`, icon: 'check', tone: confidence > 80 ? 'green' : confidence > 50 ? 'teal' : 'orange', foot: `Based on ${monthly.length} months` })}
        </div>

        <div class="callout subtle">
          <span class="callout-icon">${I('info', 18)}</span>
          <div>
            <strong>What this tells you.</strong>
            <p>${incomeTrend && spendingTrend
              ? `Income is ${iDir.word.toLowerCase()} while spending is ${sDir.word.toLowerCase()}. ${avgNet >= 0 ? 'You are building a surplus each month.' : 'You are spending more than you earn — the net is negative.'}`
              : 'Add 6 months of data to see trend strength.'}</p>
          </div>
        </div>
      `,
      head,
      after() {
        const el = document.getElementById('trendChart');
        if (!el) return;
        const labels = monthly.map((m) => U.monthShort(m.key));
        const series = [
          { name: 'Income', values: monthly.map((m) => m.income), color: C.P.teal },
          { name: 'Spending', values: monthly.map((m) => m.spending), color: C.P.orange },
          { name: 'Net', values: monthly.map((m) => m.net), color: C.P.navy },
        ];
        C.lineChart(el, {
          labels,
          series,
          height: 220,
          format: (v) => U.fmtMoney(v),
        });
      },
    };
  }

  M.Pages.trendStrength = function () {
    const t = trendStrength();
    return { html: t.html, head: t.head, after: t.after };
  };
})(window.M);