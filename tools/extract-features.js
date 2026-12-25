/* Extract the exact script strings passed to executeJavaScript and check them. */
'use strict';
const fs = require('fs');
const src = fs.readFileSync('D:/opencode/money-app/tools/smoke-test.js', 'utf8');

const freshName = 'xuser';
const freshPass = 'pw123456';
const rotatedPass = 'brand-new-pass-9';

/* Walk the source and pull the template literal (respecting escapes) after
   every executeJavaScript( occurrence. */
const opener = 'executeJavaScript(`';
let from = 0;
let index = 0;
while (true) {
  const start = src.indexOf(opener, from);
  if (start < 0) break;
  index++;
  let i = start + opener.length;
  let out = '';
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') { out += src[i] + src[i + 1]; i += 2; continue; }
    if (ch === '`') break;
    out += ch;
    i++;
  }
  from = i + 1;

  let code = out;
  code = code.replace(/\$\{JSON\.stringify\(freshName\)\}/g, JSON.stringify(freshName));
  code = code.replace(/\$\{JSON\.stringify\(freshPass\)\}/g, JSON.stringify(freshPass));
  code = code.replace(/\$\{JSON\.stringify\(rotatedPass\)\}/g, JSON.stringify(rotatedPass));
  code = code.replace(/\\`/g, '`');

  try {
    /* eslint-disable-next-line no-new-func */
    new Function('return (' + code + ')');
  } catch (e) {
    console.log('=== script ' + index + ' FAILS: ' + e.message);
    console.log(code.split('\n').slice(0, 60).join('\n'));
    fs.writeFileSync('D:/opencode/money-app/dist/failing-script.js', code);
  }
}
console.log('checked ' + index + ' scripts');