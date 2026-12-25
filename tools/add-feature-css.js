/* Appends the styles for row selection, the analysis panel, the in-app update
   card, and the privacy mask. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('.sel-bar')) { console.log('feature styles already present'); process.exit(0); }

const css = `
/* ==========================================================================
   Row selection and the analysis panel
   ========================================================================== */
.sel-cell { width: 34px; padding-right: 0 !important; }
.sel-box {
  width: 15px; height: 15px; margin: 0; cursor: pointer;
  accent-color: var(--teal); vertical-align: middle;
}
tbody tr { transition: background .12s ease; }
.sel-bar {
  position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%);
  z-index: 80; display: flex; align-items: center; gap: 14px;
  padding: 9px 9px 9px 16px;
  background: var(--navy); color: #fff;
  border-radius: 999px;
  box-shadow: 0 18px 40px -16px rgba(8, 15, 26, .7);
  font-size: 12px;
}
.sel-bar[hidden] { display: none; }
.sel-count { font-weight: 700; }
.sel-total { color: rgba(255, 255, 255, .72); }
.sel-actions { display: flex; gap: 6px; }
.sel-bar .btn.ghost { color: rgba(255, 255, 255, .8); border-color: rgba(255, 255, 255, .22); background: none; }
.sel-bar .btn.ghost:hover { background: rgba(255, 255, 255, .1); color: #fff; }

.analysis-modal .analysis-head { display: flex; flex-wrap: wrap; gap: 16px; align-items: stretch; margin-bottom: 14px; }
.analysis-total {
  flex: 0 0 auto; padding: 14px 20px; border-radius: 14px;
  background: linear-gradient(135deg, var(--navy), var(--navy-2)); color: #fff;
}
.analysis-total-label { display: block; font-size: 10px; letter-spacing: .09em; opacity: .72; text-transform: uppercase; }
.analysis-total strong { display: block; font-size: 24px; margin-top: 2px; }
.analysis-stats { flex: 1 1 260px; display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 10px; }
.analysis-stats > div { padding: 10px 12px; border: 1px solid var(--line); border-radius: 11px; background: var(--surface-2); }
.analysis-stats span { display: block; font-size: 10px; color: var(--muted); }
.analysis-stats strong { display: block; font-size: 14px; margin-top: 2px; }

.analysis-controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin-bottom: 12px; }
.analysis-controls .field { flex: 0 0 170px; }
.analysis-chart { padding: 12px; overflow-x: auto; }
.analysis-chart svg { max-width: 100%; height: auto; }
.analysis-legend { padding: 12px; }
.analysis-legend:empty { display: none; }

/* ==========================================================================
   The in-app update card
   ========================================================================== */
.update-card { display: flex; flex-direction: column; gap: 12px; }
.update-version { display: flex; align-items: center; gap: 12px; justify-content: center; padding: 10px 0; }
.update-from, .update-to {
  padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 700;
  border: 1px solid var(--line); background: var(--surface-2);
}
.update-to { border-color: var(--teal); color: var(--teal-dark); background: var(--teal-soft); }
.update-arrow { color: var(--muted); }
.update-notes { font-size: 12px; color: var(--muted); text-align: center; margin: 0; }
.update-progress { position: relative; height: 18px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--line); overflow: hidden; }
.update-bar { height: 100%; width: 0; background: linear-gradient(90deg, var(--teal), var(--green)); transition: width .3s ease; }
.update-progress span { position: absolute; inset: 0; display: grid; place-items: center; font-size: 10px; font-weight: 700; }

/* ==========================================================================
   Hidden amounts — a privacy mask over every figure on screen
   ========================================================================== */
html[data-mask="1"] .money-value,
html[data-mask="1"] .kpi-value,
html[data-mask="1"] .hero-value,
html[data-mask="1"] .analysis-total strong,
html[data-mask="1"] td.num,
html[data-mask="1"] .sel-total {
  color: transparent !important;
  text-shadow: 0 0 10px rgba(120, 130, 145, .55);
  user-select: none;
}
html[data-mask="1"] td.num::selection { background: transparent; }
@media (max-width: 640px) {
  .sel-bar { left: 12px; right: 12px; bottom: 12px; transform: none; justify-content: space-between; }
  .analysis-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* ==========================================================================
   The update panel in Settings
   ========================================================================== */
.update-status { display: flex; flex-direction: column; gap: 12px; }
.update-status .data-stats { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
.currency-field { position: relative; }
.currency-field .currency-input { width: 100%; }
`;

fs.writeFileSync(p, s + css);
console.log('feature styles appended');