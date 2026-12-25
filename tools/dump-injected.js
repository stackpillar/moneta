'use strict';
/* Write the exact string the harness sends to the page, so it can be diffed
   against what was intended. */
const fs = require('fs');
const file = process.argv[2];
const s = fs.readFileSync(file, 'utf8');
const marker = 'const out = await js(`';
const start = s.indexOf(marker);
const after = start + marker.length;
const end = s.indexOf('})()`);', after);
fs.writeFileSync('D:/opencode/injected-dump.js', s.slice(after, end));
console.log('wrote', end - after, 'chars');