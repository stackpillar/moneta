/* Cross-checks every UI.x / M.Notify.x / M.Auth.x call used by the page modules
   against what those modules actually export. This is the check that catches
   the "UI.greeting is not a function" class of bug everywhere at once. */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = 'D:/opencode/money-app/assets/';

function exportedNames(file, marker) {
  const src = fs.readFileSync(path.join(DIR, file), 'utf8');
  const lines = src.split('\n');
  const inline = lines.find((l) => l.includes(marker) && l.trim().endsWith('};'));
  let block;
  if (inline) block = inline.slice(inline.indexOf('{') + 1, inline.lastIndexOf('}'));
  else {
    const start = lines.findIndex((l) => l.includes(marker));
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && lines[end].trim() !== '};') end += 1;
    block = lines.slice(start + 1, end).join('\n');
  }
  const set = new Set();
  block.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/:\s*/g, ' ')
    .replace(/\(.*?\)/g, ' ')
    .split(/[,{}\n;]/)
    .map((p) => p.trim())
    .filter((p) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(p))
    .forEach((p) => set.add(p));
  /* Aliased exports: `foo: bar` exports bar's value under the name foo. */
  block.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').forEach((l) => {
    const m = /([A-Za-z0-9_$]+)\s*:\s*([A-Za-z0-9_$]+)/.exec(l.trim());
    if (m) set.add(m[1]);
  });
  return set;
}

const apis = {
  'UI': exportedNames('ui.js', 'M.UI = {'),
  'M.Notify': exportedNames('notify.js', 'M.Notify = {'),
  'M.Auth': exportedNames('auth.js', 'M.Auth = {'),
  'M.Sync': exportedNames('sync.js', 'M.Sync = {'),
  'M.Theme': exportedNames('utils.js', 'M.Theme ='),
  'M.Store': exportedNames('store.js', 'M.Store = {'),
  'M.Import': exportedNames('import.js', 'M.Import = {'),
  'M.Sheets': exportedNames('xlsx.js', 'M.Sheets = {'),
};

/* M.Theme and M.Import/M.Sheets are single-line exports; handle inline forms. */
for (const [name, file, marker] of [
  ['M.Theme', 'utils.js', 'M.Theme = {'],
  ['M.Import', 'import.js', 'M.Import = {'],
  ['M.Sheets', 'xlsx.js', 'M.Sheets = {'],
]) {
  const src = fs.readFileSync(path.join(DIR, file), 'utf8');
  const m = new RegExp(marker.replace(/[{}]/g, '\\$&') + '([^;]*);').exec(src);
  if (m) {
    const set = new Set();
    m[1].split(',').map((p) => p.trim()).filter(Boolean).forEach((p) => {
      const clean = p.replace(/[^A-Za-z0-9_$].*$/, '');
      if (clean) set.add(clean);
      /* key: value form */
      const kv = /([A-Za-z0-9_$]+)\s*:\s*/.exec(p);
      if (kv) set.add(kv[1]);
    });
    apis[name] = set;
  }
}

const callers = fs.readdirSync(DIR).filter((f) => f.endsWith('.js'));
const problems = [];

for (const file of callers) {
  const src = fs.readFileSync(path.join(DIR, file), 'utf8');
  for (const [api, names] of Object.entries(apis)) {
    if (!names) continue;
    /* UI.foo( ... ) or UI.foo, — the object may be written as a local alias. */
    const re = new RegExp('\\b' + api.replace('.', '\\.') + '\\.([A-Za-z0-9_$]+)', 'g');
    let m;
    while ((m = re.exec(src))) {
      const name = m[1];
      if (!names.has(name)) problems.push(file + ' calls ' + api + '.' + name + ' — not exported');
    }
  }
}

/* Also flag local aliases: const UI = M.UI is common, check bare calls too. */
const aliasCheck = (alias, api, file, src) => {
  const names = apis[api];
  if (!names) return;
  const re = new RegExp('\\b' + alias + '\\.([A-Za-z0-9_$]+)', 'g');
  let m;
  while ((m = re.exec(src))) {
    if (!names.has(m[1])) problems.push(file + ' calls ' + alias + '.' + m[1] + ' (' + api + ') — not exported');
  }
};

for (const file of callers) {
  const src = fs.readFileSync(path.join(DIR, file), 'utf8');
  if (/const\s+UI\s*=\s*M\.UI/.test(src)) aliasCheck('UI', 'UI', file, src);
  if (/const\s+PH\s*=\s*M\.PH/.test(src)) aliasCheck('PH', 'PH', file, src);
}

const unique = [...new Set(problems)];
console.log(unique.length ? unique.join('\n') : 'No unknown API calls found across ' + callers.length + ' modules.');