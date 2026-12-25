'use strict';
/* Check every js(`...`) script in a test file for balanced shells, so a
   quoting mistake is caught before it runs on the page. */
const fs = require('fs');
const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');
const lines = src.split('\n');
const BT = String.fromCharCode(96);
const open = 'js(`';
let found = 0;
lines.forEach((line, i) => {
  let idx = line.indexOf(open);
  while (idx >= 0) {
    /* Find the closing backtick on this or a later line. */
    let depth = 0;
    let j = i;
    let pos = idx + open.length;
    let end = -1;
    while (j < lines.length) {
      const l = lines[j];
      for (let c = pos; c < l.length; c++) {
        if (l[c] === BT) { end = j; break; }
      }
      if (end >= 0) break;
      j += 1;
      pos = 0;
    }
    if (end < 0) { console.log((i + 1) + ': unterminated js(`'); return; }
    const script = lines.slice(i, end + 1).join('\n').slice(idx + open.length, 9999).replace(new RegExp(BT + '.*$'), '');
    const stripped = script.split(/\r?\n/);
    const body = stripped.join('\n').replace(new RegExp(BT + '[^\n]*$'), '');
    found += 1;
    let ok = true;
    let why = '';
    try {
      /* eslint-disable-next-line no-new */
      new Function(body);
    } catch (e) {
      if (!/Unexpected end of input/.test(e.message)) { ok = false; why = e.message; }
    }
    const bal = (s, o, c) => {
      let d = 0;
      for (const ch of s) { if (ch === o) d += 1; else if (ch === c) d -= 1; }
      return d;
    };
    const parens = bal(body, '(', ')');
    const braces = bal(body, '{', '}');
    const brackets = bal(body, '[', ']');
    if (parens || braces || brackets) {
      ok = false;
      why = 'unbalanced ( ' + parens + ' { ' + braces + ' [ ' + brackets;
    }
    if (!ok) console.log('line ' + (i + 1) + ': ' + why + '\n   ' + body.split('\n')[0].slice(0, 70));
    idx = line.indexOf(open, idx + 1);
  }
});
console.log('checked ' + found + ' page scripts');