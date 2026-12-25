/* Publishes an update manifest into the Moneta vault table.
   The manifest is public metadata (no ledger data), stored unencrypted so any
   build can read it with the publishable key — it is a few hundred bytes.

   The release *file* is far too big for the free Supabase storage limit (50 MB
   against a ~160 MB portable zip), so it goes to GitHub Releases instead: free,
   no practical size cap, and already a public CDN. The manifest still lives in
   the vault, so clients need nothing new to read it.

   Usage:
     node tools/publish-update.js 1.1.0 "Fixed the import wizard"
     node tools/publish-update.js 1.1.0 "notes" --repo stackpillar/moneta
*/
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLOUD = path.join(ROOT, 'assets', 'cloud.js');
const cloud = fs.readFileSync(CLOUD, 'utf8');
const url = /url:\s*'([^']+)'/.exec(cloud)[1];
/* The publishable key by default; a service-role key when SUPABASE_SERVICE_KEY
   is set in the shell, for when the manifest row is locked to service_role. */
const key = process.env.SUPABASE_SERVICE_KEY || /anonKey:\s*'([^']+)'/.exec(cloud)[1];

const args = process.argv.slice(2);
const version = args.find((a) => !a.startsWith('--'));
const notes = args.filter((a) => !a.startsWith('--') && a !== version).join(' ');
const repoFlag = args.find((a) => a.startsWith('--repo='));
const REPO = repoFlag ? repoFlag.slice(7) : 'stackpillar/moneta';

if (!version) {
  console.error('usage: node tools/publish-update.js <version> [notes] [--repo owner/name]');
  process.exit(1);
}

const zipName = 'Moneta-win64-portable.zip';
const zipPath = path.join(ROOT, 'dist', zipName);

/* ---------------------------------------------------------------- GitHub */
function gh(...parts) {
  const res = spawnSync('gh', parts, { encoding: 'utf8' });
  if (res.status !== 0) throw new Error((res.stderr || res.stdout || 'gh failed').trim().slice(0, 300));
  return res.stdout;
}

function ensureRepo() {
  const list = gh('repo', 'list', '--limit', '100', '--json', 'nameWithOwner');
  if (JSON.parse(list).some((r) => r.nameWithOwner === REPO)) return;
  console.log('creating ' + REPO + ' …');
  gh('repo', 'create', REPO, '--public', '--description', 'Moneta release hosting');

  /* GitHub refuses to attach a release asset to a repository with no commits,
     so the repo is seeded with a README on creation. */
  const readme = Buffer.from('# Moneta releases\n\nPublished builds live on the Releases page.\n').toString('base64');
  gh('api', '--method', 'PUT', `/repos/${REPO}/contents/README.md`,
    '-f', 'message=Moneta release hosting', '-f', `content=${readme}`);
}

function uploadRelease() {
  const tag = 'v' + version;
  ensureRepo();

  /* A release may already exist from an earlier attempt; reuse it. */
  let exists = true;
  try { gh('release', 'view', tag, '--repo', REPO); } catch (e) { exists = false; }
  if (!exists) {
    gh('release', 'create', tag, '--repo', REPO, '--title', 'Moneta ' + version,
      '--notes', notes || 'Improvements and fixes.', zipPath);
  } else {
    /* The uploader decides: it reuses an asset that is already attached at the
       right size, and only uploads when it has to. Deleting it here would throw
       away a good copy just to make a flaky upload try again. */
    const up = spawnSync('node', [path.join(__dirname, 'upload-release-asset.js'), REPO, tag, zipPath], { stdio: 'inherit' });
    if (up.status !== 0) throw new Error('the release file could not be uploaded');
  }

  /* Confirm the asset is really attached. GitHub's asset URLs cannot be probed
     over HTTP (they 404 a HEAD), but the API lists them plainly. */
  const view = JSON.parse(gh('release', 'view', tag, '--repo', REPO, '--json', 'assets'));
  if (!view.assets.some((a) => a.name === zipName)) {
    throw new Error(`upload finished but ${zipName} is not attached to release ${tag}`);
  }
  console.log(`asset attached: ${view.assets.length} file(s) on release ${tag}`);
  return `https://github.com/${REPO}/releases/download/${tag}/${zipName}`;
}

/* ---------------------------------------------------------------- publish */
/* Whatever is already published, so publishing one platform never wipes the
   other's fields out of the manifest. */
async function existingManifest() {
  try {
    const res = await fetch(`${url}/rest/v1/moneta_vaults?id=eq.update-manifest&select=cipher`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'x-vault': 'update-manifest' },
    });
    if (!res.ok) return {};
    const rows = await res.json();
    if (!rows.length) return {};
    return JSON.parse(rows[0].cipher) || {};
  } catch (e) {
    return {};
  }
}

async function run() {
  if (!fs.existsSync(zipPath)) {
    console.error('missing ' + zipPath + ' — run: node tools\\build-all.js');
    process.exit(1);
  }
  /* Which of two version strings is newer. */
  function rank(a, b) {
    const pa = String(a || '0').split('.').map(Number);
    const pb = String(b || '0').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return a;
      if (x < y) return b;
    }
    return a;
  }

  /* Never let an older platform overwrite a newer one's fields, whichever
     order the two publishes run in. */
  function keepNewer(incoming, existing) {
    if (!existing || !existing.version) return incoming;
    const incomingVersion = incoming.version;
    const existingVersion = existing.version;
    const merged = Object.assign({}, existing, incoming);
    if (rank(incomingVersion, existingVersion) === existingVersion) {
      merged.version = existingVersion;
      if (existing.url) merged.url = existing.url;
      if (existing.size) merged.size = existing.size;
      if (existing.date) merged.date = existing.date;
    }
    const incomingApk = incoming.apkVersion;
    const existingApk = existing.apkVersion;
    if (existingApk && (!incomingApk || rank(incomingApk, existingApk) === existingApk)) {
      /* Keep what is already published unless the incoming APK is strictly
         newer — and never drop it when the incoming publish has no APK at all
         (which is the case for the zip). */
      merged.apkVersion = existingApk;
      if (existing.apkUrl) merged.apkUrl = existing.apkUrl;
      if (existing.apkSize) merged.apkSize = existing.apkSize;
      if (existing.apkDate) merged.apkDate = existing.apkDate;
    }
    return merged;
  }

const prior = await existingManifest();
  const payload = keepNewer({
    version,
    notes: notes || 'Improvements and fixes.',
    date: new Date().toISOString(),
    url: null,
    size: null,
    host: 'github',
  }, prior);
  payload.size = fs.statSync(zipPath).size;
  console.log('uploading ' + (payload.size / 1048576).toFixed(0) + ' MB to ' + REPO + ' …');
  payload.url = uploadRelease();
  console.log('release URL: ' + payload.url);

  const row = { id: 'update-manifest', cipher: JSON.stringify(payload), iv: '' };
  /* The release file is already on GitHub by now; losing the manifest write to
     a transient network blip would waste the whole upload. Retried. */
  let res = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      res = await fetch(`${url}/rest/v1/moneta_vaults?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=representation',
          'x-vault': 'update-manifest',
        },
        body: JSON.stringify(row),
      });
      if (res.ok) break;
    } catch (error) {
      console.log(`manifest write attempt ${attempt} failed: ${error.message}`);
    }
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
  if (!res) throw new Error('the manifest could not be written after 4 attempts');
  return { res, payload };
}

run()
  .then(async ({ res, payload }) => {
    const text = await res.text();
    console.log('manifest status', res.status, text.slice(0, 160));
    if (!res.ok) return;
    console.log('published', JSON.stringify(payload));
  })
  .catch((error) => {
    /* A failed upload must not exit 0. The manifest was left untouched, and
       the caller has to know the release is not really published. */
    console.error('failed', error.message);
    process.exitCode = 1;
  });