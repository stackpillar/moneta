/* Moneta — the whole ledger as one Excel workbook.

   Every section becomes its own tab, in the order a person actually thinks
   about their money. Numbers land as numbers and dates as dates, so totals and
   pivots work the moment the file opens. This is the counterpart to the import:
   it is the app's own workbook, on demand, offline. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  /* One tab: a name, a header row, and the body rows. */
  function sheet(name, columns, rows) {
    return { name, columns, rows };
  }

  function money(n) { return U.fmtMoney(n, { decimals: 2 }); }

  function build(state) {
    const s = state || S.get();
    if (!s) return [];

    const cfg = s.config || {};
    const monthKey = U.currentMonthKey();
    const month = S.monthlyStats(monthKey, s);
    const loans = S.loansSummary(s);
    const bd = S.netWorthBreakdown(s);

    const tabs = [];

    /* A summary tab, so the workbook opens on the answer, not the detail. */
    tabs.push(sheet('Summary', ['Measure', 'Value'], [
      ['Net worth', money(bd.total)],
      ['Savings balance', money(bd.savings)],
      ['Assets', money(bd.assets)],
      ['Owed to me', money(loans.owedToMe)],
      ['I owe', money(loans.iOwe)],
      ['Goal', cfg.goal ? money(cfg.goal) : '—'],
      /* The goal counts savings only: assets and loans are net worth, and are
         listed above for context, but they never decide this number. */
      ['Saved toward goal', money(bd.savings)],
      ['Progress to goal', cfg.goal ? U.pct(U.clamp(bd.savings / cfg.goal, 0, 1), 1) : '—'],
      ['Goal counts', 'Savings only (assets and loans excluded)'],
      ['Currency', cfg.currency || ''],
      [`Income · ${U.monthLabel(monthKey)}`, money(month.income)],
      [`Spending · ${U.monthLabel(monthKey)}`, money(month.spending)],
      ['Generated', U.fmtDate(U.todayISO(), 'medium')],
    ]));

    tabs.push(sheet('Income', ['Date', 'Amount', 'Source', 'Account', 'Notes'],
      s.income.map((t) => [t.date, Number(t.amount) || 0, t.source || '', t.account || '', t.notes || ''])));

    tabs.push(sheet('Spending', ['Date', 'Amount', 'Category', 'Paid to / for', 'Account', 'Asset', 'Notes'],
      s.spending.map((t) => [
        t.date, Number(t.amount) || 0, t.category || '', t.paidTo || '',
        t.account || '', t.assetFlag || '', t.notes || '',
      ])));

    tabs.push(sheet('Loans', ['Date', 'Person', 'Type', 'Amount', 'Fee', 'Total', 'Repaid', 'Balance', 'Due', 'Status', 'Notes'],
      loans.rows.map((l) => [
        l.date, l.person || '', l.type || '', Number(l.amount) || 0, Number(l.fee) || 0,
        Number(l.total) || 0, Number(l.repaid) || 0, Number(l.balance) || 0,
        l.dueDate || '', l.status || '', l.notes || '',
      ])));

    tabs.push(sheet('Assets', ['Date', 'Item', 'Category', 'Cost', 'Value now', 'Status', 'Notes'],
      (s.assets || []).map((a) => [
        a.date, a.item || '', a.category || '', Number(a.cost) || 0,
        Number(a.value != null ? a.value : a.cost) || 0, a.status || '', a.notes || '',
      ])));

    tabs.push(sheet('Savings', ['Month', 'Income', 'Spending', 'Loans net', 'Change', 'Balance', 'Savings rate'],
      S.monthlySeries(12).map((m) => [
        m.key, Number(m.income) || 0, Number(m.spending) || 0, Number(m.loansNet) || 0,
        Number(m.cashNet) || 0, Number(S.savingsBalance(U.monthEnd(m.key)) || 0),
        m.savingsRate == null ? '' : U.pct(m.savingsRate, 1),
      ])));

    tabs.push(sheet('Monthly', ['Month', 'Income', 'Spending', 'Net', 'Savings rate'],
      S.monthlySeries(24).map((m) => [
        m.key, Number(m.income) || 0, Number(m.spending) || 0, Number(m.net) || 0,
        m.savingsRate == null ? '' : U.pct(m.savingsRate, 1),
      ])));

    /* Projects, each sheet on its own tab with its own column names. */
    (s.projects || []).forEach((p) => {
      tabs.push(sheet(
        (p.name || 'Sheet').slice(0, 28),
        (p.columns || []).map((c) => c.name),
        (p.rows || []).map((row) => row.map((v, i) => {
          const type = (p.columns || [])[i] ? p.columns[i].type : 'text';
          if (type === 'amount' || type === 'number') {
            const n = Number(v);
            return isFinite(n) ? n : (v == null ? '' : String(v));
          }
          return v == null ? '' : String(v);
        })),
      ));
    });

    tabs.push(sheet('Setup', ['Item', 'Value'], [
      ['Account', M.Auth && M.Auth.current ? M.Auth.current() : ''],
      ['Name', cfg.name || ''],
      ['Currency', cfg.currency || ''],
      ['Tracking from', cfg.trackingStart || ''],
      ['Grace days', String(cfg.graceDays || 0)],
      ['Monthly essentials', cfg.essentials ? money(cfg.essentials) : '—'],
      ['Savings goal', cfg.goal ? money(cfg.goal) : '—'],
      ['Income sources', (cfg.incomeSources || []).join(', ')],
      ['Accounts', (cfg.accounts || []).join(', ')],
      ['Categories', (cfg.categories || []).map((c) => c.name).join(', ')],
      ['Groups', (cfg.groups || []).join(', ')],
    ]));

    return tabs;
  }

  /* Column letters for A..Z, AA.. and so on. */
  function colName(index) {
    let n = index + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  /* Renders the tabs as SpreadsheetML, which Excel opens as a real workbook. */
  function toXML(tabs) {
    const styleFor = (index, type) => {
      if (type === 'date') return ' ss:StyleID="DateCell"';
      if (type === 'number' || type === 'amount') return ' ss:StyleID="NumberCell"';
      return '';
    };
    const sheetsXml = tabs.map((tab) => {
      const head = (tab.columns || []).map((c, i) =>
        `<Cell ss:StyleID="HeadCell"><Data ss:Type="String">${M.U.esc(c)}</Data></Cell>`).join('');
      const body = (tab.rows || []).map((row) => `<Row>${(row || []).map((v, i) => {
        if (v === '' || v == null) return `<Cell ss:StyleID="BlankCell"/>`;
        const numeric = typeof v === 'number' && isFinite(v);
        const dateLike = !numeric && /^\d{4}-\d{2}-\d{2}$/.test(String(v));
        if (numeric || dateLike) {
          return `<Cell${styleFor(i, dateLike ? 'date' : 'number')}><Data ss:Type="${dateLike ? 'Date' : 'Number'}">${M.U.esc(String(v))}</Data></Cell>`;
        }
        return `<Cell><Data ss:Type="String">${M.U.esc(String(v))}</Data></Cell>`;
      }).join('')}</Row>`).join('');
      return `<Worksheet ss:Name="${M.U.esc(tab.name)}"><Table ss:ExpandedColumnCount="${(tab.columns || []).length}">`
        + `<Column ss:Width="110"/>`
        + `<Row ss:StyleID="HeadRow">${head}</Row>${body}`
        + `</Table></Worksheet>`;
    }).join('');

    return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Calibri" ss:Size="11"/></Style>
    <Style ss:ID="HeadCell"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0E9F9A" ss:Pattern="Solid"/></Style>
    <Style ss:ID="HeadRow"><Font ss:Bold="1"/></Style>
    <Style ss:ID="DateCell"><NumberFormat ss:Format="Short Date"/></Style>
    <Style ss:ID="NumberCell"><NumberFormat ss:Format="#,##0.00"/></Style>
    <Style ss:ID="BlankCell"/>
  </Styles>
  ${sheetsXml}
</Workbook>`;
  }

  function download(name) {
    const xml = toXML(build());
    if (M.UI && M.UI.downloadFile) return M.UI.downloadFile(name, xml, 'application/vnd.ms-excel');
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return xml.length;
  }

  M.Workbook = { build, toXML, download, sheet, colName };
})(window.M);