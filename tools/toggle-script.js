/* Comment out a script tag in index.html to bisect a load-time error. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/index.html';
let s = fs.readFileSync(p, 'utf8');
const needle = '<script src="assets/projects.js"></script>';
if (s.includes(needle)) {
  s = s.replace(needle, '');
  fs.writeFileSync(p, s);
  console.log('removed projects script');
} else {
  console.log('projects script not present');
}