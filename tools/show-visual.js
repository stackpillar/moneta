'use strict';
/* Read a field out of the visual report. */
const fs = require('fs');
const j = JSON.parse(fs.readFileSync('D:/opencode/loan-visual.json', 'utf8'));
const field = process.argv[2];
const from = Number(process.argv[3] || 0);
const to = Number(process.argv[4] || 40);
const v = String(j[field] || '');
const lines = v.split('\n');
console.log('len ' + v.length + ' | lines ' + lines.length);
console.log(lines.slice(from, to).join('\n'));