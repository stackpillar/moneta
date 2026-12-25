/* Moneta — full build: standalone single-file HTML, Windows package, README copy.
   Run with: node tools/build-all.js
   Stops Moneta first so electron-packager can replace the old app folder. */
'use strict';
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const sh = (cmd) => execSync(cmd, { cwd: ROOT, stdio: 'inherit' });

/* electron-packager can only replace files no running app holds open. */
try {
  /* taskkill first: a leftover Moneta.exe holds the app folder locked, and
     electron-packager cannot replace a folder a running process has open. */
  spawnSync('taskkill', ['/F', '/IM', 'Moneta.exe'], { stdio: 'ignore' });
  spawnSync('powershell', ['-NoProfile', '-Command',
    'Get-Process Moneta -ErrorAction SilentlyContinue | Stop-Process -Force'], { stdio: 'ignore' });
} catch (e) { /* nothing to stop */ }

sh('node tools/build-standalone.js');
sh('npm run package');

const readme = path.join(ROOT, 'dist', 'Moneta-win32-x64', 'README.md');
fs.copyFileSync(path.join(ROOT, 'README.md'), readme);

const zip = path.join(ROOT, 'dist', 'Moneta-win64-portable.zip');
try { fs.rmSync(zip, { force: true }); } catch (e) { /* file may not exist */ }
sh('powershell -NoProfile -Command "Compress-Archive -Path dist\\Moneta-win32-x64\\* -DestinationPath dist\\Moneta-win64-portable.zip -Force"');

const kb = (f) => (fs.statSync(path.join(ROOT, f)).size / 1024).toFixed(0);
console.log(`build complete: Moneta.html ${kb('Moneta.html')} KB · zip ${kb('dist/Moneta-win64-portable.zip')} KB`);