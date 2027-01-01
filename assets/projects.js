/* Moneta — Projects: a private, Excel-like workspace.
   For a treasurer or anyone who keeps books that are not their personal money.
   Each project is a spreadsheet you control: you name the columns, type the
   rows, and the sheet keeps its own totals. It imports Excel and CSV, exports
   its own copies, and can send a column into your personal ledger when you want
   the dashboard to see it. Nothing here touches your personal numbers unless you
   ask for it. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;
  const I = M.Icon;
  const UI = M.UI;
  M.Pages = M.Pages || {};

  /* ------------------------------------------------------------- the model */
  /* A project: { id, name, notes, columns: [{name, type, total?}], rows: [values] }
     Column types are text, amount, date, number and list. */
  /* Layouts are stored on the account, so they can be renamed, edited,
     added and deleted. The store seeds a starter set for every new account. */
  function templates() { return S.get().projectTemplates || []; }

  function blankProject(templateId) {
    const template = (templateId ? templates().find((t) => t.id === templateId) : null) || {
      id: U.uid('t'), name: 'My sheet', note: '',
      columns: [{ name: 'Date', type: 'date', total: false }, { name: 'Description', type: 'text', total: false }, { name: 'Amount', type: 'amount', total: true }],
    };
    /* The linked workbook is not one grid but five, so it is built by its own
       factory rather than from a column list. */
    if (template.id === 'biz-linked' && M.Store && M.Store.__linkedWorkbook) {
      return M.Store.__linkedWorkbook();
    }
    return {
      id: U.uid('p'),
      name: template.name,
      notes: template.note || '',
      columns: template.columns.map((c) => Object.assign({}, c)),
      /* A layout can bring its own starting rows — the wifi register, the
         trucking log and the loan book do — so the formulas in them are live
         from the first moment instead of waiting to be typed. */
      rows: (template.rows || []).map((r) => r.slice()),
    };
  }

function list() { return S.get().projects || []; }

  function currentId() { return UI.state.projects.current; }

  /* A sheet is open only when one is actually selected. With no selection the
     page shows the sheets-and-layouts overview, so there is always a way back. */
  function current() {
    const id = currentId();
    if (!id) return null;
    return list().find((p) => p.id === id) || null;
  }

  function totals(project) {
    const out = {};
    project.columns.forEach((c) => { out[c.name] = c.total ? 0 : null; });
    project.rows.forEach((row, rowIndex) => {
      project.columns.forEach((c, i) => {
        if (!c.total) return;
        /* A formula cell contributes what it computes to, not its text. */
        const raw = row[i];
        const computed = M.Formula && M.Formula.isFormula(raw) ? computedValue(project, rowIndex, i, raw) : Number(raw);
        if (computed != null && isFinite(computed)) out[c.name] += computed;
      });
    });
    return out;
  }

  function commit(mutator) { S.commit(mutator); UI.refresh(); }

  /* Renaming a sheet must drag its dependants with it, or a book silently
     breaks the moment it is tidied up: a formula that says "Invoices.C2"
     has to keep meaning Invoices.C2 after Invoices is called Billing. */
  /* How a formula names a sheet. A name with a space in it is quoted and joined
     with a bang — 'My sheet'!A2 — the way Excel writes it. */
  function sheetRef(name) {
    const n = String(name || '');
    return /[^A-Za-z0-9_$]/.test(n) ? `'${n.replace(/'/g, "''")}'!` : `${n}.`;
  }

  function renameReferences(state, oldName, newName) {
    const from = String(oldName || '').trim();
    const to = String(newName || '').trim();
    if (!from || !to || from === to) return;
    /* Match the sheet name as a whole word, together with the separator that
       follows it, so "Cost" never rewrites "Costs" and the new name is written
       with the separator it needs rather than the one it replaces. */
    const pattern = new RegExp('(^|[^A-Za-z0-9_$])' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[.!]', 'g');
    const write = (formula) => formula.replace(pattern, '$1' + sheetRef(to));
    (state.projects || []).forEach((p) => {
      if (p.name === from) return;            /* this sheet is the one renamed */
      (p.rows || []).forEach((row) => {
        for (let i = 0; i < row.length; i++) {
          if (!M.Formula || !M.Formula.isFormula(row[i])) continue;
          row[i] = write(row[i]);
        }
      });
    });
  }

  /* ------------------------------------------------------------ grid styles */
  /* A formula cell shows its result, not its text: the ledger holds the formula
     so the arithmetic stays visible and editable, and the reader sees the
     number it comes to. */
  function computedValue(project, rowIndex, colIndex, raw) {
    if (!M.Formula || !M.Formula.isFormula(raw)) return null;
    const sheets = {};
    (M.Store.get().projects || []).forEach((p) => { sheets[p.name.toLowerCase()] = p; });
    sheets[String(project.name).toLowerCase()] = project;
    const out = M.Formula.run(raw, { sheets, sheet: project.name.toLowerCase() });
    return out == null ? null : out;
  }

  function cellInput(project, rowIndex, colIndex) {
    const column = project.columns[colIndex];
    const value = project.rows[rowIndex] ? project.rows[rowIndex][colIndex] : '';
    const name = `cell-${rowIndex}-${colIndex}`;
    const attrs = `class="sheet-input type-${column.type}" data-row="${rowIndex}" data-col="${colIndex}" data-colname="${U.esc(column.name)}"`;

    if (M.Formula && M.Formula.isFormula(value)) {
      const shown = computedValue(project, rowIndex, colIndex, value);
      const label = column.type === 'amount' ? money(shown) : (shown == null ? '—' : String(shown));
      /* The formula itself is the editable part — typing a new one replaces
         the arithmetic; typing a number replaces the formula. */
      return `<div class="formula-cell" title="${U.esc(value)}">
          <output class="formula-value">${U.esc(label)}</output>
          <input type="text" class="formula-src" ${attrs} value="${U.esc(value)}">
        </div>`;
    }

    if (column.type === 'date') {
      return `<input type="date" ${attrs} value="${U.esc(value)}">`;
    }
    if (column.type === 'amount' || column.type === 'number') {
      return `<input type="number" ${attrs} step="0.01" value="${U.esc(value)}">`;
    }
    if (column.type === 'list' && column.options) {
      return `<select ${attrs}>${column.options.map((o) => `<option${String(o) === String(value) ? ' selected' : ''}>${U.esc(o)}</option>`).join('')}</select>`;
    }
    /* Text is a textarea: long notes wrap and grow instead of being cut off
       on one scrolling line, and Enter submits the cell when alone. */
    return `<textarea ${attrs} rows="1" placeholder="—">${U.esc(value)}</textarea>`;
  }

  /* --------------------------------------------------------------- the page */
  function colWidth(project, colIndex) {
    const w = ((project.widths || [])[colIndex]);
    return (w && Number(w) >= 64 && Number(w) <= 720) ? Math.round(Number(w)) : null;
  }
  function sheetView(project) {
    const totalsRow = totals(project);
    const colGroup = `<colgroup><col class="sheet-col-num">${project.columns.map((c, i) => {
      const w = colWidth(project, i);
      return `<col data-col="${i}"${w ? ` style="width:${w}px"` : ''}>`;
    }).join('')}<col class="sheet-col-act"></colgroup>`;
    return `${pageHead({
      eyebrow: 'PROJECT',
      title: `<button type="button" class="sheet-name-btn" data-action="project-rename" title="Rename this sheet">${U.esc(project.name)} ${I('edit', 16)}</button>`,
      subtitle: project.notes || '',
      actions: `<button class="btn ghost" data-action="projects-back">${I('menu', 16)} All sheets & layouts</button>
        <button class="btn ghost" data-action="project-rename">${I('edit', 16)} Rename sheet</button>
        <button class="btn ghost" data-action="project-columns">${I('settings', 16)} Columns</button>
        <button class="btn ghost" data-action="project-import">${I('upload', 16)} Import</button>
        <button class="btn ghost" data-action="project-export-csv">${I('download', 16)} CSV</button>
        <button class="btn ghost" data-action="project-export-xls">${I('download', 16)} Excel (.xlsx)</button>
        <button class="btn ghost" data-action="connect-apps">${I('server', 16)} Connect</button>
        <button class="btn primary" data-action="project-add-row">${I('plus', 16)} Add row</button>`,
    })}
    <div class="sheet-shell">
      <div class="sheet-toolbar">
        <div class="sheet-stat"><span>Rows</span><strong>${project.rows.length}</strong></div>
        ${project.columns.filter((c) => c.total).map((c) => `<div class="sheet-stat"><span>${U.esc(c.name)}</span><strong>${money(totalsRow[c.name])}</strong></div>`).join('')}
        <span class="sheet-hint">${I('sparkles', 13)} Type =SUM(B2:B9) in any cell · drag a column edge to resize · Enter moves down, Tab across</span>
        <span class="toolbar-spacer"></span>
        <button class="btn ghost sm danger" data-action="project-delete">${I('trash', 14)} Delete sheet</button>
      </div>
      <div class="table-wrap sheet-wrap"><table class="data-table sheet-table">
        ${colGroup}
        <thead><tr>
          <th class="sheet-rownum sticky-col">#</th>
          ${project.columns.map((c, i) => `<th data-colhead="${i}">${U.esc(c.name)}<span class="sheet-type">${c.type}</span><span class="col-resize" data-col="${i}" title="Drag to resize column"></span></th>`).join('')}
          <th></th>
        </tr></thead>
        <tbody>
          ${project.rows.length ? project.rows.map((row, rowIndex) => `
            <tr>
              <td class="sheet-rownum sticky-col">${rowIndex + 1}</td>
              ${project.columns.map((c, colIndex) => `<td>${cellInput(project, rowIndex, colIndex)}</td>`).join('')}
              <td><button class="icon-btn sm danger" data-action="project-delete-row" data-row="${rowIndex}" title="Delete row">${I('trash', 14)}</button></td>
            </tr>`).join('')
            : `<tr><td colspan="${project.columns.length + 2}" class="table-empty-cell">${UI.emptyState({
                title: 'This sheet is empty',
                text: 'Add a row and start typing. Every change is saved as you go.',
                action: '<button class="btn ghost sm" data-action="project-add-row">Add the first row</button>',
              })}</td></tr>`}
        </tbody>
        <tfoot><tr class="total-row">
          <td class="sheet-rownum">Σ</td>
          ${project.columns.map((c) => `<td class="num">${c.total ? money(totalsRow[c.name]) : ''}</td>`).join('')}
          <td></td>
        </tr></tfoot>
      </table></div>
    </div>
    <div class="callout subtle">
      <span class="callout-icon">${I('shield', 18)}</span>
      <div><strong>This sheet is private.</strong><p>Nothing here enters your personal dashboard, income or spending. Use <button class="link-button" data-action="connect-apps">Connect</button> when you want a column pushed into your own ledger, or exported to another app.</p></div>
    </div>`;
  }

  function projectsView() {
    const rows = list();
    const layoutList = templates();
    return `${pageHead({
      eyebrow: 'YOUR OWN SHEETS', title: 'Projects',
      subtitle: 'A private, Excel-like workspace for the books that are not your personal money — chamas, events, collections, project budgets.',
      actions: `<button class="btn ghost" data-action="project-import">${I('upload', 16)} Import a sheet</button>
        <button class="btn ghost" data-action="workbook-new">${I('layers', 16)} New workbook</button>
        <button class="btn primary" data-action="template-new">${I('plus', 16)} New layout</button>`,
    })}
    <div class="settings-grid-2">
      ${UI.card({
        title: 'Your sheets', sub: 'Each one keeps its own rows and totals',
        actions: rows.length ? `<button class="btn ghost sm" data-action="projects-back">${I('close', 14)} Close all</button>` : '',
        body: rows.length ? `<div class="project-list">${rows.map((p) => `
          <div class="project-row-shell ${p.id === currentId() ? 'on' : ''}">
            <button type="button" class="project-row" data-project="${U.esc(p.id)}">
              <span class="project-icon">${I('layers', 18)}</span>
              <span class="project-copy"><strong>${U.esc(p.name)}</strong><small>${p.rows.length} rows · ${p.columns.length} columns</small></span>
              <span class="project-open">Open ${I('arrowRight', 14)}</span>
            </button>
            <div class="project-tools">
              <button type="button" class="icon-btn sm" data-action="sheet-edit-from-list" data-id="${U.esc(p.id)}" title="Rename this sheet">${I('edit', 14)}</button>
              <button type="button" class="icon-btn sm danger" data-action="sheet-delete-from-list" data-id="${U.esc(p.id)}" title="Delete this sheet">${I('trash', 14)}</button>
            </div>
          </div>`).join('')}</div>`
          : `<div class="empty-inline">No sheets yet. Pick a layout on the right to start one.</div>`,
      })}
      ${UI.card({
        title: 'Layouts', sub: 'Rename them, edit their columns, or build your own',
        actions: `<button class="btn ghost sm" data-action="template-new">${I('plus', 14)} New layout</button>`,
        body: `<div class="template-grid">${layoutList.map((t) => `
          <div class="template-card" data-template-card="${U.esc(t.id)}">
            <button type="button" class="template-main" data-template="${U.esc(t.id)}" title="Start a sheet from ${U.esc(t.name)}">
              <span class="template-icon">${I('plus', 20)}</span>
              <strong>${U.esc(t.name)}</strong>
              <small>${U.esc(t.note || '')}</small>
              <span class="template-cols">${t.columns.length} columns · ${t.columns.filter((c) => c.total).length} totalled</span>
              <span class="template-use">${I('arrowRight', 12)} Use this layout</span>
            </button>
            <div class="template-tools">
              <button type="button" class="icon-btn sm" data-action="template-edit" data-id="${U.esc(t.id)}" title="Edit this layout">${I('edit', 14)}</button>
              <button type="button" class="icon-btn sm danger" data-action="template-delete" data-id="${U.esc(t.id)}" title="Delete this layout">${I('trash', 14)}</button>
            </div>
          </div>`).join('')}</div>
          <p class="form-note">Editing a layout changes it for every new sheet you start from it — sheets you already made are untouched.</p>`,
      })}
    </div>`;
  }

  M.Pages.projects = function () {
    const project = current();
    return { html: project ? sheetView(project) : projectsView(), after: bindSheet };
  };

  /* ------------------------------------------------------------- behaviour */
  /* Build a workbook from nothing: several sheets that read each other, with
     their columns chosen here and their formulas written as plain Excel so a
     balance can lean on the row above it, exactly as a hand-built book does.
     Everything is connected — a formula says "Invoices.C2" and it reads it. */
  function openWorkbookBuilder() {
    const money = { name: 'Amount', type: 'amount', total: true };
    const text = (n) => ({ name: n, type: 'text', total: false });
    const date = { name: 'Date', type: 'date', total: false };
    const num = (n) => ({ name: n, type: 'number', total: false });

    /* The five shapes a business book needs. Each one names its own columns,
       so the formulas below already point at the right letters. */
    const shapes = [
      {
        id: 'customers', name: 'Customers', note: 'Who you bill.',
        columns: [text('Name'), text('Phone'), num('Rate')],
        seed: () => [
          ['Example customer', '07XX XXX XXX', 15000],
          ['Another customer', '07XX XXX XXX', 12000],
        ],
      },
      {
        id: 'invoices', name: 'Invoices', note: 'One row per invoice, with the balance still owed.',
        columns: [date, text('Customer'), money, num('Paid'), { name: 'Balance', type: 'amount', total: true }],
        seed: (c) => [
          ['2026-01-31', 'Example customer', 10000, 4000, '=C2-D2'],
        ],
      },
      {
        id: 'payments', name: 'Payments', note: 'What has actually been collected.',
        columns: [date, text('Customer'), money],
        seed: (c) => [
          ['2026-02-10', 'Example customer', 4000],
        ],
      },
      {
        id: 'costs', name: 'Costs', note: 'What running the work cost.',
        columns: [date, text('Item'), money],
        seed: (c) => [
          ['2026-01-15', 'Example cost', 2500],
        ],
      },
      {
        id: 'summary', name: 'Summary', note: 'Reads the other sheets and does the arithmetic.',
        columns: [text('Line'), money],
        seed: (c) => {
          /* A name with a space is quoted and joined with a bang. */
          const R = (n) => (/[^A-Za-z0-9_$]/.test(n) ? `'${String(n).replace(/'/g, "''")}'!` : `${n}.`);
          return [
            ['Invoiced', `=SUM(${R('Invoices')}C2:C50)`],
            ['Collected', `=SUM(${R('Payments')}C2:C50)`],
            ['Owed', `=SUM(${R('Invoices')}E2:E50)`],
            ['Costs', `=SUM(${R('Costs')}C2:C50)`],
            ['Cash in hand', `=${R('Summary')}B2-${R('Summary')}B5`],
            ['Customers', `=COUNT(${R('Customers')}C2:C50)`],
          ];
        },
      },
    ];

    UI.openModal({
      title: 'Build a multi-sheet workbook',
      sub: 'Pick the sheets it needs. They come already linked, so a change on one shows up on the others.',
      size: 'modal-lg',
      body: `<form id="workbookForm" class="settings-form" novalidate>
        <div class="form-grid">
          <div class="field"><label>Workbook name</label>
            <input class="input" name="name" value="My workbook" placeholder="e.g. November business book" required>
            <span class="hint">The first sheet takes this name; the rest keep theirs.</span></div>
          <div class="field"><label>What it is for</label>
            <input class="input" name="note" placeholder="A short reminder of what this book tracks"></div>
        </div>
        <div class="settings-sub">Sheets</div>
        <div class="column-editor" id="workbookSheets">
          ${shapes.map((s, i) => workbookSheetRow(s, i)).join('')}
        </div>
        <p class="form-note">Tick a sheet to include it. <strong>Summary</strong> is the one that adds the others up, and its formulas already point at the sheets below — rename a sheet and they follow it.</p>
        <p class="form-note">Seed rows are examples so the formulas have something to compute. Delete them and put your own in.</p>
        <p class="form-error" id="workbookError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="workbook-save">Create workbook</button>`,
      onMount(modal) { bindWorkbookBuilder(modal, shapes); },
    });
  }

  function workbookSheetRow(shape, index) {
    return `<div class="column-row" data-sheet="${index}">
      <label class="checkline"><input type="checkbox" data-field="on" checked> <strong>${U.esc(shape.name)}</strong></label>
      <input class="input" value="${U.esc(shape.name)}" data-field="name" placeholder="Sheet name">
      <span class="hint">${shape.columns.map((c) => U.esc(c.name)).join(' · ')}</span>
    </div>`;
  }

  function bindWorkbookBuilder(modal, shapes) {
    const wrapper = modal.querySelector('#workbookSheets');
    wrapper.addEventListener('change', (e) => {
      const row = e.target.closest('.column-row');
      if (e.target.matches('[data-field="on"]')) row.classList.toggle('is-off', !e.target.checked);
    });

    modal.querySelector('[data-action="workbook-save"]')?.addEventListener('click', () => {
      const error = modal.querySelector('#workbookError');
      const show = (msg) => { error.textContent = msg; error.hidden = !msg; };
      show('');

      const name = modal.querySelector('[name="name"]').value.trim();
      const note = modal.querySelector('[name="note"]').value.trim();
      if (!name) return show('Give the workbook a name.');

      const chosen = [];
      wrapper.querySelectorAll('.column-row').forEach((row) => {
        const shape = shapes[Number(row.dataset.sheet)];
        if (!row.querySelector('[data-field="on"]').checked) return;
        /* The sheet name is what every formula calls it, so renaming is
           rewriting: the summary below is built after these names are read. */
        const sheetName = row.querySelector('[data-field="name"]').value.trim() || shape.name;
        chosen.push({
          id: U.uid('p'),
          name: sheetName,
          notes: shape.note,
          columns: shape.columns.map((c) => Object.assign({}, c)),
          rows: (shape.seed ? shape.seed(sheetName) : []),
        });
      });

      if (!chosen.length) return show('Pick at least one sheet.');
      if (!chosen.some((s) => /summary/i.test(s.name))) {
        return show('Keep the Summary sheet — it is what adds the others up.');
      }

      /* The first sheet's own name is the workbook name now, and the sheets it
         was seeded beside already call it by its shape name. */
      const seededAs = chosen[0].name;
      chosen[0].name = name;
      chosen[0].notes = note;
      S.commit((st) => {
        chosen.forEach((p) => st.projects.push(p));
        renameReferences(st, seededAs, name);
      });
      UI.state.projects.current = chosen[0].id;
      UI.closeModal();
      UI.refresh();
      UI.toast(`“${name}” is ready — ${chosen.length} linked sheets, each reading the others`);
    });
  }

  /* ------------------------------------------------------------- behaviour */
  /* A new sheet is named when it is created. Naming it afterwards is a step
     nobody remembers, and three sheets all called "My sheet" is how a
     workbook becomes unusable. */
  /* A name that is not already taken, so three sheets can never end up all
     called "My sheet" — which is how a workbook becomes unusable. */
  function uniqueSheetName(base) {
    const existing = list().map((p) => String(p.name || '').toLowerCase());
    let name = base;
    let n = 2;
    while (existing.indexOf(name.toLowerCase()) >= 0) { name = base + ' ' + n; n += 1; }
    return name;
  }

  /* Clicking a layout starts it immediately: a name is chosen and the sheet
     opens, so a layout is one click rather than a form. A layout that builds
     several sheets is the exception — the others refer to the first one by
     name, so that one name is asked for. */
  function startSheet(template) {
    const made = blankProject(template ? template.id : null);
    const created = Array.isArray(made) ? made : [made];
    const many = created.length;
    const base = (template && template.name) || 'My sheet';

    if (many === 1) {
      const name = uniqueSheetName(base);
      created[0].name = name;
      S.commit((st) => { st.projects.push(created[0]); });
      UI.state.projects.current = created[0].id;
      UI.refresh();
      UI.toast('“' + name + '” is ready — add your first row');
      return;
    }

    /* Several sheets: the first one's name is asked for, because the others
       already point at it. */
    const suggestion = uniqueSheetName(base);
    UI.openModal({
      title: 'Start from “' + template.name + '”',
      sub: 'This makes ' + many + ' sheets that read each other. Name the first one; the rest keep theirs.',
      size: 'modal-sm',
      body: '<form id="newSheetForm" class="settings-form" novalidate>'
        + '<div class="field"><label>First sheet</label>'
        + '<input class="input" name="name" value="' + U.esc(suggestion) + '" placeholder="e.g. November chama" required>'
        + '<span class="hint">The book opens on <strong>' + U.esc(suggestion) + '</strong>, then '
        + created.slice(1).map((p) => U.esc(p.name)).join(', ') + '.</span></div>'
        + '<p class="form-error" id="newSheetError" hidden></p>'
        + '</form>',
      footer: '<button class="btn ghost" data-action="close-modal">Cancel</button>'
        + '<button class="btn primary" data-action="new-sheet-save">Create workbook</button>',
      onMount(modal) {
        const field = modal.querySelector('[name="name"]');
        if (field) { field.focus(); field.select(); }
        modal.querySelector('[data-action="new-sheet-save"]').addEventListener('click', () => {
          const name = modal.querySelector('[name="name"]').value.trim();
          const error = modal.querySelector('#newSheetError');
          const show = (msg) => { error.textContent = msg; error.hidden = !msg; };
          show('');
          if (!name) return show('Give the first sheet a name.');
          created.forEach((p) => S.commit((st) => { st.projects.push(p); }));
          S.commit((st) => { st.projects[st.projects.length - many].name = name; });
          UI.state.projects.current = created[0].id;
          UI.closeModal();
          UI.refresh();
          UI.toast('“' + name + '” is ready — ' + many + ' linked sheets, each reading the others');
        });
      },
    });
  }

  UI.action('workbook-new', () => openWorkbookBuilder());

  function bindSheet() {
    const project = current();
    if (project) {
      const allInputs = () => [...document.querySelectorAll('.sheet-input')];
      const focusCell = (r, c) => {
        const el = document.querySelector(`.sheet-input[data-row="${r}"][data-col="${c}"]`);
        if (el) { el.focus(); if (el.select) el.select(); }
        return !!el;
      };
      const autoGrow = (ta) => {
        if (!ta || ta.tagName !== 'TEXTAREA') return;
        const prev = ta.style.height;
        ta.style.height = 'auto';
        /* scrollHeight is 0 while hidden (collapsed section) — keep the
           previous height then, and grow properly once visible. */
        const h = ta.scrollHeight;
        ta.style.height = h > 0 ? Math.min(220, Math.max(36, h)) + 'px' : (prev || '36px');
      };
      document.querySelectorAll('.sheet-input').forEach((input) => {
        autoGrow(input);
        const save = () => {
          const rowIndex = Number(input.dataset.row);
          const colIndex = Number(input.dataset.col);
          const columnName = input.dataset.colname;
          S.commit((st) => {
            const target = st.projects.find((p) => p.id === project.id);
            if (!target) return;
            if (!target.rows[rowIndex]) target.rows[rowIndex] = new Array(target.columns.length).fill('');
            target.rows[rowIndex][colIndex] = input.value;
          });
          /* Keep the total row current without stealing focus while typing. */
          const foot = document.querySelector('.sheet-table tfoot');
          if (foot && columnName) {
            const cell = foot.querySelectorAll('td')[colIndex + 1];
            const column = (project.columns || [])[colIndex];
            if (cell && column && column.total) {
              const stored = S.get().projects.find((p) => p.id === project.id);
              const total = totals(stored)[columnName];
              cell.textContent = total == null ? '' : money(total);
            }
          }
        };
        input.addEventListener('change', save);
        if (input.tagName !== 'SELECT') {
          input.addEventListener('blur', save);
        }
        if (input.tagName === 'TEXTAREA') input.addEventListener('input', () => autoGrow(input));
        /* Excel-style movement: Enter commits and moves down, arrows move
           cell to cell (when the caret is at an edge), Ctrl+Enter fills
           the cell above's content down. */
        input.addEventListener('keydown', (e) => {
          const r = Number(input.dataset.row), c = Number(input.dataset.col);
          const lastCol = Math.max(0, project.columns.length - 1);
          const lastRow = Math.max(0, project.rows.length - 1);
          if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            save();
            if (r > 0) {
              const above = document.querySelector(`.sheet-input[data-row="${r - 1}"][data-col="${c}"]`);
              if (above && above.value !== input.value) {
                input.value = above.value;
                autoGrow(input);
                save();
              }
            }
            return;
          }
          if (e.key === 'Enter' && input.tagName !== 'TEXTAREA') {
            e.preventDefault(); save(); focusCell(Math.min(lastRow, r + 1), c); return;
          }
          if (e.key === 'Enter' && input.tagName === 'TEXTAREA' && !e.shiftKey) {
            e.preventDefault(); save(); focusCell(Math.min(lastRow, r + 1), c); return;
          }
          if (e.key === 'Tab') {
            e.preventDefault(); save();
            const nr = e.shiftKey && c === 0 ? Math.max(0, r - 1) : e.shiftKey ? r : (c === lastCol ? Math.min(lastRow, r + 1) : r);
            const nc = e.shiftKey ? (c === 0 ? lastCol : c - 1) : (c === lastCol ? 0 : c + 1);
            focusCell(nr, nc);
            return;
          }
          if (e.key.startsWith('Arrow')) {
            const atStart = input.selectionStart === 0;
            const atEnd = input.selectionStart === input.value.length;
            if (e.key === 'ArrowDown') { e.preventDefault(); save(); focusCell(Math.min(lastRow, r + 1), c); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); save(); focusCell(Math.max(0, r - 1), c); }
            else if (e.key === 'ArrowRight' && atEnd) { e.preventDefault(); save(); focusCell(r, Math.min(lastCol, c + 1)); }
            else if (e.key === 'ArrowLeft' && atStart) { e.preventDefault(); save(); focusCell(r, Math.max(0, c - 1)); }
          }
        });
      });
      /* Column resizing by dragging the header edge; widths persist on the sheet. */
      document.querySelectorAll('.col-resize').forEach((handle) => {
        handle.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          const ci = Number(handle.dataset.col);
          const th = handle.closest('th');
          const startX = e.clientX;
          const startW = th ? th.getBoundingClientRect().width : 160;
          const move = (ev) => {
            const w = Math.max(64, Math.min(720, startW + (ev.clientX - startX)));
            const colgroup = document.querySelector(`.sheet-table col[data-col="${ci}"]`);
            if (colgroup) colgroup.style.width = w + 'px';
            handle.dataset.liveWidth = String(Math.round(w));
          };
          const up = () => {
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', up);
            const w = Number(handle.dataset.liveWidth) || 0;
            if (w) {
              S.commit((st) => {
                const target = st.projects.find((p) => p.id === project.id);
                if (!target) return;
                if (!Array.isArray(target.widths)) target.widths = [];
                target.widths[ci] = w;
              });
            }
          };
          document.addEventListener('pointermove', move);
          document.addEventListener('pointerup', up);
        });
      });
    }
    document.querySelectorAll('.project-row').forEach((row) => row.addEventListener('click', () => {
      UI.state.projects.current = row.dataset.project;
      UI.refresh();
    }));
    /* Clicking a layout starts it. The card carries the id on
       data-template-card and the button repeats it on data-template; reading the
       wrong one silently produced the plain three-column sheet. */
    document.querySelectorAll('.template-main').forEach((button) => button.addEventListener('click', () => {
      const card = button.closest('.template-card');
      const templateId = (card && card.dataset.templateCard) || button.dataset.template;
      const template = templates().find((t) => t.id === templateId);
      startSheet(template);
    }));
  }

  /* ---------------------------------------------------------------- actions */
  /* --------------------------------------------------------- connect to apps */
  /* The bridge: push a column of this sheet into the personal ledger, or pull
     a column out to CSV. Everything here is one step and undoable. */
  UI.action('connect-apps', () => {
    const project = current();
    if (!project) return;
    UI.openModal({
      title: `Connect “${project.name}”`,
      sub: 'Send a column into your personal ledger, or export a column to use elsewhere.',
      size: 'modal-sm',
      body: `<form id="connectForm" class="settings-form">
        <div class="field">
          <label>Column</label>
          <select class="input" name="column">${project.columns.map((c, i) => `<option value="${i}">${U.esc(c.name)}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label>Send where</label>
          <select class="input" name="destination">
            <option value="income">Income — money received</option>
            <option value="spending">Spending — money paid out</option>
            <option value="loans">Loans — lent or borrowed</option>
            <option value="assets">Assets — something you own</option>
            <option value="csv">A file on this device (CSV)</option>
          </select>
        </div>
        <div class="field">
          <label>Date column</label>
          <select class="input" name="dateColumn">
            <option value="">Use today's date</option>
            ${project.columns.map((c, i) => `<option value="${i}"${c.type === 'date' ? ' selected' : ''}>${U.esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <p class="form-note">A copy is created in the destination — this sheet keeps its own copy too. The dashboard recalculates the moment it lands.</p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="connect-send">Send column</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="connect-send"]').addEventListener('click', async () => {
          const d = Object.fromEntries(new FormData(modal.querySelector('#connectForm')).entries());
          const colIndex = Number(d.column);
          const column = project.columns[colIndex];
          const dateIndex = d.dateColumn === '' ? -1 : Number(d.dateColumn);
          if (!column) return;
          if (d.destination === 'csv') {
            const rows = [['Date', column.name]];
            project.rows.forEach((row, i) => rows.push([dateIndex >= 0 ? row[dateIndex] : '', row[colIndex]]));
            await UI.exportRows(`${slug(project.name)}-${slug(column.name)}.csv`, rows);
            UI.closeModal();
            UI.toast('Column exported as CSV');
            return;
          }
          const today = U.todayISO();
          let added = 0;
          S.commit((st) => {
            project.rows.forEach((row) => {
              const value = row[colIndex];
              const amount = Number(String(value).replace(/[^0-9.\-]/g, ''));
              if (!isFinite(amount) || amount <= 0) return;
              const date = (dateIndex >= 0 && row[dateIndex]) || today;
              const label = column.name;
              if (d.destination === 'income') {
                S.remember('source', label);
                st.income.push({ id: U.uid('i'), date, amount, source: label, account: '', notes: `From ${project.name}` });
              } else if (d.destination === 'spending') {
                S.remember('category', label);
                st.spending.push({ id: U.uid('s'), date, amount, category: label, paidTo: '', account: '', notes: `From ${project.name}`, assetFlag: '', assetValue: null });
              } else if (d.destination === 'loans') {
                st.loans.push({ id: U.uid('l'), date, amount, person: label, type: 'I lent', dueDate: '', fee: 0, repaid: 0, dateRepaid: '', notes: `From ${project.name}`, account: '' });
              } else {
                S.remember('category', label);
                st.assets.push({ id: U.uid('a'), date, item: label, category: label, cost: amount, value: amount, status: 'Owned', notes: `From ${project.name}`, spendingId: null });
              }
              added += 1;
            });
          });
          UI.closeModal();
          UI.refresh();
          UI.toast(added ? `${added} rows sent to ${d.destination}` : 'No numeric rows in that column');
        });
      },
    });
  });

  /* --------------------------------------------------------- layout editing */
  /* A layout is the reusable blueprint behind a sheet: name, note and columns.
     The owner can rename any of them, change their columns, or add a new one
     from scratch. Existing sheets are never rewritten. */
  UI.action('template-new', () => openTemplateEditor(null));

  UI.action('template-edit', (el) => openTemplateEditor(el.dataset.id));

  UI.action('template-delete', async (el) => {
    const id = el.dataset.id;
    const template = templates().find((t) => t.id === id);
    if (!template) return;
    const ok = await UI.confirmDialog({
      title: `Delete the “${template.name}” layout?`,
      message: 'It disappears from the layout list. Sheets you already created from it stay exactly as they are.',
      confirmLabel: 'Delete layout', tone: 'danger',
    });
    if (!ok) return;
    S.commit((st) => {
      st.projectTemplates = (st.projectTemplates || []).filter((t) => t.id !== id);
    });
    UI.refresh();
    UI.toast('Layout deleted');
  });

  function openTemplateEditor(templateId) {
    const existing = templateId ? templates().find((t) => t.id === templateId) : null;
    const isNew = !existing;
    const data = existing || { name: '', note: '', columns: [{ name: 'Date', type: 'date', total: false }, { name: 'Description', type: 'text', total: false }, { name: 'Amount', type: 'amount', total: true }] };
    UI.openModal({
      title: isNew ? 'New layout' : `Edit “${existing.name}”`,
      sub: isNew
        ? 'Name it, describe it, and build the columns every sheet from it will start with.'
        : 'Renaming or changing the columns affects new sheets only — the ones you already made are untouched.',
      body: `<form id="templateForm" class="settings-form" novalidate>
        <div class="form-grid">
          <div class="field"><label>Layout name</label><input class="input" name="name" value="${U.esc(data.name)}" placeholder="e.g. SACCO register" required></div>
          <div class="field"><label>What it is for</label><input class="input" name="note" value="${U.esc(data.note || '')}" placeholder="A short reminder of what this sheet tracks"></div>
        </div>
        <div class="settings-sub">Columns</div>
        <div class="column-editor" id="templateColumns">
          ${data.columns.map((c, i) => templateColumnRow(c, i)).join('')}
        </div>
        <button type="button" class="btn ghost sm" data-action="template-column-add">${I('plus', 14)} Add column</button>
        <p class="form-note">Tick <strong>Total</strong> for the columns you want summed at the bottom of the sheet.</p>
        <p class="form-error" id="templateError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="template-save" data-id="${U.esc(templateId || '')}">${isNew ? 'Create layout' : 'Save layout'}</button>`,
      onMount(modal) { bindTemplateEditor(modal, isNew); },
    });
  }

  function templateColumnRow(column, index) {
    return `<div class="column-row" data-index="${index}">
      <input class="input" value="${U.esc(column.name)}" data-field="name" placeholder="Column name">
      <select class="select" data-field="type">
        <option value="text"${column.type === 'text' ? ' selected' : ''}>Text</option>
        <option value="amount"${column.type === 'amount' ? ' selected' : ''}>Amount</option>
        <option value="number"${column.type === 'number' ? ' selected' : ''}>Number</option>
        <option value="date"${column.type === 'date' ? ' selected' : ''}>Date</option>
        <option value="list"${column.type === 'list' ? ' selected' : ''}>List</option>
      </select>
      <label class="checkline small"><input type="checkbox" data-field="total"${column.total ? ' checked' : ''}> Total</label>
      <button type="button" class="icon-btn sm danger" data-action="template-column-remove" title="Remove column">${I('trash', 14)}</button>
    </div>`;
  }

  function bindTemplateEditor(modal, isNew) {
    const wrapper = modal.querySelector('#templateColumns');
    modal.querySelector('[data-action="template-column-add"]')?.addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'column-row';
      row.innerHTML = templateColumnRow({ name: '', type: 'text', total: false }, 0);
      wrapper.appendChild(row);
      row.querySelector('[data-field="name"]').focus();
    });
    modal.addEventListener('click', (e) => {
      const remove = e.target.closest('[data-action="template-column-remove"]');
      if (remove) remove.closest('.column-row').remove();
    });
    modal.querySelector('[data-action="template-save"]')?.addEventListener('click', () => {
      const name = modal.querySelector('[name="name"]').value.trim();
      const note = modal.querySelector('[name="note"]').value.trim();
      const error = modal.querySelector('#templateError');
      const show = (msg) => { error.textContent = msg; error.hidden = !msg; };
      show('');
      if (!name) return show('Give the layout a name.');
      const columns = [...modal.querySelectorAll('.column-row')].map((row) => ({
        name: row.querySelector('[data-field="name"]').value.trim() || 'Column',
        type: row.querySelector('[data-field="type"]').value,
        total: row.querySelector('[data-field="total"]').checked,
        options: row.querySelector('[data-field="type"]').value === 'list' ? ['Option 1', 'Option 2'] : undefined,
      }));
      if (!columns.length) return show('A layout needs at least one column.');
      S.commit((st) => {
        const list = st.projectTemplates || [];
        if (isNew) list.push({ id: U.uid('t'), name, note, columns });
        else {
          const target = list.find((t) => t.id === modal.querySelector('[data-action="template-save"]').dataset.id);
          if (target) { target.name = name; target.note = note; target.columns = columns; }
        }
        st.projectTemplates = list;
      });
      UI.closeModal();
      UI.refresh();
      UI.toast(isNew ? 'Layout created — start a sheet from it any time' : 'Layout updated');
    });
  }

  /* Rename and re-describe the open sheet. A sheet is one project's data, so it
     is renamed independently of the layout it started from. */
  UI.action('project-rename', () => openSheetEditor());

  function openSheetEditor() {
    const project = current();
    if (!project) return;
    UI.openModal({
      title: 'Edit this sheet',
      sub: 'Change its name and description. Columns and rows stay exactly as they are.',
      size: 'modal-sm',
      body: `<form class="settings-form" id="sheetForm" novalidate>
        <div class="field"><label>Sheet name</label><input class="input" name="name" value="${U.esc(project.name)}" placeholder="e.g. November chama" required></div>
        <div class="field"><label>What this sheet tracks</label><input class="input" name="note" value="${U.esc(project.notes || '')}" placeholder="A short reminder of what it is for"></div>
        <p class="form-note" id="sheetEditError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="sheet-save">Save sheet</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="sheet-save"]').addEventListener('click', () => {
          const name = modal.querySelector('[name="name"]').value.trim();
          const note = modal.querySelector('[name="note"]').value.trim();
          const error = modal.querySelector('#sheetEditError');
          const show = (msg) => { error.textContent = msg; error.hidden = !msg; };
          show('');
          if (!name) return show('Give the sheet a name.');
          S.commit((st) => {
            const target = st.projects.find((p) => p.id === project.id);
            if (target) {
              /* Formulas in the other sheets say this sheet by name, so they
                 follow the rename rather than silently pointing nowhere. */
              renameReferences(st, target.name, name);
              target.name = name;
              target.notes = note;
            }
          });
          UI.closeModal();
          UI.refresh();
          UI.toast('Sheet updated');
        });
      },
    });
  }

  /* Rename and delete straight from the sheets list. */
  UI.action('sheet-edit-from-list', (el) => {
    const id = el.dataset.id;
    const project = list().find((p) => p.id === id);
    if (!project) return;
    UI.openModal({
      title: 'Edit this sheet',
      sub: 'Change its name and description. Columns and rows stay exactly as they are.',
      size: 'modal-sm',
      body: `<form class="settings-form" id="sheetForm" novalidate>
        <div class="field"><label>Sheet name</label><input class="input" name="name" value="${U.esc(project.name)}" placeholder="e.g. November chama" required></div>
        <div class="field"><label>What this sheet tracks</label><input class="input" name="note" value="${U.esc(project.notes || '')}" placeholder="A short reminder of what it is for"></div>
        <p class="form-note" id="sheetEditError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="sheet-save">Save sheet</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="sheet-save"]').addEventListener('click', () => {
          const name = modal.querySelector('[name="name"]').value.trim();
          const note = modal.querySelector('[name="note"]').value.trim();
          const error = modal.querySelector('#sheetEditError');
          const show = (msg) => { error.textContent = msg; error.hidden = !msg; };
          show('');
          if (!name) return show('Give the sheet a name.');
          S.commit((st) => {
            const target = st.projects.find((p) => p.id === id);
            if (target) {
              renameReferences(st, target.name, name);
              target.name = name;
              target.notes = note;
            }
          });
          UI.closeModal();
          UI.refresh();
          UI.toast('Sheet updated');
        });
      },
    });
  });

  UI.action('sheet-delete-from-list', async (el) => {
    const id = el.dataset.id;
    const project = list().find((p) => p.id === id);
    if (!project) return;
    const ok = await UI.confirmDialog({
      title: `Delete “${project.name}”?`,
      message: 'The sheet and all its rows are removed. Export a copy first if you need it.',
      confirmLabel: 'Delete sheet', tone: 'danger',
    });
    if (!ok) return;
    S.commit((st) => { st.projects = st.projects.filter((p) => p.id !== id); });
    if (UI.state.projects.current === id) UI.state.projects.current = null;
    UI.refresh();
    UI.toast('Sheet deleted');
  });

  UI.action('projects-back', () => { UI.state.projects.current = null; UI.refresh(); });

  UI.action('project-add-row', () => {
    const project = current();
    if (!project) return;
    S.commit((st) => {
      const target = st.projects.find((p) => p.id === project.id);
      if (!target) return;
      const row = new Array(target.columns.length).fill('');
      const dateColumn = target.columns.findIndex((c) => c.type === 'date');
      if (dateColumn >= 0) row[dateColumn] = U.todayISO();
      target.rows.push(row);
    });
    UI.refresh();
  });

  UI.action('project-delete-row', (el) => {
    const project = current();
    const rowIndex = Number(el.dataset.row);
    if (!project) return;
    S.commit((st) => {
      const target = st.projects.find((p) => p.id === project.id);
      if (target) target.rows.splice(rowIndex, 1);
    });
    UI.refresh();
    UI.toast('Row deleted');
  });

  UI.action('project-delete', async () => {
    const project = current();
    if (!project) return;
    const ok = await UI.confirmDialog({
      title: `Delete “${project.name}”?`,
      message: 'The sheet and all its rows are removed. Export a copy first if you need it.',
      confirmLabel: 'Delete sheet', tone: 'danger',
    });
    if (!ok) return;
    S.commit((st) => { if (st) st.projects = (st.projects || []).filter((p) => p.id !== project.id); });
    UI.state.projects.current = null;
    UI.refresh();
    UI.toast('Sheet deleted');
  });

  UI.action('project-columns', () => {
    const project = current();
    if (!project) return;
    UI.openModal({
      title: 'Columns',
      sub: 'Name them, choose their type, and tick the ones you want totalled.',
      body: `<div class="column-editor" id="columnEditor">
        ${project.columns.map((c, i) => `
          <div class="column-row" data-index="${i}">
            <input class="input" value="${U.esc(c.name)}" data-field="name" placeholder="Column name">
            <select class="select" data-field="type">
              <option value="text"${c.type === 'text' ? ' selected' : ''}>Text</option>
              <option value="amount"${c.type === 'amount' ? ' selected' : ''}>Amount</option>
              <option value="number"${c.type === 'number' ? ' selected' : ''}>Number</option>
              <option value="date"${c.type === 'date' ? ' selected' : ''}>Date</option>
              <option value="list"${c.type === 'list' ? ' selected' : ''}>List</option>
            </select>
            <label class="checkline small"><input type="checkbox" data-field="total"${c.total ? ' checked' : ''}> Total</label>
            <button class="icon-btn sm danger" data-action="column-remove" data-index="${i}" title="Remove column">${I('trash', 14)}</button>
          </div>`).join('')}
        </div>
        <button class="btn ghost sm" data-action="column-add">${I('plus', 14)} Add column</button>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="columns-save">Save columns</button>`,
      onMount(modal) {
        const sync = () => {
          const rows = [...modal.querySelectorAll('.column-row')];
          const columns = rows.map((row) => ({
            name: row.querySelector('[data-field="name"]').value.trim() || 'Column',
            type: row.querySelector('[data-field="type"]').value,
            total: row.querySelector('[data-field="total"]').checked,
            options: undefined,
          }));
          S.commit((st) => {
            const target = st.projects.find((p) => p.id === project.id);
            if (!target) return;
            /* Renaming keeps existing values, adds new ones blank. */
            const oldNames = target.columns.map((c) => c.name);
            target.columns.forEach((c, i) => {
              if (!columns[i]) return;
              const listOptions = c.type === 'list' ? c.options : undefined;
              c.name = columns[i].name;
              c.type = columns[i].type;
              c.total = columns[i].total;
              c.options = columns[i].type === 'list' ? (listOptions || ['Option 1', 'Option 2']) : undefined;
            });
            for (let i = target.columns.length; i < columns.length; i++) {
              target.columns.push(columns[i]);
            }
            if (columns.length < target.columns.length) target.columns.length = columns.length;
            target.rows.forEach((row) => {
              while (row.length < target.columns.length) row.push('');
              row.length = target.columns.length;
            });
          });
          UI.refresh();
        };
        modal.querySelector('[data-action="column-add"]')?.addEventListener('click', () => {
          const wrapper = modal.querySelector('#columnEditor');
          const row = document.createElement('div');
          row.className = 'column-row';
          row.innerHTML = `<input class="input" value="" data-field="name" placeholder="Column name">
            <select class="select" data-field="type">
              <option value="text">Text</option><option value="amount">Amount</option>
              <option value="number">Number</option><option value="date">Date</option>
              <option value="list">List</option>
            </select>
            <label class="checkline small"><input type="checkbox" data-field="total"> Total</label>
            <button class="icon-btn sm danger" data-action="column-remove" title="Remove column">${I('trash', 14)}</button>`;
          wrapper.appendChild(row);
          row.querySelector('[data-field="name"]').focus();
        });
        modal.addEventListener('click', (e) => {
          const remove = e.target.closest('[data-action="column-remove"]');
          if (remove) remove.closest('.column-row').remove();
        });
        modal.querySelector('[data-action="columns-save"]')?.addEventListener('click', () => { sync(); UI.closeModal(); UI.toast('Columns updated'); });
      },
    });
  });

  /* ------------------------------------------------------- import / export */
  UI.action('project-import', () => {
    UI.openModal({
      title: 'Import into this sheet',
      sub: 'Read a CSV or Excel file, map its columns onto your sheet, then add the rows.',
      size: 'modal-lg',
      className: 'import-modal',
      body: `<div class="import-pick">
        <label class="import-dropzone" id="projectDrop">
          <input type="file" id="projectFile" accept=".xlsx,.xls,.csv,.tsv,.txt" hidden>
          <span class="import-drop-icon">${I('upload', 26)}</span>
          <strong>Drop an Excel or CSV file here</strong>
          <span>or click to browse</span>
        </label>
        <div id="projectMapArea" hidden>
          <div id="projectAdvice"></div>
          <div class="import-map-head">
            <div class="field"><label>Sheet</label><select class="input" id="projectSheet"></select></div>
            <div class="field"><label>Header row</label><select class="input" id="projectHeaderRow"></select></div>
          </div>
          <div class="import-targets single">
            <button type="button" class="import-target on" data-action="project-map-use"><strong>Replace this sheet's rows</strong><span>Existing rows are kept unless you choose to clear them</span></button>
          </div>
          <p class="form-error" id="projectImportError" hidden></p>
          <div class="table-wrap"><table class="data-table import-table" id="projectPreviewTable"></table></div>
          <div class="table-wrap" id="projectMapTableWrap" hidden>
            <table class="data-table import-table"><thead><tr>
              <th>Column in your file</th><th>Goes into</th><th>First values</th>
            </tr></thead><tbody id="projectMapBody"></tbody></table>
          </div>
          <p class="form-note" id="projectMapNote" hidden>Match each of your file's columns to a column in this sheet. Leave one on "Skip" to ignore it.</p>
        </div>
      </div>`,
      footer: `<div class="import-steps"><span class="on"></span><span></span></div>
        <div class="onb-actions">
          <button class="btn ghost" data-action="close-modal">Cancel</button>
          <button class="btn primary" id="projectImportGo" disabled>Import into this sheet</button>
        </div>`,
      onMount(modal) { bindImport(modal); },
    });
  });

  /* ---------------------------------------------------------- shape advice */
  /* Classifies what was uploaded, so an incompatible file is explained rather
     than silently producing junk rows. Returns one of:
       'register' — a people-by-month matrix that needs reshaping first
       'headers'  — an ordinary table with a header row
       'flat'     — rows with no usable labels
     and the columns it believes are months, when there are any. */
  const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONTH_WORDS = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
    'august', 'september', 'october', 'november', 'december'];

  function monthOf(label) {
    const t = String(label || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!t) return -1;
    if (MONTH_KEYS.indexOf(t.slice(0, 3)) >= 0) return MONTH_KEYS.indexOf(t.slice(0, 3));
    const whole = MONTH_WORDS.indexOf(t);
    if (whole >= 0) return whole;
    const iso = /(\d{4})-(\d{1,2})/.exec(String(label));
    if (iso) return Number(iso[2]) - 1;
    return -1;
  }

  function looksLikeLabels(row) {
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

  function classify(rows, headerRow) {
    const header = (rows[headerRow] || []).map((c) => String(c || '').trim());
    const monthColumns = [];
    header.forEach((h, i) => { if (monthOf(h) >= 0) monthColumns.push(i); });
    /* A register: a name first, then mostly month columns. */
    if (header.length >= 4 && monthColumns.length >= 3
      && monthColumns.length >= Math.floor((header.length - 1) * 0.7)
      && header[0] && monthOf(header[0]) < 0 && !/^[\d.,\s-]+$/.test(header[0])) {
      let numbers = 0;
      let values = 0;
      for (let r = headerRow + 1; r < Math.min(rows.length, headerRow + 8); r++) {
        monthColumns.forEach((i) => {
          const raw = String((rows[r] || [])[i] == null ? '' : rows[r][i]).trim();
          if (!raw) return;
          values += 1;
          if (/^[\d.,\s-]+$/.test(raw)) numbers += 1;
        });
      }
      if (!values || numbers / values >= 0.6) return { shape: 'register', monthColumns, header };
    }
    if (looksLikeLabels(rows[headerRow])) return { shape: 'headers', monthColumns, header };
    /* Look one row down before giving up: many sheets open with a title. */
    if (looksLikeLabels(rows[headerRow + 1])) return { shape: 'headers', monthColumns, header, suggestRow: headerRow + 1 };
    return { shape: 'flat', monthColumns, header };
  }

  /* Reshapes a register into rows this sheet can hold: date, name, amount. */
  function unpivotRegister(sheet, headerRow, plan, year, project) {
    const out = [];
    const nameCol = 0;
    const dateCol = project.columns.findIndex((c) => c.type === 'date');
    const nameTarget = project.columns.findIndex((c) => c.type !== 'date' && c.type !== 'amount');
    const amountCols = project.columns.filter((c) => c.type === 'amount').map((c) => project.columns.indexOf(c));
    plan.monthColumns.forEach((fileCol, order) => {
      const month = monthOf(plan.header[fileCol]);
      for (let r = headerRow + 1; r < sheet.rows.length; r++) {
        const who = String((sheet.rows[r] || [])[nameCol] == null ? '' : sheet.rows[r][nameCol]).trim();
        if (!who) continue;
        const raw = String((sheet.rows[r] || [])[fileCol] == null ? '' : sheet.rows[r][fileCol]).trim();
        if (!raw || /^n\/?a$/i.test(raw)) continue;
        const amount = parseFloat(raw.replace(/[^0-9.\-]/g, ''));
        if (!isFinite(amount) || amount <= 0) continue;
        const day = String(new Date(year, month + 1, 0).getDate()).padStart(2, '0');
        const values = project.columns.map((c, i) => {
          if (i === dateCol) return `${year}-${String(month + 1).padStart(2, '0')}-${day}`;
          if (i === nameTarget) return who;
          if (amountCols.indexOf(i) >= 0 && amountCols[0] === i) return amount;
          return '';
        });
        out.push({ values, date: `${year}-${String(month + 1).padStart(2, '0')}-${day}`, person: who, amount });
      }
    });
    return out;
  }

  /* The expected shape of this sheet, in words the user can act on. */
  function expectedFormat(project) {
    const cols = project.columns.map((c) => c.name + (c.total ? ' (total)' : ''));
    return cols.join(' · ');
  }

/* Explains what the file is and what this sheet expects. */
    /* Takes the modal explicitly: this runs at module level, and the modal only
     exists while a dialog is open. Reading it as a closure variable is how
     every import used to die with "modal is not defined". */
    function advise(modal, ctx) {
      const sheets = ctx.sheets, sheetIndex = ctx.sheetIndex, headerRow = ctx.headerRow;
      const project = ctx.project, showError = ctx.showError;
      const box = modal.querySelector('#projectAdvice');
      if (!box) return;
      const sheet = sheets[sheetIndex];
      if (!sheet) { box.innerHTML = ''; return; }
      const plan = classify(sheet.rows, headerRow);
      ctx.advice = plan;

      /* --- a register: reshape it ------------------------------------- */
      if (plan.shape === 'register') {
        const rows = unpivotRegister(sheet, headerRow, plan, ctx.unpivotYear, project);
        box.innerHTML = `<div class="callout">
          <span class="callout-icon">${I('layers', 18)}</span>
          <div><strong>That file is a register of people by month.</strong>
          <p>Its columns are <em>${U.esc(plan.header.slice(1).filter(Boolean).join(', '))}</em> and its first column is <em>${U.esc(plan.header[0])}</em>.
          This sheet holds one row per entry, so Moneta will turn each name-and-month pair into its own row.</p>
          <div class="form-grid" style="margin-top:10px">
            <div class="field"><label>Which year are these months?</label>
              <input class="input" type="number" id="projectUnpivotYear" min="1990" max="2100" value="${ctx.unpivotYear}"></div>
            <div class="field"><label>Rows this will create</label>
              <input class="input" value="${rows.length}" disabled></div>
          </div>
          <p class="form-note">Each cell becomes one row dated at the end of its month. Blank cells and "NA" are skipped.</p></div>
        </div>`;
        const yearInput = box.querySelector('#projectUnpivotYear');
        if (yearInput) yearInput.addEventListener('input', () => {
          ctx.unpivotYear = Number(yearInput.value) || new Date().getFullYear();
          advise(modal, ctx);
        });
        modal.querySelector('#projectMapTableWrap').hidden = true;
        modal.querySelector('#projectMapNote').hidden = true;
        modal.querySelector('#projectPreviewTable').innerHTML = '';
        modal.querySelector('#projectImportGo').disabled = rows.length === 0;
        if (!rows.length) showError('Nothing usable came out of that grid — check the amounts are numbers and a year is set.');
        else showError('');
        return;
      }

      /* --- a plain table: match the columns --------------------------- */
      modal.querySelector('#projectMapTableWrap').hidden = false;
      modal.querySelector('#projectMapNote').hidden = false;
      const head = plan.header;
      const previewRows = sheet.rows.slice(headerRow + 1, headerRow + 4);

      /* Default the ctx.mapping by matching names where possible. */
      const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!ctx.mapping.length) {
        ctx.mapping = head.map((h) => {
          const key = norm(h);
          if (!key) return -1;
          const exact = project.columns.findIndex((c) => norm(c.name) === key);
          if (exact >= 0) return exact;
          const partial = project.columns.findIndex((c) => key.indexOf(norm(c.name)) >= 0 || norm(c.name).indexOf(key) >= 0);
          return partial;
        });
      }

      const body = modal.querySelector('#projectMapBody');
      body.innerHTML = head.map((h, i) => {
        const chosen = ctx.mapping[i] == null ? -1 : ctx.mapping[i];
        const values = previewRows.map((r) => r[i]).filter(Boolean).slice(0, 2).map(U.esc).join(' · ') || '—';
        const options = project.columns.map((c, ci) =>
          `<option value="${ci}"${ci === chosen ? ' selected' : ''}>${U.esc(c.name)}</option>`).join('');
        return `<tr>
          <td><div class="cell-main">${U.esc(h || ('Column ' + (i + 1)))}</div></td>
          <td><select class="input" data-proj-map="${i}">
            <option value="-1"${chosen < 0 ? ' selected' : ''}>Skip this column</option>${options}</select></td>
          <td><div class="cell-sub">${values}</div></td>
        </tr>`;
      }).join('');

      body.querySelectorAll('[data-proj-map]').forEach((sel) => {
        sel.addEventListener('change', () => {
          ctx.mapping[Number(sel.dataset.projMap)] = Number(sel.value);
          advise(modal, ctx);
        });
      });

      /* --- the verdict ------------------------------------------------ */
      /* Nothing matched by name? Fall back to position: column 1 of the file
         goes to column 1 of this sheet, so a differently shaped file is still
         importable and any pair can be corrected above. */
      const named = ctx.mapping.filter((m) => m >= 0).length;
      if (!named) ctx.mapping = head.map((_, i) => (i < project.columns.length ? i : -1));
      const matched = ctx.mapping.filter((m) => m >= 0).length;
      const used = new Set(ctx.mapping.filter((m) => m >= 0));
      let note = '';
      if (!named && matched) {
        note = `<strong>No column names matched, so columns were paired by position.</strong> Change any pair above before importing.`;
      } else if (matched === 0) {
        note = `<strong>Nothing to import from that file.</strong> Expected: <em>${U.esc(expectedFormat(project))}</em>`;
      } else if (used.size < matched) {
        note = `<strong>Two of your columns point at the same field.</strong> Only the last one will be used — pick a different one.`;
      } else if (plan.shape === 'flat') {
        note = `<strong>No header row found in that file.</strong> Try choosing a different row above. This sheet expects: <em>${U.esc(expectedFormat(project))}</em>`;
      } else if (head.length !== project.columns.length) {
        note = `<strong>Heads up:</strong> your file has ${head.length} columns and this sheet has ${project.columns.length}. Columns past the end are skipped, and sheet fields you leave unmatched stay empty.`;
      }
      box.innerHTML = note ? `<div class="callout"><span class="callout-icon">${I('info', 18)}</span><div>${note}</div></div>` : '';

      modal.querySelector('#projectImportGo').disabled = matched === 0;
      if (matched) showError('');
    }

function bindImport(modal) {
    const project = current();
    /* One object holds the dialog state. The shape adviser runs at module
       level and takes this explicitly, so the state cannot end up out of
       reach — which is exactly how import was broken. */
    const ctx = {
      sheets: [], sheetIndex: 0, headerRow: 0,
      /* fileColumn -> sheet column index (or -1 to skip). */
      mapping: [], advice: null, unpivotYear: new Date().getFullYear(),
      project,
      showError(msg) {
        const box = modal.querySelector('#projectImportError');
        if (!box) return;
        box.textContent = msg;
        box.hidden = !msg;
      },
    };

    function drawPreview() {
      const sheet = ctx.sheets[ctx.sheetIndex];
      if (!sheet) return;
      const head = sheet.rows[ctx.headerRow] || [];
      const preview = sheet.rows.slice(ctx.headerRow + 1, ctx.headerRow + 5);
      const table = modal.querySelector('#projectPreviewTable');
      table.innerHTML = `<thead><tr><th>Column in your file</th><th>Column in your sheet</th><th>First values</th></tr></thead>
        <tbody>${head.map((h, i) => {
          const picked = project.columns[i] ? project.columns[i].name : '—';
          const values = preview.map((r) => r[i]).filter(Boolean).slice(0, 2).map(U.esc).join(' · ') || '—';
          return `<tr><td><div class="cell-main">${U.esc(h || ('Column ' + (i + 1)))}</div></td>
            <td><div class="cell-main">${U.esc(picked)}</div></td>
            <td><div class="cell-sub">${values}</div></td></tr>`;
        }).join('')}</tbody>`;
      /* Whether "Add rows" is usable is decided by advise(), which knows the
         mapping — not here, where only the raw columns are visible. */
    }

    function chooseHeader(index) {
      ctx.headerRow = index;
      /* A different header row means a different mapping, so start it again. */
      ctx.mapping = [];
      drawPreview();
      advise(modal, ctx);
    }

    async function read(file) {
      ctx.showError('');
      try {
        const ab = await file.arrayBuffer();
        const isCsv = /\.(csv|tsv|txt)$/i.test(file.name);
        ctx.sheets = isCsv ? M.Sheets.fromCSV(new TextDecoder().decode(ab)) : await M.Sheets.fromXLSX(ab);
        ctx.sheetIndex = 0;
        const first = ctx.sheets[0].rows;
        ctx.headerRow = 0;
        for (let i = 0; i < Math.min(10, first.length); i++) {
          if ((first[i] || []).filter((c) => c).length >= 2) { ctx.headerRow = i; break; }
        }
        const sheetSelect = modal.querySelector('#projectSheet');
        sheetSelect.innerHTML = ctx.sheets.map((s, i) => `<option value="${i}"${i === 0 ? ' selected' : ''}>${U.esc(s.name)}</option>`).join('');
        const headerSelect = modal.querySelector('#projectHeaderRow');
        headerSelect.innerHTML = Array.from({ length: Math.min(12, first.length) }, (_, i) =>
          `<option value="${i}"${i === ctx.headerRow ? ' selected' : ''}>Row ${i + 1}</option>`).join('');
        sheetSelect.onchange = () => { ctx.sheetIndex = Number(sheetSelect.value); ctx.mapping = []; drawPreview(); advise(modal, ctx); };
        headerSelect.onchange = () => chooseHeader(Number(headerSelect.value));
        modal.querySelector('#projectMapArea').hidden = false;
        ctx.mapping = [];
        drawPreview();
        advise(modal, ctx);
      } catch (error) {
        ctx.showError(error.message || 'That file could not be read.');
      }
    }

    const input = modal.querySelector('#projectFile');
    const drop = modal.querySelector('#projectDrop');
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) read(e.dataTransfer.files[0]);
    });
    input.addEventListener('change', () => { if (input.files[0]) read(input.files[0]); });

    modal.querySelector('#projectImportGo')?.addEventListener('click', () => {
      const sheet = ctx.sheets[ctx.sheetIndex];
      if (!sheet) return;
      let added = 0;

      /* --- a register was reshaped -------------------------------------- */
      if (ctx.advice && ctx.advice.shape === 'register') {
        const rows = unpivotRegister(sheet, ctx.headerRow, ctx.advice, ctx.unpivotYear, project);
        if (!rows.length) { ctx.showError('Nothing usable came out of that grid.'); return; }
        S.commit((st) => {
          const target = st.projects.find((p) => p.id === project.id);
          if (!target) return;
          rows.forEach((r) => target.rows.push(r.values));
          added = rows.length;
        });
        UI.closeModal();
        UI.refresh();
        UI.toast(`${added} rows added to ${project.name} from ${sheet.name}`);
        return;
      }

      /* --- an ordinary table, mapped column by column ------------------- */
      const head = sheet.rows[ctx.headerRow] || [];
      const map = ctx.mapping.length ? ctx.mapping : head.map((_, i) => (i < project.columns.length ? i : -1));
      if (!map.some((m) => m >= 0)) { ctx.showError('Match at least one column before adding rows.'); return; }

      S.commit((st) => {
        const target = st.projects.find((p) => p.id === project.id);
        if (!target || !sheet) return;
        sheet.rows.slice(ctx.headerRow + 1).forEach((row) => {
          if (!row.some((c) => String(c || '').trim())) return;
          const values = target.columns.map((c, i) => {
            /* The last file column mapped here wins, so a stale default can
               never silently override a deliberate choice. */
            let source = -1;
            map.forEach((m, fileCol) => { if (m === i) source = fileCol; });
            if (source < 0) return '';
            let raw = row[source];
            if (raw == null) raw = '';
            if (c.type === 'amount' || c.type === 'number') {
              const n = parseFloat(String(raw).replace(/[^0-9.\-]/g, ''));
              return isFinite(n) ? n : '';
            }
            if (c.type === 'date') {
              const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw).trim());
              if (iso) return iso[0];
              const serial = Number(String(raw).trim());
              if (isFinite(serial) && serial > 20000 && serial < 80000) {
                const d = new Date(Math.round((serial - 25569) * 86400000));
                return d.toISOString().slice(0, 10);
              }
              return String(raw).trim();
            }
            return String(raw).trim();
          });
          target.rows.push(values);
          added += 1;
        });
      });
      UI.closeModal();
      UI.refresh();
      UI.toast(added ? `${added} rows added to ${project.name}` : 'No rows found in that file');
    });
  }

  UI.action('project-export-csv', async () => {
    const project = current();
    if (!project) return;
    const rows = [project.columns.map((c) => c.name)];
    project.rows.forEach((row) => rows.push(row.map((v) => (v == null ? '' : v))));
    rows.push(project.columns.map((c) => (c.total ? totals(project)[c.name] : '')));
    if (await UI.exportRows(`${slug(project.name)}.csv`, rows)) UI.toast('CSV downloaded');
  });

  UI.action('project-export-xls', async () => {
    const project = current();
    if (!project) return;
    /* Real .xlsx through the shared writer: styled header band, zebra rows,
       currency/number/date formats, frozen + repeating header, filters,
       print setup, column widths carried over from the sheet, a totals row
       with live SUM formulas, and formula cells exported as LIVE Excel
       formulas (with the value Moneta computed as their cached result).
       Moneta row 2 is the first data row; in the file the header is row 4
       and data starts at row 5, so every reference shifts by +3. */
    try {
      const totalsRow = totals(project);
      const shiftRef = (col, row) => col.toUpperCase() + (Number(row) + 3);
      const excelFormula = (raw) => {
        let f = String(raw).trim().replace(/^=/, '');
        f = f.replace(/'((?:[^']|'')+)'\s*[.!]\s*([A-Za-z]{1,3})(\d+)(?::([A-Za-z]{1,3})(\d+))?/g,
          (_m, sheet, c1, r1, c2, r2) => `'${sheet}'!${shiftRef(c1, r1)}` + (c2 ? ':' + shiftRef(c2, r2) : ''));
        f = f.replace(/([A-Za-z0-9_]+)\s*[.!]\s*([A-Za-z]{1,3})(\d+)(?::([A-Za-z]{1,3})(\d+))?/g,
          (_m, sheet, c1, r1, c2, r2) => `'${sheet}'!${shiftRef(c1, r1)}` + (c2 ? ':' + shiftRef(c2, r2) : ''));
        f = f.replace(/(?<![A-Za-z0-9_!.:])([A-Za-z]{1,3})(\d+)(?::([A-Za-z]{1,3})(\d+))?(?![A-Za-z0-9_])/g,
          (_m, c1, r1, c2, r2) => shiftRef(c1, r1) + (c2 ? ':' + shiftRef(c2, r2) : ''));
        return f;
      };
      const formulaValue = (rowIndex, colIndex, raw) => {
        const cached = computedValue(project, rowIndex, colIndex, raw);
        if (!M.Formula || !M.Formula.compile(raw)) return cached == null ? '' : cached;
        const selfName = String(project.name || '').toLowerCase();
        const external = (M.Formula.sources(raw) || []).some((s) => s !== 'self' && s !== selfName);
        if (external) return cached == null ? '' : cached;
        return { f: excelFormula(raw), v: cached == null ? 0 : cached };
      };
      const dateValue = (raw) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw || '').trim());
        if (!m) return raw;
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return (d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])) ? d : raw;
      };
      const tabRows = project.rows.map((row, rowIndex) => project.columns.map((c, i) => {
        const raw = row[i] == null ? '' : row[i];
        if (M.Formula && M.Formula.isFormula(raw)) return formulaValue(rowIndex, i, raw);
        if (c.type === 'date') return raw === '' ? '' : dateValue(raw);
        if (c.type === 'amount' || c.type === 'number') {
          if (raw === '') return '';
          const cleaned = String(raw).replace(/,/g, '').replace(/[^0-9.\-]/g, '');
          const n = Number(cleaned);
          return cleaned !== '' && isFinite(n) && /^-?\d*\.?\d+$/.test(cleaned) ? n : raw;
        }
        return raw;
      }));
      const firstData = 5, lastData = project.rows.length + 4;
      const tab = {
        name: project.name.slice(0, 31) || 'Sheet',
        title: project.name,
        subtitle: project.notes || `${project.rows.length} row${project.rows.length === 1 ? '' : 's'} · ${project.columns.length} column${project.columns.length === 1 ? '' : 's'}`,
        columns: project.columns.map((c, i) => ({
          label: c.name,
          kind: c.type === 'amount' ? 'money' : c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text',
          width: Math.max(10, Math.round(((project.widths || [])[i] || 150) / 7.2)),
        })),
        rows: tabRows,
        total: project.columns.map((c, i) => {
          if (!c.total) return '';
          const v = totalsRow[c.name];
          if (v == null) return '';
          if (!project.rows.length) return v;
          const letter = M.Xlsx.colRef(i);
          return { f: `SUM(${letter}${firstData}:${letter}${lastData})`, v };
        }),
      };
      if (await M.Xlsx.save(`${slug(project.name)}.xlsx`, [tab])) UI.toast('Excel workbook downloaded');
    } catch (e) {
      console.error('Project Excel export failed', e);
      UI.toast('Excel export failed — ' + (e && e.message ? e.message : 'try again'), 'error');
    }
  });

  function slug(name) {
    return String(name || 'sheet').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sheet';
  }

  function pageHead(opts) { return UI.pageHead(opts); }
  function money(n) { return U.fmtMoney(n); }
})(window.M);