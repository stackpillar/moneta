'use strict';
/* Syntax-check the injected page script of a test file. */
const fs = require('fs');
const file = process.argv[2];
const s = fs.readFileSync(file, 'utf8');
const marker = 'const out = await js(`';
const start = s.indexOf(marker);
if (start < 0) { console.log('no injected script'); process.exit(1); }
const after = start + marker.length;
const end = s.indexOf('})()`);', after);
const body = s.slice(after, end) + '})()';
try {
  new Function(body);
  console.log('injected script parses OK (' + body.split('\n').length + ' lines)');
} catch (e) {
  console.log('SYNTAX ERR: ' + e.message);
  const lines = body.split('\n');
  const m = /<anonymous>:(\d+)/.exec(e.message) || /line (\d+)/.exec(e.message);
  if (m) {
    const n = Math.max(0, +m[1] - 1);
    lines.slice(Math.max(0, n - 2), n + 2).forEach((l, i) => console.log((n - 1 + i) + ': ' + l));
  }
}