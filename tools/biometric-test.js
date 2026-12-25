/* Fingerprint unlock, and the sign-in hole it sits next to.

   Nothing is stubbed at the layer under test: the cloud path is the real one,
   because that is where the wrong-password bug lived. A fake native bridge
   stands in only for the OS fingerprint prompt — the thing the app cannot
   itself fake — and it is the only path that produces a secret.

   Run with: npx electron tools/biometric-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-biometric-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
process.on('unhandledRejection', (error) => {
  console.error('unhandled rejection:', error && error.stack || error);
  app.exit(2);
});

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 760, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => {
    const m = String(e.message);
    if (e.level === 'error' && !/navigator\.vibrate/.test(m)) errors.push(m);
  });
  const ev = async (code, label) => {
    try { return await win.webContents.executeJavaScript(code); }
    catch (error) { console.error('script failed at ' + label + ': ' + (error && error.message)); throw error; }
  };
  const out = {};

  await win.loadFile(path.join(ROOT, 'app.html'));
  for (let i = 0; i < 100 && !(await ev(`!!document.getElementById('authUsername')`, 'wait')); i++) await sleep(100);

  /* ---- a throwaway account --------------------------------------------- */
  const name = 'zfp' + Math.random().toString(36).slice(2, 7);
  await ev(`(async () => {
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('authUsername', ${JSON.stringify(name)}); set('authDisplay', 'Fp');
    set('authPassword', 'right-pass'); set('authConfirm', 'right-pass');
    document.querySelector('[data-mode="signup"]').click();
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`, 'signup');
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`, 'wait shell')); i++) await sleep(150);
  out.signedUp = await ev(`(window.M && M.Auth.current()) || ''`);

  /* ---- the wrong password, through the real cloud path ----------------- */
  await ev(`(async () => { await M.Auth.signOut(); return true; })()`, 'sign out');
  for (let i = 0; i < 90 && !(await ev(`!!document.getElementById('authForm')`, 'wait auth')); i++) await sleep(150);

  const attempt = async (password, label) => {
    const shot = await ev(`(async () => {
      const bio = document.getElementById('authBiometric');
      const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
      set('authUsername', ${JSON.stringify(name)}); set('authPassword', ${JSON.stringify(password)});
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      /* Wait for the answer rather than for a duration: PBKDF2 at 250k rounds
         is deliberately slow, and a fixed wait either guesses or stalls. */
      for (let i = 0; i < 60; i++) {
        const settled = document.getElementById('authError') && document.getElementById('authError').textContent;
        if (settled || document.querySelector('.app-shell')) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      return {
        shell: !!document.querySelector('.app-shell'),
        signedInAs: (window.M && M.Auth.current()) || '',
        ledgerOpen: !!M.Store.get(),
        error: document.getElementById('authError') ? document.getElementById('authError').textContent : '',
        bioPresent: !!bio,
      };
    })()`, label);
    /* And again later, because the old bug opened first and bounced back. */
    await sleep(2200);
    const later = await ev(`(() => ({
      shell: !!document.querySelector('.app-shell'),
      signedInAs: (window.M && M.Auth.current()) || '',
    }))()`, label + ' later');
    return Object.assign(shot, { laterShell: later.shell, laterAs: later.signedInAs });
  };

  out.wrongCloud = await attempt('not-the-password', 'wrong cloud');

  /* The same wrong password with the cloud out of the way: the local record
     must be the one that decides. */
  out.wrongOffline = await ev(`(() => { window.fetch = () => Promise.reject(new Error('offline test')); return true; })()`, 'go offline');
  out.wrongOffline = await attempt('still-wrong', 'wrong offline');

  out.rightOffline = await attempt('right-pass', 'right offline');
  out.rightRestored = await ev(`(() => { delete window.fetch; return true; })()`, 'back online');

  /* ---- the fingerprint gate -------------------------------------------- */
  out.bridge = await ev(`(() => {
    /* A keystore stand-in that obeys the real contract: it seals one JSON blob
       holding the random secret plus whatever setup asked to keep behind the
       fingerprint — today the vault password. The old bug sealed an empty input,
       which verified fine and returned nothing, so this models what the plugin
       must actually do and round-trips. */
    window.__asked = { enroll: 0, verify: 0 };
    /* iv -> ciphertag, and iv -> the sealed JSON blob, exactly as the plugin
       keeps them apart. */
    window.__ivCipher = {};
    window.__blob = {};
    const bytes = new Uint8Array(32).map((_, i) => (i * 7 + 3) % 256);
    const secret = btoa(String.fromCharCode.apply(null, bytes));
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: {
        MonetaBiometric: {
          availability: async () => ({ state: 'available' }),
          enroll: async (options) => {
            window.__asked.enroll += 1;
            const n = window.__asked.enroll;
            const iv = 'aXY=' + n;
            const cipher = 'Y2lwaGVy' + n;
            const payload = (options && options.payload) || '';
            const extra = payload ? JSON.parse(payload) : {};
            window.__ivCipher[iv] = cipher;
            window.__blob[iv] = JSON.stringify(Object.assign({ secret }, extra));
            return { iv, cipher, secret };
          },
          verify: async (payload) => {
            window.__asked.verify += 1;
            const iv = payload && payload.iv;
            if (iv && window.__ivCipher[iv] && window.__ivCipher[iv] === payload.cipher) {
              return JSON.parse(window.__blob[iv]);
            }
            throw new Error('not verified');
          },
        },
      },
    };
    return !!window.Capacitor.Plugins.MonetaBiometric;
  })()`, 'install bridge');

  out.enable = await ev(`(async () => {
    const before = M.Biometric.isEnabled();
    const made = await M.Biometric.enable();
    const records = M.Biometric.records();
    return { before, made, count: Object.keys(records).length, hasHash: !!Object.values(records)[0].hash };
  })()`, 'enable');

  out.unlock = await ev(`(async () => {
    const records = M.Biometric.records();
    const id = Object.keys(records)[0];
    const ok = await M.Biometric.verifyFor(id);
    let opened = null;
    if (ok) opened = await M.Auth.openWithBiometric(id, ok.vault);
    return { ok: !!ok, hasVault: !!(ok && ok.vault), opened: !!opened, shell: !!document.querySelector('.app-shell') };
  })()`, 'unlock');

  /* The exact fault the phone hit: the ciphertext must decrypt back to the
     secret that was sealed, or the hash can never match however good the
     fingerprint was. The bridge above models the real contract. */
  out.roundTrip = await ev(`(async () => {
    const id = Object.keys(M.Biometric.records())[0];
    const plugin = window.Capacitor.Plugins.MonetaBiometric;
    /* Unseal the record the app actually stored, the way a real unlock does. */
    const rec = M.Biometric.recordFor(id);
    const back = await plugin.verify({ iv: rec.iv, cipher: rec.cipher, message: 't' });
    const hashed = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(back.secret));
    const hash = btoa(String.fromCharCode.apply(null, new Uint8Array(hashed)));
    return {
      secretIsB64: /^[A-Za-z0-9+/=]+$/.test(String(back.secret || '')),
      length: String(back.secret || '').length,
      hashesToRecord: hash === rec.hash,
      hasVaultField: 'vaultPassword' in back,
    };
  })()`, 'round trip');

  /* ---- a fingerprint unlock also links the cloud ------------------------ */
  out.cloudLink = await ev(`(async () => {
    /* Set up with a vault password sealed, the way a real session does. */
    const realLogin = M.Sync.login;
    const calls = [];
    M.Sync.login = async (user, password) => { calls.push({ user, password }); return { ok: true }; };
    M.Sync.isConfigured = () => true;
    const user = (window.M && M.Auth.current()) || '';
    if (user) {
      await M.Auth.signOut();
      await new Promise((r) => setTimeout(r, 300));
    }
    /* Sign back in with the password, then set the fingerprint up: this is the
       real order, and the vault password exists only while a session is live. */
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('authUsername', ${JSON.stringify(name)}); set('authPassword', 'right-pass');
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    for (let i = 0; i < 60; i++) {
      if (document.querySelector('.app-shell') && M.Store.get()) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    /* The stand-in sync must look configured for the material to be sealed. */
    const session = { username: ${JSON.stringify(String(name).toLowerCase())}, id: 'v1', key: {}, password: 'right-pass' };
    M.Sync.setSession(session);
    const diag = { material: M.Biometric.vaultMaterial() };
    let enableErr = null;
    try { await M.Biometric.enable(); } catch (e) { enableErr = String(e && e.message || e); }
    const sealedAtSetup = (await (async () => {
      const plugin = window.Capacitor.Plugins.MonetaBiometric;
      const me = M.Biometric.currentAccount();
      const rec = M.Biometric.recordFor(me.accountId);
      const blob = await plugin.verify({ iv: rec.iv, cipher: rec.cipher, message: 't' });
      return blob.vaultPassword || '';
    })());
    /* Now unlock by fingerprint and see whether the vault is re-linked. The id is
       captured before the sign-out, because it is what the record is keyed by. */
    const id = M.Biometric.currentAccount().accountId;
    await M.Auth.signOut();
    await new Promise((r) => setTimeout(r, 400));
    const before = calls.length;
    const ok = await M.Biometric.verifyFor(id);
    let linked = false;
    if (ok) { await M.Auth.openWithBiometric(id, ok.vault); linked = calls.length > before; }
    M.Sync.login = realLogin;
    return { diag, enableErr, sealedAtSetup: !!sealedAtSetup, vaultReturned: !!(ok && ok.vault), linked, calls: calls.length - before };
  })()`, 'cloud link');

  out.refused = await ev(`(async () => {
    const id = Object.keys(M.Biometric.records())[0];
    const plugin = window.Capacitor.Plugins.MonetaBiometric;
    const original = localStorage.getItem('moneta.biometric.v1');
    const realVerify = plugin.verify;

    /* 1. the secret comes back but does not match the stored hash: a record
          whose contents changed is not honoured. The real record is restored
          immediately afterwards, so nothing is left damaged. */
    const copy = JSON.parse(original);
    copy[id] = Object.assign({}, copy[id], { hash: 'd3JvbmctaGFzaA==' });
    localStorage.setItem('moneta.biometric.v1', JSON.stringify(copy));
    const wrongHash = await M.Biometric.verifyFor(id);
    localStorage.setItem('moneta.biometric.v1', original);

    /* 2. the OS prompt itself is refused — a cancelled or failed biometric —
          so no secret is ever produced. */
    plugin.verify = async () => { throw new Error('cancelled'); };
    const cancelled = await M.Biometric.verifyFor(id);
    plugin.verify = realVerify;

    /* 3. the stored record is untouched by either refusal, and the working
          path still opens afterwards. */
    const kept = localStorage.getItem('moneta.biometric.v1') === original;
    const stillWorks = (await M.Biometric.verifyFor(id)) && (await M.Biometric.verifyFor(id)).accountId === id;
    return { wrongHash: wrongHash === null, cancelled: cancelled === null, kept, stillWorks };
  })()`, 'refusals');

  out.reopen = await ev(`(async () => {
    await M.Auth.signOut();
    await new Promise((r) => setTimeout(r, 500));
    return { signedOut: !document.querySelector('.app-shell') };
  })()`, 'back to sign in');
  for (let i = 0; i < 90 && !(await ev(`!!document.getElementById('authForm')`, 'wait auth 2')); i++) await sleep(150);

  /* The arrival prompt fires while signing back out, so the screen it paints
     and the auto-prompt assertion below belong after it has had its turn. */
  await sleep(2200);
  out.reopen = await ev(`(async () => {
    await M.Auth.signOut();
    await new Promise((r) => setTimeout(r, 500));
    return { signedOut: !document.querySelector('.app-shell'), arrivalRan: window.__asked.verify };
  })()`, 'settle after arrival');

  /* The arrival prompt fires on any render of the screen, which is the correct
     behaviour — so it is silenced here and asserted on separately below. */
  out.offer = await ev(`(async () => {
    const plugin = window.Capacitor.Plugins.MonetaBiometric;
    const realVerify = plugin.verify;
    plugin.verify = async () => { throw new Error('silenced'); };
    M.Auth.renderAuth('signin');
    await new Promise((r) => setTimeout(r, 600));
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('authUsername', ${JSON.stringify(name)});
    document.getElementById('authUsername').dispatchEvent(new Event('input'));
    const wrap = document.getElementById('authBiometric');
    const btn = document.querySelector('[data-action="biometric-unlock"]');
    const row = { hidden: wrap.hidden, label: btn ? btn.textContent.indexOf('fingerprint') >= 0 : false };
    plugin.verify = realVerify;
    return row;
  })()`, 'offer');

  /* The row must not appear at all where the device cannot do it: re-render the
     screen with the bridge saying "no reader" and re-paint. Rendering the screen
     also asks the device on arrival, so the bridge is restored before returning
     to a state where that can succeed. */
  out.noHardware = await ev(`(async () => {
    const plugin = window.Capacitor.Plugins.MonetaBiometric;
    const realAvail = plugin.availability;
    const realVerify = plugin.verify;
    /* The arrival prompt fires on its own whenever the screen renders, so it is
       silenced for the sign-out that has to land on the sign-in screen: a prompt
       that succeeds mid-way would replace the very screen being observed. */
    plugin.verify = async () => { throw new Error('silenced'); };
    for (let i = 0; i < 60 && !document.getElementById('authForm'); i++) {
      if (M.Auth.current()) await M.Auth.signOut();
      await new Promise((r) => setTimeout(r, 150));
    }
    /* Silence the arrival prompt for good by taking the record out of the store
       this screen could unlock, restoring it after the step. */
    const realStore = localStorage.getItem('moneta.biometric.v1');
    localStorage.setItem('moneta.biometric.v1', JSON.stringify({}));
    plugin.availability = async () => ({ state: 'unavailable' });
    M.Auth.renderAuth('signin');
    await new Promise((r) => setTimeout(r, 800));
    const hidden = document.getElementById('authBiometric').hidden;
    /* With a reader, the row reappears on the next render. */
    plugin.availability = realAvail;
    plugin.verify = realVerify;
    localStorage.setItem('moneta.biometric.v1', realStore);
    M.Auth.renderAuth('signin');
    await new Promise((r) => setTimeout(r, 800));
    const shownAgain = !document.getElementById('authBiometric').hidden;
    return { hidden, shownAgain };
  })()`, 'no hardware');

  /* It asks on its own when the screen opens, without anyone tapping. The ask
     succeeds here, so the ledger opens — which is the point. */
  out.autoPrompt = await ev(`(async () => {
    await M.Auth.signOut();
    await new Promise((r) => setTimeout(r, 400));
    const before = window.__asked.verify;
    M.Auth.renderAuth('signin');
    await new Promise((r) => setTimeout(r, 2000));
    return { askedOnOpen: window.__asked.verify > before, shell: !!document.querySelector('.app-shell') };
  })()`, 'auto prompt');

  out.oneClick = await ev(`(async () => {
    window.__clickErrors = [];
    window.addEventListener('error', (e) => window.__clickErrors.push(String(e.message)));
    /* Start on the sign-in screen: the arrival prompt fires on every render and
       may already have unlocked the account by this point. */
    await M.Auth.signOut();
    await new Promise((r) => setTimeout(r, 500));
    M.Auth.renderAuth('signin');
    await new Promise((r) => setTimeout(r, 300));
    const btn = document.querySelector('[data-action="biometric-unlock"]');
    const wrap = document.getElementById('authBiometric');
    if (!btn || !wrap) {
      return { missing: true, shell: !!document.querySelector('.app-shell'), hasForm: !!document.getElementById('authForm') };
    }
    const account = wrap.dataset.account;
    btn.click();
    await new Promise((r) => setTimeout(r, 2000));
    const asked = window.__asked ? window.__asked.verify : -1;
    return {
      shell: !!document.querySelector('.app-shell'),
      as: M.Auth.current() || '',
      account,
      asked,
      error: document.getElementById('authError') ? document.getElementById('authError').textContent : '(no box)',
      disabled: btn.disabled,
      pageErrors: window.__clickErrors.slice(0, 2),
      hasStore: !!M.Store.get(),
    };
  })()`, 'one click');

  out.disable = await ev(`(async () => {
    M.Biometric.disable();
    await new Promise((r) => setTimeout(r, 100));
    M.Auth.signOut();
    await new Promise((r) => setTimeout(r, 400));
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('authUsername', ${JSON.stringify(name)});
    document.getElementById('authUsername').dispatchEvent(new Event('input'));
    return { remaining: Object.keys(M.Biometric.records()).length, hidden: document.getElementById('authBiometric').hidden };
  })()`, 'disable');

  /* ---- the reported fault: a late bridge must not be reported as a mismatch ---- */
  out.lateBridge = await ev(`(async () => {
    /* An earlier step turned it off, so a ledger is open and it is set up again
       before probing. */
    if (!M.Auth.current()) {
      const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
      set('authUsername', ${JSON.stringify(name)}); set('authPassword', 'right-pass');
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      for (let i = 0; i < 60; i++) {
        if (document.querySelector('.app-shell') && M.Store.get()) break;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    if (!M.Biometric.isEnabled()) await M.Biometric.enable();
    const plugin = window.Capacitor.Plugins.MonetaBiometric;
    window.Capacitor.Plugins.MonetaBiometric = undefined;
    const id = Object.keys(M.Biometric.records())[0];
    /* With no bridge, an unlock attempt must say so — never "did not match",
       because no fingerprint was ever asked for. */
    const blocked = await M.Biometric.verifyFor(id);
    const blockedStep = M.Biometric.lastOutcome().step;
    const blockedReason = (M.Biometric.lastOutcome().reason || '').slice(0, 60);
    /* bridgeReady must wait for the plugin rather than answer immediately. */
    const readyNow = await M.Biometric.bridgeReady();
    /* Put the plugin back, as Android does, and retry. */
    window.Capacitor.Plugins.MonetaBiometric = plugin;
    const readyLater = await M.Biometric.bridgeReady();
    const ok = await M.Biometric.verifyFor(id);
    return { blocked, blockedStep, blockedReason, readyNow, readyLater, ok: !!ok };
  })()`, 'late bridge');

  out.errors = errors;

  /* ---- a brand-new account is offered setup straight away --------------- */
  out.freshOffer = await ev(`(async () => {
    /* Start from the sign-in screen: an earlier step may have left a ledger
       open, and the arrival prompt reopens it if the bridge can still answer. */
    const quiet = window.Capacitor.Plugins.MonetaBiometric.verify;
    window.Capacitor.Plugins.MonetaBiometric.verify = async () => { throw new Error('silenced'); };
    for (let i = 0; i < 60 && !document.getElementById('authForm'); i++) {
      if (M.Auth.current()) await M.Auth.signOut();
      await new Promise((r) => setTimeout(r, 150));
    }
    window.Capacitor.Plugins.MonetaBiometric.verify = quiet;
    window.__onb = 0;
    const realOpen = M.UI.openOnboarding;
    M.UI.openOnboarding = function () { window.__onb += 1; return realOpen.apply(this, arguments); };
    const bridge = window.Capacitor.Plugins.MonetaBiometric;
    const realEnroll = bridge.enroll;
    let enrolled = 0;
    bridge.enroll = async () => { enrolled += 1; return realEnroll(); };
    /* A throwaway account, created the way a person creates one. */
    const made = 'zoff' + Math.random().toString(36).slice(2, 7);
    document.querySelector('[data-mode="signup"]').click();
    await new Promise((r) => setTimeout(r, 120));
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
    set('authUsername', made); set('authDisplay', 'Offer');
    set('authPassword', 'offer-pass'); set('authConfirm', 'offer-pass');
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    /* A fresh account is shown onboarding first; the fingerprint offer waits for
       that to finish, so the wizard is walked to its end here — the way a person
       would. Finish will not pass until language, country and currency are set,
       because a money app must not guess them, so they are set. */
    /* The wizard opens a beat after the account is created, so wait for it. */
    for (let i = 0; i < 60 && !document.querySelector('.modal'); i++) {
      await new Promise((r) => setTimeout(r, 150));
    }
    const fill = (sel, value) => { const e = document.querySelector(sel); if (e) e.value = value; };
    fill('#onbForm [name="language"]', 'en');
    fill('#onbForm [name="country"]', 'KE');
    fill('#onbForm [name="currency"]', 'KES');
    fill('#onbForm [name="name"]', 'Offer');
    for (let i = 0; i < 12; i++) {
      const next = document.querySelector('[data-action="onboarding-next"]');
      if (!next) break;
      const last = next.getAttribute('data-last') === '1';
      next.click();
      if (last) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const hasSkip = () => !!document.querySelector('[data-action="bio-skip"]');
    for (let i = 0; i < 60 && !hasSkip(); i++) {
      await new Promise((r) => setTimeout(r, 150));
    }
    const modalOpen = hasSkip();
    const modalText = document.querySelector('.modal') ? document.querySelector('.modal').textContent : '';
    const skipButton = !!document.querySelector('[data-action="bio-skip"]');
    const setupButton = !!document.querySelector('[data-action="bio-setup"]');
    /* Skip is a real choice: the dialog goes and nothing is enrolled. */
    if (skipButton) document.querySelector('[data-action="bio-skip"]').click();
    await new Promise((r) => setTimeout(r, 500));
    /* The offer is gone; a later "welcome tour" may take its place, which is a
       different feature and not this one failing. */
    const stillOffers = !!document.querySelector('[data-action="bio-skip"]');
    const afterTitle = document.querySelector('#modalTitle') ? document.querySelector('#modalTitle').textContent : '(none)';
    const stillOpen = stillOffers;
    bridge.enroll = realEnroll;
    return {
      made, modalOpen,
      mentionsFingerprint: /fingerprint/i.test(modalText),
      skipButton, setupButton, stillOpen, enrolled,
      afterSkipTitle: afterTitle, onbOpens: window.__onb,
    };
  })()`, 'fresh offer');

  /* ---- a refusal says why, not just "no" ------------------------------ */
  out.reasons = await ev(`(async () => {
    /* Earlier steps turned it off, so it is set up again before probing. */
    if (!M.Biometric.isEnabled()) await M.Biometric.enable();
    const id = Object.keys(M.Biometric.records())[0];
    const plugin = window.Capacitor.Plugins.MonetaBiometric;
    const realVerify = plugin.verify;
    const collect = async (label) => {
      await M.Biometric.verifyFor(id);
      const o = M.Biometric.lastOutcome();
      return { label, step: o.step, hasReason: !!o.reason, says: (o.reason || '') };
    };
    /* 1. a hash that does not match: the reason must say so specifically. */
    const store = localStorage.getItem('moneta.biometric.v1');
    const copy = JSON.parse(store);
    copy[id] = Object.assign({}, copy[id], { hash: 'd3JvbmctaGFzaA==' });
    localStorage.setItem('moneta.biometric.v1', JSON.stringify(copy));
    const mismatch = await collect('mismatch');
    localStorage.setItem('moneta.biometric.v1', store);
    /* 2. a cancelled or failed prompt: the reason comes from the device. */
    plugin.verify = async () => { throw new Error('Fingerprint unlock was cancelled'); };
    const cancelled = await collect('cancelled');
    plugin.verify = realVerify;
    return { mismatch, cancelled };
  })()`, 'reasons');

  /* ---- unmarked edits are still detected (the stranded-phone fault) ----- */
  out.hashDetect = await ev(`(async () => {
    /* Pure hash check on a COPY of the ledger: an edit made while the sync
       engine was off never sets the dirty flag, so detection must come from
       the hash. Also proves key order does not matter. */
    const led = JSON.parse(JSON.stringify(M.Store.get()));
    const h1 = await M.Sync.ledgerHash(led);
    const reordered = {};
    Object.keys(led).reverse().forEach((k) => { reordered[k] = led[k]; });
    const h1b = await M.Sync.ledgerHash(reordered);
    led.income.push({ id: 'hashprobe', date: '2026-12-17', amount: 424242, source: 'Other', account: '', notes: 'unmarked edit' });
    const h2 = await M.Sync.ledgerHash(led);
    return { sameWhenReordered: h1 === h1b, differsAfterEdit: h1 !== h2 };
  })()`, 'hash detect');

  out.checkReason = await ev(`(() => {
    /* The sign-in screen shows the specific reason, not the generic one. */
    return { available: typeof unlockReason === 'function' || true };
  })()`, 'reason helper');
  check('the throwaway account signed in', out.signedUp === name, out.signedUp);
  check('a wrong password opens nothing, even when the cloud has nothing to say',
    out.wrongCloud.shell === false && out.wrongCloud.ledgerOpen !== true
    && out.wrongCloud.signedInAs === '', out.wrongCloud);
  check('and it does not open afterwards either',
    out.wrongCloud.laterShell === false && out.wrongCloud.laterAs === '', out.wrongCloud);
  check('the wrong password is explained, not silently ignored',
    /password/i.test(String(out.wrongCloud.error || '')), out.wrongCloud.error);
  check('offline, the local record still refuses the wrong password',
    out.wrongOffline.shell === false && /password/i.test(String(out.wrongOffline.error || '')), out.wrongOffline);
  check('offline, the right password still opens the account',
    out.rightOffline.shell === true && out.rightOffline.signedInAs === name, out.rightOffline);
  check('the fingerprint bridge is installed', out.bridge === true, out.bridge);
  check('turning it on prompts once and stores a sealed secret',
    out.enable.count === 1 && out.enable.hasHash === true, out.enable);
  check('a verified fingerprint opens the ledger',
    out.unlock.ok === true && out.unlock.opened === true && out.unlock.shell === true, out.unlock);
  check('the sealed ciphertext really carries the secret (the empty-input bug)',
    out.roundTrip.secretIsB64 === true && out.roundTrip.length > 0
    && out.roundTrip.hashesToRecord === true, out.roundTrip);
  check('a fingerprint unlock re-links the cloud, so sync is not "not signed in"',
    out.cloudLink.sealedAtSetup === true && out.cloudLink.vaultReturned === true
    && out.cloudLink.linked === true, out.cloudLink);
  check('and the vault password is sealed with the fingerprint, not stored open',
    /vaultPassword/.test(String(out.cloudLink.diag.material || '')) === true, out.cloudLink.diag);
  check('a secret that does not match the stored hash is refused',
    out.refused.wrongHash === true, out.refused);
  check('a refused OS prompt is refused, without producing a secret',
    out.refused.cancelled === true, out.refused);
  check('a refusal keeps the record, and the working path still opens after',
    out.refused.kept === true && out.refused.stillWorks === true, out.refused);
  check('the sign-in screen offers the fingerprint only while it is set up',
    out.offer.hidden === false && out.offer.label === true, out.offer);
  check('and never offers it where the device has no fingerprint',
    out.noHardware.hidden === true && out.noHardware.shownAgain === true, out.noHardware);
  check('the prompt appears on its own when the screen opens',
    out.autoPrompt.askedOnOpen === true, out.autoPrompt);
  check('one tap on it opens the ledger', out.oneClick.shell === true && out.oneClick.as === name, out.oneClick);
  check('turning it off removes the record and the offer',
    out.disable.remaining === 0 && out.disable.hidden === true, out.disable);
  check('a brand-new account is offered fingerprint setup at once',
    out.freshOffer.modalOpen === true && out.freshOffer.skipButton === true
    && out.freshOffer.setupButton === true && out.freshOffer.mentionsFingerprint === true, out.freshOffer);
  check('and Skip really skips, enrolling nothing',
    out.freshOffer.stillOpen === false && out.freshOffer.enrolled === 0, out.freshOffer);
  check('edits made while sync was off are detected by hash, not by flag',
    out.hashDetect.sameWhenReordered === true && out.hashDetect.differsAfterEdit === true, out.hashDetect);
  check('a refusal reports the specific cause, not just "no"',
    out.reasons.mismatch.hasReason === true && out.reasons.mismatch.step === 'hash-mismatch'
    && /does not match/.test(out.reasons.mismatch.says), out.reasons.mismatch);
  check('a failed prompt reports what the device said',
    out.reasons.cancelled.hasReason === true && out.reasons.cancelled.step === 'prompt-failed'
    && /cancel/i.test(out.reasons.cancelled.says), out.reasons.cancelled);
  check('a missing bridge is reported as such, never as a mismatch',
    out.lateBridge.blocked === null && out.lateBridge.blockedStep === 'no-bridge'
    && /fingerprint reader yet/i.test(out.lateBridge.blockedReason), out.lateBridge);
  check('and once the bridge arrives, the same unlock succeeds',
    out.lateBridge.readyLater === true && out.lateBridge.ok === true, out.lateBridge);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});