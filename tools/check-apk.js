/* Reads the version and permissions out of a built APK, to confirm the in-app
   update path will actually be installable. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const apk = process.argv[2] || 'D:/opencode/money-app/android/app/build/outputs/apk/debug/app-debug.apk';
const TMP = path.join(os.tmpdir(), 'apkcheck-' + Date.now());
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

/* AndroidManifest.xml inside an APK is binary XML, but the permission strings
   and the version attributes survive as printable text. */
const raw = fs.readFileSync(apk);
const text = raw.toString('latin1');

const perms = [...text.matchAll(/REQUEST_INSTALL_PACKAGES/g)].map((m) => m[0]);
const notif = [...text.matchAll(/POST_NOTIFICATIONS/g)].map((m) => m[0]);
console.log('APK:', (raw.length / 1048576).toFixed(1), 'MB');
console.log('REQUEST_INSTALL_PACKAGES present:', perms.length > 0);
console.log('POST_NOTIFICATIONS present:     ', notif.length > 0);
console.log('fileprovider present:           ', text.includes('fileprovider'));

/* The version lives in resources, so try the yml-free route: aapt if present. */
try {
  const out = execSync(`"D:/opencode/android-sdk/build-tools/35.0.0/aapt.exe" dump badging "${apk}"`, { encoding: 'utf8' });
  const v = /package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/.exec(out);
  const p = /uses-permission: name='([^']+)/g;
  const perms2 = [];
  let m;
  while ((m = p.exec(out))) perms2.push(m[1]);
  console.log('package:    ', v ? v[1] : '?');
  console.log('versionCode:', v ? v[2] : '?');
  console.log('versionName:', v ? v[3] : '?');
  console.log('permissions:', perms2.join(', '));
} catch (e) {
  console.log('(aapt not available for the full dump)');
}