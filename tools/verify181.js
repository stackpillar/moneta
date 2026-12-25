'use strict';
/* What the app is being told to update to. */
const { execSync } = require('child_process');
const cloud = require('fs').readFileSync('D:/opencode/money-app/assets/cloud.js', 'utf8');
const url = /url:\s*'([^']+)'/.exec(cloud)[1];
const key = /anonKey:\s*'([^']+)'/.exec(cloud)[1];
const q = url + '/rest/v1/moneta_vaults?id=eq.update-manifest&select=cipher';
const r = execSync(
  'curl -s -H "apikey: ' + key + '" -H "Authorization: Bearer ' + key + '" "' + q + '"',
  { encoding: 'utf8' }
);
const j = JSON.parse(r);
const manifest = JSON.parse(j[0].cipher);
console.log(JSON.stringify({
  version: manifest.version,
  apkVersion: manifest.apkVersion,
  zip: manifest.url,
  apkUrl: manifest.apkUrl,
  apkSize: manifest.apkSize,
  zipSize: manifest.size,
}, null, 2));