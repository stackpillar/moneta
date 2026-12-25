/* Find `await` statements that sit inside a non-async function. */
'use strict';
const fs = require('fs');
const src = fs.readFileSync('D:/opencode/money-app/assets/sync.js', 'utf8');
const lines = src.split('\n');
let current = null;
const bad = [];
lines.forEach((line, i) => {
  const header = line.match(/^\s*(async\s+)?function\s+(\w+)/);
  if (header) {
    current = { name: header[2], isAsync: !!header[1], line: i + 1 };
    return;
  }
  if (/^\}/.test(line)) current = null;
  if (current && !current.isAsync && /\bawait\b/.test(line)) {
    bad.push({ fn: current.name, fnLine: current.line, line: i + 1, code: line.trim().slice(0, 80) });
  }
});
console.log(JSON.stringify(bad, null, 2));