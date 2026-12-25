/* Run the feature checks with a labelled step on every evaluation. */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = 'D:/opencode/money-app/tools/features-test.js';
let s = fs.readFileSync(path, 'utf8');

/* Wrap ev() so failures name the step. */
if (!s.includes('async function ev(win, code)')) {
  s = s.replace(
    'const ev = (win, code) => win.webContents.executeJavaScript(code);',
    `let stepName = 'boot';
  const ev = async (win, code) => {
    try {
      return await win.webContents.executeJavaScript(code);
    } catch (e) {
      throw new Error('at step ' + stepName + ': ' + e.message);
    }
  };`,
  );
}
/* label steps before each ev call */
let counter = 0;
s = s.replace(/const (\w+) = await ev\(/g, (m, name) => {
  counter++;
  return `stepName = ${JSON.stringify(name)}; const ${name} = await ev(`;
});
fs.writeFileSync(path, s);
console.log('labelled', counter, 'steps');