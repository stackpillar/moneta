/* Uploads a release asset, and keeps trying.

   GitHub documents exactly one way to do this: a single POST of the whole
   binary to the release's upload_url. There is no chunked or resumable
   variant, so anything clever here is built on a false premise.

   What there is, instead, is a link that drops the body mid-transfer with
   "Upload body timed out due to inactivity" — non-deterministically. The same
   code has succeeded and failed on consecutive attempts today. So the honest
   answer is persistence: send the file, and if the edge drops it, send it
   again.

   The body is read into memory rather than streamed, because a stream sends
   Transfer-Encoding: chunked and this endpoint answers that with an
   unexplained 404. */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = process.argv[2];
const TAG = process.argv[3];
const FILE = process.argv[4];
const NAME = path.basename(FILE);
const ATTEMPTS = 12;

if (!REPO || !TAG || !FILE) {
  console.error('usage: node tools/upload-release-asset.js <owner/repo> <tag> <file>');
  process.exit(1);
}

function gh(args) {
  const out = spawnSync('gh', args, { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr || out.stdout || 'gh failed');
  return out.stdout;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  return gh(['auth', 'token']).trim();
}

/* The upload endpoint comes from the release; the {?name,label} template is
   stripped off it. */
function uploadUrl() {
  const raw = gh(['api', `/repos/${REPO}/releases/tags/${TAG}`, '--jq', '.upload_url']);
  if (!raw || raw === 'null') throw new Error('no release tagged ' + TAG);
  return raw.trim().split('{')[0];
}

/* A partial asset left by a dropped upload blocks the next one, so anything
   carrying this name is removed first. `gh release view` calls the node id
   "id"; the REST id is the number at the end of apiUrl. */
function clearPartials() {
  const assets = JSON.parse(gh(['release', 'view', TAG, '--repo', REPO, '--json', 'assets'])).assets || [];
  assets.filter((a) => a.name === NAME).forEach((a) => {
    const numeric = /\/assets\/(\d+)$/.exec(a.apiUrl || a.url || '');
    if (!numeric) return;
    try { gh(['api', '--method', 'DELETE', `/repos/${REPO}/releases/assets/${numeric[1]}`]); }
    catch (e) { console.log(`could not clear the partial ${NAME}: ${e.message}`); }
  });
}

function attached() {
  const want = fs.statSync(FILE).size;
  const assets = JSON.parse(gh(['release', 'view', TAG, '--repo', REPO, '--json', 'assets'])).assets || [];
  return assets.some((a) => a.name === NAME && a.size === want);
}

async function once(href, bytes) {
  const res = await fetch(href + (href.indexOf('?') >= 0 ? '&' : '?') + 'name=' + encodeURIComponent(NAME), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token()}`,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes.length),
    },
    body: bytes,
  });
  if (!res.ok) throw new Error(`said ${res.status}: ${(await res.text()).slice(0, 160)}`);
}

(async () => {
  const href = uploadUrl();
  const size = fs.statSync(FILE).size;
  if (attached()) { console.log(`${NAME} is already attached at the right size — reusing it`); process.exit(0); }

  const bytes = fs.readFileSync(FILE);
  console.log(`uploading ${(size / 1048576).toFixed(0)} MB to ${REPO} ${TAG} …`);

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      clearPartials();
      await once(href, bytes);
      if (!attached()) throw new Error('answered 2xx but no asset is attached');
      console.log(`attached ${NAME} on attempt ${attempt}`);
      process.exit(0);
    } catch (error) {
      console.log(`attempt ${attempt}/${ATTEMPTS}: ${error.message}`);
      if (attempt === ATTEMPTS) { console.error('giving up'); process.exit(1); }
      await sleep(Math.min(45000, 5000 * attempt));
    }
  }
})();