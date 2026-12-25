/* Append the notification styles to styles.css. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('#notifyRoot')) { console.log('notify styles already present'); process.exit(0); }

const css = `
/* ==========================================================================
   Notifications — popup cards, the topbar bell and the history list.
   ========================================================================== */
#notifyRoot {
  position: fixed; top: 16px; right: 16px; z-index: 90;
  display: flex; flex-direction: column; gap: 10px;
  width: min(360px, calc(100vw - 32px));
  pointer-events: none;
}
.notif {
  display: flex; align-items: flex-start; gap: 11px;
  padding: 13px 13px 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-left: 3px solid var(--muted);
  border-radius: 13px;
  box-shadow: 0 18px 40px -20px rgba(16, 24, 40, .45), 0 2px 6px rgba(16, 24, 40, .06);
  pointer-events: auto;
  opacity: 0; transform: translateX(16px) scale(.97);
  transition: opacity .22s ease, transform .22s cubic-bezier(.2, .9, .3, 1);
}
.notif.show { opacity: 1; transform: none; }
.notif-urgent { border-left-color: var(--red); }
.notif-warn { border-left-color: var(--orange); }
.notif-info { border-left-color: var(--teal); }
.notif-good { border-left-color: var(--green); }
.notif-icon {
  flex: 0 0 auto; width: 30px; height: 30px; border-radius: 9px;
  display: grid; place-items: center;
}
.notif-icon.sm { width: 24px; height: 24px; border-radius: 7px; }
.notif-urgent .notif-icon { background: rgba(229, 72, 77, .14); color: var(--red); }
.notif-warn .notif-icon { background: rgba(242, 153, 74, .16); color: var(--orange); }
.notif-info .notif-icon { background: var(--teal-soft); color: var(--teal-dark); }
.notif-good .notif-icon { background: rgba(39, 174, 96, .14); color: var(--green); }
.notif-copy { flex: 1; min-width: 0; }
.notif-copy strong { display: block; font-size: 12.5px; line-height: 1.3; }
.notif-copy p { margin: 2px 0 0; font-size: 11.5px; color: var(--muted); line-height: 1.4; }
.notif-action { margin-top: 8px; }
.notif-close { flex: 0 0 auto; margin: -2px -4px 0 0; color: var(--muted); }

/* The bell */
.notify-bell { position: relative; }
.notify-dot {
  position: absolute; top: 5px; right: 5px;
  width: 7px; height: 7px; border-radius: 50%;
  background: var(--red); box-shadow: 0 0 0 2px var(--surface);
}
.notify-bell[data-count]:not([data-count='0']) { color: var(--teal); }

/* The history list inside the panel */
.notif-list { display: flex; flex-direction: column; gap: 8px; }
.notif-row {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 11px; border: 1px solid var(--line); border-radius: 11px;
  background: var(--surface-2);
}
.notif-row.urgent { border-left: 3px solid var(--red); }
.notif-row.warn { border-left: 3px solid var(--orange); }
.notif-row.info { border-left: 3px solid var(--teal); }
.notif-row.good { border-left: 3px solid var(--green); }
.notif-row small { display: block; margin-top: 4px; font-size: 10px; color: var(--muted); }

/* Settings: toggle rows, sliders and the sound testers */
.notify-rule {
  display: flex; align-items: center; gap: 10px;
  padding: 9px 0; border-bottom: 1px dashed var(--line);
}
.notify-rule:last-child { border-bottom: 0; }
.notify-rule-copy { flex: 1; min-width: 0; }
.notify-rule-copy strong { display: block; font-size: 12px; }
.notify-rule-copy small { color: var(--muted); font-size: 10.5px; }
.switch {
  position: relative; flex: 0 0 auto;
  width: 40px; height: 22px; border-radius: 11px;
  border: 1px solid var(--line); background: var(--surface-2);
  transition: background .18s ease, border-color .18s ease;
}
.switch::after {
  content: ''; position: absolute; top: 2px; left: 2px;
  width: 16px; height: 16px; border-radius: 50%;
  background: var(--muted); transition: transform .18s ease, background .18s ease;
}
.switch.on { background: var(--teal); border-color: var(--teal); }
.switch.on::after { transform: translateX(18px); background: #fff; }
.sound-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.sound-pill {
  padding: 6px 11px; border-radius: 999px; font-size: 11px;
  border: 1px solid var(--line); background: var(--surface-2); color: var(--muted);
}
.sound-pill.on { border-color: var(--teal); color: var(--teal-dark); background: var(--teal-soft); }
@media (max-width: 640px) {
  #notifyRoot { top: auto; bottom: 14px; right: 12px; left: 12px; width: auto; }
}
`;

fs.writeFileSync(p, s + css);
console.log('notify styles appended');