/* Interpolate the dumped smoke script and syntax-check it like a browser would. */
'use strict';
const fs = require('fs');
const raw = fs.readFileSync('D:/opencode/money-app/dist/dump-raw.js', 'utf8');
const out = raw
  .replace(/\$\{JSON\.stringify\(freshName\)\}/g, '"fresh"')
  .replace(/\$\{JSON\.stringify\(freshPass\)\}/g, '"pass"');
fs.writeFileSync('D:/opencode/money-app/dist/dump-clean.js', out);
try {
  new Function('return (' + out + ')');
  console.log('parses fine');
} catch (e) {
  console.log('FAILS: ' + e.message);
}