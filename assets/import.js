/* Moneta — spreadsheet import wizard.
   File in, preview out: pick the section, map the columns, drop the ones you
   do not want, then confirm. Excel dates, number formats and thousands
   separators are handled, and anything unrecognised is flagged, not guessed. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  const TARGETS = [
    { id: 'income', label: 'Income', fields: ['date', 'amount', 'source', 'account', 'notes'], sample: 'money coming in' },
    { id: 'spending', label: 'Spending', fields: ['date', 'amount', 'category', 'paidTo', 'account', 'notes', 'assetFlag'], sample: 'money going out' },
    { id: 'loans', label: 'Loans', fields: ['date', 'amount', 'person', 'type', 'dueDate', 'repaid', 'fee', 'notes'], sample: 'money lent or borrowed' },
    { id: 'assets', label: 'Assets', fields: ['date', 'item', 'category', 'cost', 'value', 'status', 'notes'], sample: 'things you own' },
  ];

  let wizard = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------------------------------------------------------- unpivot */
  /* A payroll or savings-group sheet is a matrix: one Name column and one
     column per month. It has no "date" column at all, so the ordinary ledger
     mapping can never work on it. Recognising that shape lets Moneta reshape
     it automatically instead of showing a dead mapping screen. */
  const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
    'august', 'september', 'october', 'november', 'december'];

  function monthIndexOf(label) {
    const t = String(label || '').trim().toLowerCase().replace(/[^a-z]/g, '');
    if (!t) return -1;
    if (MONTH_NAMES.indexOf(t.slice(0, 3)) >= 0) return MONTH_NAMES.indexOf(t.slice(0, 3));
    const full = MONTH_FULL.indexOf(t);
    if (full >= 0) return full;
    /* "Jan-26", "2026-01" and similar. */
    const iso = /(\d{4})-(\d{1,2})/.exec(String(label));
    if (iso) return Number(iso[2]) - 1;
    return -1;
  }

  /* Returns { nameColumn, monthColumns } or null. */
  function detectUnpivot(rows, headerRow) {
    const header = (rows[headerRow] || []).map((c) => String(c || '').trim());
    if (header.length < 3) return null;
    /* The first column must be a name: text, not a month and not a number. */
    if (!header[0] || monthIndexOf(header[0]) >= 0 || /^[\d.,\s-]+$/.test(header[0])) return null;
    const monthColumns = [];
    for (let i = 1; i < header.length; i++) {
      if (monthIndexOf(header[i]) >= 0) monthColumns.push({ column: i, month: monthIndexOf(header[i]), label: header[i] });
    }
    /* At least three month columns, and they must be most of the sheet. */
    if (monthColumns.length < 3) return null;
    if (monthColumns.length < Math.floor((header.length - 1) * 0.7)) return null;
    /* The body must be mostly numbers: a register of amounts. */
    let numbers = 0;
    let values = 0;
    for (let r = headerRow + 1; r < Math.min(rows.length, headerRow + 8); r++) {
      monthColumns.forEach((mc) => {
        const raw = rows[r][mc.column];
        if (raw == null || String(raw).trim() === '') return;
        values += 1;
        if (/^[\d.,\s-]+$/.test(String(raw).trim())) numbers += 1;
      });
    }
    if (!values || numbers / values < 0.6) return null;
    return { nameColumn: 0, monthColumns };
  }

  /* Reshapes the matrix into one row per person per month with an amount. */
  function unpivotRows(sheet, headerRow, plan) {
    const year = Number(wizard.year) || new Date().getFullYear();
    const out = [];
    for (let r = headerRow + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r] || [];
      const who = String(row[plan.nameColumn] || '').trim();
      if (!who) continue;
      plan.monthColumns.forEach((mc) => {
        const raw = String(row[mc.column] == null ? '' : row[mc.column]).trim();
        if (!raw || /^n\/?a$/i.test(raw)) return;
        const amount = U.parseAmount ? U.parseAmount(raw) : Number(String(raw).replace(/[^\d.-]/g, ''));
        if (!amount || isNaN(amount) || amount <= 0) return;
        const date = `${year}-${String(mc.month + 1).padStart(2, '0')}-${String(new Date(year, mc.month + 1, 0).getDate()).padStart(2, '0')}`;
        out.push({ date, person: who, amount, note: `From ${sheet.name} · ${mc.label}` });
      });
    }
    return out;
  }

  const LABELS = {
    date: 'Date', amount: 'Amount', source: 'Income source', account: 'Account / wallet',
    category: 'Category', paidTo: 'Paid to / for', notes: 'Notes', assetFlag: 'Asset flag',
    person: 'Person', type: 'I lent / I borrowed', dueDate: 'Due date', repaid: 'Repaid so far',
    fee: 'Interest / fee', item: 'Item', cost: 'Cost', value: 'Value now', status: 'Status',
  };

  /* Cleans one cell into the shape a field needs. */
  function cleanValue(field, raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) return '';
    switch (field) {
      case 'date':
      case 'dueDate':
      case 'dateRepaid': return toDate(text) || '';
      case 'amount':
      case 'cost':
      case 'value':
      case 'repaid':
      case 'fee': return toNumber(text);
      case 'assetFlag': {
        const t = text.toLowerCase();
        if (t === 'yes' || t === 'y' || t === 'true' || t === '1') return 'Yes';
        if (t === 'sold') return 'Sold';
        if (t === 'no' || t === 'n') return 'No';
        return '';
      }
      case 'type': return /borrow|owe/i.test(text) ? 'I borrowed' : 'I lent';
      case 'status': return /sold/i.test(text) ? 'Sold' : 'Owned';
      default: return text;
    }
  }

  function toDate(text) {
    const already = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (already) return already[0];
    /* Excel serial dates arrive as plain numbers when the column has no date style. */
    if (/^\d+(\.\d+)?$/.test(text)) {
      const serial = Number(text);
      if (serial > 20000 && serial < 80000) {
        const d = new Date(Math.round((serial - 25569) * 86400000));
        if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
      }
    }
    const dmy = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/.exec(text);
    if (dmy) {
      const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      return `${year}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
    }
    const parsed = new Date(text);
    if (!isNaN(parsed.getTime()) && /\d{4}/.test(text)) return parsed.toISOString().slice(0, 10);
    return null;
  }

  function toNumber(text) {
    const negative = /^\(.*\)$/.test(text);
    const cleaned = text.replace(/[^0-9.\-]/g, '');
    const n = parseFloat(cleaned);
    return isFinite(n) ? (negative ? -n : n) : NaN;
  }

  /* ------------------------------------------------------------- the wizard */
  function open() {
    wizard = { step: 'pick', target: null, sheets: [], sheetIndex: 0, headerRow: 0, mapping: [], dropped: new Set(), rows: [], plan: null };
    render();
  }

  /* A re-render while a file is being read must not lose the choice: the
     dialog is rebuilt, so the picked file is remembered and restored. */
  let pendingFile = null;
  function restoreFile() {
    if (!pendingFile) return;
    const input = document.getElementById('importFile');
    if (!input) return;
    try {
      const list = new DataTransfer();
      list.items.add(pendingFile);
      input.files = list.files;
      const name = document.getElementById('importName');
      if (name) { name.hidden = false; name.textContent = pendingFile.name; }
    } catch (e) { /* a restored picker is a courtesy, never a blocker */ }
    pendingFile = null;
  }

  function render() {
    if (!wizard) return;
    const step = wizard.step;
    const body = step === 'pick' ? pickBody()
      : step === 'plan' ? planBody()
        : step === 'map' ? mapBody()
          : step === 'preview' ? previewBody()
            : doneBody();
    M.UI.openModal({
      title: 'Import from a spreadsheet',
      sub: 'Reads your Excel or CSV file, shows you exactly what will be added, then fills it in.',
      size: 'modal-lg',
      className: 'import-modal',
      body,
      footer: importFooter(),
      onMount: bindBody,
      onClose: () => { wizard = null; pendingFile = null; },
    });
    /* The dialog has just been rebuilt: put the chosen file back. */
    restoreFile();
  }

  /* The whole-workbook plan: what was found, and where each sheet will land. */
  function planBody() {
    const rows = wizard.plan.map((p) => {
      const target = TARGETS.find((t) => t.id === p.target);
      return `<tr>
        <td><div class="cell-main">${U.esc(p.sheetName)}</div></td>
        <td><span class="pill pill-teal">${U.esc(target.label)}</span></td>
        <td><div class="cell-num">${p.rows}</div></td>
      </tr>`;
    }).join('');
    const total = wizard.plan.reduce((n, p) => n + p.rows, 0);
    const unmatched = wizard.sheets.length - wizard.plan.length;
    return `<div class="import-plan">
      <p class="form-note">Each sheet below was matched to the part of your ledger it belongs to. Check the list, then import them all at once.</p>
      <div class="data-stats">
        <div><span>Sheets found</span><strong>${wizard.sheets.length}</strong></div>
        <div><span>Sheets to import</span><strong>${wizard.plan.length}</strong></div>
        <div><span>Rows ready</span><strong>${total}</strong></div>
      </div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Sheet in your file</th><th>Goes into</th><th>Rows</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${unmatched > 0 ? `<p class="form-note">${unmatched} sheet${unmatched === 1 ? '' : 's'} in this file ${unmatched === 1 ? 'does' : 'do'} not look like a ledger sheet and will be left alone.</p>` : ''}
      <p class="form-error" id="importError" hidden></p>
    </div>`;
  }

  function pickBody() {
    return `<div class="import-pick">
      <p class="form-note">Choose the file first, then where its rows should go.</p>
      <div class="import-file">
        <label class="import-dropzone" id="importDrop">
          <input type="file" id="importFile" accept=".xlsx,.xls,.csv,.tsv,.txt" hidden>
          <span class="import-drop-icon">${M.Icon('upload', 26)}</span>
          <strong>Drop an Excel or CSV file here</strong>
          <span>or click to browse — .xlsx and .csv</span>
        </label>
        <p class="import-file-name" id="importName" hidden></p>
      </div>
      <div class="import-targets">
        ${TARGETS.map((t) => `<button type="button" class="import-target ${wizard.target === t.id ? 'on' : ''}" data-target="${t.id}">
          <strong>${t.label}</strong><span>${t.sample}</span>
        </button>`).join('')}
      </div>
      <p class="form-error" id="importError" hidden></p>
    </div>`;
  }

  function mapBody() {
    /* A register of people by month: explain the reshape and confirm the year
       rather than showing a column picker that cannot work. */
    if (wizard.unpivot) {
      const plan = wizard.unpivot;
      const sheet = wizard.sheets[wizard.sheetIndex];
      const people = [];
      for (let r = wizard.headerRow + 1; r < sheet.rows.length; r++) {
        const who = String((sheet.rows[r] || [])[plan.nameColumn] || '').trim();
        if (who && people.indexOf(who) < 0) people.push(who);
      }
      const preview = unpivotRows(sheet, wizard.headerRow, plan);
      const shown = preview.slice(0, 5).map((p) => `<tr>
        <td>${U.esc(p.date)}</td><td>${U.esc(p.person)}</td>
        <td class="num">${U.fmtMoney ? U.fmtMoney(p.amount) : p.amount}</td>
      </tr>`).join('');
      return `<div class="import-map">
        <div class="callout">
          <span class="callout-icon">${M.Icon('layers', 18)}</span>
          <div><strong>This is a register of people by month.</strong>
          <p>Moneta found <strong>${people.length} people</strong> across <strong>${plan.monthColumns.length} months</strong>.
          It will turn each name-and-month pair into its own dated row, which is what a ledger needs.</p></div>
        </div>
        <div class="form-grid">
          <div class="field"><label>Which year are these months?</label>
            <input class="input" type="number" id="unpivotYear" min="1990" max="2100" value="${Number(wizard.year) || new Date().getFullYear()}"></div>
          <div class="field"><label>Rows this will create</label>
            <input class="input" value="${preview.length}" disabled></div>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date it becomes</th><th>Person</th><th class="num">Amount</th></tr></thead>
          <tbody>${shown || PH.tableEmpty(3, 'Nothing usable in the grid', 'Check that the amounts are numbers.')}</tbody>
        </table></div>
        <p class="form-note">Each cell becomes one entry on the last day of its month. Blank cells and "NA" are skipped.</p>
        <p class="form-error" id="importError" hidden></p>
      </div>`;
    }
    const sheet = wizard.sheets[wizard.sheetIndex];
    const previewRows = sheet.rows.slice(wizard.headerRow + 1, wizard.headerRow + 4);
    return `<div class="import-map">
      <div class="import-map-head">
        <div class="field">
          <label>Sheet</label>
          <select class="input" id="importSheet">${wizard.sheets.map((s, i) => `<option value="${i}"${i === wizard.sheetIndex ? ' selected' : ''}>${U.esc(s.name)}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>Header row</label>
          <select class="input" id="importHeaderRow">${Array.from({ length: Math.min(12, sheet.rows.length) }, (_, i) => `<option value="${i}"${i === wizard.headerRow ? ' selected' : ''}>Row ${i + 1}${sheet.rows[i] && sheet.rows[i].some((c) => c) ? ' — ' + U.esc(sheet.rows[i].slice(0, 3).filter(Boolean).join(', ')) : ''}</option>`).join('')}</select>
        </div>
      </div>
      <div class="table-wrap"><table class="data-table import-table">
        <thead><tr>
          <th>Column in your file</th><th>Field it fills</th><th>First values</th><th></th>
        </tr></thead>
        <tbody>${sheet.rows[wizard.headerRow].map((header, index) => {
          const dropped = wizard.dropped.has(index);
          const values = previewRows.map((r) => r[index]).filter(Boolean).slice(0, 2).map(U.esc).join(' · ') || '—';
          const chosen = columnMap()[index] || '';
          return `<tr class="${dropped ? 'muted-row' : ''}">
            <td><div class="cell-main">${U.esc(header || `Column ${index + 1}`)}</div></td>
            <td><select class="input" data-map="${index}"${dropped ? ' disabled' : ''}>
              <option value=""${chosen ? '' : ' selected'}>Ignore this column</option>
              ${TARGETS.find((t) => t.id === wizard.target).fields.map((f) => `<option value="${f}"${chosen === f ? ' selected' : ''}>${LABELS[f]}</option>`).join('')}
            </select></td>
            <td><div class="cell-sub">${values}</div></td>
            <td><button type="button" class="icon-btn sm ${dropped ? '' : 'danger'}" data-drop="${index}" title="${dropped ? 'Use this column' : 'Drop this column'}">${M.Icon(dropped ? 'plus' : 'close', 14)}</button></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      <p class="form-error" id="importError" hidden></p>
    </div>`;
  }

  function previewBody() {
    const target = TARGETS.find((t) => t.id === wizard.target);
    const rows = buildRows();
    return `<div class="import-preview">
      <div class="data-stats">
        <div><span>Destination</span><strong>${target.label}</strong></div>
        <div><span>Rows ready</span><strong>${rows.ok.length}</strong></div>
        <div><span>Skipped</span><strong>${rows.bad.length}</strong></div>
        <div><span>New ${target.label === 'Assets' ? 'assets' : 'entries'}</span><strong>${rows.ok.length}</strong></div>
      </div>
      ${rows.bad.length ? `<div class="import-problems">
        <p><strong>${rows.bad.length} row${rows.bad.length === 1 ? '' : 's'} need${rows.bad.length === 1 ? 's' : ''} attention</strong> — they will be skipped unless you fix them in the file.</p>
        <ul>${rows.bad.slice(0, 5).map((r) => `<li>Row ${r.index + 1}: ${U.esc(r.reason)}</li>`).join('')}</ul>
      </div>` : ''}
      <div class="table-wrap"><table class="data-table">
        <thead><tr>${target.fields.map((f) => `<th>${LABELS[f]}</th>`).join('')}</tr></thead>
        <tbody>${rows.ok.slice(0, 8).map((r) => `<tr>${target.fields.map((f) => `<td>${U.esc(String(r.data[f] == null ? '' : r.data[f]))}</td>`).join('')}</tr>`).join('')
          || PH_tableEmpty(target.fields.length)}</tbody>
      </table></div>
      ${rows.ok.length > 8 ? `<div class="table-foot"><span>…and ${rows.ok.length - 8} more</span></div>` : ''}
    </div>`;
  }

  function PH_tableEmpty(cols) {
    return `<tr><td colspan="${cols}" class="table-empty-cell">${M.UI.emptyState({ title: 'Nothing to import', text: 'No rows matched. Check the mapping on the previous step.' })}</td></tr>`;
  }

  function doneBody() {
    const target = TARGETS.find((t) => t.id === wizard.target);
    const added = wizard.added || 0;
    /* A whole workbook reports each sheet, so what landed where is visible. */
    if (wizard.perSheet && wizard.perSheet.length) {
      const lines = wizard.perSheet.map((p) => {
        const t = TARGETS.find((x) => x.id === p.target);
        return `<li><strong>${U.esc(p.name)}</strong> → ${U.esc(t.label)} · ${p.rows} rows</li>`;
      }).join('');
      M.UI.toast(`Imported ${added} rows from ${wizard.perSheet.length} sheets — every total recalculated`);
      return `<div class="import-done">
        <div class="import-done-icon">${M.Icon('check', 30)}</div>
        <h3>${added} rows added</h3>
        <ul class="import-done-list">${lines}</ul>
        <p>Every total, chart and monthly group recalculated the moment they landed. Import another file, or go and look at your numbers.</p>
      </div>`;
    }
    M.UI.toast(`Imported ${added} ${target.label.toLowerCase()} — the dashboard has recalculated`);
    return `<div class="import-done">
      <div class="import-done-icon">${M.Icon('check', 30)}</div>
      <h3>${added} ${target.label.toLowerCase()} added</h3>
      <p>Every total, chart and monthly group recalculated the moment they landed. Import another file, or go and look at your numbers.</p>
    </div>`;
  }

  function importFooter() {
    const back = wizard.step === 'map'
      ? `<button class="btn ghost sm" data-action="import-back">Back</button>`
      : wizard.step === 'plan' ? `<button class="btn ghost sm" data-action="import-back">Choose another file</button>`
        : wizard.step === 'preview' ? `<button class="btn ghost sm" data-action="import-back">Change mapping</button>` : '';
    const primary = wizard.step === 'pick'
      ? `<button class="btn primary sm" data-action="import-read" id="importReadBtn">Read the file</button>`
      : wizard.step === 'plan'
        ? `<button class="btn primary sm" data-action="import-confirm">Import all ${wizard.plan ? wizard.plan.length : 0} sheets</button>`
        : wizard.step === 'map'
          ? `<button class="btn primary sm" data-action="import-preview">${wizard.unpivot ? 'Preview the reshaped rows' : 'Preview ' + TARGETS.find((t) => t.id === wizard.target).label}</button>`
          : wizard.step === 'preview'
            ? `<button class="btn primary sm" data-action="import-confirm">${wizard.unpivot ? 'Add' : 'Import'} ${confirmCount()} rows</button>`
            : `<button class="btn primary sm" data-action="close-modal">Done</button>`;
    return `<div class="import-steps">${['pick', 'plan', 'map', 'preview', 'done'].map((s) => `<span class="${wizard.step === s ? 'on' : ''}"></span>`).join('')}</div>
      <div class="onb-actions">${back}${primary}</div>`;
  }

  function showError(message) {
    const box = document.getElementById('importError');
    if (!box) return;
    box.textContent = message;
    box.hidden = !message;
  }

  function bindBody(modal) {
    const fileInput = modal.querySelector('#importFile');
    const drop = modal.querySelector('#importDrop');
    const targets = modal.querySelectorAll('.import-target');

    targets.forEach((btn) => btn.addEventListener('click', () => {
      wizard.target = btn.dataset.target;
      render();
    }));

    if (fileInput && drop) {
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('over');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
      });
      /* Name the file the moment it is picked, so choosing one is visibly
       acknowledged before the mapping screen appears. */
      fileInput.addEventListener('change', () => {
        const file = fileInput.files[0];
        if (!file) return;
        /* Remember it, so a re-render mid-read cannot lose the choice. */
        pendingFile = file;
        const nameNode = modal.querySelector('#importName');
        if (nameNode) {
          nameNode.hidden = false;
          nameNode.textContent = `Reading ${file.name}…`;
        }
        readFile(file);
      });
    }

    const sheetSelect = modal.querySelector('#importSheet');
    if (sheetSelect) sheetSelect.addEventListener('change', () => {
      wizard.sheetIndex = Number(sheetSelect.value);
      autoMap();
      render();
    });

    const headerSelect = modal.querySelector('#importHeaderRow');
    if (headerSelect) headerSelect.addEventListener('change', () => {
      wizard.headerRow = Number(headerSelect.value);
      autoMap();
      render();
    });

    /* The year decides the dates the register becomes, so it is read live. */
    const yearInput = modal.querySelector('#unpivotYear');
    if (yearInput) {
      wizard.year = Number(yearInput.value) || new Date().getFullYear();
      yearInput.addEventListener('input', () => {
        wizard.year = Number(yearInput.value) || new Date().getFullYear();
        render();
      });
    }

    modal.querySelectorAll('[data-map]').forEach((select) => select.addEventListener('change', () => {
      const index = Number(select.dataset.map);
      const value = select.value;
      /* The mapping is keyed by field name, so remove any field that was
         pointing at this column before setting the new one. */
      Object.keys(wizard.mapping).forEach((field) => {
        if (wizard.mapping[field] === index) delete wizard.mapping[field];
      });
      if (value) wizard.mapping[value] = index;
    }));

    modal.querySelectorAll('[data-drop]').forEach((btn) => btn.addEventListener('click', () => {
      const index = Number(btn.dataset.drop);
      if (wizard.dropped.has(index)) wizard.dropped.delete(index);
      else wizard.dropped.add(index);
      Object.keys(wizard.mapping).forEach((field) => {
        if (wizard.mapping[field] === index) delete wizard.mapping[field];
      });
      render();
    }));

    modal.querySelector('[data-action="import-read"]')?.addEventListener('click', () => readSelected(modal));
    modal.querySelector('[data-action="import-preview"]')?.addEventListener('click', () => {
      const rows = buildRows();
      if (!rows.ok.length) { showError('Nothing mapped yet. Give at least a Date and an Amount column a field.'); return; }
      showError('');
      wizard.step = 'preview';
      render();
    });
    modal.querySelector('[data-action="import-confirm"]')?.addEventListener('click', commit);
    modal.querySelector('[data-action="import-back"]')?.addEventListener('click', () => {
      wizard.step = wizard.step === 'preview' ? 'map'
        : wizard.step === 'plan' ? 'pick' : 'pick';
      render();
    });
  }

  /* Confirm only ever lists rows that actually validate. */
  function confirmCount() {
    try { return buildRows().ok.length; } catch (e) { return 0; }
  }

  async function readFile(file) {
    showError('');
    /* A destination is needed before columns can be mapped; default to the
       most common one and let the owner switch in the next step.
       Deliberately no render() here: rebuilding the modal mid-read would
       destroy the file input this event came from and leave the wizard
       sitting on the first step with the file chosen but nothing shown. */
    if (!wizard.target) wizard.target = 'income';
    try {
      const ab = await file.arrayBuffer();
      const name = file.name.toLowerCase();
      const sheets = name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')
        ? M.Sheets.fromCSV(new TextDecoder().decode(ab))
        : await M.Sheets.fromXLSX(ab);
      if (!sheets.length || !sheets[0].rows.length) throw new Error('That file has no readable rows.');
      wizard.sheets = sheets;
      wizard.fileName = file.name;
      wizard.sheetIndex = 0;
      /* Assume the first row with more than one filled cell is the header. */
      wizard.headerRow = 0;
      const first = sheets[0].rows;
      for (let i = 0; i < Math.min(10, first.length); i++) {
        if (first[i].filter((c) => String(c || '').trim()).length >= 2) { wizard.headerRow = i; break; }
      }
      /* A header row is the first row that reads like labels: several filled cells,
         most of them words rather than numbers. Payroll and ledger sheets often
         open with a title and totals before the real header, so "the first row
         with two filled cells" lands on the data instead. */
      function looksLikeHeader(row) {
        const filled = (row || []).filter((c) => String(c || '').trim());
        if (filled.length < 2) return false;
        const words = filled.filter((c) => {
          const t = String(c).trim();
          if (/^[A-Za-z]/.test(t)) return true;
          if (/^[-+(]?\s*[\d.,\s]+$/.test(t)) return false;
          return /[A-Za-z]/.test(t);
        });
        return words.length >= Math.max(2, Math.ceil(filled.length * 0.6));
      }

      wizard.headerRow = 0;
      for (let i = 0; i < Math.min(12, first.length); i++) {
        if (looksLikeHeader(first[i])) { wizard.headerRow = i; break; }
      }
      if (!looksLikeHeader(first[wizard.headerRow])) {
        for (let i = 0; i < Math.min(12, first.length); i++) {
          if (first[i].filter((c) => String(c || '').trim()).length >= 2) { wizard.headerRow = i; break; }
        }
      }
      autoMap();
      /* A people-by-months register cannot be mapped column-by-column, so it is
         reshaped instead — and the shape is reported, not guessed at. */
      wizard.unpivot = detectUnpivot(sheets[0].rows, wizard.headerRow);
      /* A workbook whose sheets are income, spending and loans is imported in
         one action: each sheet is matched to the part of the ledger it belongs
         to, so the same import never has to be repeated sheet by sheet. */
      const plan = planWorkbook(sheets);
      wizard.plan = plan.length > 1 ? plan : null;
      wizard.step = wizard.plan ? 'plan' : 'map';
      /* One render, at the end: the file is fully read before the DOM moves. */
      render();
      /* If nothing could be mapped, say so on the mapping screen rather than
         letting Preview fail with no explanation — but never on a register,
         which is being reshaped instead of mapped. */
      if (!wizard.unpivot && !Object.keys(columnMap()).length) {
        showError('No column names were recognised. Pick the header row above, then give each column a field.');
      }
    } catch (error) {
      showError(error.message || 'That file could not be read.');
    }
  }

  /* Scoped to the modal on purpose: the settings page has its own file input
     for JSON restore, and a bare getElementById would find that one instead. */
  function readSelected(modal) {
    const input = modal && modal.querySelector
      ? modal.querySelector('#importFile')
      : document.getElementById('importFile');
    if (input && input.files[0]) readFile(input.files[0]);
  }

  /* guessMapping returns { field: column }; the wizard needs { column: field }. */
  function columnMap() {
    const out = {};
    const mapping = wizard.mapping || {};
    Object.keys(mapping).forEach((field) => { out[mapping[field]] = field; });
    return out;
  }

  function autoMap() {
    const sheet = wizard.sheets[wizard.sheetIndex];
    if (!sheet) return;
    const header = sheet.rows[wizard.headerRow] || [];
    wizard.mapping = M.Sheets.guessMapping(header, wizard.target);
    wizard.dropped = new Set();
    /* Drop columns with no header and no data. */
    sheet.rows.slice(wizard.headerRow + 1, wizard.headerRow + 6).forEach((row) => {
      header.forEach((h, i) => {
        if (!h && !row[i] && !wizard.dropped.has(i)) wizard.dropped.add(i);
      });
    });
  }

  function buildRows() {
    return buildRowsFor(wizard.sheets[wizard.sheetIndex], wizard.headerRow);
  }

  /* Builds the rows for one sheet against one target, using the wizard's
     current mapping. The same code serves the single-file path and the
     whole-workbook path, so both behave identically. */
  function buildRowsFor(sheet, headerRow) {
    if (!sheet) return { ok: [], bad: [], all: [] };
    /* The reshaped register: rows already carry date, person and amount. */
    if (wizard.unpivot) {
      const rows = unpivotRows(sheet, headerRow, wizard.unpivot);
      const ok = rows.map((r) => ({ index: 0, data: r }));
      return { ok, bad: [], all: ok };
    }
    const header = sheet.rows[headerRow] || [];
    const target = TARGETS.find((t) => t.id === wizard.target) || TARGETS[0];
    const fields = target.fields;
    const ok = [];
    const bad = [];
    const all = [];
    const needed = fields.includes('date') ? ['date'] : [];
    sheet.rows.slice(headerRow + 1).forEach((row, index) => {
      if (!row.some((cell) => cell)) return all.push({ index: headerRow + 1 + index, skip: true });
      const data = {};
      const byColumn = columnMap();
      header.forEach((_, column) => {
        const field = byColumn[column];
        if (!field || wizard.dropped.has(column)) return;
        const value = cleanValue(field, row[column]);
        if (value !== '' && value != null) data[field] = value;
      });
      if (!Object.keys(data).length) return all.push({ index: headerRow + 1 + index, skip: true });
      const problem = validate(data, needed);
      const entry = { index: headerRow + 1 + index, data, reason: problem };
      all.push(entry);
      if (problem) bad.push(entry); else ok.push(entry);
    });
    return { ok, bad, all };
  }

  function validate(data, needed) {
    if (needed.includes('date') && !data.date) return 'no usable date';
    const amountField = data.cost !== undefined ? 'cost' : 'amount';
    if (data[amountField] === undefined || isNaN(data[amountField]) || Number(data[amountField]) <= 0) {
      return `no usable ${amountField === 'cost' ? 'cost' : 'amount'}`;
    }
    if (wizard.target === 'income' && !data.source) return 'no income source';
    if (wizard.target === 'loans' && !data.person) return 'no person';
    if (wizard.target === 'assets' && !data.item) return 'no item name';
    return null;
  }

  /* Writes the reshaped register into the ledger as income entries, so the data
     lands somewhere useful and reversible rather than being thrown away. */
  function commitUnpivot() {
    const sheet = wizard.sheets[wizard.sheetIndex];
    const rows = unpivotRows(sheet, wizard.headerRow, wizard.unpivot);
    if (!rows.length) { showError('Nothing usable came out of that grid.'); return; }
    showError('');
    S.commit((st) => {
      rows.forEach((r) => {
        st.income.push({
          id: U.uid('i'), date: r.date, amount: r.amount,
          source: r.person, account: '', notes: r.note,
        });
      });
      /* Every person becomes a remembered source, so the dropdowns grow with them. */
      rows.forEach((r) => {
        if (r.person && st.config.incomeSources.indexOf(r.person) < 0) st.config.incomeSources.push(r.person);
      });
    });
    wizard.step = 'done';
    render();
    if (M.UI) M.UI.toast(`Added ${rows.length} entries from ${sheet.name}`);
  }

  /* Which part of the ledger a sheet belongs to, judged by its own column
     names. A workbook keeps its income, spending and loans on separate sheets,
     so the sheet names and their columns say where each one goes. Returns
     { id, score } or null when nothing is recognisable. */
  const SHEET_NAME_HINTS = {
    income: ['income', 'moneyin', 'receipts', 'earning', 'earnings', 'revenue', 'salary', 'sales'],
    spending: ['spending', 'expenses', 'expenditure', 'moneyout', 'paymentsout', 'bills', 'costs'],
    loans: ['loans', 'loan', 'debt', 'debts', 'borrowers', 'lending', 'owed'],
    assets: ['assets', 'asset', 'networth', 'property', 'belongings'],
  };

  function scoreTarget(sheet, headerRow) {
    const header = (sheet.rows[headerRow] || []).map((c) => M.Sheets.normalizeHeader(c));
    const sheetName = M.Sheets.normalizeHeader(sheet.name || '');
    const guess = M.Sheets.guessMapping(header, 'income');
    /* Every target is tried, and the one whose fields the sheet can actually
       fill is the winner: a header of Date/Amount/Source is income, one of
       Date/Amount/Category is spending. */
    let best = null;
    TARGETS.forEach((t) => {
      const map = M.Sheets.guessMapping(header, t.id);
      const filled = t.fields.filter((f) => map[f] !== undefined).length;
      const weighted = filled + (t.id === 'income' ? 0.5 : 0);
      const named = SHEET_NAME_HINTS[t.id].some((h) => sheetName.indexOf(h) >= 0) ? 1.5 : 0;
      const score = weighted + named;
      if (!best || score > best.score) best = { id: t.id, score, filled };
    });
    /* A sheet that fills none of its target's fields is not a ledger sheet. */
    if (!best || best.filled === 0) return null;
    if (guess === null) return null;
    return best;
  }

  /* Reads every sheet, decides where each belongs, and returns the plan.
     Only meaningful for a workbook with more than one usable sheet. */
  function planWorkbook(sheets) {
    const plan = [];
    sheets.forEach((sheet) => {
      let headerRow = 0;
      for (let i = 0; i < Math.min(12, sheet.rows.length); i++) {
        if ((sheet.rows[i] || []).filter((c) => String(c || '').trim()).length >= 2) { headerRow = i; break; }
      }
      if (!sheet.rows.length) return;
      const found = scoreTarget(sheet, headerRow);
      if (!found) return;
      plan.push({
        sheetIndex: sheets.indexOf(sheet), sheetName: sheet.name,
        target: found.id, headerRow, rows: sheet.rows.length - headerRow - 1,
      });
    });
    return plan;
  }

  /* Writes one planned sheet into the ledger. Shared with the single-file
     path so both behave identically. */
  function writeTarget(st, target, rows) {
    rows.ok.forEach((row) => {
      const d = row.data;
      if (target === 'income') {
        S.remember('source', d.source);
        S.remember('account', d.account);
        st.income.push({
          id: U.uid('i'), date: d.date || U.todayISO(), amount: Number(d.amount),
          source: d.source || '', account: d.account || '', notes: d.notes || '',
        });
      } else if (target === 'spending') {
        S.remember('category', d.category);
        S.remember('account', d.account);
        const keepAsset = d.assetFlag === 'Yes';
        st.spending.push({
          id: U.uid('s'), date: d.date || U.todayISO(), amount: Number(d.amount),
          category: d.category || 'Other', paidTo: d.paidTo || '', account: d.account || '',
          notes: d.notes || '', assetFlag: d.assetFlag || '',
          assetValue: keepAsset && d.value !== undefined ? Number(d.value) : null,
        });
      } else if (target === 'loans') {
        st.loans.push({
          id: U.uid('l'), date: d.date || U.todayISO(), amount: Number(d.amount),
          person: d.person || '', type: d.type || 'I lent', dueDate: d.dueDate || '',
          fee: Number(d.fee) || 0, repaid: Number(d.repaid) || 0, dateRepaid: d.dateRepaid || '',
          notes: d.notes || '',
        });
      } else {
        S.remember('category', d.category);
        const cost = Number(d.cost);
        st.assets.push({
          id: U.uid('a'), date: d.date || U.todayISO(), item: d.item,
          category: d.category || '', cost, value: d.value != null ? Number(d.value) : cost,
          status: d.status || 'Owned', notes: d.notes || '',
        });
      }
    });
  }

  /* Imports every planned sheet, in one transaction, so a failure part-way
     through cannot leave half a workbook behind. */
  function commitWorkbook() {
    const perSheet = [];
    let total = 0;
    S.commit((st) => {
      wizard.plan.forEach((entry) => {
        const sheet = wizard.sheets[entry.sheetIndex];
        if (!sheet) return;
        const previousTarget = wizard.target;
        const previousMapping = wizard.mapping;
        /* Each sheet is mapped against its own destination, because a column
           called Source means nothing on a spending sheet. */
        wizard.target = entry.target;
        wizard.mapping = M.Sheets.guessMapping(sheet.rows[entry.headerRow] || [], entry.target);
        const built = buildRowsFor(sheet, entry.headerRow);
        wizard.target = previousTarget;
        wizard.mapping = previousMapping;
        if (!built.ok.length) return;
        writeTarget(st, entry.target, built);
        perSheet.push({ name: entry.sheetName, target: entry.target, rows: built.ok.length });
        total += built.ok.length;
      });
    });
    wizard.added = total;
    wizard.perSheet = perSheet;
    wizard.step = 'done';
    render();
    if (M.UI) { M.UI.render(); M.UI.updateChrome(); }
  }

  function commit() {
    if (wizard.unpivot) { commitUnpivot(); return; }
    /* A whole workbook: every sheet was matched to the part of the ledger it
       belongs to, so they all land in one action rather than one at a time. */
    if (wizard.plan && wizard.plan.length) { commitWorkbook(); return; }
    const rows = buildRows();
    if (!rows.ok.length) return;
    const target = wizard.target;
    S.commit((st) => {
      rows.ok.forEach((row) => {
        const d = row.data;
        if (target === 'income') {
          S.remember('source', d.source);
          S.remember('account', d.account);
          st.income.push({
            id: U.uid('i'), date: d.date || U.todayISO(), amount: Number(d.amount),
            source: d.source || '', account: d.account || '', notes: d.notes || '',
          });
        } else if (target === 'spending') {
          S.remember('category', d.category);
          S.remember('account', d.account);
          const keepAsset = d.assetFlag === 'Yes';
          st.spending.push({
            id: U.uid('s'), date: d.date || U.todayISO(), amount: Number(d.amount),
            category: d.category || 'Other', paidTo: d.paidTo || '', account: d.account || '',
            notes: d.notes || '', assetFlag: d.assetFlag || '',
            assetValue: keepAsset && d.value !== undefined ? Number(d.value) : null,
          });
        } else if (target === 'loans') {
          st.loans.push({
            id: U.uid('l'), date: d.date || U.todayISO(), amount: Number(d.amount),
            person: d.person || '', type: d.type || 'I lent', dueDate: d.dueDate || '',
            fee: Number(d.fee) || 0, repaid: Number(d.repaid) || 0, dateRepaid: d.dateRepaid || '',
            notes: d.notes || '',
          });
        } else {
          S.remember('category', d.category);
          const cost = Number(d.cost);
          st.assets.push({
            id: U.uid('a'), date: d.date || U.todayISO(), item: d.item,
            category: d.category || '', cost, value: d.value != null ? Number(d.value) : cost,
            status: d.status || 'Owned', notes: d.notes || '',
          });
        }
      });
    });
    wizard.added = rows.ok.length;
    wizard.step = 'done';
    render();
    M.UI.render();
    M.UI.updateChrome();
  }

  M.Import = {
    open,
    _debug() {
      if (!wizard) return null;
      const sheet = wizard.sheets[wizard.sheetIndex];
      const plan = wizard.unpivot || null;
      return {
        target: wizard.target, step: wizard.step, sheetIndex: wizard.sheetIndex,
        sheetName: sheet ? sheet.name : null,
        unpivot: plan ? {
          nameColumn: plan.nameColumn,
          months: plan.monthColumns.map((m) => m.label),
          rows: unpivotRows(sheet, wizard.headerRow, plan).length,
        } : null,
        year: wizard.year || null,
        headerRow: wizard.headerRow,
        header: sheet ? (sheet.rows[wizard.headerRow] || []) : null,
        rowCount: sheet ? sheet.rows.length : 0,
        mapping: JSON.parse(JSON.stringify(wizard.mapping)),
        dropped: [...wizard.dropped],
        sheetCount: wizard.sheets.length,
        /* A whole workbook: what was found and where each sheet is going. */
        planLength: wizard.plan ? wizard.plan.length : 0,
        plan: wizard.plan ? wizard.plan.map((p) => ({ sheet: p.sheetName, target: p.target, rows: p.rows })) : null,
        added: wizard.added || 0,
        perSheet: wizard.perSheet || null,
      };
    },
  };
})(window.M);