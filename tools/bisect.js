'use strict';
/* Find which line of an injected page script breaks it. */
const fs = require('fs');
const file = process.argv[2];
const s = fs.readFileSync(file, 'utf8');
const marker = 'const out = await js(`';
const start = s.indexOf(marker);
const after = start + marker.length;
const end = s.indexOf('})()`);', after);
const body = s.slice(after, end) + '})()';
const lines = body.split('\n');
for (let n = 1; n <= lines.length; n++) {
  const part = lines.slice(0, n).join('\n');
  try {
    /* eslint-disable-next-line no-new */
    new Function(part);
  } catch (e) {
    /* A truncated script always fails; only a real error stops the walk. */
    if (/Unexpected end of input|Unexpected token '}'|missing \) after/.test(e.message)) continue;
    console.log('first real error at line ' + n + ': ' + e.message);
    lines.slice(Math.max(0, n - 3), n + 2).forEach((l, i) => console.log((n - 2 + i) + ': ' + l));
    break;
  }
}