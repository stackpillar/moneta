/* Syntax-check every script string handed to executeJavaScript in the smoke test. */
'use strict';
const fs = require('fs');
const src = fs.readFileSync('D:/opencode/money-app/tools/smoke-test.js', 'utf8');
const freshName = 'xuser';
const freshPass = 'pw123456';
const rotatedPass = 'brand-new-pass-9';

const re = /executeJavaScript\(`([\s\S]*?)`\)/g;
let m;
let i = 0;
let bad = 0;
while ((m = re.exec(src))) {
  i++;
  let code = m[1];
  code = code.replace(/\$\{JSON\.stringify\(freshName\)\}/g, JSON.stringify(freshName));
  code = code.replace(/\$\{JSON\.stringify\(freshPass\)\}/g, JSON.stringify(freshPass));
  code = code.replace(/\$\{JSON\.stringify\(rotatedPass\)\}/g, JSON.stringify(rotatedPass));
  try {
    new Function('return (' + code + ')');
  } catch (e) {
    bad++;
    const line = src.slice(0, m.index).split('\n').length;
    console.log('SCRIPT ' + i + ' (line ' + line + ') FAILS: ' + e.message);
  }
}
console.log('checked ' + i + ' scripts, bad: ' + bad);