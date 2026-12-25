/* Build the mobile web assets (www/) for Capacitor, then sync them into the
   Android project so an APK can be assembled.
   Run with: node tools/build-mobile.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WWW = path.join(ROOT, 'www');

/* Files the phone never reads. The standalone HTML is a desktop artefact; the
   .bak, the unused large-logo variants and the alternate projects bundle are
   all dead weight in a 4.5 MB web root. */
const SKIP = /^(Moneta\.html|projects\.full\.js|store\.js\.bak.*|icon-512\.png|logo\.png|icon\.ico)$/i;

/* The mobile build is the source page and the assets it actually loads, so the
   packaged app and the browser twin behave identically. */
execSync('node tools/build-standalone.js', { cwd: ROOT, stdio: 'inherit' });

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
const entryFile = fs.existsSync(path.join(ROOT, 'app.html')) ? 'app.html' : 'index.html';
fs.copyFileSync(path.join(ROOT, entryFile), path.join(WWW, 'index.html'));
fs.mkdirSync(path.join(WWW, 'assets'), { recursive: true });
fs.readdirSync(path.join(ROOT, 'assets')).forEach((name) => {
  if (SKIP.test(name)) return;
  fs.copyFileSync(path.join(ROOT, 'assets', name), path.join(WWW, 'assets', name));
});

console.log('www/ built');
execSync('npx cap sync android', { cwd: ROOT, stdio: 'inherit' });
