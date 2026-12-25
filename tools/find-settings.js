/* Locate the settings-grid-2 blocks so the theme card can be inserted. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/pages-settings.js';
const s = fs.readFileSync(p, 'utf8');
const needle = 'div class="settings-grid-2"';
let i = s.indexOf(needle);
const spots = [];
while (i >= 0) { spots.push(i); i = s.indexOf(needle, i + 1); }
console.log('blocks:', spots.join(', '));
const first = spots[0];
SpotDump(s, first, 1200);
function SpotDump(text, at, len) { fs.writeFileSync('D:/opencode/money-app/dist/_dump.txt', text.slice(at, at + len)); }