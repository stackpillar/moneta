/* Insert a step() marker before each executeJavaScript call in the smoke test. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/tools/smoke-test.js';
let s = fs.readFileSync(p, 'utf8');

const labels = {
  auth: 'auth-screen', signedIn: 'sign-in', pages: 'all-pages', recalc: 'recalc',
  fresh: 'new-account', vault: 'vault', deviceTwo: 'device-two', rotated: 'password-rotation',
  features: 'features', isolated: 'isolated', cleanup: 'cleanup', state: 'page-state',
};

for (const key of Object.keys(labels)) {
  const needle = 'const ' + key + ' = await win.webContents.executeJavaScript';
  if (!s.includes(needle)) { console.log('missing', key); continue; }
  s = s.replace(needle, "step('" + labels[key] + "');\n    " + needle);
}

fs.writeFileSync(p, s);
console.log('labelled', Object.keys(labels).length, 'steps');