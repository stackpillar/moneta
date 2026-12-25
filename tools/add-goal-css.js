/* Appends the goal card styles. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('.goal-track')) { console.log('goal styles already present'); process.exit(0); }

const css = `
/* ==========================================================================
   The goal card
   ========================================================================== */
.goal-card { display: flex; flex-direction: column; gap: 16px; }
.goal-figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; }
.goal-figures > div { padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface-2); }
.goal-figures span { display: block; font-size: 10px; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
.goal-figures strong { display: block; font-size: 17px; margin-top: 3px; }

/* The track is the goal itself: a fill plus a tick at each quarter. */
.goal-track {
  position: relative; height: 14px; border-radius: 999px;
  background: var(--surface-2); border: 1px solid var(--line); overflow: visible;
}
.goal-fill {
  height: 100%; border-radius: 999px; min-width: 0;
  background: linear-gradient(90deg, var(--teal), var(--green));
  transition: width .5s cubic-bezier(.2, .8, .3, 1);
}
.goal-mark {
  position: absolute; top: 50%; width: 2px; height: 20px;
  transform: translate(-50%, -50%); border-radius: 2px;
  background: var(--line);
}
.goal-mark.hit { background: var(--green); }
.goal-steps { display: flex; flex-wrap: wrap; gap: 10px; }
.goal-step {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 6px 11px; border-radius: 999px; font-size: 11.5px; font-weight: 600;
  border: 1px solid var(--line); background: var(--surface-2); color: var(--muted);
}
.goal-step.hit { border-color: var(--green); color: var(--green); background: rgba(39, 174, 96, .09); }
.goal-step small { font-weight: 500; opacity: .75; }

.goal-empty { display: flex; gap: 14px; align-items: flex-start; }
.goal-empty-icon {
  flex: 0 0 auto; width: 44px; height: 44px; border-radius: 12px;
  display: grid; place-items: center;
  background: var(--teal-soft); color: var(--teal-dark);
}
.goal-empty strong { display: block; font-size: 13px; }
.goal-empty p { margin: 3px 0 0; font-size: 11.5px; color: var(--muted); max-width: 52ch; }
`;

fs.writeFileSync(p, s + css);
console.log('goal styles appended');