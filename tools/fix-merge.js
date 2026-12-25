/* Makes the manifest merge keep whichever platform is newer, so publishing the
   zip before or after the APK no longer drops the other's fields. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/tools/publish-update.js';
let s = fs.readFileSync(p, 'utf8');

if (s.includes('keepNewer')) {
  console.log('merge guard already present');
  process.exit(0);
}

const anchor = 'const prior = await existingManifest();';
if (!s.includes(anchor)) {
  console.log('anchor not found');
  process.exit(1);
}

const guard = `/* Which of two version strings is newer. */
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
     order the two publishes run in. A publish that carries no APK fields at
     all (the zip) must leave the existing APK fields exactly as they are. */
  function keepNewer(incoming, existing) {
    if (!existing || !existing.version) return incoming;
    const existingApk = existing.apkVersion;
    const incomingApk = incoming.apkVersion;
    const merged = Object.assign({}, existing, incoming);
    if (rank(incoming.version, existing.version) === existing.version) {
      merged.version = existing.version;
      if (existing.url) merged.url = existing.url;
      if (existing.size) merged.size = existing.size;
      if (existing.date) merged.date = existing.date;
    }
    if (incomingApk && existingApk) {
      if (rank(incomingApk, existingApk) === existingApk) {
        merged.apkVersion = existingApk;
        if (existing.apkUrl) merged.apkUrl = existing.apkUrl;
        if (existing.apkSize) merged.apkSize = existing.apkSize;
        if (existing.apkDate) merged.apkDate = existing.apkDate;
      }
    } else if (existingApk) {
      /* The incoming publish says nothing about Android: keep it untouched. */
      merged.apkVersion = existingApk;
      if (existing.apkUrl) merged.apkUrl = existing.apkUrl;
      if (existing.apkSize) merged.apkSize = existing.apkSize;
      if (existing.apkDate) merged.apkDate = existing.apkDate;
    }
    return merged;
  }

${anchor}`;

s = s.replace(anchor, guard);
fs.writeFileSync(p, s);
console.log('merge guard added');