/* Moves the recurring-entry functions inside the module's IIFE, after the
   shared constants, so U/I/UI/PH actually resolve. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/pages-settings.js';
let s = fs.readFileSync(p, 'utf8');

const START = '/* ---- recurring entries ------------------------------------------------ */';
const END = '/* Moneta — settings and data management */';
const startAt = s.indexOf(START);
const endAt = s.indexOf(END);
if (startAt < 0 || endAt < 0 || endAt <= startAt) {
  console.log('markers not found');
  process.exit(1);
}

const block = s.slice(startAt, endAt).replace(/\s+$/, '');
s = s.slice(0, startAt) + s.slice(endAt);

const anchor = 'const money = U.fmtMoney;';
const anchorAt = s.indexOf(anchor);
if (anchorAt < 0) { console.log('anchor not found'); process.exit(1); }
const at = anchorAt + anchor.length;
s = s.slice(0, at) + '\n\n' + block + '\n' + s.slice(at);

fs.writeFileSync(p, s);
console.log('moved recurring functions inside the module');