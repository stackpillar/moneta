/* Dump the script handed to executeJavaScript for a given constant name. */
'use strict';
const fs = require('fs');
const path = require('path');

const which = process.argv[2] || 'features';
const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'smoke-test.js'), 'utf8');

const opener = 'executeJavaScript(`';
let from = 0;
let found = null;
let index = 0;
while (true) {
  const start = src.indexOf('const ' + which + ' = await win.webContents.' + opener, from);
  if (start >= 0) { found = start; break; }
  index++;
  from = src.indexOf(opener, from) + 1;
  if (from === 0) break;
}
if (found == null) {
  console.error('not found');
  process.exit(1);
}

const openerIndex = src.indexOf(opener, found) + opener.length;
let i = openerIndex;
let out = '';
while (i < src.length) {
  const ch = src[i];
  if (ch === '\\') { out += src[i] + src[i + 1]; i += 2; continue; }
  if (ch === '`') break;
  out += ch;
  i += 1;
}
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'dump-' + which + '.js'), out);
console.log('wrote dist/dump-' + which + '.js (' + out.length + ' chars)');