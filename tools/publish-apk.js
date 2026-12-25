/* Publishes the APK so phones can update themselves.

   The zip goes to GitHub Releases for the Windows build; this does the same for
   Android, then records the APK's version and URL in the same manifest the app
   already reads. Phones check it on launch and offer to install, so nobody has
   to be sent a file by hand again.

   Usage:
     node tools/publish-apk.js                 (uses the current version)
     node tools/publish-apk.js 1.0.5 "notes"  (bump first, then publish) */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLOUD = path.join(ROOT, 'assets', 'cloud.js');
const cloud = fs.readFileSync(CLOUD, 'utf8');
const url = /url:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
/* The publishable key by default; a service-role key when SUPABASE_SERVICE_KEY
   is set in the shell, for when the manifest row is locked to service_role. */
const key = process.env.SUPABASE_SERVICE_KEY || /anonKey:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
const REPO = 'stackpillar/moneta';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const version = args[0] || JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const notes = args.slice(1).join(' ') || 'Improvements and fixes.';
const APK_NAME = 'Moneta-debug.apk';
const APK = path.join(ROOT, 'dist', APK_NAME);

function gh(...parts) {
  const res = spawnSync('gh', parts, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 40 });
  if (res.status !== 0) throw new Error((res.stderr || res.stdout || 'gh failed').trim().slice(0, 300));
  return res.stdout;
}

if (!fs.existsSync(APK)) {
  console.error(`missing ${APK} — run: tools\\run-build-apk.cmd`);
  process.exit(1);
}

const size = fs.statSync(APK).size;
const tag = 'v' + version;
const apkUrl = `https://github.com/${REPO}/releases/download/${tag}/${APK_NAME}`;
console.log(`APK: ${(size / 1048576).toFixed(1)} MB · release ${tag}`);

/* Create or reuse the release, then upload the APK. */
let exists = true;
try { gh('release', 'view', tag, '--repo', REPO); } catch (e) { exists = false; }
if (!exists) {
  gh('release', 'create', tag, '--repo', REPO, '--title', `Moneta ${version}`, '--notes', notes);
} else {
  console.log('release already exists — reusing it');
}
/* An APK already attached at the right size is reused: the upload edge drops
   large bodies non-deterministically, and --clobber would delete a good copy
   before trying again. */
const attached = exists && JSON.parse(gh('release', 'view', tag, '--repo', REPO, '--json', 'assets'))
  .assets.some((a) => a.name === APK_NAME && a.size === size);
if (attached) {
  console.log(`${APK_NAME} is already attached at the right size — reusing it`);
} else {
  gh('release', 'upload', tag, APK, '--clobber', '--repo', REPO);
}

/* Confirm the asset is really attached before anything points at it. */
const view = JSON.parse(gh('release', 'view', tag, '--repo', REPO, '--json', 'assets'));
if (!view.assets.some((a) => a.name === APK_NAME)) throw new Error(`${APK_NAME} is not attached to ${tag}`);
console.log(`asset attached: ${view.assets.length} file(s) on ${tag}`);

/* Record it in the manifest the app already reads, alongside the zip. */
fetch(`${url}/rest/v1/moneta_vaults?id=eq.update-manifest&select=cipher`, {
  headers: { apikey: key, Authorization: `Bearer ${key}`, 'x-vault': 'update-manifest' },
})
  .then((r) => r.json())
  .then(async (rows) => {
    let manifest = {};
    if (rows.length) { try { manifest = JSON.parse(rows[0].cipher); } catch (e) { manifest = {}; } }
    manifest.apkVersion = version;
    manifest.apkUrl = apkUrl;
    manifest.apkSize = size;
    manifest.apkDate = new Date().toISOString();
    if (!manifest.version) manifest.version = version;
    if (!manifest.notes) manifest.notes = notes;

    const res = await fetch(`${url}/rest/v1/moneta_vaults?on_conflict=id`, {
      method: 'POST',
      headers: {
        apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
        'x-vault': 'update-manifest',
      },
      body: JSON.stringify({ id: 'update-manifest', cipher: JSON.stringify(manifest), iv: '' }),
    });
    const text = await res.text();
    console.log('manifest status', res.status, text.slice(0, 120));
    if (!res.ok) return;
    console.log('\npublished');
    console.log(JSON.stringify({ version, apkUrl, apkSize: size, zip: manifest.url || null }, null, 2));
    console.log('\nPhones will offer this update on their next check.');
  })
  .catch((error) => console.error('failed', error.message));