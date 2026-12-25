/* Appends the command palette styles. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('.palette-list')) { console.log('palette styles already present'); process.exit(0); }

const css = `
/* ==========================================================================
   The command palette
   ========================================================================== */
.palette-modal .modal-body { padding-top: 0; }
.palette { display: flex; flex-direction: column; gap: 10px; }
.palette-input {
  display: flex; align-items: center; gap: 10px;
  padding: 11px 14px; border: 1px solid var(--line); border-radius: 12px;
  background: var(--surface-2);
}
.palette-input:focus-within { border-color: var(--teal); background: var(--surface); }
.palette-input-icon { color: var(--muted); display: grid; place-items: center; }
.palette-field {
  flex: 1; border: 0; background: none; outline: none;
  font-size: 14px; color: var(--ink);
}
.palette-esc, .palette-footer-hint kbd {
  padding: 2px 7px; border-radius: 6px; font-size: 10px; font-family: inherit;
  border: 1px solid var(--line); background: var(--surface); color: var(--muted);
}
.palette-list { max-height: min(56vh, 460px); overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.palette-group { display: flex; flex-direction: column; gap: 4px; }
.palette-group-title {
  font-size: 10px; letter-spacing: .07em; text-transform: uppercase;
  color: var(--muted); padding: 0 4px;
}
.palette-row {
  display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 9px 11px; border-radius: 10px; border: 1px solid transparent;
  background: none; color: var(--ink); text-align: left;
}
.palette-row.on { background: var(--surface-2); border-color: var(--line); }
.palette-row-icon {
  flex: 0 0 auto; width: 26px; height: 26px; border-radius: 8px;
  display: grid; place-items: center;
  background: var(--teal-soft); color: var(--teal-dark);
}
.palette-row-copy { flex: 1; min-width: 0; }
.palette-row-copy strong { display: block; font-size: 12.5px; font-weight: 600; }
.palette-row-copy small { display: block; font-size: 10.5px; color: var(--muted); }
.palette-row-meta { font-size: 9.5px; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
.palette-empty { padding: 28px 12px; text-align: center; font-size: 12px; color: var(--muted); }
.palette-footer-hint { font-size: 10.5px; color: var(--muted); display: flex; gap: 4px; align-items: center; }

/* The row a jump landed on. */
.palette-highlight {
  animation: paletteFlash 2.6s ease;
}
@keyframes paletteFlash {
  0%, 55% { background: var(--teal-soft); box-shadow: inset 3px 0 0 var(--teal); }
  100% { background: transparent; box-shadow: none; }
}
.search-btn { position: relative; }
@media (max-width: 640px) {
  .palette-list { max-height: 52vh; }
}
`;

fs.writeFileSync(p, s + css);
console.log('palette styles appended');