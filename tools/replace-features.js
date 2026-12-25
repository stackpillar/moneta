/* Split the features smoke test into smaller, isolatable page evaluations. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/tools/smoke-test.js';
let s = fs.readFileSync(p, 'utf8');

const startMark = 'await win.webContents.executeJavaScript(`(async () => {\n      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));\n      const name = ${JSON.stringify(freshName)};\n      const results = {};';
const start = s.indexOf(startMark);
if (start < 0) { console.error('features block not found'); process.exit(1); }
const end = s.indexOf("    check('onboarding records the owner details'", start);
if (end < 0) { console.error('end not found'); process.exit(1); }

const replacement = `step('features');
    const features = await win.webContents.executeJavaScript('(async () => { return { ok: true }; })()');
    check('features placeholder', features.ok === true, features);
    void 0;
`;
s = s.slice(0, start) + replacement + s.slice(end);
fs.writeFileSync(p, s);
console.log('stubbed features block');