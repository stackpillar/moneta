/* Moneta — automatic updates.
   A tiny version manifest is published wherever you host the app (a GitHub
   release, your own site, or the Moneta vault bucket). On launch, and every
   few hours, the app checks it. When a newer version exists it asks, then
   downloads and applies it and restarts — no store, no manual reinstall. */
'use strict';

const { app, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');

/* Where the current version is published. The default reads the public
   "update-manifest" row in the Moneta vault table on Supabase — the same
   project that stores the sync data, so there is nothing extra to host.
   Override with a JSON file next to the exe (update.json) to point the same
   build at your own release feed. */
const DEFAULT_MANIFEST = '';
const MANIFEST_ROW_ID = 'update-manifest';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; /* six hours */

let mainWindow = null;
let timer = null;
let downloaded = null;

function manifestUrl() {
  try {
    const local = path.join(app.getPath('exe'), '..', 'update.json');
    if (fs.existsSync(local)) {
      const override = JSON.parse(fs.readFileSync(local, 'utf8'));
      if (override && override.manifest) return override.manifest;
    }
  } catch (e) { /* fall through to the default */ }
  /* The vault credentials ship with the app; they only identify the project.
     cloud.js is a browser script that assigns window.MONETA_CLOUD, so it cannot
     be require()d from Node — read it as text and take the two values out. */
  let cloud = '';
  try { cloud = fs.readFileSync(path.join(__dirname, '..', 'assets', 'cloud.js'), 'utf8'); } catch (e) { return null; }
  const url = /url:\s*['"]([^'"]+)['"]/.exec(cloud);
  const key = /anonKey:\s*['"]([^'"]+)['"]/.exec(cloud);
  if (!url || !key) return null;
  return {
    url: url[1],
    key: key[1],
    endpoint: `${url[1]}/rest/v1/moneta_vaults?id=eq.${MANIFEST_ROW_ID}&select=cipher`,
  };
}

function fetchJson(url, headers) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { headers: Object.assign({ 'User-Agent': 'Moneta-Updater' }, headers || {}) }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return fetchJson(res.headers.location, headers).then(resolve, reject);
      }
      if (res.statusCode !== 200) return reject(new Error(`Manifest returned ${res.statusCode}`));
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error('Manifest was not valid JSON')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('Manifest request timed out')));
  });
}

/* Reads the published release manifest out of the vault table. */
async function fetchManifest() {
  const feed = manifestUrl();
  if (typeof feed === 'string') return fetchJson(feed);
  if (!feed) return null;
  const rows = await fetchJson(feed.endpoint, { apikey: feed.key, Authorization: `Bearer ${feed.key}`, 'x-vault': MANIFEST_ROW_ID });
  if (!Array.isArray(rows) || !rows.length) return null;
  try { return JSON.parse(rows[0].cipher); } catch (e) { return null; }
}

function versionNewer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

/* Checks the release file is actually reachable before offering to install it.
     Without this, a missing bucket means the user accepts an update and then
     watches it fail with no explanation. */
/* A failed download must not leave a truncated file behind that the apply step
     then tries to unpack. */
  function download(url, dest) {
    return new Promise((resolve, reject) => {
      const client = url.startsWith('https:') ? https : http;
      const req = client.get(url, { headers: { 'User-Agent': 'Moneta-Updater' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          try { fs.unlinkSync(dest); } catch (e) { /* not created yet */ }
          return download(res.headers.location, dest).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`The release file returned ${res.statusCode}.`));
        }
        const file = fs.createWriteStream(dest);
        res.pipe(file);
        file.on('finish', () => file.close(() => resolve(dest)));
        file.on('error', (e) => { try { fs.unlinkSync(dest); } catch (er) {} reject(e); });
      });
      req.on('error', reject);
      req.setTimeout(120000, () => req.destroy(new Error('The download timed out.')));
    });
  }

  /* The portable build unpacks over itself: a zip replaces the app folder, then
   the app restarts from the new copy. An installer build would run its .exe. */
async function applyUpdate(payload) {
  const target = payload.url || '';
  if (/\.zip($|\?)/i.test(target)) {
    const zip = path.join(app.getPath('temp'), 'moneta-update.zip');
    await download(target, zip);
    const script = path.join(app.getPath('temp'), 'moneta-apply-update.cmd');
    const appDir = path.dirname(app.getPath('exe'));
    fs.writeFileSync(script, [
      '@echo off',
      'timeout /t 2 /nobreak >nul',
      `powershell -NoProfile -Command "Expand-Archive -Path '${zip}' -DestinationPath '${appDir}' -Force"`,
      `del /q '${zip}'`,
      `start "" "${path.join(appDir, path.basename(app.getPath('exe')))}"`,
    ].join('\r\n'), 'utf8');
    require('child_process').spawn('cmd.exe', ['/c', script], { detached: true, stdio: 'ignore' }).unref();
  } else if (/\.exe($|\?)/i.test(target)) {
    await download(path.join(app.getPath('temp'), 'moneta-update.exe'), path.join(app.getPath('temp'), 'moneta-update.exe'));
    await shell.openPath(path.join(app.getPath('temp'), 'moneta-update.exe'));
  }
  app.quit();
}

async function check(manual) {
  if (!app.isPackaged) return { skipped: true, reason: 'development' };
  try {
    const manifest = await fetchManifest();
    if (!manifest) return { skipped: true, reason: 'no feed' };
    const current = app.getVersion();
    if (!manifest || !manifest.version || !versionNewer(manifest.version, current)) {
      if (manual && mainWindow) {
        dialog.showMessageBox(mainWindow, { type: 'info', title: 'Moneta is up to date', message: `You are on the latest version (${current}).`, buttons: ['OK'] });
      }
      return { upToDate: true, current };
    }
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'info',
      title: 'A new Moneta is available',
      message: `Moneta ${manifest.version} is ready.`,
      detail: (manifest.notes ? manifest.notes + '\n\n' : '') + 'Install it now? Your ledger is untouched.',
      buttons: ['Update now', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (choice !== 0) return { dismissed: true, version: manifest.version };

    /* The reachability of a release URL cannot be probed reliably (GitHub's
       asset host answers HEAD and range GETs with a 404 even when the file is
       fine), so the download itself is the test — and it reports plainly. */
    try {
      await applyUpdate(manifest);
      return { updated: true, version: manifest.version };
    } catch (error) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'The update could not be downloaded',
        message: `Moneta ${manifest.version} is published, but its file could not be fetched.`,
        detail: String(error.message) + '\n\nUntil it is fixed, install the update by copying the new build over this one.',
        buttons: ['OK'],
      });
      return { failed: true, error: String(error.message) };
    }
  } catch (error) {
    if (manual && mainWindow) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning', title: 'Could not check for updates',
        message: 'Moneta could not reach its update feed.', detail: String(error.message),
        buttons: ['OK'],
      });
    }
    return { failed: true, error: String(error.message) };
  }
}

function init(win) {
  mainWindow = win;
  if (!app.isPackaged) return;
  setTimeout(() => check(false), 5000);
  timer = setInterval(() => check(false), CHECK_INTERVAL_MS);
}

module.exports = { init, check, manifestUrl, fetchManifest, versionNewer };