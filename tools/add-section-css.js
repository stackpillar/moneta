/* Append collapsible-section styles for Settings. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('.set-section')) { console.log('section styles already present'); process.exit(0); }

const css = `
/* ==========================================================================
   Collapsible settings sections
   ========================================================================== */
.set-section {
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
  margin-bottom: 10px;
  overflow: hidden;
}
.set-head {
  display: flex; align-items: center; gap: 12px; width: 100%;
  padding: 14px 15px; text-align: left;
  background: var(--surface);
  border: 0; color: var(--ink);
}
.set-head:hover { background: var(--surface-2); }
.set-head-icon {
  flex: 0 0 auto; width: 32px; height: 32px; border-radius: 9px;
  display: grid; place-items: center;
  background: var(--teal-soft); color: var(--teal-dark);
}
.set-head-copy { flex: 1; min-width: 0; }
.set-head-copy strong { display: block; font-size: 13px; }
.set-head-copy small { display: block; font-size: 11px; color: var(--muted); margin-top: 1px; }
.set-chev {
  flex: 0 0 auto; color: var(--muted);
  transition: transform .2s ease;
}
.set-section.open .set-chev { transform: rotate(180deg); }
.set-body {
  padding: 0 15px 15px;
  display: flex; flex-direction: column; gap: 12px;
  border-top: 1px solid var(--line);
  padding-top: 14px;
}
.set-section:not(.open) > .set-body { display: none; }
/* Cards inside a section sit on the section, so drop their own frame. */
.set-body > .card {
  border: 0; box-shadow: none; padding: 0; background: none;
}
@media (max-width: 640px) {
  .set-head { padding: 13px 13px; }
  .set-body { padding: 0 13px 13px; }
}
`;

fs.writeFileSync(p, s + css);
console.log('section styles appended');