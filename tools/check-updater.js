/* Exercises the real updater module: can it find the feed, read the manifest,
   and decide whether an update is available? */
'use strict';
const { app } = require('electron');
const path = require('path');

app.whenReady().then(async () => {
  const updater = require(path.join(__dirname, '..', 'electron', 'updater.js'));
  const out = { exports: Object.keys(updater) };

  out.manifestUrl = updater.manifestUrl();
  out.fetchManifest = await updater.fetchManifest().catch((e) => ({ error: String(e.message) }));

  const current = app.getVersion();
  out.currentVersion = current;
  out.isNewer = updater.fetchManifest ? null : null;
  const m = out.fetchManifest && out.fetchManifest.version ? out.fetchManifest : null;
  out.versionComparison = m
    ? { published: m.version, installed: current, newer: updater.versionNewer(m.version, current) }
    : 'no manifest';

  console.log(JSON.stringify(out, null, 2));
  app.exit(0);
});