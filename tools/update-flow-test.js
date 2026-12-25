/* Verifies the update offer ends in a working install.

   The button must never arrive disabled, the download must go through the
   native downloader (a WebView fetch to GitHub is refused by CORS, so it can
   never work), a failure must say so and re-arm, and there must always be a
   browser route that cannot fail.

   Run with: npx electron tools/update-flow-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-upd-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const js = (code) => win.webContents.executeJavaScript(code)
    .catch((e) => { errors.push('threw: ' + String(e && e.message)); return { __error: String(e && e.message) }; });
  const out = {};

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);

  /* ---- the offer renders with a live button ------------------------ */
  out.offer = await js(`(() => {
    window.__calls = { download: 0, install: null, listeners: 0 };
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        App: { getInfo: async () => ({ version: '1.0.4', build: 10004 }), addListener: () => ({ remove() {} }) },
        Installer: {
          canInstall: async () => ({ allowed: true }),
          addListener: async () => { window.__calls.listeners += 1; return { remove() {} }; },
          downloadApk: async () => {
            window.__calls.download += 1;
            return { path: '/cache/moneta-update/moneta-update.apk', bytes: 4786736 };
          },
          install: async (o) => { window.__calls.install = o; return { needsPermission: false }; },
        },
      },
    };
    const published = { version: '1.0.9', apkVersion: '1.0.9', apkUrl: 'https://example.invalid/moneta.apk', notes: 'a fix' };
    M.AppUpdater.ask(published, { version: '1.0.4', build: 10004 });
    const btn = document.querySelector('[data-action="update-install"]');
    return {
      modal: !!document.querySelector('.update-card'),
      buttonExists: !!btn,
      buttonDisabled: btn ? btn.disabled : null,
      errorHidden: (document.getElementById('updateError') || {}).hidden,
      progressHidden: (document.getElementById('updateProgress') || {}).hidden,
      browserRoute: !!document.querySelector('[data-action="update-browser"]'),
      label: btn ? btn.textContent.trim() : '',
    };
  })()`);
  check('the offer opens', out.offer.modal === true, out.offer);
  check('the button is present', out.offer.buttonExists === true, out.offer);
  check('the button is never disabled on arrival', out.offer.buttonDisabled === false, out.offer);
  check('no premature error message', out.offer.errorHidden !== false, out.offer);
  check('the label invites the update', /Update now/i.test(out.offer.label || ''), out.offer);
  check('a browser download is always offered', out.offer.browserRoute === true, out.offer);

  /* ---- the native downloader is what runs -------------------------- */
  out.success = await js(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const btn = document.querySelector('[data-action="update-install"]');
    btn.click();
    await sleep(1200);
    return {
      downloaded: window.__calls.download,
      installedPath: window.__calls.install && window.__calls.install.path,
      listened: window.__calls.listeners,
      modalClosed: !document.querySelector('.update-card'),
      toasts: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent).join(' | '),
      errorShown: (document.getElementById('updateError') || {}).hidden === false,
    };
  })()`);
  check('the download runs in native code', out.success.downloaded === 1, out.success);
  check('the written file path reaches the installer', out.success.installedPath === '/cache/moneta-update/moneta-update.apk', out.success);
  check('progress is subscribed to', out.success.listened === 1, out.success);
  check('a successful install closes the dialog', out.success.modalClosed === true, out.success);
  check('the person is told what to do next', /tap Install/i.test(out.success.toasts || ''), out.success);
  check('no error on the happy path', out.success.errorShown === false, out.success);

  /* ---- a failed download explains itself, and re-arms -------------- */
  out.failure = await js(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    M.AppUpdater.ask({ version: '1.0.9', apkVersion: '1.0.9', apkUrl: 'https://example.invalid/moneta.apk' },
      { version: '1.0.4', build: 10004 });
    window.Capacitor.Plugins.Installer.downloadApk = async () => { throw new Error('Download failed: no network'); };
    const btn = document.querySelector('[data-action="update-install"]');
    btn.click();
    await sleep(1200);
    const err = document.getElementById('updateError');
    return {
      errorShown: err.hidden === false,
      errorText: err.textContent || '',
      buttonReEnabled: btn.disabled === false,
      buttonLabel: btn.textContent.trim(),
      browserRoute: !!document.querySelector('[data-action="update-browser"]'),
    };
  })()`);
  check('a failed download explains itself', out.failure.errorShown === true && out.failure.errorText.length > 0, out.failure);
  check('the failure points at the browser route', /Download in browser/i.test(out.failure.errorText || ''), out.failure);
  check('the button comes back for another try', out.failure.buttonReEnabled === true && /try again/i.test(out.failure.buttonLabel || ''), out.failure);
  check('the browser route survives the failure', out.failure.browserRoute === true, out.failure);

  /* ---- without the install-unknown-apps grant, say so -------------- */
  out.permission = await js(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    M.AppUpdater.ask({ version: '1.0.9', apkVersion: '1.0.9', apkUrl: 'https://example.invalid/moneta.apk' },
      { version: '1.0.4', build: 10004 });
    window.Capacitor.Plugins.Installer.canInstall = async () => ({ allowed: false });
    window.__asked = false;
    window.Capacitor.Plugins.Installer.requestPermission = async () => { window.__asked = true; };
    const btn = document.querySelector('[data-action="update-install"]');
    btn.click();
    await sleep(800);
    return { asked: window.__asked, reEnabled: btn.disabled === false, label: btn.textContent.trim() };
  })()`);
  check('a missing permission opens the setting', out.permission.asked === true, out.permission);
  check('the button stays usable afterwards', out.permission.reEnabled === true, out.permission);

  /* ---- the browser route opens the real file ----------------------- */
  out.browser = await js(`(() => {
    window.__opened = null;
    window.open = (u, how) => { window.__opened = { url: u, how: how }; return null; };
    document.querySelector('[data-action="update-browser"]').click();
    return window.__opened;
  })()`);
  check('the browser route opens the APK', /Moneta-debug\.apk|moneta\.apk/.test((out.browser && out.browser.url) || ''), out.browser);
  check('it opens in the system browser', out.browser && out.browser.how === '_system', out.browser);

  /* ---- the version rule still guards ------------------------------- */
  out.rules = await js(`(() => ({
    newer: M.AppUpdater.newerThan('1.0.9', '1.0.8'),
    same: M.AppUpdater.newerThan('1.0.8', '1.0.8'),
    older: M.AppUpdater.newerThan('1.0.7', '1.0.8'),
    major: M.AppUpdater.newerThan('2.0.0', '1.9.9'),
  }))()`);
  check('a newer version is offered', out.rules.newer === true && out.rules.major === true, out.rules);
  check('the same version is not', out.rules.same === false, out.rules);
  check('an older version is not', out.rules.older === false, out.rules);

  out.errors = errors;
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});
