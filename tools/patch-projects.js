/* Remove the hard-coded TEMPLATES list from projects.js so layouts come from
   the account's stored, editable projectTemplates. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/projects.js';
let s = fs.readFileSync(p, 'utf8');

const start = s.indexOf('const TEMPLATES = [');
const end = s.indexOf('function list()');
if (start < 0 || end < 0 || end <= start) {
  console.error('markers not found', { start, end });
  process.exit(1);
}

const replacement = `/* Layouts are stored on the account, so they can be renamed, edited,
     added and deleted. The store seeds a starter set for every new account. */
  function templates() { return S.get().projectTemplates || []; }

  function blankProject(templateId) {
    const template = (templateId ? templates().find((t) => t.id === templateId) : null) || {
      id: U.uid('t'), name: 'My sheet', note: '',
      columns: [{ name: 'Date', type: 'date', total: false }, { name: 'Description', type: 'text', total: false }, { name: 'Amount', type: 'amount', total: true }],
    };
    return {
      id: U.uid('p'),
      name: template.name,
      notes: template.note || '',
      columns: template.columns.map((c) => Object.assign({}, c)),
      rows: [],
    };
  }

`;

s = s.slice(0, start) + replacement + s.slice(end);

/* Remove the old blankProject definition that followed list()/current(). */
const oldBlankStart = s.indexOf('function blankProject(templateId) {', s.indexOf('function current()'));
if (oldBlankStart >= 0) {
  const oldBlankEnd = s.indexOf('function totals(project)', oldBlankStart);
  if (oldBlankEnd > oldBlankStart) s = s.slice(0, oldBlankStart) + s.slice(oldBlankEnd);
}

fs.writeFileSync(p, s);
console.log('projects.js now uses stored layouts');