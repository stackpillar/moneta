/* Moneta — in-app updates for the phone.

   The Windows build updates itself from GitHub Releases. Android cannot do
   that on its own, so this module does the same job by hand: read the published
   manifest, compare the APK's version, download it to the app's cache, and raise
   the system install screen. The user taps once; no file is ever sent by hand. */
window.M = window.M || {};
(function (M) {
  'use strict';

  const MANIFEST_ROW = 'update-manifest';
  const CHECK_MS = 6 * 60 * 60 * 1000;   /* six hours */
  const SEEN_KEY = 'moneta.apkupdate.seen.v1';

  let timer = null;
  let prompt = null;

  /* ------------------------------------------------------------- plumbing */
  function cloud() {
    const w = window.MONETA_CLOUD || {};
    return { url: String(w.url || '').replace(/\/+$/, ''), key: w.anonKey || '' };
  }

  function isAndroid() {
    const c = window.Capacitor;
    return !!(c && c.isNativePlatform && c.isNativePlatform() && /android/i.test(c.getPlatform ? c.getPlatform() : 'android'));
  }

  /* The version already on the device, as Capacitor reports it. */
  async function installed() {
    const c = window.Capacitor;
    if (!c || !c.Plugins || !c.Plugins.App) return null;
    try {
      const info = await c.Plugins.App.getInfo();
      return { version: info.version, build: Number(info.build) || 0 };
    } catch (e) { return null; }
  }

  function newerThan(published, current) {
    const a = String(published).split('.').map(Number);
    const b = String(current).split('.').map(Number);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }

  /* ----------------------------------------------------------------- feed */
  async function manifest() {
    const c = cloud();
    if (!c.url || !c.key) return null;
    const res = await fetch(`${c.url}/rest/v1/moneta_vaults?id=eq.${MANIFEST_ROW}&select=cipher`, {
      headers: { apikey: c.key, Authorization: `Bearer ${c.key}`, 'x-vault': MANIFEST_ROW },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!rows.length) return null;
    /* The manifest is deliberate plaintext metadata — no ledger data lives here. */
    try { return JSON.parse(rows[0].cipher); } catch (e) { return null; }
  }

  /* ---------------------------------------------------------------- install */
  function installer() {
    return window.Capacitor && window.Capacitor.Plugins
      && window.Capacitor.Plugins.Installer;
  }

  /* Downloads the APK and hands the real file to the installer.

     On the phone the transfer happens in Java, not here. GitHub serves release
     files with no Access-Control-Allow-Origin header, so a fetch from the
     app's own https://localhost origin is refused by the WebView before a
     single byte arrives — native code is the only place this can work. */
  async function downloadAndInstall(url, onProgress) {
    const bridge = installer();

    if (bridge && typeof bridge.downloadApk === 'function') {
      let watcher = null;
      try {
        if (typeof bridge.addListener === 'function') {
          watcher = await bridge.addListener('downloadProgress', (e) => {
            const total = Number(e && e.total) || 0;
            const got = Number(e && e.received) || 0;
            if (onProgress && total) onProgress(got / total, got);
          });
        }
      } catch (e) { /* progress is a nicety, not a requirement */ }

      let saved;
      try {
        saved = await bridge.downloadApk({ url });
      } finally {
        try { if (watcher && watcher.remove) watcher.remove(); } catch (e) { }
      }
      if (!saved || !saved.path) throw new Error('The update could not be saved on the device.');

      const placed = await bridge.install({ path: saved.path });
      return {
        bytes: Number(saved.bytes) || 0,
        path: saved.path,
        needsPermission: !!(placed && placed.needsPermission),
      };
    }

    /* Fallback for a build without the native downloader: plain fetch. */
    const res = await fetch(url);
    if (!res.ok) throw new Error(`The download returned ${res.status}.`);

    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (onProgress) onProgress(total ? got / total : 0, got);
    }

    /* Flatten to one buffer, then base64 it for the bridge. */
    const flat = new Uint8Array(got);
    let at = 0;
    chunks.forEach((c) => { flat.set(c, at); at += c.length; });

    let binary = '';
    const STEP = 0x8000;
    for (let i = 0; i < flat.length; i += STEP) {
      binary += String.fromCharCode.apply(null, flat.subarray(i, i + STEP));
    }
    const base64 = btoa(binary);

    if (!bridge || !canWriteApk(bridge)) {
      throw new Error('This build cannot install its own updates.');
    }

    const saved = await bridge.writeApk({ base64, name: 'moneta-update.apk' });
    if (!saved || !saved.path) throw new Error('The update could not be saved on the device.');
    await bridge.install({ path: saved.path });
    return { bytes: got, path: saved.path };
  }

  function canWriteApk(plugin) { return typeof plugin.writeApk === 'function'; }

  /* --------------------------------------------------------------- the ask */
  /* The offer. The button is always live: whether the file can be fetched is a
     question only the download itself can answer, and a disabled button that
     does nothing when tapped is the worst possible way to report it. */
  function ask(published, current) {
    const UI = M.UI;
    if (!UI || !UI.openModal) return;
    UI.openModal({
      title: 'A new Moneta is ready',
      sub: `Version ${published.version} is available.`,
      size: 'modal-sm',
      body: `<div class="update-card">
        <div class="update-version">
          <span class="update-from">${M.U.esc(current.version || '?')}</span>
          <span class="update-arrow">${M.Icon('arrowRight', 18)}</span>
          <span class="update-to">${M.U.esc(published.version)}</span>
        </div>
        ${published.notes ? `<p class="update-notes">${M.U.esc(published.notes)}</p>` : ''}
        <div class="update-progress" id="updateProgress" hidden>
          <div class="update-bar" id="updateBar"></div><span id="updatePct">0%</span>
        </div>
        <p class="form-note" id="updateHint">Your ledger is untouched. The update installs over the top and the app reopens.</p>
        <p class="form-error" id="updateError" hidden></p>
      </div>`,
      footer: `<button class="btn ghost" data-action="update-browser">Download in browser</button>
        <button class="btn ghost" data-action="close-modal">Not now</button>
        <button class="btn primary" data-action="update-install">Update now</button>`,
      onMount(modal) {
        const btn = modal.querySelector('[data-action="update-install"]');
        if (!btn) return;

        /* The escape hatch. Whatever goes wrong inside the app, a browser can
           always fetch the file, and the phone will offer to install it. */
        const inBrowser = modal.querySelector('[data-action="update-browser"]');
        if (inBrowser) {
          inBrowser.addEventListener('click', () => {
            try { window.open(published.apkUrl, '_system'); }
            catch (e) { window.location.href = published.apkUrl; }
            UI.toast('Fetching the update in your browser — open the file to install it', 'info');
          });
        }

        btn.addEventListener('click', async () => {
          const bar = modal.querySelector('#updateBar');
          const pct = modal.querySelector('#updatePct');
          const box = modal.querySelector('#updateProgress');
          const err = modal.querySelector('#updateError');
          const hint = modal.querySelector('#updateHint');

          btn.disabled = true;
          btn.textContent = 'Downloading…';
          if (err) { err.hidden = true; err.textContent = ''; }
          if (box) box.hidden = false;

          try {
            /* Ask Android for the "install unknown apps" grant first: without
               it the install screen never appears and nothing says why. */
            const bridge = installer();
            if (bridge && typeof bridge.canInstall === 'function') {
              const gate = await bridge.canInstall();
              if (gate && gate.allowed === false) {
                UI.toast('Allow Moneta to install updates, then tap Update now again', 'info');
                if (typeof bridge.requestPermission === 'function') await bridge.requestPermission();
                btn.disabled = false;
                btn.textContent = 'Update now';
                return;
              }
            }

            const done = await downloadAndInstall(published.apkUrl, (ratio) => {
              if (bar) bar.style.width = Math.round(ratio * 100) + '%';
              if (pct) pct.textContent = Math.round(ratio * 100) + '%';
            });

            if (done && done.needsPermission) {
              if (hint) hint.textContent = 'Allow Moneta to install unknown apps, then tap Update now again.';
              UI.toast('Allow Moneta to install updates, then tap Update now again', 'info');
              btn.disabled = false;
              btn.textContent = 'Update now';
              return;
            }

            /* The installer screen is now in front of the user. */
            UI.closeModal();
            UI.toast('Update ready — tap Install on the screen that just opened');
          } catch (error) {
            const text = (error && error.message) ? error.message : 'The download failed.';
            if (err) { err.textContent = text + ' Use “Download in browser” if this keeps happening.'; err.hidden = false; }
            btn.disabled = false;
            btn.textContent = 'Try again';
          }
        });
      },
    });
  }

  /* ----------------------------------------------------------------- check */
  async function check(manual) {
    if (!isAndroid()) return { skipped: true, reason: 'not-android' };
    const here = await installed();
    if (!here) return { skipped: true, reason: 'no-app-info' };
    let feed;
    try { feed = await manifest(); } catch (e) { feed = null; }
    if (!feed || !feed.apkVersion || !feed.apkUrl) {
      if (manual && M.UI) M.UI.toast('No Android update has been published yet', 'info');
      return { skipped: true, reason: 'no-apk-manifest' };
    }
    if (!newerThan(feed.apkVersion, here.version)) {
      if (manual && M.UI) M.UI.toast(`You are on the latest version (${here.version})`, 'info');
      return { upToDate: true, version: here.version };
    }
    /* Only ask once per published version: a prompt every six hours is nagging. */
    try {
      const seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
      if (seen.version === feed.apkVersion && !manual) return { deferred: true, version: feed.apkVersion };
      seen.version = feed.apkVersion;
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch (e) { /* private mode — ask anyway */ }

    /* The offer. Whether the file can actually be fetched is answered by the
       download itself — a cross-origin HEAD is blocked by CORS in the phone's
       WebView, so probing it only ever produced a false "unreachable". */
    ask(feed, here);
    return { offered: true, version: feed.apkVersion };
  }

  function start() {
    stop();
    setTimeout(() => check(false), 6000);
    timer = setInterval(() => check(false), CHECK_MS);
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  M.AppUpdater = { start, stop, check, ask, manifest, installed, newerThan };
})(window.M);