/* Reads the packaged app's own package.json out of the asar to confirm the
   version the updater will compare against. */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = 'D:/opencode/money-app/dist/Moneta-win32-x64/resources/app.asar';
const OUT = 'D:/opencode/asar-version-check';

/* Extract just package.json via the asar CLI. */
execSync(`npx asar extract ${ROOT} ${OUT} package.json`, {
  cwd: 'D:/opencode/money-app', maxBuffer: 1024 * 1024 * 60, stdio: 'ignore',
});

const extracted = path.join(OUT, 'package.json');
if (!fs.existsSync(extracted)) { console.log('extract failed'); process.exit(0); }
const pkg = JSON.parse(fs.readFileSync(extracted, 'utf8'));

const source = JSON.parse(fs.readFileSync('D:/opencode/money-app/package.json', 'utf8'));

console.log(JSON.stringify({
  packagedVersion: pkg.version,
  sourceVersion: source.version,
  publishedVersion: '1.0.1',
  updateWillBeOffered: require('D:/opencode/money-app/electron/updater.js') && null,
}, null, 2));

/* Semver comparison, same rule the updater uses. */
function versionNewer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}
console.log('1.0.1 newer than packaged ' + pkg.version + ' ->', versionNewer('1.0.1', pkg.version));