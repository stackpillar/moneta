'use strict';
/* Print a range of lines with their numbers. */
const fs = require('fs');
const file = process.argv[2];
const from = Number(process.argv[3]);
const to = Number(process.argv[4]);
const l = fs.readFileSync(file, 'utf8').split('\n');
for (let i = from; i <= Math.min(to, l.length); i++) console.log(i + ': ' + l[i - 1]);