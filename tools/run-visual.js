'use strict';
/* Run the visual loan test and report what the page actually saw. */
const fs = require('fs');
const file = 'D:/opencode/money-app/tools/loan-visual-test.js';
const s = fs.readFileSync(file, 'utf8');
const l = s.split('\n');
const j = l.findIndex((x) => x.indexOf('const out = await js(`') >= 0);
const k = l.findIndex((x, i) => i > j && x === '  })()`);');
console.log('script lines: ' + (j + 1) + ' to ' + (k + 1));
const inner = l.slice(j + 1, k).join('\n');
fs.writeFileSync('D:/opencode/injected-dump.js', inner);
console.log('body lines: ' + inner.split('\n').length);
console.log('body starts: ' + JSON.stringify(inner.split('\n')[0]));
console.log('body ends: ' + JSON.stringify(inner.split('\n').slice(-2)));
/* Run it. */
require('child_process').execSync(
  'cmd /c "cd /d D:\\opencode\\money-app && npx electron tools\\loan-visual-test.js"',
  { stdio: 'inherit' }
);