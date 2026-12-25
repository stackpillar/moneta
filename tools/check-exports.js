/* Finds functions defined in a module but never exported — the bug class that
   silently breaks whole pages without a syntax error.
   Usage: node tools/check-exports.js */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = 'D:/opencode/money-app/assets/';

/* Export blocks this project uses, per file. */
const BLOCKS = {
  'ui.js': 'M.UI = {',
  'auth.js': 'M.Auth = {',
  'sync.js': 'M.Sync = {',
  'notify.js': 'M.Notify = {',
  'store.js': 'M.Store = {',
  'utils.js': 'M.U = {',
  'xlsx.js': 'M.Sheets = {',
};

const namesIn = (text) => {
  const set = new Set();
  text.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\b(return|function|const|let|var|if|for)\b/g, ' ')
    .split(/[,{}\n;]/)
    .map((p) => p.trim())
    .filter((p) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(p))
    .forEach((p) => set.add(p));
  return set;
};

for (const file of Object.keys(BLOCKS)) {
  const src = fs.readFileSync(path.join(DIR, file), 'utf8');
  const lines = src.split('\n');
  const marker = BLOCKS[file];

  /* Single-line exports such as `M.Sheets = { a, b, c };` */
  const inline = lines.find((l) => l.includes(marker) && l.trim().endsWith('};'));
  let blockText = null;
  if (inline) blockText = inline.slice(inline.indexOf('{') + 1, inline.lastIndexOf('}'));
  else {
    const start = lines.findIndex((l) => l.includes(marker));
    if (start < 0) { console.log(file + ': export block not found'); continue; }
    let end = start + 1;
    while (end < lines.length && lines[end].trim() !== '};') end += 1;
    blockText = lines.slice(start + 1, end).join('\n');
  }
  const exported = namesIn(blockText);

  const bodyEnd = inline ? lines.indexOf(inline) : lines.findIndex((l) => l.includes(marker));
  const defs = [];
  lines.slice(0, bodyEnd).forEach((l) => {
    const m = /^\s{2}function ([A-Za-z0-9_$]+)\s*\(/.exec(l);
    if (m) defs.push(m[1]);
  });
  const missing = defs.filter((d) => !exported.has(d));
  console.log(
    file.padEnd(16) + 'defined ' + String(defs.length).padStart(3) +
    '  exported ' + String(exported.size).padStart(3) +
    (missing.length ? '  MISSING: ' + missing.join(', ') : '  ok')
  );
}