/* Confirms both halves of the release flow are wired correctly. */
'use strict';
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

const updater = read('D:/opencode/money-app/electron/updater.js');
const publish = read('D:/opencode/money-app/tools/publish-update.js');

const report = {
  'updater reads cloud.js as text (not require)':
    updater.includes("readFileSync(path.join(__dirname, '..', 'assets', 'cloud.js')")
    && !updater.includes("require(path.join(__dirname, '..', 'assets', 'cloud.js'))"),
  'updater follows download redirects (GitHub CDN)':
    updater.includes('res.headers.location'),
  'updater cleans up a failed download':
    updater.includes("fs.unlinkSync(dest)") && updater.includes('could not be downloaded'),
  'updater checks on launch and every 6 hours':
    updater.includes('setTimeout(() => check(false), 5000)') && updater.includes('CHECK_INTERVAL_MS'),
  'updater asks before applying':
    updater.includes("buttons: ['Update now', 'Later']"),
  'publish targets GitHub Releases':
    publish.includes('releases/download'),
  'publish creates the repo if missing':
    publish.includes("gh('repo', 'create'"),
  'publish seeds a README so releases can attach':
    publish.includes('contents/README.md'),
  'publish reuses an existing release':
    publish.includes("gh('release', 'view', tag"),
  'publish verifies the asset is attached':
    publish.includes('not attached to release'),
};

console.log(JSON.stringify(report, null, 2));
const missing = Object.keys(report).filter((k) => !report[k]);
console.log(missing.length ? 'MISSING: ' + missing.join(', ') : 'ALL WIRED');