/**
 * Moneta — dashboard, income, spending and savings pages
 * @module pages-main
 * @description Main application pages with sorting, filtering and grouping
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, C = M.Charts, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;

  /**
   * Determines tone color for health status
   * @param {string} status - Health status string
   * @returns {string} Tone color ('green', 'orange', 'red', 'gray')
   */
  function toneFor(status) {
    const s = String(status || '').toLowerCase();
    if (/healthy|fresh|covered|clean|clear/.test(s)) return 'green';
    if (/watch|below|short|set up/.test(s)) return 'orange';
    if (/low|stale|action|fix/.test(s)) return 'red';
    return 'gray';
  }

  /**
   * Creates budget card for dashboard
   * @param {object} month - Monthly stats
   * @param {object} s - Store state
   * @returns {object} Card config
   */
  function budgetCard(month, s) {
    const limits = (s.config.categories || []).filter((c) => c.budget > 0);
    if (!limits.length) {
      return UI.card({
        title: 'Budgets', sub: 'Set a monthly limit per category in Settings',
        body: `<div class="budget-empty">
          <span class="goal-empty-icon">${I('target', 22)}</span>
          <div><strong>No limits set yet.</strong>
          <p>Give a category a monthly budget in Settings and a bar appears here, so you can see the month running out while there is still time to act.</p></div>
        </div>`,
      });
    }
    const monthKey = month.key || U.currentMonthKey();
    /* Get rollover from previous month for categories with rollover enabled */
    const rolloverTotal = (month.rollover || {}).total || 0;
    const bars = limits.map((c) => {
      const spent = (month.categories || {})[c.name] || 0;
      /* Add rollover to budget for categories that have rollover enabled */
      const rolloverForCat = (month.rollover || {}).byCategory || {};
      const rolloverAmount = c.rollover && rolloverForCat[c.name] ? rolloverForCat[c.name] : 0;
      const effectiveBudget = c.budget + rolloverAmount;
      const pct = effectiveBudget > 0 ? Math.min(1, spent / effectiveBudget) : 0;
      const over = spent > effectiveBudget;
      const tone = over ? 'over' : pct >= 0.85 ? 'warn' : 'ok';
      const left = Math.max(0, effectiveBudget - spent);
      const rolloverNote = c.rollover && rolloverAmount > 0
        ? ` +${money(rolloverAmount)} rollover`
        : '';
      return `<div class="budget-row tone-${tone}" data-jump-route="spending" data-jump-query="category=${U.esc(encodeURIComponent(c.name))}" title="Show ${U.esc(c.name)} spending">
        <div class="budget-row-head">
          <span class="budget-name">${U.esc(c.name)}</span>
          <span class="budget-figure">${money(spent)} <span class="budget-limit">of ${money(effectiveBudget)}</span>${rolloverNote}</span>
          <button class="icon-btn sm" data-action="edit-category" data-name="${U.esc(c.name)}" title="Edit budget">${I('edit', 13)}</button>
        </div>
        <div class="budget-track"><div class="budget-fill" style="width:${(pct * 100).toFixed(1)}%"></div></div>
        <span class="budget-note">${over
          ? `over by ${money(spent - effectiveBudget)}`
          : `${money(left)} left · ${U.pct(1 - pct, 0)} of the limit still spare`}</span>
      </div>`;
    }).join('');

    const overCount = limits.filter((c) => {
      const spent = (month.categories || {})[c.name] || 0;
      const rolloverForCat = (month.rollover || {}).byCategory || {};
      const effectiveBudget = c.budget + (c.rollover && rolloverForCat[c.name] ? rolloverForCat[c.name] : 0);
      return spent > effectiveBudget;
    }).length;
    const rolloverNote = rolloverTotal > 0 ? ` (${money(rolloverTotal)} rollover available)` : '';
    return UI.card({
      title: 'This month against budget',
      sub: overCount
      ? `${overCount} of ${limits.length} limits are already past${rolloverNote}`
      : `${limits.length} limits, all still inside${rolloverNote}`,
      body: `<div class="budget-grid">${bars}</div>`,
    });
  }

  /**
   * Creates savings goal card for dashboard
   * @param {object} d - Dashboard data
   * @returns {object} Card config
   */
  function goalCard(d) {
    const goal = Number(d.goal) || 0;
    const saved = Number(d.goalSaved) || 0;
    const worth = d.netWorth;
    const pct = goal > 0 ? U.clamp(saved / goal, 0, 1) : null;
    const left = goal > 0 ? Math.max(0, goal - saved) : 0;
    const quarters = pct == null ? [] : [0.25, 0.5, 0.75, 1].map((step) => ({
      step, hit: pct >= step, at: money(goal * step),
    }));
    return UI.card({
      title: 'Your savings goal',
      sub: goal > 0 ? `Measured on money actually kept — not on what you own.` : 'Pick a target and the dashboard will track it for you.',
      actions: `<button class="btn ghost sm" data-action="edit-goal">${I('edit', 14)} ${goal > 0 ? 'Change goal' : 'Set a goal'}</button>`,
      body: goal > 0 ? `
        <div class="goal-card">
          <div class="goal-figures">
            <div><span>Target</span><strong>${money(goal)}</strong></div>
            <div><span>Saved so far</span><strong>${money(saved)}</strong></div>
            <div><span>Still to go</span><strong>${money(left)}</strong></div>
            <div><span>Progress</span><strong>${U.pct(pct, pct >= 0.999 ? 0 : 1)}</strong></div>
          </div>
          <div class="goal-track">
            <div class="goal-fill" style="width:${(pct * 100).toFixed(1)}%"></div>
            ${quarters.map((q) => `<span class="goal-mark${q.hit ? ' hit' : ''}" style="left:${q.step * 100}%" title="${U.pct(q.step, 0)} · ${q.at}"></span>`).join('')}
          </div>
          <div class="goal-steps">
            ${quarters.map((q) => `<span class="goal-step${q.hit ? ' hit' : ''}">${M.Icon(q.hit ? 'check' : 'dot', 13)} ${U.pct(q.step, 0)}<small>${q.at}</small></span>`).join('')}
          </div>
          <p class="form-note">Savings only, by design. Your net worth is ${money(worth)}${
            Math.abs(worth - saved) > 0.5 ? ` — the ${money(worth - saved)} difference is assets and loans, which never count here.` : '.'
          }</p>
          <p class="form-note">Reaching each quarter raises a milestone alert, if you have notifications on.</p>
        </div>` : `
        <div class="goal-empty">
          <span class="goal-empty-icon">${I('target', 22)}</span>
          <div><strong>No goal set yet.</strong>
          <p>A goal turns the dashboard into a progress meter: it drives the goal card, the milestone alerts and the 5-year plan.</p></div>
        </div>`,
    });
  }

  /**
   * Creates the "Due in the next 30 days" card for the dashboard
   * @returns {object} Card config
   */
  function dueNext30Card() {
    const today = U.todayISO();
    const monthKey = U.currentMonthKey();
    const items = [];

    /* Loans still owing and due within the month, overdue ones included —
       they are the soonest of all, so they lead the list rather than being
       left off it for arriving late. */
    S.loansSummary().rows.forEach((l) => {
      if (!(l.balance > 0) || !l.dueDate) return;
      if (U.daysBetween(today, l.dueDate) > 30) return;
      const overdue = l.dueDate < today;
      items.push({
        date: l.dueDate,
        amount: l.balance,
        direction: l.type === 'I borrowed' ? 'out' : 'in',
        label: l.person || 'Loan',
        sub: (overdue ? 'Overdue · ' : '') + (l.type === 'I borrowed' ? 'Loan you owe' : 'Loan owed to you'),
        overdue,
        href: `#/loans?loan=${encodeURIComponent(l.id)}`,
      });
    });

    /* Recurring rules whose turn is coming this month and has not been
       entered yet: income is expected in, spending is due out. */
    if (M.Recurring && M.Recurring.rules) {
      let rules = [];
      try { rules = M.Recurring.rules(); } catch (e) { rules = []; }
      const now = new Date();
      rules.forEach((r) => {
        if (r.active === false || r.lastRun === monthKey || r.skipMonth === monthKey) return;
        const amount = Number(r.amount) || 0;
        if (amount <= 0) return;
        const date = M.Recurring.thisMonthDate(r, now);
        const days = U.daysBetween(today, date);
        if (days < 0 || days > 30) return;
        const income = r.kind === 'income';
        items.push({
          date,
          amount,
          direction: income ? 'in' : 'out',
          label: r.name || r.source || r.category || 'Recurring entry',
          sub: income ? 'Recurring · money in' : 'Recurring · money out',
          overdue: false,
          href: `#/settings?section=recurring&row=${encodeURIComponent(r.id)}`,
        });
      });
    }

    items.sort((a, b) => a.date.localeCompare(b.date));
    const moneyIn = U.sum(items.filter((i) => i.direction === 'in'), (i) => i.amount);
    const moneyOut = U.sum(items.filter((i) => i.direction === 'out'), (i) => i.amount);
    const net = moneyIn - moneyOut;

    const totals = `<div class="due30-totals">
      <div><span>Money out due</span><strong class="amount-neg">${money(moneyOut)}</strong></div>
      <div><span>Money in expected</span><strong class="amount-pos">${money(moneyIn)}</strong></div>
      <div><span>Net</span><strong class="${net >= 0 ? 'amount-pos' : 'amount-neg'}">${net > 0 ? '+' : ''}${money(net)}</strong></div>
    </div>`;

    const rows = items.slice(0, 6).map((item) => `<tr>
      <td><div class="cell-main"><a class="due30-link" href="${item.href}">${U.esc(item.label)}</a></div>
      <div class="cell-sub">${item.overdue ? `<span class="danger-text">${U.esc(item.sub)}</span>` : U.esc(item.sub)}</div></td>
      <td class="num muted">${U.fmtDate(item.date, 'short')}</td>
      <td class="num ${item.direction === 'in' ? 'amount-pos' : 'amount-neg'}">${item.direction === 'in' ? '+' : '−'}${money(item.amount)}</td>
    </tr>`).join('');

    return UI.card({
      title: 'Due in the next 30 days',
      sub: 'Loans and recurring entries coming up, soonest first',
      body: totals + (items.length ? `<div class="table-wrap compact"><table class="data-table compact">
          <thead><tr><th>Coming up</th><th class="num">Date</th><th class="num">Amount</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
        ${items.length > 6 ? `<p class="form-note">Showing the next 6 of ${items.length} due in the next 30 days.</p>` : ''}`
        : `<div class="empty-inline">Nothing is due in the next 30 days.</div>`),
    });
  }

  /**
   * Dashboard page with overview, charts, and health metrics
   * @returns {object} Page render result
   */
  M.Pages.dashboard = function () {
    const s = S.get();
    const d = S.dashboardData();
    const h = d.h;
    const name = s.config.name ? `, ${U.esc(s.config.name)}` : '';
    const current = S.monthlyStats(U.currentMonthKey());
    const remaining = S.goalState().remaining;
    const recentNet = U.sum(d.monthly.slice(-3), (m) => m.cashNet) / 3;
    const monthsToGoal = remaining > 0 && recentNet > 0 ? Math.ceil(remaining / recentNet) : null;
    const mixTotal = U.sum(d.mix, (x) => x.value);
    const maxComp = Math.max(d.bd.savings, d.bd.assets, d.bd.owedToMe, Math.abs(d.bd.iOwe), 1);

    const compRow = (label, value, color, icon) => {
      const w = Math.min(100, Math.abs(value) / maxComp * 100);
      return `<div class="comp-row">
        <div class="comp-top"><span class="comp-label">${I(icon, 15)} ${label}</span><strong class="${value < 0 ? 'neg' : ''}">${money(value)}</strong></div>
        <div class="comp-track"><span style="width:${w}%;background:${color}"></span></div>
      </div>`;
    };

    const dueRows = d.dueSoon.length ? d.dueSoon.map((l) => `<tr data-jump-route="loans" data-jump-query="loan=${U.esc(encodeURIComponent(l.id))}">
      <td><div class="cell-main">${U.esc(l.person)}</div><div class="cell-sub">${U.esc(l.type)}</div></td>
      <td>${PH.status(l.status)}</td>
      <td class="num">${money(l.balance)}</td>
      <td class="num muted">${l.dueDate ? U.fmtDate(l.dueDate, 'short') : '—'}</td>
    </tr>`).join('') : `<tr><td colspan="4"><div class="empty-inline">No loans are due in the next 7 days.</div></td></tr>`;

    const activity = d.recent.length ? d.recent.map((t) => `<div class="activity-row" data-jump-route="${U.esc(t.kind)}" data-jump-query="row=${U.esc(encodeURIComponent(t.id))}">
      <span class="activity-icon ${t.kind}">${I(t.kind === 'income' ? 'income' : 'spending', 16)}</span>
      <div class="activity-copy"><strong>${U.esc(t.title)}</strong><span>${U.esc(t.subtitle)} · ${U.fmtDate(t.date, 'short')}</span></div>
      <span class="activity-amount ${t.kind}">${t.kind === 'income' ? '+' : '−'}${money(Math.abs(t.amount))}</span>
    </div>`).join('') : `<div class="empty-inline">No activity yet. Add your first entry.</div>`;

    const html = `
      ${UI.pageHead({
        eyebrow: `OVERVIEW · ${U.fmtDate(U.todayISO(), 'long').toUpperCase()}`,
        title: `${UI.greeting()}${name}`,
        subtitle: 'Here\'s how your money is doing this month — everything below updates itself.',
        actions: `<button class="btn ghost" data-action="print">${I('printer', 16)} Print</button>
           <button class="btn ghost" data-action="print-income-statement" title="Income statement for the year">${I('file', 14)} Statement</button>
           <button class="btn ghost" data-action="print-balance-sheet" title="Balance sheet as of today">${I('shield', 14)} Sheet</button>
          <button class="btn primary" data-action="add-entry">${I('plus', 16)} Add entry</button>`,
      })}

      <div class="kpi-grid">
        ${UI.kpi({
          label: 'Net worth', value: money(d.netWorth), icon: 'shield', tone: 'navy', dark: true,
          foot: `<span class="kpi-sub">${d.savingsChange >= 0 ? '+' : ''}${money(d.savingsChange)} this month</span>`,
        })}
        ${UI.kpi({
          label: 'Savings balance', value: money(d.savings), icon: 'savings', tone: 'teal',
          foot: `<span class="kpi-sub">${d.cushion != null ? d.cushion.toFixed(1) + ' months of spending covered' : 'Set typical spending in Settings'}</span>`,
        })}
        ${UI.kpi({
          label: 'Income · this month', value: money(d.current.income), icon: 'income', tone: 'green',
          foot: UI.trend(d.incomeDelta), spark: C.sparkline(d.monthly.slice(-6).map((m) => m.income), { color: C.P.green }),
        })}
        ${UI.kpi({
          label: 'Spending · this month', value: money(d.current.spending), icon: 'spending', tone: 'orange',
          foot: UI.trend(d.spendingDelta, true), spark: C.sparkline(d.monthly.slice(-6).map((m) => m.spending), { color: C.P.orange }),
        })}
        ${UI.kpi({
          label: 'Net this month', value: money(d.current.net), icon: 'wallet', tone: 'teal',
          foot: `<span class="kpi-sub">Savings rate ${d.current.savingsRate == null ? '—' : U.pct(d.current.savingsRate)}</span>`,
        })}
        ${UI.kpi({
          label: 'Cushion', value: d.cushion == null ? '—' : d.cushion.toFixed(1) + ' mo', icon: 'shield', tone: 'teal',
          foot: `<span class="kpi-sub">Typical spend ${money(d.typicalSpending)} / month</span>`,
        })}
        ${UI.kpi({
          label: 'Overdue loans', value: String(d.overdueCount), icon: 'alert', tone: 'red',
          foot: `<span class="kpi-sub">${money(d.loans.overdueToMe)} overdue to me</span>`,
        })}
      </div>

      ${goalCard(d)}

      ${budgetCard(d.current, s)}

      <div class="health-strip">
        ${UI.healthItem('Monthly essentials',
          h.essentialsCovered == null ? 'Not set' : h.essentialsCovered ? 'Covered' : 'Short by ' + money(h.essentials - d.current.income),
          h.essentialsStatus, toneFor(h.essentialsStatus), 'shield', 'essentials')}
        ${UI.healthItem('Days since last income',
          h.daysSinceIncome == null ? '—' : Math.max(0, h.daysSinceIncome) + ' days',
          h.incomeStatus, toneFor(h.incomeStatus), 'income')}
        ${UI.healthItem('Spent since last income', money(h.spentSinceLastIncome),
          h.lastIncome ? 'Since ' + U.fmtDate(h.lastIncome, 'short') : 'No income yet', 'gray', 'spending')}
        ${UI.healthItem('Entry date quality',
          h.dataQuality === 0 ? 'Clean' : h.dataQuality + ' issue' + (h.dataQuality === 1 ? '' : 's'),
          h.qualityStatus, toneFor(h.qualityStatus), 'check')}
      </div>

      <div class="dashboard-grid">
        ${UI.card({
          title: 'Cash flow', sub: 'Income vs spending over the last 12 months',
          className: 'chart-card',
          actions: `<span class="card-pill">${I('lineChart', 14)} 12 months</span>`,
          body: `<div class="chart-wrap tall" id="cashflowChart"></div>${C.chartLegend([{ name: 'Income', color: C.P.teal }, { name: 'Spending', color: C.P.orange }])}`,
        })}
        ${UI.card({
          title: 'Spending mix', sub: `Where the money went in ${d.year}`,
          className: 'chart-card',
          body: `<div class="donut-wrap"><div id="mixChart"></div><div id="mixLegend"></div></div>`,
        })}
      </div>

      <div class="grid-2">
        ${UI.card({
          title: 'Top spending categories', sub: `Biggest categories in ${d.year}`,
          actions: `<a class="link-arrow" href="#/spending">All spending ${I('arrowRight', 14)}</a>`,
          body: `<div id="topCategories"></div>`,
        })}
        ${UI.card({
          title: 'Net worth composition', sub: 'Savings, assets and loans in one view',
          actions: `<a class="link-arrow" href="#/assets">Assets ${I('arrowRight', 14)}</a>`,
          body: `<div class="worth-total" data-target="worth"><span>Total net worth</span><strong>${money(d.netWorth)}</strong></div>
            <div class="composition">
              ${compRow('Savings', d.bd.savings, C.P.teal, 'savings')}
              ${compRow('Assets', d.bd.assets, C.P.purple, 'assets')}
              ${compRow('Owed to me', d.bd.owedToMe, C.P.green, 'loans')}
              ${compRow('I owe', d.bd.iOwe, C.P.red, 'alert')}
            </div>`,
        })}
      </div>

      <div class="grid-2">
        ${UI.card({
          title: 'Loans to watch', sub: 'Overdue and upcoming loans, most urgent first',
          actions: `<a class="link-arrow" href="#/loans">All loans ${I('arrowRight', 14)}</a>`,
          body: `<div class="table-wrap compact"><table class="data-table compact">
            <thead><tr><th>Person</th><th>Status</th><th class="num">Balance</th><th class="num">Due</th></tr></thead>
            <tbody>${dueRows}</tbody></table></div>`,
        })}
        ${UI.card({
          title: 'Recent activity', sub: 'Latest money in and out',
          actions: `<a class="link-arrow" href="#/income">Income ${I('arrowRight', 14)}</a>`,
          body: `<div class="activity-list">${activity}</div>`,
        })}
      </div>

      <div class="due30-wrap">
        ${dueNext30Card()}
      </div>

      ${UI.card({
        title: 'Forecast & trends', sub: 'What to expect based on current patterns',
        body: `<div class="kpi-grid three">
          ${UI.kpi({ label: 'Net month', value: money(d.current.net), icon: 'wallet', tone: 'teal', dark: true,
            foot: `<span class="kpi-sub">${d.current.net >= 0 ? 'Surplus' : 'Shortfall'} ${U.fmtMoney(Math.abs(d.current.net))}/mo</span>` })}
          ${UI.kpi({ label: 'Savings pace', value: monthsToGoal == null ? '—' : money(monthsToGoal > 0 ? d.current.savings * Math.max(1, monthsToGoal) : 0), icon: 'target', tone: 'purple', dark: true,
            foot: `<span class="kpi-sub">${monthsToGoal == null ? 'Need 3+ months of surplus' : 'About ' + monthsToGoal + ' month' + (monthsToGoal === 1 ? '' : 's')}</span>` })}
          ${UI.kpi({ label: 'Spend rate', value: money(current.typicalSpending), icon: 'spending', tone: 'orange', dark: true,
            foot: `<span class="kpi-sub">${d.cushion != null ? d.cushion.toFixed(1) : '—'} months ${d.cushion != null ? 'cushion at current rate' : 'needs calibration'}</span>` })}
        </div>
        <div class="settings-sub" style="margin-top: 12px;">Predictions</div>
        <div class="kpi-grid two">
          ${d.loans.overdueCount > 0 ? UI.kpi({
            label: 'Overdue risk', value: money(d.loans.overdueBalance), icon: 'alert', tone: 'red', dark: true,
            foot: `<span class="kpi-sub">${d.loans.overdueCount} loans overdue</span>` }) : ''}
          ${d.recent.length > 0 ? UI.kpi({
            label: 'Recent avg', value: money(d.recent.reduce((s, t) => s + Math.abs(t.amount), 0) / d.recent.length), icon: 'trendUp', tone: 'green', dark: true,
            foot: `<span class="kpi-sub">Based on last 7 entries</span>` }) : ''}
        </div>`,
      })}

      ${UI.card({
        title: 'Category volatility', sub: 'Spending patterns & alerts',
        body: `<div class="kpi-grid four">
          ${UI.kpi({ label: 'Categories', value: String(d.topCategories.length), icon: 'layers', tone: 'navy', dark: true,
            foot: d.topCategories.length > 0 ? `<span class="kpi-sub">${d.topCategories[0].name}: ${money(d.topCategories[0].value)} (highest)</span>` : '' })}
          ${UI.kpi({ label: 'Top source', value: money(d.incomeSources[0]?.value || 0), icon: 'income', tone: 'green', dark: true,
            foot: d.incomeSources[0]?.name ? `<span class="kpi-sub">${U.esc(d.incomeSources[0].name)}</span>` : '' })}
          ${UI.kpi({ label: 'Diversification', icon: 'users', tone: 'navy', dark: true,
            value: d.incomeSources.length >= 3 ? `${d.incomeSources.length} sources` : `<span class="${d.incomeSources.length < 2 ? 'warning' : ''}">${d.incomeSources.length} sources</span>`,
            foot: d.incomeSources.length < 3 ? 'Add more income sources' : 'Good mix' })}
          ${UI.kpi({ label: 'This vs last', value: d.spendingDelta != null ? (d.spendingDelta > 0 ? '+' : '') + U.pct(d.spendingDelta) : '—', icon: 'trendUp', tone: d.spendingDelta > 0 ? 'red' : (d.spendingDelta < 0 ? 'green' : 'gray'), dark: true,
            foot: d.spendingDelta != null ? 'vs last month' : 'needs data' })}
        </div>`,
      })}

      ${UI.card({
        title: 'Predictive outlook', sub: 'Based on historical patterns and trends',
        size: 'card-lg',
        body: `<div class="kpi-grid three">
          ${UI.kpi({ label: 'Confidence', value: d.dataQuality === 0 ? 'High' : d.dataQuality <= 2 ? 'Medium' : 'Low', icon: 'check', tone: d.dataQuality === 0 ? 'green' : d.dataQuality <= 2 ? 'teal' : 'orange', dark: true,
            foot: `${d.dataQuality === 0 ? 'Complete data' : d.dataQuality + ' missing dates'} • ${d.recent.length} recent entries` })}
          ${UI.kpi({ label: 'Forecast', icon: 'target', tone: 'purple', dark: true,
            value: monthsToGoal != null ? money(Math.max(0, d.current.savings * Math.max(1, monthsToGoal))) : 'Set goal +3mo surplus',
            foot: monthsToGoal != null ? 'Target in ' + monthsToGoal + ' month' + (monthsToGoal === 1 ? '' : 's') : 'Need more data' })}
          ${UI.kpi({ label: 'Stability', value: d.monthly.length > 3 ? (d.monthly.every(m => m.net === d.monthly[0].net) ? 'Stable' : 'Varied') : 'Insufficient', icon: 'trendUp', tone: d.monthly.length > 3 ? (d.monthly.every(m => m.net === d.monthly[0].net) ? 'green' : 'orange') : 'gray', dark: true,
            foot: d.monthly.length > 3 ? d.monthly.length + ' months tracked' : 'Add more months of data' })}
        </div>
        <div class="settings-sub" style="margin-top: 12px;">Predictions</div>
        <div class="kpi-grid two">
          ${d.current.net > 0 ? UI.kpi({
            label: 'Surplus months', value: '6+', icon: 'trendUp', tone: 'green', dark: true,
            foot: `At $${U.fmtMoney(d.current.net)}/mo surplus` }) : ''}
          ${d.current.net < 0 ? UI.kpi({
            label: 'Deficit risk', value: money(Math.abs(d.current.net)), icon: 'alert', tone: 'red', dark: true,
            foot: 'Needs budget adjustment' }) : ''}
          ${d.cushion >= 3 ? UI.kpi({
            label: 'Buffer', value: d.cushion.toFixed(1) + 'mo', icon: 'shield', tone: 'green', dark: true,
            foot: 'Sufficient for emergencies' }) : ''}
          ${d.cushion < 3 && d.cushion > 0 ? UI.kpi({
            label: 'Buffer low', value: d.cushion.toFixed(1) + 'mo', icon: 'alert', tone: 'orange', dark: true,
            foot: 'Consider increasing savings' }) : ''}
        </div>`,
      })}

      ${UI.card({
        title: 'Trend strength', sub: '6-month trend analysis of income, spending & net',
        body: `<p>This card is available via the Insights page → Trend Strength. It analyzes your financial patterns over the last 6 months.</p>`,
      })}

      ${UI.card({
        title: 'Budget simulator', sub: 'What-if scenarios for your goals',
        size: 'card-lg',
        body: `<div class="kpi-grid three">
          ${UI.kpi({ label: 'Goal impact', icon: 'target', tone: 'navy', dark: true,
            value: monthsToGoal != null ? monthsToGoal - 3 + 'mo saved' : 'Set a goal',
            foot: monthsToGoal != null ? 'If you save $50/mo extra' : 'Add a savings goal in Settings' })}
          ${UI.kpi({ label: 'Spend limit', icon: 'spending', tone: 'orange', dark: true,
            value: money(d.current.income > 0 ? d.current.income * 0.7 : 0),
            foot: 'Safe 70% income rule' })}
          ${UI.kpi({ label: 'Emergency', icon: 'shield', tone: 'green', dark: true,
            value: d.cushion != null ? d.cushion.toFixed(1) + 'mo' : '—',
            foot: 'Ideal: 3+ months expenses' })}
        </div>
        <div class="settings-sub" style="margin-top: 12px;">Simulations</div>
        <div class="kpi-grid two">
          <div style="width: 100%; padding: 8px 0;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-size: 13px; color: #666;">$100 extra saved/mo</span>
              <span class="num">${monthsToGoal != null ? '-' + (monthsToGoal > 3 ? 3 : monthsToGoal) + 'mo' : '—'}</span>
            </div>
            <div style="background: #f0f0f0; height: 8px; border-radius: 4px; overflow: hidden;">
              <div style="width: ${monthsToGoal && monthsToGoal > 3 ? '60%' : monthsToGoal ? '100%' : '0%'}; height: 100%; background: ${monthsToGoal && monthsToGoal > 3 ? C.P.green : C.P.teal}"></div>
            </div>
          </div>
          <div style="width: 100%; padding: 8px 0;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-size: 13px; color: #666;">50% less spending</span>
              <span class="num">${d.current.income > 0 ? '+' + Math.min(6, Math.round(d.current.income * 0.5 / Math.max(d.current.typicalSpending, 1))) + 'mo' : '—'}</span>
            </div>
            <div style="background: #f0f0f0; height: 8px; border-radius: 4px; overflow: hidden;">
              <div style="width: ${d.current.income > 0 ? '70%' : '0%'}; height: 100%; background: ${d.current.income > 0 ? C.P.teal : '#ccc'}"></div>
            </div>
          </div>
        </div>`,
      })}

      ${UI.card({
        title: 'Category volatility', sub: 'Spending patterns & alerts',
        body: `<div class="kpi-grid four">
          ${UI.kpi({ label: 'Categories', value: String(d.topCategories.length), icon: 'layers', tone: 'navy', dark: true,
            foot: d.topCategories.length > 0 ? `<span class="kpi-sub">${d.topCategories[0].name}: ${money(d.topCategories[0].value)} (highest)</span>` : '' })}
          ${UI.kpi({ label: 'Top source', value: money(d.incomeSources[0]?.value || 0), icon: 'income', tone: 'green', dark: true,
            foot: d.incomeSources[0]?.name ? `<span class="kpi-sub">${U.esc(d.incomeSources[0].name)}</span>` : '' })}
          ${UI.kpi({ label: 'Diversification', icon: 'users', tone: 'navy', dark: true,
            value: d.incomeSources.length >= 3 ? `${d.incomeSources.length} sources` : `<span class="${d.incomeSources.length < 2 ? 'warning' : ''}">${d.incomeSources.length} sources</span>`,
            foot: d.incomeSources.length < 3 ? 'Add more income sources' : 'Good mix' })}
          ${UI.kpi({ label: 'Volatility', icon: 'trendUp', tone: d.spendingDelta != null ? (Math.abs(d.spendingDelta) > d.current.income * 0.3 ? 'high' : 'medium') : '—', dark: true,
            value: d.spendingDelta != null ? (d.spendingDelta > 0 ? '+' : '') + U.pct(d.spendingDelta) : '—',
            foot: d.spendingDelta != null ? 'vs last month' : 'needs data' })}
        </div>`,
        actions: `<a class="link-arrow" href="#/spending">View spending ${I('arrowRight', 14)}</a>`,
      })}

      <div class="callout">
        <span class="callout-icon">${I('sparkles', 18)}</span>
        <div><strong>This dashboard is automatic.</strong><p>Every card, chart and table is calculated from your Income, Spending, Loans and Assets entries. Add or edit one entry and the whole page recalculates instantly — no refresh button, no copy-paste.</p></div>
      </div>

      <div class="settings-grid-2">
        ${UI.card({
          title: 'Connect apps', sub: 'Move money data in and out of Moneta',
          actions: `<button class="btn ghost sm" data-action="projects-open">${I('layers', 14)} Projects</button>`,
          body: `<div class="connect-grid">
            <button type="button" class="connect-tile" data-action="open-import">
              <span class="connect-icon">${I('upload', 20)}</span>
              <strong>Import a spreadsheet</strong>
              <small>Read an Excel or CSV file, map its columns, preview, then fill Income, Spending, Loans or Assets.</small>
            </button>
            <button type="button" class="connect-tile" data-action="open-projects">
              <span class="connect-icon">${I('layers', 20)}</span>
              <strong>Projects sheets</strong>
              <small>Private Excel-like books — chamas, events, collections, budgets — kept apart from your personal money.</small>
            </button>
            <button type="button" class="connect-tile" data-action="export-json">
              <span class="connect-icon">${I('download', 20)}</span>
              <strong>Export a backup</strong>
              <small>One JSON file with everything: settings, all entries, projects and plan.</small>
            </button>
            <button type="button" class="connect-tile" data-action="go-settings">
              <span class="connect-icon">${I('server', 20)}</span>
              <strong>Cloud & devices</strong>
              <small>Check sync status, connect a vault, or sign in on another device with the same account.</small>
            </button>
          </div>`,
        })}
        ${UI.card({
          title: 'Your lists are yours', sub: 'Nothing here is fixed',
          body: `<div class="connect-grid single">
            <div class="connect-note">
              <p>Income sources, accounts and wallets, spending categories and groups, and loan people are all editable in every form — pick from what you have used, or type something new and Moneta remembers it.</p>
              <div class="chip-list">${(d && d.mix ? d.mix : []).map((m) => `<span class="chip">${U.esc(m.name)}</span>`).join('') || '<span class="muted small">Add spending to see your groups here.</span>'}</div>
            </div>
          </div>`,
        })}
      </div>`;

    return {
      html,
      after() {
        C.barChart(document.getElementById('cashflowChart'), {
          labels: d.monthly.map((m) => U.monthShort(m.key)),
          series: [
            { name: 'Income', values: d.monthly.map((m) => m.income), color: C.P.teal },
            { name: 'Spending', values: d.monthly.map((m) => m.spending), color: C.P.orange },
          ],
          format: (v) => U.fmtCompact(v),
          height: 320,
        });
        C.donutChart(document.getElementById('mixChart'), {
          segments: d.mix,
          centerValue: U.fmtMoney(mixTotal, { compact: true }),
          centerLabel: 'This year',
        });
        document.getElementById('mixLegend').innerHTML = C.donutLegend(d.mix, mixTotal);
        C.hBarList(document.getElementById('topCategories'), d.topCategories.map((c) => ({
          name: c.name, value: c.value, meta: c.group, color: C.P.orange,
        })), { format: (v) => U.fmtMoney(v) });
        /* A dashboard row is a shortcut to the row it summarises: a loan to
           watch lands on that loan, recent activity lands on the entry
           itself, where the deep link flashes it, and a budget bar lands on
           Spending filtered to its category. bindJumps holds the button
           guard, so a bar's edit pencil opens its editor instead. */
        UI.bindJumps();
      },
    };
  };

  /* ================================================================== income */
  /* Entry order: newest date first by default, and within a day the entry typed
     last comes first — the arrangement a person checking their own book expects.
     The other orders are one tap away in the toolbar. */

  /**
   * Sorts entry rows by specified criteria
   * @param {Array<object>} rows - Entry rows
   * @param {string} sort - Sort order ('date-desc', 'date-asc', 'amount-desc', 'amount-asc')
   * @returns {Array<object>} Sorted rows
   */
  function sortEntries(rows, sort) {
    const decorated = rows.map((t, i) => ({ t, i }));
    decorated.sort((a, b) => {
      if (sort === 'date-asc') return a.t.date.localeCompare(b.t.date) || (a.i - b.i);
      if (sort === 'amount-desc') return (b.t.amount - a.t.amount) || b.t.date.localeCompare(a.t.date) || (b.i - a.i);
      if (sort === 'amount-asc') return (a.t.amount - b.t.amount) || b.t.date.localeCompare(a.t.date) || (b.i - a.i);
      return b.t.date.localeCompare(a.t.date) || (b.i - a.i);
    });
    return decorated.map((d) => d.t);
  }

  /**
   * Generates sort option HTML
   * @param {string} current - Current sort value
   * @returns {string} Option HTML
   */
  function sortOptions(current) {
    const wanted = current || 'date-desc';
    const opts = [['date-desc', 'Newest first'], ['date-asc', 'Oldest first'], ['amount-desc', 'Largest first'], ['amount-asc', 'Smallest first']];
    return opts.map(([v, l]) => `<option value="${v}"${wanted === v ? ' selected' : ''}>${M.I18n.say(l)}</option>`).join('');
  }

  /**
   * Filters and sorts income entries
   * @returns {Array<object>} Filtered and sorted income
   */
  function filteredIncome() {
    const f = UI.state.filters.income;
    const q = f.q.toLowerCase();
    return sortEntries(S.get().income.filter((t) => {
      if (f.source !== 'all' && t.source !== f.source) return false;
      if (f.month !== 'all' && t.date.slice(0, 7) !== f.month) return false;
      if (q && ![t.source, t.account, t.notes, t.receipt, t.date, t.amount, U.fmtMoney(t.amount)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    }), f.sort);
  }

  /**
   * Creates income table row HTML
   * @param {object} t - Income entry
   * @returns {string} Row HTML
   */
  function incomeRow(t) {
    const origin = t.auto
      ? PH.badge('from loan', 'purple', 'Written by a loan — edit the loan to change it')
      : '';
    const receipt = t.receipt ? `<button class="btn ghost sm receipt-badge" title="Receipt: ${U.esc(t.receipt)}">${I('receipt', 14)} ${U.shorten(t.receipt, 20)}</button>` : '';
    return `<tr data-entity-id="${U.esc(t.id)}">
      <td>${PH.dateCell(t.date)}</td>
      <td><div class="cell-main">${U.esc(t.source)} ${origin}</div><div class="cell-sub">${t.account ? U.esc(t.account) : 'No account set'}</div></td>
      <td>${t.account ? U.esc(t.account) : '—'}</td>
      <td class="num amount-pos">+${money(t.amount)}</td>
      <td class="notes-cell" title="${U.esc(t.notes)}">${t.notes ? U.esc(t.notes) : '—'}</td>
      <td class="receipt-cell">${receipt}</td>
      <td>${t.auto
        ? `<span class="muted small" title="Written by a loan — edit the loan to change it">from loan</span>`
        : PH.rowActions('income', t.id, { duplicate: true })}</td>
    </tr>`;
  }

  /**
   * Groups rows by month (newest first)
   * @param {Array<object>} rows - Entry rows
   * @returns {Array<object>} Month groups with label, rows, total
   */
  function groupByMonth(rows) {
    const groups = {};
    rows.forEach((t) => {
      const key = t.date.slice(0, 7);
      (groups[key] = groups[key] || []).push(t);
    });
    return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, list]) => ({ key, label: U.monthLabel(key), rows: list, total: U.sum(list, (t) => t.amount) }));
  }

  /**
   * Creates month section with collapsible rows
   * @param {object} group - Month group
   * @param {Function} renderRow - Row renderer
   * @returns {string} Section HTML
   */
  function monthSection(group, renderRow) {
    return `<tr class="month-band"><td colspan="7">
      <button type="button" class="month-toggle" data-month="${group.key}">
        <span class="month-caret">${I('chevronDown', 14)}</span>
        <strong>${group.label}</strong>
        <span class="month-meta">${group.rows.length} ${group.rows.length === 1 ? 'entry' : 'entries'} · ${money(group.total)}</span>
      </button></td></tr>
      ${group.rows.map(renderRow).join('')}`;
  }

  /**
   * Renders income rows with grouping and totals
   */
  function renderIncomeRows() {
    const rows = filteredIncome();
    const body = document.getElementById('incomeRows');
    const foot = document.getElementById('incomeFooter');
    if (!body) return;
    const sort = (UI.state.filters.income.sort || 'date-desc');
    const groups = groupByMonth(rows);
    body.innerHTML = rows.length
      ? (sort.indexOf('date') === 0
        ? (sort === 'date-asc' ? groups.slice().reverse() : groups).map((g) => monthSection(g, incomeRow)).join('')
        : rows.map(incomeRow).join(''))
      : PH.tableEmpty(7, 'No income matches these filters', 'Try clearing the search or choosing another month.', '<button class="btn ghost sm" data-action="clear-income-filters">Clear filters</button>');
    const total = U.sum(rows, (t) => t.amount);
    if (foot) foot.innerHTML = `<span>Showing <strong>${rows.length}</strong> of ${S.get().income.length} entries in <strong>${groups.length}</strong> months</span><span>Total <strong>${money(total)}</strong></span>`;
    body.querySelectorAll('.month-toggle').forEach((btn) => btn.addEventListener('click', () => {
      const open = btn.classList.toggle('collapsed');
      let row = btn.closest('tr').nextElementSibling;
      while (row && !row.classList.contains('month-band')) {
        row.style.display = open ? 'none' : '';
        row = row.nextElementSibling;
      }
    }));
  }

  /**
   * Income page with search, filter, and sort
   * @returns {object} Page render result
   */
  M.Pages.income = function () {
    const s = S.get();
    const all = s.income;
    const cur = S.monthlyStats(U.currentMonthKey());
    const year = U.currentMonthKey().slice(0, 4);
    const yearTotal = U.sum(all.filter((t) => t.date.slice(0, 4) === year), (t) => t.amount);
    const f = UI.state.filters.income;

    const html = `
      ${UI.pageHead({
        eyebrow: 'MONEY IN', title: 'Income',
        subtitle: 'Every payment you receive — daily, weekly, monthly or whenever it arrives.',
        actions: `<button class="btn ghost" data-action="export-income">${I('download', 16)} CSV</button>
          <button class="btn primary" data-action="add-income">${I('plus', 16)} Add income</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Total income', value: money(U.sum(all, (t) => t.amount)), icon: 'banknote', tone: 'navy', dark: true, foot: `<span class="kpi-sub">${all.length} entries logged</span>` })}
        ${UI.kpi({ label: 'This month', value: money(cur.income), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">${U.monthLabel(U.currentMonthKey())}</span>` })}
        ${UI.kpi({ label: 'This year', value: money(yearTotal), icon: 'yearly', tone: 'teal', foot: `<span class="kpi-sub">${year} to date</span>` })}
        ${UI.kpi({ label: 'Average entry', value: money(all.length ? U.sum(all, (t) => t.amount) / all.length : 0), icon: 'wallet', tone: 'purple', foot: `<span class="kpi-sub">Across all income</span>` })}
      </div>
      ${UI.card({
        title: 'Income ledger', sub: 'Search, filter and edit any entry',
        body: `<div class="table-toolbar">
          <div class="search-box">${I('search', 16)}<input id="incomeSearch" data-search placeholder="Search income…" value="${U.esc(f.q)}"></div>
          <select class="select" id="incomeSource">${UI.sourceOptions(f.source, true)}</select>
          <select class="select" id="incomeMonth">${UI.monthOptions(f.month, true)}</select>
          <select class="select" id="incomeSort" aria-label="Sort">${sortOptions(f.sort)}</select>
          <span class="toolbar-spacer"></span>
          <span class="result-pill" id="incomeCount">${all.length} entries</span>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date</th><th>Source</th><th>Received into</th><th class="num">Amount</th><th>Notes</th><th>Receipt</th><th></th></tr></thead>
          <tbody id="incomeRows"></tbody>
        </table></div>
        <div class="table-foot" id="incomeFooter"></div>`,
      })}
      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>Date first, amount second.</strong><p>Every income entry needs a date to appear in the monthly, daily and yearly views. The source list comes from Settings — add a new source there and it appears in this form automatically.</p></div>
      </div>`;

    return {
      html,
      after() {
        renderIncomeRows();
        const q = document.getElementById('incomeSearch');
        q.addEventListener('input', () => { UI.setFilter('income', 'q', q.value); renderIncomeRows(); });
        document.getElementById('incomeSource').addEventListener('change', (e) => { UI.setFilter('income', 'source', e.target.value); renderIncomeRows(); });
        document.getElementById('incomeMonth').addEventListener('change', (e) => { UI.setFilter('income', 'month', e.target.value); renderIncomeRows(); });
        document.getElementById('incomeSort').addEventListener('change', (e) => { UI.setFilter('income', 'sort', e.target.value); renderIncomeRows(); });
      },
    };
  };

  /* Setting a goal from the dashboard: one field, one save, everything follows. */
  UI.action('edit-goal', () => {
    const cfg = S.get().config;
    const goal = Number(cfg.goal) || 0;
    UI.openModal({
      title: goal > 0 ? 'Change your savings goal' : 'Set a savings goal',
      sub: 'A single target, measured on savings — money kept after spending. Assets and loans count towards net worth instead.',
      size: 'modal-sm',
      body: `<form id="goalForm" class="settings-form">
        <div class="field"><label>Target ${U.esc(cfg.currency || '')} amount</label>
          <input class="input" type="number" name="goal" min="0" step="1000" value="${goal > 0 ? goal : ''}" placeholder="e.g. 400000" required></div>
        <p class="form-note">Your worth today is <strong>${U.fmtMoney(S.netWorthBreakdown().total)}</strong>.</p>
        <p class="form-error" id="goalError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="save-goal">Save goal</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="save-goal"]').addEventListener('click', () => {
          const value = Number(modal.querySelector('[name="goal"]').value) || 0;
          S.commit((st) => { st.config.goal = value; });
          UI.closeModal();
          UI.refresh();
          UI.toast(value > 0 ? `Goal set to ${U.fmtMoney(value)}` : 'Goal cleared');
          if (M.Notify) M.Notify.checkNow();
        });
      },
    });
  });

  UI.action('export-income', () => {
    const s = S.get();
    const rows = s.income.slice().sort((a, b) => a.date.localeCompare(b.date));
    /* Expand split entries into individual rows, with Split marker */
    const expanded = [];
    rows.forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((split) => {
          expanded.push([t.date, split.source || '', split.account || '', split.amount, split.notes || '', split.receipt || '', 'Split']);
        });
      } else {
        expanded.push([t.date, t.source, t.account, t.amount, t.notes, t.receipt, '']);
      }
    });
    UI.exportCSV(`moneta-income-${U.todayISO()}.csv`,
      ['Date', 'Source', 'Received into', 'Amount', 'Notes', 'Receipt', 'Split'],
      expanded);
    UI.toast('Income CSV downloaded');
  });

  UI.action('clear-income-filters', () => {
    UI.state.filters.income = { q: '', source: 'all', month: 'all', sort: 'date-desc' };
    UI.refresh();
  });

  /* ================================================================ spending */

  /**
   * Filters and sorts spending entries
   * @returns {Array<object>} Filtered and sorted spending
   */
  function filteredSpending() {
    const f = UI.state.filters.spending;
    const q = f.q.toLowerCase();
    return sortEntries(S.get().spending.filter((t) => {
      if (f.category !== 'all' && t.category !== f.category) return false;
      if (f.group !== 'all' && S.groupFor(t.category) !== f.group) return false;
      if (f.month !== 'all' && t.date.slice(0, 7) !== f.month) return false;
      if (q && ![t.category, t.paidTo, t.account, t.notes, t.receipt, t.date, t.amount, U.fmtMoney(t.amount)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    }), f.sort);
  }

  /**
   * Creates spending table row HTML
   * @param {object} t - Spending entry
   * @returns {string} Row HTML
   */
  function spendingRow(t) {
    const group = S.groupFor(t.category);
    const state = S.assetState(t);
    const asset = state === 'Owned' ? PH.badge('Asset', 'teal')
      : state === 'Sold' ? PH.badge('Sold', 'gray') : '<span class="muted">—</span>';
    const origin = t.auto
      ? PH.badge('from loan', 'purple', 'Written by a loan — edit the loan to change it')
      : '';
    const receipt = t.receipt ? `<button class="btn ghost sm receipt-badge" title="Receipt: ${U.esc(t.receipt)}">${I('receipt', 14)} ${U.shorten(t.receipt, 20)}</button>` : '';
    return `<tr data-entity-id="${U.esc(t.id)}" data-category="${U.esc(t.category)}">
      <td>${PH.dateCell(t.date)}</td>
      <td><div class="cell-main">${U.esc(t.category)} ${origin}</div><div class="cell-sub">${U.esc(group)}</div></td>
      <td>${t.paidTo ? U.esc(t.paidTo) : '—'}</td>
      <td>${t.account ? U.esc(t.account) : '—'}</td>
      <td class="num amount-neg">−${money(t.amount)}</td>
      <td>${asset}</td>
      <td class="receipt-cell">${receipt}</td>
      <td>${t.auto
        ? `<span class="muted small" title="Written by a loan — edit the loan to change it">from loan</span>`
        : PH.rowActions('spending', t.id, { duplicate: true })}</td>
    </tr>`;
  }

  /**
   * Renders spending rows with grouping and totals
   */
  function renderSpendingRows() {
    const rows = filteredSpending();
    const body = document.getElementById('spendingRows');
    const foot = document.getElementById('spendingFooter');
    if (!body) return;
    const sort = (UI.state.filters.spending.sort || 'date-desc');
    const groups = groupByMonth(rows);
    body.innerHTML = rows.length
      ? (sort.indexOf('date') === 0
        ? (sort === 'date-asc' ? groups.slice().reverse() : groups).map((g) => monthSection(g, spendingRow)).join('')
        : rows.map(spendingRow).join(''))
      : PH.tableEmpty(8, 'No spending matches these filters', 'Try clearing the search or choosing another category.', '<button class="btn ghost sm" data-action="clear-spending-filters">Clear filters</button>');
    const total = U.sum(rows, (t) => t.amount);
    if (foot) foot.innerHTML = `<span>Showing <strong>${rows.length}</strong> of ${S.get().spending.length} entries in <strong>${groups.length}</strong> months</span><span>Total <strong>${money(total)}</strong></span>`;
    body.querySelectorAll('.month-toggle').forEach((btn) => btn.addEventListener('click', () => {
      const open = btn.classList.toggle('collapsed');
      let row = btn.closest('tr').nextElementSibling;
      while (row && !row.classList.contains('month-band')) {
        row.style.display = open ? 'none' : '';
        row = row.nextElementSibling;
      }
    }));
  }

  /**
   * Spending page with search, filter, and sort
   * @returns {object} Page render result
   */
  M.Pages.spending = function () {
    const s = S.get();
    const all = s.spending;
    const cur = S.monthlyStats(U.currentMonthKey());
    const year = U.currentMonthKey().slice(0, 4);
    const yearTotal = U.sum(all.filter((t) => t.date.slice(0, 4) === year), (t) => t.amount);
    const f = UI.state.filters.spending;
    const deepCategory = ((UI.state.query || {}).category) || '';
    if (deepCategory && (s.config.categories || []).some((c) => c.name === deepCategory)) f.category = deepCategory;

    const html = `
      ${UI.pageHead({
        eyebrow: 'MONEY OUT', title: 'Spending',
        subtitle: 'Everything you spend or send out — the group fills itself from the category.',
        actions: `<button class="btn ghost" data-action="export-spending">${I('download', 16)} CSV</button>
          <button class="btn primary" data-action="add-spending">${I('plus', 16)} Add spending</button>`,
      })}
      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Total spent', value: money(U.sum(all, (t) => t.amount)), icon: 'spending', tone: 'navy', dark: true, foot: `<span class="kpi-sub">${all.length} entries logged</span>` })}
        ${UI.kpi({ label: 'This month', value: money(cur.spending), icon: 'calendarDays', tone: 'orange', foot: `<span class="kpi-sub">${U.monthLabel(U.currentMonthKey())}</span>` })}
        ${UI.kpi({ label: 'This year', value: money(yearTotal), icon: 'yearly', tone: 'teal', foot: `<span class="kpi-sub">${year} to date</span>` })}
        ${UI.kpi({ label: 'Average entry', value: money(all.length ? U.sum(all, (t) => t.amount) / all.length : 0), icon: 'wallet', tone: 'purple', foot: `<span class="kpi-sub">Across all spending</span>` })}
      </div>
      ${budgetCard(cur, s)}
      ${UI.card({
        title: 'Spending ledger', sub: 'Group and category are applied automatically',
        body: `<div class="table-toolbar">
          <div class="search-box">${I('search', 16)}<input id="spendingSearch" data-search placeholder="Search spending…" value="${U.esc(f.q)}"></div>
          <select class="select" id="spendingCategory">${UI.categoryOptions(f.category, true)}</select>
          <select class="select" id="spendingGroup">${UI.groupOptions(f.group, true)}</select>
          <select class="select" id="spendingMonth">${UI.monthOptions(f.month, true)}</select>
          <select class="select" id="spendingSort" aria-label="Sort">${sortOptions(f.sort)}</select>
          <span class="toolbar-spacer"></span>
          <span class="result-pill" id="spendingCount">${all.length} entries</span>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date</th><th>Category</th><th>Paid to / for</th><th>Paid from</th><th class="num">Amount</th><th>Asset</th><th>Receipt</th><th></th></tr></thead>
          <tbody id="spendingRows"></tbody>
        </table></div>
        <div class="table-foot" id="spendingFooter"></div>`,
      })}
      <div class="callout subtle">
        <span class="callout-icon">${I('info', 18)}</span>
        <div><strong>Categories do the heavy lifting.</strong><p>Pick a category and the group is assigned from Settings. If you flag a purchase as an asset, it also appears on the Assets page and counts toward net worth.</p></div>
      </div>`;

    return {
      html,
      after() {
        /* The budget bars at the top are shortcuts to this page filtered by
           category — bindJumps holds the button guard, so a bar's edit
           pencil opens its editor instead of navigating. */
        UI.bindJumps();
        renderSpendingRows();
        const q = document.getElementById('spendingSearch');
        q.addEventListener('input', () => { UI.setFilter('spending', 'q', q.value); renderSpendingRows(); });
        ['spendingCategory', 'spendingGroup', 'spendingMonth', 'spendingSort'].forEach((id) => {
          const el = document.getElementById(id);
          el.addEventListener('change', () => {
            const key = id === 'spendingCategory' ? 'category' : id === 'spendingGroup' ? 'group' : id === 'spendingSort' ? 'sort' : 'month';
            UI.setFilter('spending', key, el.value);
            renderSpendingRows();
          });
        });
      },
    };
  };

  UI.action('export-spending', () => {
    const s = S.get();
    const rows = s.spending.slice().sort((a, b) => a.date.localeCompare(b.date));
    /* Expand split entries into individual rows, with Split marker */
    const expanded = [];
    rows.forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((split) => {
          expanded.push([t.date, split.category || '', S.groupFor(split.category || 'Other'),
            split.paidTo || '', split.account || '', split.amount, t.assetFlag,
            t.assetValue == null ? '' : t.assetValue, split.notes || '', split.receipt || '', 'Split']);
        });
      } else {
        expanded.push([t.date, t.category, S.groupFor(t.category), t.paidTo, t.account, t.amount,
          t.assetFlag, t.assetValue == null ? '' : t.assetValue, t.notes, t.receipt, '']);
      }
    });
    UI.exportCSV(`moneta-spending-${U.todayISO()}.csv`,
      ['Date', 'Category', 'Group', 'Paid to / for', 'Paid from', 'Amount', 'Asset?', 'Value now', 'Notes', 'Receipt', 'Split'],
      expanded);
    UI.toast('Spending CSV downloaded');
  });

  UI.action('clear-spending-filters', () => {
    UI.state.filters.spending = { q: '', category: 'all', group: 'all', month: 'all', sort: 'date-desc' };
    UI.refresh();
  });

  /* ================================================================= savings */

  /**
   * Creates the "Money by account" card for savings
   * @param {object} s - Store state
   * @returns {object} Card config
   */
  function accountCard(s) {
    /* Your opening balance is assigned to no account, so it is not counted
       here: this is only what entries with an account set moved, in and out.
       Configured accounts keep their Settings order and always show, even
       at zero; names entries use but Settings does not know follow in
       alphabetical order, with the unassigned bucket last. */
    const byAccount = new Map();
    const bucketFor = (name) => {
      if (!byAccount.has(name)) byAccount.set(name, { moneyIn: 0, moneyOut: 0, count: 0 });
      return byAccount.get(name);
    };
    (s.income || []).forEach((t) => {
      const b = bucketFor(String(t.account || '').trim());
      b.moneyIn += Number(t.amount) || 0;
      b.count += 1;
    });
    (s.spending || []).forEach((t) => {
      const b = bucketFor(String(t.account || '').trim());
      b.moneyOut += Number(t.amount) || 0;
      b.count += 1;
    });
    const configured = (s.config.accounts || []).filter((name, i, list) => name && list.indexOf(name) === i);
    const extras = Array.from(byAccount.keys())
      .filter((name) => name && configured.indexOf(name) < 0)
      .sort((a, b) => a.localeCompare(b));
    const ordered = configured.concat(extras);
    if (byAccount.has('')) ordered.push('');
    const rows = ordered.map((name) => {
      const b = byAccount.get(name) || { moneyIn: 0, moneyOut: 0, count: 0 };
      const net = b.moneyIn - b.moneyOut;
      return `<tr>
        <td><div class="cell-main">${U.esc(name || 'Unassigned')}</div></td>
        <td class="num amount-pos">${money(b.moneyIn)}</td>
        <td class="num amount-neg">${money(b.moneyOut)}</td>
        <td class="num ${net >= 0 ? 'amount-pos' : 'amount-neg'}">${net > 0 ? '+' : ''}${money(net)}</td>
        <td class="num">${b.count}</td>
      </tr>`;
    }).join('');

    return UI.card({
      title: 'Money by account',
      sub: 'From entries with an account set. Your opening balance is not assigned to an account.',
      body: rows ? `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Account</th><th class="num">Money in</th><th class="num">Money out</th><th class="num">Net</th><th class="num">Entries</th></tr></thead>
          <tbody>${rows}</tbody></table></div>`
        : `<div class="empty-inline">No accounts set yet. Set one on an entry and it shows up here.</div>`,
    });
  }

  /**
   * Savings page with balance trend and monthly breakdown
   * @returns {object} Page render result
   */
  M.Pages.savings = function () {
    const s = S.get();
    const h = S.health();
    const bd = S.netWorthBreakdown();
    const current = S.monthlyStats(U.currentMonthKey());
    const monthly = S.monthlySeries(12);
    const balances = monthly.map((m) => S.savingsBalance(U.monthEnd(m.key)));
    const opening = Number(s.savings.openingBalance) || 0;
    const totalIn = U.sum(s.income, (t) => t.amount);
    const totalOut = U.sum(s.spending, (t) => t.amount);
    const remaining = S.goalState().remaining;
    /* Goal ETA: what the last three months actually kept, not what the goal
       wishes for. Shown only when that pace would ever arrive. */
    const recentNet = U.sum(monthly.slice(-3), (m) => m.cashNet) / 3;
    const monthsToGoal = remaining > 0 && recentNet > 0 ? Math.ceil(remaining / recentNet) : null;

    const rowHtml = (m) => {
      const bal = S.savingsBalance(U.monthEnd(m.key));
      return `<tr>
        <td><div class="cell-main">${U.monthLabel(m.key, true)}</div><div class="cell-sub">${m.key.slice(0, 4)}</div></td>
        <td class="num amount-pos">${money(m.income)}</td>
        <td class="num amount-neg">${money(m.spending)}</td>
        <td class="num ${m.loansNet >= 0 ? 'amount-pos' : 'amount-neg'}">${m.loansNet ? (m.loansNet > 0 ? '+' : '') + money(m.loansNet) : '—'}</td>
        <td class="num ${m.cashNet >= 0 ? 'amount-pos' : 'amount-neg'}">${m.cashNet >= 0 ? '+' : ''}${money(m.cashNet)}</td>
        <td class="num"><strong>${money(bal)}</strong></td>
        <td class="num">${m.savingsRate == null ? '—' : U.pct(m.savingsRate)}</td>
      </tr>`;
    };
    const tableRows = monthly.slice().reverse().map(rowHtml).join('');

    const html = `
      ${UI.pageHead({
        eyebrow: 'WHAT IS LEFT', title: 'Savings',
        subtitle: 'Fills itself from Income, Spending and Loans — nothing to type here.',
        actions: `<button class="btn ghost" data-action="edit-opening">${I('edit', 16)} Opening balance</button>
          <button class="btn primary" data-action="add-entry">${I('plus', 16)} Add entry</button>`,
      })}
      <section class="savings-hero" data-target="goal">
        <div class="hero-main">
          <p class="hero-eyebrow">SAVINGS BALANCE TODAY</p>
          <div class="hero-value">${money(bd.savings)}</div>
          <div class="hero-tags">
            <span class="hero-tag">${I('trendUp', 14)} ${current.cashNet >= 0 ? '+' : ''}${money(current.cashNet)} this month</span>
            <span class="hero-tag ghost">Opening ${money(opening)} · ${U.fmtDate(s.savings.openingDate, 'short')}</span>
            <span class="hero-tag ghost">${I('target', 14)} ${monthsToGoal == null ? 'Goal pace not set yet' : 'About ' + monthsToGoal + ' month' + (monthsToGoal === 1 ? '' : 's') + ' to your goal at this pace'}</span>
          </div>
        </div>
        <div class="hero-side">
          <div class="hero-stat"><span>Net worth</span><strong>${money(bd.total)}</strong></div>
          <div class="hero-stat"><span>Goal progress</span><strong>${h.goalProgress == null ? '—' : U.pct(h.goalProgress)}</strong>${UI.progress(h.goalProgress || 0, 'light')}</div>
        </div>
      </section>

      <div class="kpi-grid four">
        ${UI.kpi({ label: 'Opening balance', value: money(opening), icon: 'wallet', tone: 'navy', foot: `<span class="kpi-sub">Set on ${U.fmtDate(s.savings.openingDate, 'short')}</span>` })}
        ${UI.kpi({ label: 'Total money in', value: money(totalIn), icon: 'income', tone: 'green', foot: `<span class="kpi-sub">All income entries</span>` })}
        ${UI.kpi({ label: 'Total money out', value: money(totalOut), icon: 'spending', tone: 'orange', foot: `<span class="kpi-sub">All spending entries</span>` })}
        ${UI.kpi({ label: 'Goal remaining', value: money(remaining), icon: 'target', tone: 'purple', foot: `${UI.progress(h.goalProgress || 0, 'purple')}<span class="kpi-sub">${h.goalProgress == null ? 'Set a goal in Settings' : U.pct(h.goalProgress) + ' of goal · savings only'}</span>` })}
      </div>

      ${accountCard(s)}

      ${UI.card({
        title: 'Savings balance trend', sub: 'End-of-month balance over the last 12 months',
        actions: `<span class="card-pill">${I('lineChart', 14)} Automatic</span>`,
        body: `<div class="chart-wrap tall" id="savingsChart"></div>`,
      })}

      ${UI.card({
        title: 'Month by month', sub: 'How each month changed your savings',
        actions: `<div class="search-box">${I('search', 16)}<input id="savingsSearch" data-search placeholder="Search a month…" value="${U.esc(UI.state.filters.savings.q)}"></div>`,
        body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Month</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Loans (net)</th><th class="num">Change</th><th class="num">Balance</th><th class="num">Savings rate</th></tr></thead>
          <tbody id="savingsRows">${tableRows}</tbody>
        </table></div>`,
      })}

      <div class="callout">
        <span class="callout-icon">${I('sparkles', 18)}</span>
        <div><strong>How this balance is calculated.</strong><p>Opening balance + income after the opening date − spending after the opening date + money borrowed − money repaid. Loans you lent reduce savings; repayments to you add it back. Change the opening balance once and the whole page recalculates.</p></div>
      </div>`;

    return {
      html,
      after() {
        const paintRows = () => {
          const body = document.getElementById('savingsRows');
          if (!body) return;
          const q = (UI.state.filters.savings.q || '').trim().toLowerCase();
          const rows = q
            ? monthly.filter((m) => (U.monthLabel(m.key, true) + ' ' + m.key).toLowerCase().includes(q))
            : monthly;
          body.innerHTML = rows.slice().reverse().map(rowHtml).join('');
        };

        const search = document.getElementById('savingsSearch');
        if (search) {
          search.addEventListener('input', () => {
            UI.setFilter('savings', 'q', search.value);
            paintRows();
          });
        }
        C.lineChart(document.getElementById('savingsChart'), {
          labels: monthly.map((m) => U.monthShort(m.key)),
          series: [{ name: 'Savings balance', values: balances, color: C.P.teal }],
          format: (v) => U.fmtCompact(v),
          height: 320,
        });
      },
    };
  };
})(window.M);