/* Follows the published release URL through every redirect and reads one byte,
   proving the updater's download will actually get the file. */
'use strict';
const fs = require('fs');
const https = require('https');

const cloud = fs.readFileSync('D:/opencode/money-app/assets/cloud.js', 'utf8');
const url = /url:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
const key = /anonKey:\s*['"]([^'"]+)['"]/.exec(cloud)[1];

function get(u, headers, depth) {
  return new Promise((resolve, reject) => {
    https.get(u, { headers }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

function oneByte(u, depth) {
  return new Promise((resolve) => {
    const req = https.request(u, { method: 'GET', headers: { 'User-Agent': 'Moneta-Updater', Range: 'bytes=0-0' } }, (res) => {
      res.destroy();
      const loc = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && loc && (depth || 0) < 6) {
        return resolve(oneByte(loc, (depth || 0) + 1));
      }
      resolve({ status: res.statusCode, range: res.headers['content-range'] });
    });
    req.on('error', (e) => resolve({ status: 0, error: e.message }));
    req.setTimeout(30000, () => { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
    req.end();
  });
}

(async () => {
  const feed = await get(`${url}/rest/v1/moneta_vaults?id=eq.update-manifest&select=cipher`,
    { apikey: key, Authorization: 'Bearer ' + key });
  const rows = JSON.parse(feed.body);
  const manifest = rows.length ? JSON.parse(rows[0].cipher) : null;

  const out = { manifestHttp: feed.status, manifest };
  if (manifest) out.download = await oneByte(manifest.url);
  console.log(JSON.stringify(out, null, 2));
})();