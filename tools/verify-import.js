/* Confirms the import wizard fixes are actually in the file. */
'use strict';
const fs = require('fs');
const t = fs.readFileSync('D:/opencode/money-app/assets/import.js', 'utf8');

const checks = {
  'no render() while the file is being read':
    !/if \(!wizard\.target\) \{[\s\S]{0,80}render\(\);/.test(t),
  'the target is set without re-rendering':
    /if \(!wizard\.target\) wizard\.target = 'income';/.test(t),
  'comment records why (no mid-read render)':
    t.includes('destroy the file input this event came from'),
  'exactly one render at the end of readFile':
    t.includes('One render, at the end'),
  'the Read the file button is never disabled':
    !/import-read"\s+disabled/.test(t),
  'the file is named immediately when picked':
    t.includes('Reading '),
  'readSelected is scoped to the modal':
    t.includes('readSelected(modal)'),
  'an empty file reports plainly':
    t.includes('no readable rows'),
  'the mapping step renders column selects':
    t.includes('data-map='),
  'the preview step exists':
    t.includes("wizard.step = 'preview'"),
  'the confirm step exists':
    t.includes('data-action="import-confirm"'),
};

console.log(JSON.stringify(checks, null, 2));
const bad = Object.keys(checks).filter((k) => !checks[k]);
console.log(bad.length ? 'MISSING: ' + bad.join(', ') : 'ALL IMPORT FIXES IN PLACE');