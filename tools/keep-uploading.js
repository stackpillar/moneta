/* Keeps trying the release upload until it lands.

   GitHub's upload endpoint times out on a 162 MB body over this link, and it
   does so non-deterministically — the same code has both succeeded and 404'd.
   Success appears to be a matter of trying enough times with pauses between,
   so that is what this does: attempt, wait, attempt again. */
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const REPO = 'stackpillar/moneta';
const TAG = process.argv[2];
const FILE = process.argv[3];
const WINDOW_MS = 40 * 60 * 1000;
const PAUSE_MS = 90 * 1000;
const started = Date.now();

if (!TAG || !FILE) {
  console.error('usage: node tools/keep-uploading.js <tag> <file>');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function attached() {
  const out = spawnSync('gh', ['release', 'view', TAG, '--repo', REPO, '--json', 'assets'], { encoding: 'utf8' });
  if (out.status !== 0) return null;
  const want = path.basename(FILE);
  const size = require('fs').statSync(FILE).size;
  return (JSON.parse(out.stdout).assets || []).some((a) => a.name === want && a.size === size);
}

(async () => {
  let attempt = 0;
  while (Date.now() - started < WINDOW_MS) {
    if (attached()) { console.log(`already attached after ${attempt} attempt(s)`); process.exit(0); }
    attempt += 1;
    console.log(`--- attempt ${attempt} ---`);
    const up = spawnSync('node', [path.join(__dirname, 'upload-release-asset.js'), REPO, TAG, FILE],
      { encoding: 'utf8' });
    console.log((up.stdout || '') + (up.stderr || ''));
    if (up.status === 0 && attached()) {
      console.log(`attached on attempt ${attempt}`);
      process.exit(0);
    }
    console.log(`waiting ${PAUSE_MS / 1000}s before the next attempt`);
    await sleep(PAUSE_MS);
  }
  console.error('could not upload within the window');
  process.exit(1);
})();