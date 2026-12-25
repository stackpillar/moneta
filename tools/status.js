/* Reports the live update state for both platforms. */
'use strict';
const fs = require('fs');
const https = require('https');

const cloud = fs.readFileSync('D:/opencode/money-app/assets/cloud.js', 'utf8');
const url = /url:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
const key = /anonKey:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
const source = JSON.parse(fs.readFileSync('D:/opencode/money-app/package.json', 'utf8')).version;

https.get(`${url}/rest/v1/moneta_vaults?id=eq.update-manifest&select=cipher`,
  { headers: { apikey: key, Authorization: `Bearer ${key}` } },
  (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      const out = { manifestHttp: res.statusCode, sourceVersion: source };
      try {
        const rows = JSON.parse(body);
        if (rows.length) {
          const m = JSON.parse(rows[0].cipher);
          out.windows = {
            version: m.version,
            zip: m.url ? m.url.split('/').slice(-1)[0] : null,
            zipMB: m.size ? Math.round(m.size / 1048576) : null,
          };
          out.android = {
            apkVersion: m.apkVersion || null,
            apk: m.apkUrl ? m.apkUrl.split('/').slice(-1)[0] : null,
            apkMB: m.apkSize ? Math.round(m.apkSize / 1048576) : null,
            publishedAt: m.apkDate || null,
          };
          out.androidSelfUpdating = !!(m.apkVersion && m.apkUrl);
        } else {
          out.error = 'no manifest row';
        }
      } catch (e) { out.manifestError = body.slice(0, 120); }
      console.log(JSON.stringify(out, null, 2));
    });
  }).on('error', (e) => console.log(JSON.stringify({ error: e.message })));