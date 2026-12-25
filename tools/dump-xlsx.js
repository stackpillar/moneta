/* Lists the raw parts inside an .xlsx and prints the ones that matter, so the
   importer can be matched to the file rather than guessed at. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const file = process.argv[2];
if (!file) { console.error('usage: node tools/dump-xlsx.js <file.xlsx>'); process.exit(1); }

const TMP = path.join(os.tmpdir(), 'xlsx-raw-' + Date.now());
fs.mkdirSync(TMP, { recursive: true });
execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${file}' -DestinationPath '${TMP}' -Force"`, { stdio: 'ignore' });

const files = [];
(function walk(d, rel) {
  fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const full = path.join(d, e.name);
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(full, r);
    else files.push({ r, size: fs.statSync(full).size });
  });
})(TMP, '');

console.log('PARTS:');
files.forEach((f) => console.log('  ' + f.r.padEnd(38) + (f.size / 1024).toFixed(1) + ' KB'));

const show = (p, label) => {
  const full = path.join(TMP, p);
  if (!fs.existsSync(full)) { console.log('\n' + label + ': (missing)'); return; }
  const text = fs.readFileSync(full, 'utf8');
  console.log('\n=== ' + label + ' (' + text.length + ' bytes) ===');
  console.log(text.slice(0, 1600));
};

show('xl/workbook.xml', 'workbook.xml');
show('xl/worksheets/sheet1.xml', 'sheet1.xml');
fs.rmSync(TMP, { recursive: true, force: true });