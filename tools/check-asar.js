/* Reads a file straight out of the packaged asar and compares it with the
   source, so we can tell whether a rebuild actually landed. */
'use strict';
const fs = require('fs');
const path = require('path');

let asar = null;
try {
  const mod = require('@electron/asar');
  /* The package's API surface differs by version; find the archive reader. */
  const candidates = [mod, mod.default, mod.asar, mod.Archive].filter(Boolean);
  for (const c of candidates) {
    if (typeof c.readFileSync === 'function' && typeof c.listFiles === 'function') { asar = c; break; }
  }
} catch (e) { asar = null; }

const ASAR = 'D:/opencode/money-app/dist/Moneta-win32-x64/resources/app.asar';
const SRC = 'D:/opencode/money-app';
const FILES = ['index.html', 'assets/notify.js', 'assets/ui.js', 'assets/pages-settings.js', 'assets/xlsx.js', 'assets/styles.css'];

const out = { asarApi: !!asar };
out.asarBuilt = fs.statSync(ASAR).mtime.toISOString();

for (const f of FILES) {
  const srcPath = path.join(SRC, f);
  let inside = null;
  try {
    if (asar) inside = asar.readFileSync(ASAR, f).toString();
    else inside = null;
  } catch (e) { inside = null; }
  const srcText = fs.existsSync(srcPath) ? fs.readFileSync(srcPath, 'utf8') : '';
  out[f] = {
    inAsar: inside != null,
    sameAsSource: inside === srcText,
    sourceBytes: srcText.length,
    asarBytes: inside == null ? null : inside.length,
  };
}

/* The features we need to see inside the package. */
const html = asar ? asar.readFileSync(ASAR, 'index.html').toString() : '';
out.features = {
  notifyScriptTag: html.includes('assets/notify.js'),
  notifyRoot: html.includes('notifyRoot'),
  themeBoot: html.includes('data-theme'),
  notifyJs: asar ? asar.readFileSync(ASAR, 'assets/notify.js').toString().length > 1000 : false,
  uiPickers: asar ? asar.readFileSync(ASAR, 'assets/ui.js').toString().includes('pickerOptions') : false,
  settingsCard: asar ? asar.readFileSync(ASAR, 'assets/pages-settings.js').toString().includes('notifyCard') : false,
  xlsxFixed: asar ? asar.readFileSync(ASAR, 'assets/xlsx.js').toString().includes('rowRef') : false,
};

console.log(JSON.stringify(out, null, 2));