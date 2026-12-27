/* Moneta — select a few rows, see what they add up to.

   Any table in the app gains a checkbox per row. Tick a handful and a bar
   slides in with the running total; "Analyse" then opens a panel that totals
   them, breaks them down, and draws whatever chart suits — bar, line, pie,
   horizontal bars — over just the rows that were ticked. Nothing is changed;
   it is a read-only view of a selection. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  /* Which collection each page shows, and how a row is labelled and valued. */
  const SOURCES = {
    income: {
      label: 'Income',
      amount: (t) => Number(t.amount) || 0,
      group: (t) => t.source || 'Unspecified',
      date: (t) => t.date,
      action: 'edit-income',
    },
    spending: {
      label: 'Spending',
      amount: (t) => Number(t.amount) || 0,
      group: (t) => t.category || 'Uncategorised',
      date: (t) => t.date,
      action: 'edit-spending',
    },
    loans: {
      label: 'Loans',
      amount: (t) => Number(t.balance != null ? t.balance : t.amount) || 0,
      group: (t) => t.person || 'Unnamed',
      date: (t) => t.date,
      action: 'edit-loan',
    },
    assets: {
      label: 'Assets',
      amount: (t) => Number(t.value != null ? t.value : t.cost) || 0,
      group: (t) => t.category || 'Uncategorised',
      date: (t) => t.date,
      action: 'edit-asset',
    },
  };

  /* selection: { page: Map of id -> row }.
     A snapshot of the row is kept rather than only its id, because some pages
     show a derived list (assets are assembled from spending) whose rows are not
     the same objects as the stored collection. The analysis is read-only, so a
     snapshot taken at tick time is exactly what should be analysed. */
  const selected = {};
  let bar = null;

  function all() { return Object.keys(SOURCES); }
  function page() {
    const route = M.UI && M.UI.state ? M.UI.state.route : '';
    return SOURCES[route] ? route : null;
  }
  function ids(p) { return selected[p] || (selected[p] = new Map()); }
  function has(p, id) { return ids(p).has(id); }
  function clear(p) { if (p) selected[p] = new Map(); }

  /* Resolve the row for a checkbox straight from the page's own data, so the
     snapshot is the thing the reader actually ticked. */
  function rowFor(p, tr) {
    const state = S.get();
    if (!state) return null;
    const list = state[p] || [];
    const btn = tr.querySelector(`[data-action="${SOURCES[p].action}"]`);
    const id = btn ? btn.dataset.id : null;
    if (!id) return null;
    return list.find((r) => r.id === id) || null;
  }

  function toggle(p, id, row, on) {
    const map = ids(p);
    if (on) map.set(id, row || { id }); else map.delete(id);
    paintBar();
    return map.size;
  }

  function count(p) { return ids(p).size; }

  /* The ticked rows, straight from the snapshot. */
  function rowsFor(p) {
    const map = ids(p);
    if (!map || !map.size) return [];
    return Array.from(map.values()).filter((r) => r && typeof r === 'object');
  }

  /* One-line description of a row, for the analysis table and its export. */
  function labelOf(p2, r) {
    if (p2 === 'income') return r.source || '—';
    if (p2 === 'spending') return `${r.category || '—'}${r.paidTo ? ' · ' + r.paidTo : ''}`;
    if (p2 === 'loans') return `${r.person || '—'} · ${r.type || ''}`;
    if (p2 === 'payroll') return r.employeeName || '—';
    return `${r.item || '—'}${r.category ? ' · ' + r.category : ''}`;
  }

  /* ------------------------------------------------------------ the rows */
  /* Added after a page renders, so no row renderer has to know about this. */
  function decorate(root) {
    const p = page();
    if (!p || !root) return;
    const spec = SOURCES[p];
    root.querySelectorAll('tbody tr').forEach((tr) => {
      if (tr.classList.contains('month-band') || tr.dataset.selBound) return;
      const btn = tr.querySelector(`[data-action="${spec.action}"]`);
      if (!btn) return;                      /* a totals row or an empty state */
      const id = btn.dataset.id;
      if (!id) return;
      tr.dataset.rowId = id;
      tr.dataset.selBound = '1';

      const cell = document.createElement('td');
      cell.className = 'sel-cell';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'sel-box';
      box.checked = has(p, id);
      box.setAttribute('aria-label', 'Select this row');
      /* The row the checkbox represents is captured now, while the page that
         drew it is still in front of us. */
      const row = rowFor(p, tr);
      box.addEventListener('change', () => toggle(p, id, row, box.checked));
      cell.appendChild(box);
      tr.insertBefore(cell, tr.firstChild);
    });
    paintBar();
  }

  /* --------------------------------------------------------- the mini bar */
  function paintBar() {
    const p = page();
    const n = p ? count(p) : 0;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'sel-bar';
      bar.innerHTML = `
        <span class="sel-count" id="selCount"></span>
        <span class="sel-total" id="selTotal"></span>
        <span class="sel-actions">
          <button class="btn ghost sm" data-action="sel-clear">Clear</button>
          <button class="btn primary sm" data-action="sel-analyse">Analyse</button>
        </span>`;
      document.body.appendChild(bar);
    }
    bar.hidden = !n;
    if (!n) return;
    const rows = rowsFor(p);
    const total = U.sum(rows, (r) => spec(p).amount(r));
    bar.querySelector('#selCount').textContent = `${n} selected`;
    bar.querySelector('#selTotal').textContent = U.fmtMoney(total);
  }

  function spec(p) { return SOURCES[p]; }

  /* ---------------------------------------------------------------- open */
  const KINDS = [
    { id: 'bar', name: 'Bar', icon: 'yearly' },
    { id: 'line', name: 'Line', icon: 'lineChart' },
    { id: 'pie', name: 'Pie', icon: 'pieChart' },
    { id: 'hbar', name: 'Ranked bars', icon: 'layers' },
    { id: 'combo', name: 'Bars + line', icon: 'trendUp' },
  ];

  /* Correlation analysis between income and spending */
  function analyzeCorrelation(rows, sp) {
    if (!rows.length) return null;
    const months = {};
    rows.forEach((r) => {
      const key = String(sp.date(r) || '').slice(0, 7);
      if (!key) return;
      if (!months[key]) months[key] = { income: 0, spending: 0 };
      if (sp === SOURCES.income) months[key].income += sp.amount(r);
      if (sp === SOURCES.spending) months[key].spending += Math.abs(sp.amount(r));
    });
    const keys = Object.keys(months).sort();
    if (keys.length < 2) return null;
    const incomeVals = keys.map((k) => months[k].income);
    const spendingVals = keys.map((k) => months[k].spending);
    return correlation(incomeVals, spendingVals);
  }

  /* Find similar entries by amount range */
  function findSimilar(rows, sp, currentRow, tolerance = 0.1) {
    const amount = sp.amount(currentRow);
    return rows.filter((r) => r !== currentRow && Math.abs(sp.amount(r) - amount) / Math.max(amount, 1) < tolerance);
  }

  /* Build time series data for line chart with receipt markers */
  function buildTimeSeries(rows, sp) {
    const monthly = {};
    rows.forEach((r) => {
      const key = String(sp.date(r) || '').slice(0, 7);
      if (!key) return;
      if (!monthly[key]) monthly[key] = { value: 0, receipts: [] };
      monthly[key].value += sp.amount(r);
      if (r.receipt) monthly[key].receipts.push(r.receipt);
    });
    const keys = Object.keys(monthly).sort();
    return {
      labels: keys,
      values: keys.map((k) => monthly[k].value),
      receipts: keys.map((k, i) => ({
        month: k,
        hasReceipt: monthly[k].receipts.length > 0,
        count: monthly[k].receipts.length
      })),
    };
  }

  /* Receipt-aware time series labels */
  function timeLabels(rows, sp) {
    const dates = new Set(rows.map((r) => r.date).sort());
    return Array.from(dates);
  }

  /* Calculate correlation coefficient between two sets of values */
  function correlation(x, y) {
    if (!x.length || !y.length || x.length !== y.length) return null;
    const n = x.length;
    const meanX = U.sum(x) / n;
    const meanY = U.sum(y) / n;
    let numerator = 0, denX = 0, denY = 0;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - meanX;
      const dy = y[i] - meanY;
      numerator += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    const denom = Math.sqrt(denX * denY);
    return denom > 0 ? numerator / denom : 0;
  }

  /* Generate simple forecast based on recent trend */
  function forecast(rows, sp, months = 3) {
    const monthly = {};
    rows.forEach((r) => {
      const key = String(sp.date(r) || '').slice(0, 7);
      if (!key) return;
      monthly[key] = (monthly[key] || 0) + sp.amount(r);
    });
    const sorted = Object.keys(monthly).sort().slice(-6);
    if (sorted.length < 2) return null;
    const recent = sorted.map((k) => monthly[k]);
    const avgChange = (recent[recent.length - 1] - recent[0]) / (recent.length - 1);
    const lastVal = recent[recent.length - 1];
    const forecast = [];
    const baseDate = sorted[sorted.length - 1];
    for (let i = 1; i <= months; i++) {
      const y = baseDate.slice(0, 4);
      const m = parseInt(baseDate.slice(5, 7), 10) + i;
      forecast.push({ month: `${y}-${String(m).padStart(2, '0')}`, value: lastVal + avgChange * i });
    }
    return { forecast, trend: avgChange, confidence: sorted.length / 12 };
  }

  function open() {
    const p = page();
    if (!p) return;
    const rows = rowsFor(p);
    if (!rows.length) { M.UI.toast('Tick a few rows first', 'info'); return; }
    const sp = spec(p);
    const total = U.sum(rows, (r) => sp.amount(r));
    const dims = dimensions(p, rows);
    const amounts = rows.map((r) => sp.amount(r));
    const forecastInfo = forecast(rows, sp, 3);
    const receiptCount = rows.filter((r) => r.receipt).length;
    const stdDev = Math.sqrt(amounts.reduce((s, v, i, arr) => s + Math.pow(v - total / rows.length, 2), 0) / rows.length);
    const cv = rows.length > 0 && total > 0 ? (stdDev / Math.abs(total)) * 100 : 0;

    M.UI.openModal({
      title: `Analyse ${rows.length} ${sp.label.toLowerCase()} ${rows.length === 1 ? 'row' : 'rows'}`,
      sub: 'A read-only view of exactly what you ticked.',
      size: 'modal-lg',
      className: 'analysis-modal',
      body: `
        <div class="analysis-head">
          <div class="analysis-total">
            <span class="analysis-total-label">Total</span>
            <strong>${U.fmtMoney(total)}</strong>
          </div>
          <div class="analysis-stats">
            <div><span>Rows</span><strong>${rows.length}</strong></div>
            <div><span>Receipts</span><strong>${receiptCount}</strong></div>
            <div><span>${receiptCount === rows.length ? '100% with' : rows.length - receiptCount + ' without'} receipt${rows.length !== 1 ? 's' : ''}</div>
            <div><span>Average</span><strong>${U.fmtMoney(rows.length ? total / rows.length : 0)}</strong></div>
            <div><span>${rows.length > 1 ? stdDev.toFixed(0) : '0'} std dev</span></div>
            <div><span>${rows.length > 1 ? cv.toFixed(1) : '0'}% variat.</span></div>
            <div><span>Largest</span><strong>${U.fmtMoney(Math.max.apply(null, amounts.concat([0])))}</strong></div>
            <div><span>Smallest</span><strong>${U.fmtMoney(Math.min.apply(null, amounts.concat([Number.MAX_SAFE_INTEGER])))}</strong></div>
            ${forecastInfo ? `<div><span>Prediction</span><strong>${forecastInfo.trend > 0 ? '+' : ''}${U.fmtMoney(forecastInfo.trend)}/mo</strong></div>` : ''}
          </div>
        </div>

        <div class="analysis-controls">
          <div class="sound-pills" id="analysisKinds">
            ${KINDS.map((k) => `<button type="button" class="sound-pill${k.id === 'pie' ? ' on' : ''}" data-kind="${k.id}">${M.Icon(k.icon, 13)} ${k.name}</button>`).join('')}
          </div>
          <div class="field">
            <label>Group by</label>
            <select class="input" id="analysisDim">${dims.map((d) => `<option value="${U.esc(d.key)}">${U.esc(d.name)}</option>`).join('')}</select>
          </div>
        </div>

        <div class="analysis-chart card" id="analysisChart"></div>
        <div class="analysis-legend card" id="analysisLegend"></div>

        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Breakdown</th><th class="num">Rows</th><th class="num">Total</th><th class="num">Share</th></tr></thead>
          <tbody id="analysisTable"></tbody>
        </table></div>

        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date</th><th>Detail</th><th class="num">Amount</th><th>Receipt</th></tr></thead>
          <tbody id="analysisRows"></tbody>
        </table></div>
      `,
      footer: `<button class="btn ghost" data-action="close-modal">Close</button>
        <button class="btn ghost" data-action="analysis-export">${M.Icon('download', 15)} Export this selection</button>`,
      onMount(modal) { bindAnalysis(modal, p, rows); },
    });
  }

  /* The dimensions a selection can be grouped by. */
  function dimensions(p, rows) {
    const sp = spec(p);
    const dims = [{ key: 'group', name: groupName(p) }, { key: 'month', name: 'Month' }];
    if (rows.some((r) => sp.date(r))) dims.push({ key: 'date', name: 'Date' });
    return dims;
  }

  function groupName(p) {
    return { income: 'Source', spending: 'Category', loans: 'Person', assets: 'Category' }[p] || 'Group';
  }

  /* ------------------------------------------------------------- drawing */
  function bindAnalysis(modal, p, rows) {
    const sp = spec(p);
    let kind = 'pie';
    let dim = 'group';

    const chart = modal.querySelector('#analysisChart');
    const legend = modal.querySelector('#analysisLegend');
    const table = modal.querySelector('#analysisTable');
    const rowsBody = modal.querySelector('#analysisRows');

    function groups() {
      const out = {};
      rows.forEach((r) => {
        let key;
        if (dim === 'month') key = String(sp.date(r) || '').slice(0, 7) || 'Undated';
        else if (dim === 'date') key = String(sp.date(r) || '') || 'Undated';
        else key = sp.group(r);
        if (!key) key = 'Unspecified';
        if (!out[key]) out[key] = { name: key, value: 0, count: 0 };
        out[key].value += sp.amount(r);
        out[key].count += 1;
      });
      return Object.keys(out).map((k) => out[k]).sort((a, b) => b.value - a.value);
    }

    function draw() {
      const data = groups();
      const total = U.sum(data, (d) => d.value) || 1;

      /* ---- the rows table -------------------------------------------- */
      const label = dim === 'month' ? 'Month' : (dim === 'date' ? 'Date' : groupName(p));
      rowsBody.innerHTML = rows.slice().sort((a, b) => String(sp.date(b)).localeCompare(String(sp.date(a)))).map((r) => `<tr>
        <td><div class="cell-main">${U.fmtDate(sp.date(r), 'short')}</div></td>
        <td><div class="cell-main">${U.esc(labelOf(p, r))}</div></td>
        <td class="num">${U.fmtMoney(sp.amount(r))}</td>
        <td>${r.receipt ? `<button class="btn ghost sm receipt-badge" title="Receipt: ${U.esc(r.receipt)}">${M.Icon('receipt', 14)} ${U.shorten(r.receipt, 20)}</button>` : '—'}</td>
      </tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing selected</td></tr>';

      if (!data.length) { chart.innerHTML = ''; legend.innerHTML = ''; table.innerHTML = ''; return; }

      const labels = data.map((d) => d.name);
      const values = data.map((d) => d.value);

      /* ---- the chart ------------------------------------------------- */
      const holder = () => { const h = document.createElement('div'); chart.innerHTML = ''; chart.appendChild(h); return h; };

      if (kind === 'pie') {
        const h = holder();
        h.className = 'analysis-donut';
        M.Charts.donutChart(h, {
          segments: data.map((d) => ({ name: d.name, value: d.value })),
          label: U.fmtMoney(total), size: 260,
        });
        legend.innerHTML = M.Charts.donutLegend
          ? M.Charts.donutLegend(data.map((d) => ({ name: d.name, value: d.value })))
          : data.map((d) => `<span>${U.esc(d.name)}</span>`).join('');
      } else if (kind === 'bar') {
        const holder = document.createElement('div');
        chart.innerHTML = '';
        chart.appendChild(holder);
        M.Charts.barChart(holder, { labels, series: [{ name: sp.label, values }], height: 260 });
        legend.innerHTML = '';
      } else if (kind === 'line') {
        const holder = document.createElement('div');
        chart.innerHTML = '';
        chart.appendChild(holder);
        M.Charts.lineChart(holder, { labels, series: [{ name: sp.label, values }], height: 260 });
        legend.innerHTML = '';
      } else if (kind === 'hbar') {
        const holder = document.createElement('div');
        chart.innerHTML = '';
        chart.appendChild(holder);
        M.Charts.hBarList(holder, data.map((d) => ({ name: d.name, value: d.value })));
        legend.innerHTML = '';
      } else if (kind === 'combo') {
        const holder = document.createElement('div');
        chart.innerHTML = '';
        chart.appendChild(holder);
        M.Charts.comboChart(holder, {
          labels,
          bars: { name: 'Total', values },
          line: { name: 'Running', values: values.map((_, i) => U.sum(values.slice(0, i + 1), (v) => v)) },
          height: 260,
        });
        legend.innerHTML = '';
      }

      /* ---- the breakdown table -------------------------------------- */
      table.innerHTML = data.map((d) => `<tr>
        <td><div class="cell-main">${U.esc(d.name)}</div></td>
        <td class="num">${d.count}</td>
        <td class="num">${U.fmtMoney(d.value)}</td>
        <td class="num">${U.pct(d.value / total)}</td>
      </tr>`).join('');
    }

    modal.querySelectorAll('#analysisKinds [data-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        kind = btn.dataset.kind;
        modal.querySelectorAll('#analysisKinds [data-kind]').forEach((b) => b.classList.remove('on'));
        btn.classList.add('on');
        draw();
      });
    });
    modal.querySelector('#analysisDim').addEventListener('change', (e) => { dim = e.target.value; draw(); });

    draw();
  }

  /* ------------------------------------------------------------------ wire */
  function init() {
    if (M.UI && M.UI.action) {
      M.UI.action('sel-analyse', () => open());
      M.UI.action('sel-clear', () => { const p = page(); clear(p); paintBar(); if (M.UI) M.UI.refresh(); });
      M.UI.action('analysis-export', () => {
        const p = page();
        const rows = rowsFor(p);
        if (!rows.length) return;
        const sp = spec(p);
        const out = [['Date', 'Detail', 'Amount', 'Receipt']];
        rows.forEach((r) => out.push([U.fmtDate(sp.date(r), 'short'), labelOf(p, r), sp.amount(r), r.receipt || '']));
        if (M.UI && M.UI.exportRows) M.UI.exportRows(`selection-${p}.csv`, out);
      });
    }
  }

  M.Analysis = { decorate, open, toggle, clear, count, rowsFor, init, SOURCES, correlation };
})(window.M);