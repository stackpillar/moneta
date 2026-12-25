/* Prints a slice of a file so regions can be inspected without the read tool. */
'use strict';
const fs = require('fs');
const file = process.argv[2];
const from = Number(process.argv[3]);
const to = Number(process.argv[4]);
const lines = fs.readFileSync(file, 'utf8').split('\n');
const out = [];
for (let i = from - 1; i < Math.min(to, lines.length); i++) out.push((i + 1) + ': ' + lines[i]);
fs.writeFileSync('D:/opencode/slice.txt', out.join('\n'));
console.log('wrote D:/opencode/slice.txt');