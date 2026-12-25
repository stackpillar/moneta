/* Bisect projects.js: truncate it at a marker and report whether the boot
   error still appears. Usage: node tools/truncate-projects.js <marker> */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/projects.js';
const backup = 'D:/opencode/money-app/assets/projects.full.js';

if (!fs.existsSync(backup)) fs.writeFileSync(backup, fs.readFileSync(p));
const src = fs.readFileSync(backup, 'utf8');
const marker = process.argv[2];
if (!marker) {
  fs.writeFileSync(p, src);
  console.log('restored full file');
  process.exit(0);
}
const cut = src.indexOf(marker);
if (cut < 0) { console.error('marker not found'); process.exit(1); }
/* Keep the IIFE closed. */
fs.writeFileSync(p, src.slice(0, cut) + '\n})(window.M);\n');
console.log('truncated at', marker);