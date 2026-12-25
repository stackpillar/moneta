/* Reports whether each feature is actually wired into the files on disk. */
'use strict';
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const R = 'D:/opencode/money-app/';
const index = read(R + 'index.html');
const settings = read(R + 'assets/pages-settings.js');
const notify = read(R + 'assets/notify.js');
const ui = read(R + 'assets/ui.js');
const common = read(R + 'assets/pages-common.js');
const xlsx = read(R + 'assets/xlsx.js');
const styles = read(R + 'assets/styles.css');
const utils = read(R + 'assets/utils.js');
const app = read(R + 'assets/app.js');

const report = {
  'notify.js script tag in index.html': index.includes('assets/notify.js'),
  'notifyRoot container in index.html': index.includes('id="notifyRoot"'),
  'notifyCard rendered in Settings': settings.includes('notifyCard'),
  'notify.js present': notify.length > 1000,
  'showNotification in ui.js': ui.includes('function showNotification'),
  'bell in topbar': ui.includes('notifyBell'),
  'picker derives options from settings': ui.includes('pickerOptions'),
  'entry forms use pickers': common.includes('UI.picker'),
  'xlsx ref bug fixed': xlsx.includes('rowRef'),
  'notify styles appended': styles.includes('#notifyRoot'),
  'theme module': utils.includes('M.Theme'),
  'theme card in settings': settings.includes('themeCards'),
  'theme boot in app.js': app.includes('M.Theme.init'),
};
console.log(JSON.stringify(report, null, 2));
const missing = Object.keys(report).filter((k) => !report[k]);
console.log(missing.length ? 'MISSING: ' + missing.join(', ') : 'ALL WIRED');