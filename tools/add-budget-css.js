/* Appends the budget bar styles. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('.budget-grid')) { console.log('budget styles already present'); process.exit(0); }

const css = `
/* ==========================================================================
   Budget bars on the spending page
   ========================================================================== */
.budget-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
.budget-row {
  padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px;
  background: var(--surface-2);
}
.budget-row-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.budget-name { font-size: 12.5px; font-weight: 600; }
.budget-figure { font-size: 12.5px; font-weight: 700; }
.budget-limit { font-weight: 500; color: var(--muted); }
.budget-track {
  height: 8px; margin: 8px 0 6px; border-radius: 999px;
  background: var(--line); overflow: hidden;
}
.budget-fill { height: 100%; border-radius: 999px; background: var(--green); transition: width .4s ease; }
.budget-row.tone-warn .budget-fill { background: var(--amber); }
.budget-row.tone-over .budget-fill { background: var(--red); }
.budget-note { font-size: 10.5px; color: var(--muted); }
.budget-row.tone-over { border-color: var(--red); background: rgba(229, 72, 77, .06); }
.budget-row.tone-over .budget-note { color: var(--red); font-weight: 600; }
.budget-empty { display: flex; gap: 14px; align-items: flex-start; }
.budget-empty strong { display: block; font-size: 13px; }
.budget-empty p { margin: 3px 0 0; font-size: 11.5px; color: var(--muted); max-width: 52ch; }
`;

fs.writeFileSync(p, s + css);
console.log('budget styles appended');