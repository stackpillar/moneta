/**
 * Moneta — accounts and authentication
 * @module auth
 * @description Local offline-first password accounts with cloud sync integration
 * 
 * The first run creates the "Admin" account holding the workbook data, so the
 * original ledger stays exactly where it always was. Every other account starts
 * completely empty and is filled in by its owner. Passwords are stored only as
 * PBKDF2 hashes, and the cloud vault is encrypted with a key derived from the
 * password, so the server never sees the ledger or the password.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  const U = M.U;
  const S = M.Store;
  const SYNC = M.Sync;

  /** @constant {string} USERS_KEY - LocalStorage key for user accounts */
  const USERS_KEY = 'moneta.users.v1';
  /** @constant {string} SESSION_KEY - LocalStorage key for session */
  const SESSION_KEY = 'moneta.session.v1';
  /** @constant {string} LAST_USER_KEY - LocalStorage key for last username */
  const LAST_USER_KEY = 'moneta.lastuser.v1';
  /** @constant {number} ITERATIONS - PBKDF2 iterations for password hashing */
  const ITERATIONS = 250000;
  /** @constant {RegExp} USERNAME_RE - Username validation regex */
  const USERNAME_RE = /^[A-Za-z0-9._-]{3,24}$/;

  const enc = new TextEncoder();

  /** @type {boolean} True while a sign-in is running */
  let signingIn = false;

  /**
   * Gets biometric unlock failure reason for display
   * @returns {string} Localized reason message
   */
  function unlockReason() {
    const outcome = M.Biometric && M.Biometric.lastOutcome ? M.Biometric.lastOutcome() : null;
    const say = (text) => (M.I18n && M.I18n.say) ? M.I18n.say(text) : text;
    if (outcome && outcome.reason && outcome.ok !== true) {
      const r = outcome.reason.replace(/^retryable:\s*/i, '');
      const said = /cancel|use password|negative|back/i.test(r) ? 'Fingerprint was cancelled.' : r;
      return say(said + ' Sign in with your password.');
    }
    return say('That fingerprint did not match. Sign in with your password.');
  }

  /** @type {boolean} One fingerprint prompt at a time */
  let promptInFlight = false;
  /** @type {boolean} Whether device has fingerprint support */
  let deviceHasFingerprint = false;
  /** @type {boolean} One arrival prompt per sign-in screen */
  let arrivalPrompted = false;
  /** @type {boolean} Flag for fresh account needing onboarding */
  let freshAccount = false;

  /**
   * The one biometric unlock attempt, shared by the automatic arrival
   * prompt and the manual button. Both paths MUST end in the same place:
   * verify, then openWithBiometric (session + workspace + home screen).
   * They previously diverged — the arrival path added a guard on an
   * `auth-active` class that nothing ever sets, so a successful automatic
   * scan was silently dropped and only the manual button worked.
   *
   * Returns: true (signed in), false (failed — reason already shown), or
   * 'retry' (the prompt was dismissed before it could be answered, e.g.
   * the app was still coming to the front; the caller may ask once more).
   * User cancellation is a plain false: never re-prompted automatically.
   */
  async function attemptBiometricUnlock(id, auto, allowRetry) {
    if (!id || promptInFlight) return false;
    promptInFlight = true;
    const button = document.querySelector('[data-action="biometric-unlock"]');
    if (button) button.disabled = true;
    try {
      const ok = await M.Biometric.verifyFor(id);
      if (!ok) {
        const outcome = M.Biometric.lastOutcome ? M.Biometric.lastOutcome() : null;
        const reason = (outcome && outcome.reason) || '';
        if (auto && allowRetry && outcome && outcome.step === 'prompt-failed' && /^retryable:/i.test(reason)) {
          return 'retry';
        }
        showError('authError', unlockReason());
        return false;
      }
      /* Already entering through the password path (or the auth screen is
         gone): nothing more to do — that path owns the entry. */
      if (!document.getElementById('authForm') || signingIn) return false;
      await openWithBiometric(id, ok.vault);
      return true;
    } catch (error) {
      showError('authError', M.I18n.say((error && error.message) || 'Fingerprint unlock failed.'));
      return false;
    } finally {
      promptInFlight = false;
      if (button && document.getElementById('authError')) button.disabled = false;
    }
  }

  /**
   * Runs arrival biometric prompt
   * @param {string} id - Account ID
   * @returns {Promise<void>}
   */
  async function runArrivalPrompt(id, isRetry) {
    if (!id || promptInFlight || arrivalPrompted) return;
    arrivalPrompted = true;
    const result = await attemptBiometricUnlock(id, true, !isRetry);
    if (result === 'retry' && !isRetry) {
      /* Dismissed before it could be answered (app still coming to the
         front). Ask once more shortly after, when truly in front. */
      setTimeout(() => { arrivalPrompted = false; runArrivalPrompt(id, true); }, 1200);
    }
  }

  /* Waits for the conditions a prompt actually needs — native bridge up
     and the auth screen painted. It deliberately does NOT wait for
     document.visibilityState: in this WebView that flag reports 'hidden'
     after an in-app logout (and on cold start before the first frame), so
     gating on it silenced the auto prompt. The native plugin already
     queues the prompt until the activity is resumed, which is the real
     "is it in front yet" answer. */
  function biometricReady(id) {
    return new Promise((resolve) => {
      const started = Date.now();
      const check = () => {
        const bridgeUp = !!(window.Capacitor || window.MonetaDesktop || (M.Biometric && M.Biometric.records && M.Biometric.recordFor(id)));
        const painted = !!document.getElementById('authForm');
        if (bridgeUp && painted) { resolve(true); return; }
        if (Date.now() - started > 10000) { resolve(false); return; }
        setTimeout(check, 120);
      };
      check();
    });
  }

  /**
   * Converts bytes to base64
   * @param {Uint8Array|ArrayBuffer} bytes - Bytes to encode
   * @returns {string} Base64 string
   */
  function b64(bytes) {
    let out = '';
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) out += String.fromCharCode(arr[i]);
    return btoa(out);
  }

  /**
   * Loads user accounts from LocalStorage
   * @returns {object} Users database object
   */
  function loadUsers() {
    try {
      const db = JSON.parse(localStorage.getItem(USERS_KEY) || '{}');
      if (db && Array.isArray(db.users)) return db;
    } catch (e) { console.warn('Could not read accounts', e); }
    return { users: [] };
  }

  /**
   * Saves user accounts to LocalStorage
   * @param {object} db - Users database object
   */
  function saveUsers(db) {
    try { localStorage.setItem(USERS_KEY, JSON.stringify(db)); }
    catch (e) { console.warn('Could not save accounts', e); }
  }

  /**
   * Normalizes username (trim only)
   * @param {string} value - Username
   * @returns {string} Normalized username
   */
  function normalizeUsername(value) { return String(value || '').trim(); }

  /**
   * Finds user by username
   * @param {string} username - Username to find
   * @returns {object|null} User record or null
   */
  function findUser(username) {
    const wanted = normalizeUsername(username).toLowerCase();
    return loadUsers().users.find((u) => u.username === wanted) || null;
  }

  /**
   * Generates LocalStorage key for user data
   * @param {string} username - Username
   * @returns {string} Data key
   */
  function dataKeyFor(username) {
    return 'moneta.data.v1.' + String(username || '').trim().toLowerCase();
  }

  /**
   * Derives PBKDF2 hash from password and salt
   * @param {string} password - Password
   * @param {string} saltB64 - Base64 encoded salt
   * @param {number} iterations - PBKDF2 iterations
   * @returns {Promise<string>} Base64 encoded derived key
   */
  async function derive(password, saltB64, iterations) {
    const salt = new Uint8Array(atob(saltB64).split('').map((c) => c.charCodeAt(0)));
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, 256);
    return b64(bits);
  }

  /**
   * Creates a new user account object
   * @param {string} username - Username
   * @param {string} display - Display name
   * @param {string} password - Password
   * @returns {Promise<object>} User record
   */
  async function makeUser(username, display, password) {
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    return {
      accountId: U.uid('acct'),
      username: username.toLowerCase(),
      display: display || username,
      salt,
      hash: await derive(password, salt, ITERATIONS),
      iterations: ITERATIONS,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Ensures user has an accountId (for legacy accounts)
   * @param {object} user - User record
   * @returns {string|null} Account ID
   */
  function ensureAccountId(user) {
    if (!user) return null;
    if (!user.accountId) {
      user.accountId = U.uid('acct');
      const db = loadUsers();
      const record = db.users.find((u) => u.username === user.username);
      if (record) { record.accountId = user.accountId; saveUsers(db); }
    }
    return user.accountId;
  }

  /**
   * Gets current user record for sync envelope
   * @returns {object|null} Sync-ready user record
   */
  function record() {
    const user = findUser(currentUsername);
    if (!user) return null;
    return {
      accountId: ensureAccountId(user),
      username: user.username,
      display: user.display || user.username,
      salt: user.salt,
      hash: user.hash,
      iterations: user.iterations,
    };
  }

  /* The name typed at sign-up ("Your name, optional") is saved on the
     account record. It must also land in the ledger profile, or the
     onboarding and Settings screens ask for it again, blank. These three
     helpers keep the two in step in both directions. */
  function accountDisplayName(user) {
    const u = user || findUser(currentUsername);
    if (!u) return '';
    const d = String(u.display || '').trim();
    return (d && d.toLowerCase() !== String(u.username || '').toLowerCase()) ? d : '';
  }

  function seedProfileName(user) {
    try {
      const name = accountDisplayName(user);
      if (!name || !S.get()) return;
      if (String((S.get().config || {}).name || '').trim()) return;
      S.commit((st) => { if (!String(st.config.name || '').trim()) st.config.name = name; });
    } catch (e) { /* a name hint is never worth blocking sign-in */ }
  }

  function setDisplayName(name) {
    const user = findUser(currentUsername);
    if (!user) return false;
    const clean = String(name == null ? '' : name).trim().slice(0, 60);
    const next = clean || user.username;
    if ((user.display || '') === next) return true;
    user.display = next;
    const db = loadUsers();
    const rec = db.users.find((u) => u.username === user.username);
    if (rec) { rec.display = next; saveUsers(db); }
    noteUnpublished(user, 'profile');
    try { if (SYNC && SYNC.push) SYNC.push(user.username).catch(() => {}); } catch (e) { /* next sync carries it */ }
    return true;
  }

  /* ------------------------------------------------------- recovery code
     The password derives the vault key, so forgetting it used to mean
     losing the account for good. The recovery code is an independent,
     high-entropy secret (shown once, stored only as ciphertext): it
     encrypts a copy of the password, kept on this device and — when cloud
     sync is available — in a pointer row addressed by username alone
     (see sync.js). Possession of the code is the identity proof; no
     email, no server account, no third party. Lose both the password
     and the code and the account stays lost — the gate screen says so
     in plain words before anyone relies on it. */
  const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const RECOVERY_SNOOZE_KEY = 'moneta.recovery.snooze.v1.';

  function normalizeRecoveryCode(code) {
    return String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }
  function generateRecoveryCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    let raw = '';
    for (let i = 0; i < bytes.length; i++) raw += RECOVERY_ALPHABET[bytes[i] % 32];
    return raw.replace(/.{4}/g, '$&-').replace(/-$/, '');
  }
  async function recoveryKeyFor(username, code) {
    const normalized = normalizeRecoveryCode(code);
    const te = new TextEncoder();
    const digest = await crypto.subtle.digest('SHA-256', te.encode('moneta:recsalt:v1:' + String(username || '').trim().toLowerCase()));
    const salt = new Uint8Array(digest).slice(0, 16);
    const base = await crypto.subtle.importKey('raw', te.encode(normalized), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encryptRecoveryPayload(username, password, code) {
    const key = await recoveryKeyFor(username, code);
    const payload = { kind: 'moneta-recovery', v: 1, username: String(username || '').trim().toLowerCase(), password: String(password) };
    return SYNC._internals.encryptData(key, payload);
  }
  async function decryptRecoveryPayload(username, code, row) {
    if (!row || !row.iv || !row.cipher) throw new Error('no recovery copy');
    const key = await recoveryKeyFor(username, code);
    const payload = await SYNC._internals.decryptData(key, row.iv, row.cipher);
    if (!payload || payload.kind !== 'moneta-recovery' || typeof payload.password !== 'string') {
      throw new Error('That recovery code does not match this account.');
    }
    return payload;
  }

  function recoveryStatus(user) {
    const u = user || findUser(currentUsername);
    const rec = u && u.recovery;
    return { local: !!(rec && rec.cipher), cloud: !!(rec && rec.cloud), at: (rec && rec.at) || null };
  }

  /* Wraps the current password under a fresh recovery code: on this
     device always, in the cloud pointer row when sync is reachable. */
  async function setupRecoveryCode(username, password, code) {
    const name = String(username || '').trim().toLowerCase();
    const user = findUser(name);
    if (!user) throw new Error('No such account on this device.');
    const payload = await encryptRecoveryPayload(name, password, code);
    let cloud = false;
    if (SYNC && SYNC.isConfigured && SYNC.isConfigured() && SYNC.putRecoveryRow) {
      try { cloud = await SYNC.putRecoveryRow(name, payload); } catch (e) { console.warn('Recovery pointer push failed', e); }
    }
    const db = loadUsers();
    const rec = db.users.find((u) => u.username === user.username);
    if (rec) {
      rec.recovery = { iv: payload.iv, cipher: payload.cipher, at: new Date().toISOString(), cloud };
      saveUsers(db);
      user.recovery = rec.recovery;
    }
    try { localStorage.removeItem(RECOVERY_SNOOZE_KEY + name); } catch (e) { /* ignore */ }
    return { cloud };
  }

  async function clearRecovery(username) {
    const name = String(username || '').trim().toLowerCase();
    const db = loadUsers();
    const rec = db.users.find((u) => u.username.toLowerCase() === name);
    if (rec && rec.recovery) { delete rec.recovery; saveUsers(db); }
    if (SYNC && SYNC.deleteRecoveryRow) { try { await SYNC.deleteRecoveryRow(name); } catch (e) { /* best effort */ } }
  }

  /* The password a recovery code unlocks; throws the user-facing mismatch
     error when the code matches neither the device copy nor the cloud one. */
  async function passwordFromRecoveryCode(username, code) {
    const name = String(username || '').trim().toLowerCase();
    if (!name) throw new Error('Enter your username.');
    if (normalizeRecoveryCode(code).length < 12) throw new Error('That recovery code does not match this account.');
    const user = findUser(name);
    if (user && user.recovery && user.recovery.cipher) {
      try {
        const payload = await decryptRecoveryPayload(name, code, user.recovery);
        return payload.password;
      } catch (e) { /* fall through to the cloud copy before refusing */ }
    }
    if (SYNC && SYNC.isConfigured && SYNC.isConfigured() && SYNC.getRecoveryRow) {
      let row = null;
      try { row = await SYNC.getRecoveryRow(name); } catch (e) { row = null; }
      if (row) {
        const payload = await decryptRecoveryPayload(name, code, row);
        return payload.password;
      }
    }
    throw new Error('That recovery code does not match this account.');
  }

  /* Full forgotten-password reset: code -> old password -> new password,
     re-keying the cloud vault and the local hash, then invalidating the
     used wraps so the same code cannot be replayed. */
  async function recoverPassword(username, code, newPassword) {
    const name = String(username || '').trim().toLowerCase();
    if (!newPassword || newPassword.length < 4) throw new Error('Passwords must be at least 4 characters long.');
    const oldPassword = await passwordFromRecoveryCode(name, code);
    let user = findUser(name);
    if (user && !(await verifyPassword(user, oldPassword))) {
      throw new Error('That recovery copy is out of date — sign in with your current password once, then create a fresh recovery code.');
    }
    if (SYNC && SYNC.isConfigured() && SYNC.vaultExists) {
      let exists = false;
      try { exists = await SYNC.vaultExists(name, oldPassword); } catch (e) { exists = false; }
      if (exists) {
        const result = await SYNC.changePassword(name, oldPassword, newPassword);
        if (!result.ok) throw new Error('Could not re-key the cloud vault. Check your connection and try again.');
      }
    }
    if (!user) {
      user = await makeUser(name, name, oldPassword);
      const db0 = loadUsers();
      db0.users.push(user);
      saveUsers(db0);
    }
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await derive(newPassword, salt, ITERATIONS);
    const db = loadUsers();
    const rec = db.users.find((u) => u.username.toLowerCase() === name);
    if (rec) { rec.salt = salt; rec.hash = hash; rec.iterations = ITERATIONS; saveUsers(db); }
    await clearRecovery(name);
    return true;
  }

  /* The one screen where the recovery code exists in the clear. Blocking
     acknowledgement in mandatory mode (sign-up): the code is worthless if
     it scrolls past unseen, so Continue stays disabled until the reader
     confirms they have stored it. */
  function showRecoveryGate(code, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const old = document.getElementById('recoveryGate');
      if (old) old.remove();
      const el = document.createElement('div');
      el.id = 'recoveryGate';
      el.className = 'recovery-gate';
      el.innerHTML = `
        <div class="recovery-gate-card" role="dialog" aria-modal="true" aria-labelledby="recoveryGateTitle">
          <span class="lock-icon">${icon('key', 26)}</span>
          <h2 id="recoveryGateTitle">Your recovery code</h2>
          <p class="recovery-gate-warn"><strong>This is the only way back into your account if you forget your password.</strong></p>
          <p>Store it somewhere safe — on paper, or in a password manager. Moneta cannot show it again, reset it for you, or recover your account without it. If you lose both this code and your password, the account is lost for good.</p>
          <div class="recovery-code" id="recoveryCodeText" tabindex="0">${U.esc(code)}</div>
          <div class="recovery-gate-actions">
            <button type="button" class="btn ghost sm" id="recoveryCopy">Copy</button>
            <button type="button" class="btn ghost sm" id="recoveryDownload">Download .txt</button>
          </div>
          <p class="recovery-gate-note">${opts.cloud
            ? 'An encrypted copy is also saved to your cloud vault, so the code works from any device.'
            : 'Saved on this device for now. Reconnect to the internet and link it from Settings → Account so it works from any device.'}</p>
          <label class="checkline recovery-ack"><input type="checkbox" id="recoveryAck"> I have stored this code somewhere safe</label>
          <button type="button" class="btn primary recovery-continue" id="recoveryContinue" disabled>Continue</button>
          ${opts.mandatory ? '' : '<button type="button" class="btn ghost sm recovery-later" id="recoveryLater">Remind me later</button>'}
        </div>`;
      document.body.appendChild(el);
      const done = (how) => { el.remove(); resolve(how); };
      const ack = el.querySelector('#recoveryAck');
      const cont = el.querySelector('#recoveryContinue');
      ack.addEventListener('change', () => { cont.disabled = !ack.checked; });
      cont.addEventListener('click', () => done('done'));
      const later = el.querySelector('#recoveryLater');
      if (later) later.addEventListener('click', () => {
        if (opts.username) {
          try { localStorage.setItem(RECOVERY_SNOOZE_KEY + String(opts.username).toLowerCase(), new Date(Date.now() + 7 * 86400000).toISOString()); } catch (e) { /* ignore */ }
        }
        done('later');
      });
      const sayGate = (s) => (M.I18n && M.I18n.say) ? M.I18n.say(s) : s;
      el.querySelector('#recoveryCopy').addEventListener('click', async () => {
        const btn = el.querySelector('#recoveryCopy');
        try {
          await navigator.clipboard.writeText(code);
          btn.textContent = sayGate('Copied');
        } catch (e) {
          const range = document.createRange();
          range.selectNodeContents(el.querySelector('#recoveryCodeText'));
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          btn.textContent = sayGate('Selected — press Ctrl+C');
        }
        setTimeout(() => { btn.textContent = sayGate('Copy'); }, 2000);
      });
      el.querySelector('#recoveryDownload').addEventListener('click', () => {
        const text = 'Moneta recovery code\n\n' + code + '\n\nKeep this somewhere safe and private.\nIf you forget your password, use this code on the sign-in screen\n("Forgot your password?") to get back in and choose a new password.\nIf you lose both this code and your password, the account cannot be recovered.\n';
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'moneta-recovery-code.txt';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      });
      const codeEl = el.querySelector('#recoveryCodeText');
      if (codeEl) { try { codeEl.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    });
  }

  /* Generates and presents a recovery code for accounts that do not have
     one yet — mandatory at sign-up, a (snoozable) prompt on later
     sign-ins until it is set up. Everyone gets the chance; nobody is
     silently without one. */
  async function promptRecoveryIfNeeded(user, password, opts) {
    opts = opts || {};
    if (!user || !password) return;
    const name = user.username;
    if (recoveryStatus(user).local && !opts.force) return;
    if (!opts.mandatory) {
      try {
        const snooze = Date.parse(localStorage.getItem(RECOVERY_SNOOZE_KEY + String(name).toLowerCase()) || '');
        if (snooze && Date.now() < snooze) return;
      } catch (e) { /* ignore */ }
    }
    let code, cloud = false;
    try {
      code = generateRecoveryCode();
      const r = await setupRecoveryCode(name, password, code);
      cloud = r.cloud;
    } catch (e) {
      console.warn('Recovery code setup failed', e);
      return;
    }
    await showRecoveryGate(code, { mandatory: !!opts.mandatory, cloud, username: name });
  }

  /**
   * Adopts remote account info from cloud vault
   * @param {object} remote - Remote account info
   * @returns {boolean} True if changed
   */
  function adoptRemoteAccount(remote) {
    if (!remote) return false;
    const db = loadUsers();
    const record = db.users.find((u) => u.username === currentUsername);
    if (!record) return false;
    let changed = false;
    const pending = unpublished(record) || {};

    if (remote.password && remote.password.hash) {
      if (remote.password.hash !== record.hash && !pending.password) {
        record.salt = remote.password.salt || record.salt;
        record.hash = remote.password.hash;
        record.iterations = remote.password.iterations || ITERATIONS;
        changed = true;
      }
    }
    if (remote.username && remote.username.toLowerCase() !== record.username) {
      const wanted = remote.username.toLowerCase();
      if (!db.users.some((u) => u.username === wanted && u !== record) && !pending.username) {
        const oldKey = dataKeyFor(record.username);
        record.username = wanted;
        currentUsername = wanted;
        try {
          const payload = localStorage.getItem(oldKey);
          if (payload) localStorage.setItem(dataKeyFor(wanted), payload);
          if (payload) localStorage.removeItem(oldKey);
        } catch (e) { console.warn('Could not move the local ledger on rename', e); }
        changed = true;
      }
    }
    if (remote.displayName && remote.displayName !== record.display) {
      record.display = remote.displayName;
      changed = true;
      /* The greeting name travels across devices too, into the profile. */
      seedProfileName(record);
    }
    if (changed) {
      saveUsers(db);
      try { localStorage.setItem(SESSION_KEY, JSON.stringify({ username: currentUsername })); } catch (e) { console.warn(e); }
      if (M.UI && M.UI.updateChrome) M.UI.updateChrome();
    }
    return changed;
  }

  /**
   * Derives hash for user with given password
   * @param {object} user - User record
   * @param {string} password - Password
   * @returns {Promise<string>} Derived hash
   */
  async function deriveForUser(user, password) {
    return derive(password, user.salt, user.iterations || ITERATIONS);
  }

  /**
   * Constant-time hash comparison
   * @param {object} user - User record
   * @param {string} hash - Hash to compare
   * @returns {boolean} True if match
   */
  function hashMatches(user, hash) {
    const a = String(user.hash);
    if (a.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ hash.charCodeAt(i));
    return diff === 0;
  }

  /**
   * Verifies password against user record
   * @param {object} user - User record
   * @param {string} password - Password
   * @returns {Promise<boolean>} True if valid
   */
  async function verifyPassword(user, password) {
    return hashMatches(user, await deriveForUser(user, password));
  }

  /**
   * Checks a password against the signed-in account (used by the idle lock)
   * @param {string} password - Password to check
   * @returns {Promise<boolean>} True if it matches
   */
  async function checkPassword(password) {
    const user = findUser(current());
    if (!user || !password) return false;
    return verifyPassword(user, password);
  }

  /** @type {string|null} Currently signed-in username */
  let currentUsername = null;

  /**
   * Ensures accounts exist (migrates legacy, creates Admin)
   * @returns {Promise<object>} Users database
   */
  async function ensureAccounts() {
    S.migrateLegacy();
    const db = loadUsers();
    if (db.users.length) return db;
    const admin = await makeUser('admin', 'Admin', 'admin');
    db.users.push(admin);
    saveUsers(db);
    return db;
  }

  /**
   * Gets cloud sync label for auth screen
   * @returns {object} Cloud label info
   */
  function cloudLabel() {
    if (!SYNC || !SYNC.isConfigured()) return { text: 'not set up', ok: false, host: '' };
    const c = SYNC.config();
    return { text: c.label || String(c.url).replace(/^https?:\/\//, '').split('.')[0], ok: true, host: String(c.url || '') };
  }

  const icon = (name, size) => (M.Icon ? M.Icon(name, size) : '');

  /**
   * Finds biometric candidate account for current username input
   * @returns {string|null} Account ID or null
   */
  function bioCandidate() {
    if (!M.Biometric || !M.Biometric.isEnabled() || !deviceHasFingerprint) return null;
    const input = document.getElementById('authUsername');
    const typed = input ? input.value.trim().toLowerCase() : '';
    const byName = typed ? M.Biometric.accountIdByUsername(typed) : null;
    if (byName) return byName;
    const names = Object.keys(M.Biometric.records());
    return names.length === 1 ? names[0] : null;
  }

  /**
   * Paints biometric row in auth screen
   * @returns {string|null} Candidate account ID
   */
  function paintBiometric() {
    const wrap = document.getElementById('authBiometric');
    if (!wrap) return null;
    const candidate = bioCandidate();
    wrap.hidden = !candidate;
    if (candidate) wrap.dataset.account = candidate;
    return candidate;
  }

  /**
   * Renders authentication screen
   * @param {string} mode - 'signin' or 'signup'
   * @returns {Promise<void>}
   */
  function renderAuth(mode) {
    window.scrollTo(0, 0);
    const appEl = document.getElementById('app');
    if (appEl) appEl.classList.add('auth-active');
    deviceHasFingerprint = false;
    arrivalPrompted = false;
    const asking = M.Biometric && M.Biometric.bridgeReady
      ? M.Biometric.bridgeReady().then((ready) => {
        deviceHasFingerprint = ready;
        return ready;
      }).catch(() => false)
      : Promise.resolve(false);
    const cloud = cloudLabel();
    const lastUser = (function () {
      try { return localStorage.getItem(LAST_USER_KEY) || ''; } catch (e) { return ''; }
    })();
    document.getElementById('app').innerHTML = `
      <div class="auth">
        <aside class="auth-aside">
          <div class="auth-brand">
            <span class="brand-mark brand-logo-mark">${M.Logo(38)}</span>
            <div class="brand-copy"><strong>Moneta</strong><small>Personal finance</small></div>
          </div>
          <div class="auth-pitch">
            <p class="auth-eyebrow">Private · Offline first · Always current</p>
            <h1>Your finances,<br>in clear view.</h1>
            <p class="auth-lede">Moneta records income, spending, budgets and loans in one private ledger — calculated automatically and stored only on your own devices.</p>
          </div>
          <ul class="auth-points">
            <li><span>${icon('lock', 18)}</span><div><strong>Encrypted before upload</strong><small>Your money never leaves this device in plain text.</small></div></li>
            <li><span>${icon('smartphone', 18)}</span><div><strong>Phone and laptop, one account</strong><small>Sign in on both and they stay in step.</small></div></li>
            <li><span>${icon('cloudOff', 18)}</span><div><strong>Works with no internet</strong><small>Everything still calculates while you are offline.</small></div></li>
          </ul>
          <p class="auth-foot">Moneta · Private personal finance</p>
        </aside>

        <main class="auth-main">
          <div class="auth-card">
            <div class="auth-tabs" role="tablist">
              <button type="button" role="tab" data-mode="signin" aria-selected="${mode === 'signin'}">Sign in</button>
              <button type="button" role="tab" data-mode="signup" aria-selected="${mode === 'signup'}">Create account</button>
            </div>
            <h2 id="authHeading">${mode === 'signup' ? 'Start your own ledger' : 'Welcome back'}</h2>
            <p class="auth-sub" id="authSub">${mode === 'signup'
              ? 'A new account starts completely empty — categories in place, no numbers, so you can fill it in yourself.'
              : 'Sign in to open your ledger on this device.'}</p>

            <form id="authForm" class="auth-form" autocomplete="on" novalidate>
              <div class="field">
                <label for="authUsername">Username</label>
                <input class="input" id="authUsername" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="3–24 letters, numbers, . _ -" value="${U.esc(lastUser)}">
              </div>
              <div class="field" data-when="signup">
                <label for="authDisplay">Your name <span class="opt">optional</span></label>
                <input class="input" id="authDisplay" name="display" autocomplete="name" placeholder="How you want to be greeted">
              </div>
              <div class="field">
                <label for="authPassword">Password</label>
                <div class="input-suffix">
                  <input class="input" id="authPassword" name="password" type="password" autocomplete="current-password" placeholder="At least 4 characters">
                  <button type="button" class="reveal" data-action="toggle-password" aria-label="Show password">${icon('eye', 16)}</button>
                </div>
                <div class="pw-meter" id="pwMeter" hidden>
                  <span class="pw-meter-bar"><span class="pw-meter-fill"></span></span>
                  <span class="pw-meter-text">Password strength: weak</span>
                </div>
              </div>
              <div class="field" data-when="signup">
                <label for="authConfirm">Confirm password</label>
                <input class="input" id="authConfirm" name="confirm" type="password" autocomplete="new-password" placeholder="Type it once more">
              </div>
              <p class="auth-error" id="authError" role="alert" hidden></p>
              <div class="auth-progress" id="authProgress" hidden aria-hidden="true"><span></span></div>
              <button class="btn primary auth-submit" type="submit" id="authSubmit" aria-busy="false">${mode === 'signup' ? 'Create account' : 'Sign in'}</button>
              <button type="button" class="auth-forgot-link" data-action="forgot-toggle" data-when="signin">Forgot your password? Use your recovery code</button>
            </form>

            <div class="auth-forgot" id="forgotPanel" hidden>
              <form id="forgotForm" class="auth-form" autocomplete="off" novalidate>
                <div class="field">
                  <label for="forgotUsername">Username</label>
                  <input class="input" id="forgotUsername" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="The account you locked yourself out of" value="${U.esc(lastUser)}">
                </div>
                <div class="field">
                  <label for="forgotCode">Recovery code</label>
                  <input class="input forgot-code" id="forgotCode" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX">
                  <span class="hint">The one-time code shown when you created (or last regenerated) your recovery code. It only works for this account.</span>
                </div>
                <div class="field">
                  <label for="forgotPassword">New password</label>
                  <input class="input" id="forgotPassword" name="newPassword" type="password" autocomplete="new-password" placeholder="At least 4 characters — choose one you'll keep">
                </div>
                <div class="field">
                  <label for="forgotConfirm">Confirm new password</label>
                  <input class="input" id="forgotConfirm" name="confirm" type="password" autocomplete="new-password" placeholder="Type it once more">
                </div>
                <p class="auth-error" id="forgotError" role="alert" hidden></p>
                <button class="btn primary auth-submit" type="submit" id="forgotSubmit">Reset password &amp; sign in</button>
                <button type="button" class="auth-forgot-link" data-action="forgot-toggle">Back to sign in</button>
              </form>
            </div>

            <div class="auth-alt" id="authBiometric" hidden>
              <span class="auth-alt-line"><span>or</span></span>
              <button type="button" class="auth-bio" data-action="biometric-unlock">
                <span class="auth-bio-icon">${icon('fingerprint', 20)}</span>
                <span class="auth-bio-copy">
                  <strong>${(M.I18n && M.I18n.say) ? M.I18n.say('Sign in with your fingerprint') : 'Sign in with your fingerprint'}</strong>
                  <small>${(M.I18n && M.I18n.say) ? M.I18n.say('No typing — your phone or Windows Hello confirms it is you') : 'No typing — your phone or Windows Hello confirms it is you'}</small>
                </span>
              </button>
            </div>

            <button type="button" class="auth-cloud" data-action="cloud-panel">
              <span class="auth-cloud-dot ${cloud.ok ? 'ok' : ''}"></span>
              <span>Cloud sync <strong id="authCloudLabel">${cloud.ok ? 'connected' : cloud.text}</strong></span>
              <span class="auth-cloud-hint">${cloud.ok ? 'Sign in on any device' : 'Set up your own vault'}</span>
            </button>
            <p class="auth-note">${mode === 'signup'
              ? 'Already using Moneta on another device? Sign in instead — your data downloads automatically.'
              : 'New device? Sign in with the same username and password.'}</p>
            <p class="auth-legal"><a href="https://stackpillar.github.io/moneta/privacy.html" target="_blank" rel="noopener">Privacy</a><span aria-hidden="true"> · </span><a href="https://stackpillar.github.io/moneta/terms.html" target="_blank" rel="noopener">Terms</a><span aria-hidden="true"> · </span><a href="https://stackpillar.github.io/moneta/releases.html" target="_blank" rel="noopener">Release notes</a></p>
          </div>
        </main>

        <div class="auth-cloud-panel" id="cloudPanel" hidden>
          <div class="auth-cloud-card">
            <div class="auth-cloud-head">
              <h3>Cloud sync</h3>
              <button type="button" class="icon-btn" data-action="cloud-panel" aria-label="Close">${icon('close', 18)}</button>
            </div>
            <p>Moneta stores your ledger in a private encrypted vault. It is scrambled on this device before it is uploaded, so only your password can open it — the storage never sees your numbers or your password.</p>
            <p class="auth-cloud-state">
              <span class="auth-cloud-dot ${cloud.ok ? 'ok' : ''}"></span>
              <strong id="authCloudState">${cloud.ok ? 'Vault connected' : 'No vault on this device yet'}</strong>
              <span>${cloud.ok ? 'Sign in on any device with the same username and password.' : 'The published Moneta builds ship with a vault already connected.'}</span>
            </p>
          </div>
        </div>
      </div>`;
    bindAuth(mode);
    asking.then(() => {
      paintBiometric();
      const candidate = bioCandidate();
      if (candidate && !promptInFlight) {
        /* Wait for the real preconditions (bridge up, screen painted and
           visible), then ask — never on a guessed clock delay. A prompt
           raised before the activity is in front is dismissed by Android
           before it can be answered. */
        biometricReady(candidate).then((ready) => {
          if (ready && !promptInFlight) runArrivalPrompt(candidate);
        });
      }
    });
  }

  /**
   * Shows error message in auth screen
   * @param {string} id - Element ID
   * @param {string} message - Error message
   */
  function showError(id, message, fieldEl) {
    const box = document.getElementById(id);
    if (!box) return;
    box.textContent = message;
    box.hidden = !message;
    box.className = 'auth-error';
    if (!message) return;
    /* A rejection should feel like one: the card shakes, the offending
       field is ringed in red and receives focus so the fix is one keystroke
       away, not a hunt. */
    const card = box.closest('.auth-card');
    if (card) {
      card.classList.remove('auth-shake');
      void card.offsetWidth;
      card.classList.add('auth-shake');
      /* Drop the class when the shake lands so the entrance animation
         is not replayed against a settled card. */
      card.addEventListener('animationend', (e) => {
        if (e.animationName === 'authShake') card.classList.remove('auth-shake');
      }, { once: true });
    }
    if (fieldEl) {
      fieldEl.classList.add('is-invalid');
      fieldEl.setAttribute('aria-invalid', 'true');
      try {
        fieldEl.focus({ preventScroll: true });
        if (fieldEl.type === 'password' && fieldEl.select) fieldEl.select();
      } catch (e) { /* focus is a courtesy, never a blocker */ }
    }
  }

  function clearFieldInvalid(el) {
    if (el && el.classList && el.classList.contains('is-invalid')) {
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
    }
  }

  /* While credentials are being checked (hashing, vault round-trips can
     take seconds on a slow device or network) the button spins, the
     wording cycles through what is actually happening, a thin progress
     bar slides under the form, and the rest of the card locks so nothing
     can be tapped mid-flight. */
  let busyTimer = null;
  function setAuthBusy(on) {
    const submit = document.getElementById('authSubmit');
    const form = document.getElementById('authForm');
    const progress = document.getElementById('authProgress');
    const card = document.querySelector('.auth-card');
    if (!submit || !form) return;
    submit.classList.toggle('is-busy', on);
    submit.disabled = on;
    submit.setAttribute('aria-busy', String(on));
    if (progress) progress.hidden = !on;
    if (card) card.classList.toggle('is-busy', on);
    form.querySelectorAll('input, button').forEach((el) => {
      if (el !== submit) el.disabled = on;
    });
    const forgotForm = document.getElementById('forgotForm');
    if (forgotForm) forgotForm.querySelectorAll('input, button').forEach((el) => { el.disabled = on; });
    document.querySelectorAll('.auth-tabs button').forEach((b) => { b.disabled = on; });
    document.querySelectorAll('[data-action="biometric-unlock"], [data-action="cloud-panel"]').forEach((b) => { b.disabled = on; });
    if (busyTimer) { clearInterval(busyTimer); busyTimer = null; }
    if (on) {
      const stages = currentMode === 'signup'
        ? ['Creating your account…', 'Setting up your vault…', 'Almost there…']
        : ['Checking your details…', 'Opening your vault…', 'Almost there…'];
      let step = 0;
      const sayStage = (s) => (M.I18n && M.I18n.say) ? M.I18n.say(s) : s;
      const paint = () => {
        submit.innerHTML = '<span class="auth-spinner" aria-hidden="true"></span><span class="auth-busy-text">' + sayStage(stages[Math.min(step, stages.length - 1)]) + '</span>';
      };
      paint();
      busyTimer = setInterval(() => { step += 1; paint(); }, 1100);
    } else {
      submit.innerHTML = currentMode === 'signup' ? 'Create account' : 'Sign in';
    }
  }

  let currentMode = 'signin';

  /**
   * Scores a password on length and variety
   * @param {string} value - Password typed so far
   * @returns {string} 'weak', 'fair' or 'strong'
   */
  function passwordStrength(value) {
    if (!value) return 'weak';
    let score = 0;
    if (value.length >= 8) score += 1;
    if (value.length >= 12) score += 1;
    if (/[a-z]/.test(value)) score += 1;
    if (/[A-Z]/.test(value)) score += 1;
    if (/\d/.test(value)) score += 1;
    if (/[^A-Za-z0-9]/.test(value)) score += 1;
    if (score <= 2) return 'weak';
    if (score <= 4) return 'fair';
    return 'strong';
  }

  /**
   * Paints the live password hint (signup only)
   */
  function paintPasswordStrength() {
    const meter = document.getElementById('pwMeter');
    const input = document.getElementById('authPassword');
    if (!meter || !input) return;
    const value = input.value || '';
    if (currentMode !== 'signup' || !value) { meter.hidden = true; return; }
    const level = passwordStrength(value);
    meter.hidden = false;
    meter.className = 'pw-meter is-' + level;
    const fill = meter.querySelector('.pw-meter-fill');
    const text = meter.querySelector('.pw-meter-text');
    if (fill) fill.style.width = level === 'strong' ? '100%' : level === 'fair' ? '62%' : '28%';
    if (text) text.textContent = 'Password strength: ' + level;
  }

  /**
   * Switches auth mode between signin/signup
   * @param {string} mode - 'signin' or 'signup'
   */
  function setAuthMode(mode) {
    currentMode = mode;
    document.querySelectorAll('.auth-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    document.getElementById('authHeading').textContent = mode === 'signup' ? 'Start your own ledger' : 'Welcome back';
    document.getElementById('authSub').textContent = mode === 'signup'
      ? 'A new account starts completely empty — categories in place, no numbers, so you can fill it in yourself.'
      : 'Sign in to open your ledger on this device.';
    document.getElementById('authSubmit').textContent = mode === 'signup' ? 'Create account' : 'Sign in';
    document.querySelectorAll('.auth-form [data-when]').forEach((el) => { el.hidden = el.dataset.when !== mode; });
    document.querySelectorAll('.auth-note').forEach((el) => {
      el.textContent = mode === 'signup'
        ? 'Already using Moneta on another device? Sign in instead — your data downloads automatically.'
        : 'New device? Sign in with the same username and password.';
    });
    showError('authError', '');
    /* The hint belongs to signup only, and it follows the mode switch. */
    paintPasswordStrength();
  }

  /**
   * Binds event handlers to auth screen
   * @param {string} mode - Current mode
   */
  function bindAuth(mode) {
    document.querySelectorAll('.auth-tabs button').forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.mode)));

    const reveal = document.querySelector('[data-action="toggle-password"]');
    if (reveal) {
      reveal.addEventListener('click', () => {
        const input = document.getElementById('authPassword');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        reveal.innerHTML = icon(show ? 'eyeOff' : 'eye', 16);
      });
    }

    const passwordInput = document.getElementById('authPassword');
    if (passwordInput) passwordInput.addEventListener('input', paintPasswordStrength);

    const panel = document.getElementById('cloudPanel');
    document.querySelectorAll('[data-action="cloud-panel"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        panel.hidden = !panel.hidden;
        const label = document.getElementById('authCloudLabel');
        const state = document.getElementById('authCloudState');
        const cloud = cloudLabel();
        if (label) label.textContent = cloud.ok ? 'connected' : cloud.text;
        if (state) state.textContent = cloud.ok ? 'Vault connected' : 'No vault on this device yet';
      });
    });

    /* Forgot-password: the recovery code unwraps the old password, a new
       password replaces it everywhere, and Moneta signs straight back in. */
    const forgotPanel = document.getElementById('forgotPanel');
    document.querySelectorAll('[data-action="forgot-toggle"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!forgotPanel) return;
        forgotPanel.hidden = !forgotPanel.hidden;
        if (!forgotPanel.hidden) {
          const u = document.getElementById('forgotUsername');
          const main = document.getElementById('authUsername');
          if (u && main && !u.value) u.value = main.value;
          const codeEl = document.getElementById('forgotCode');
          if (codeEl) setTimeout(() => { try { (u && u.value ? codeEl : u).focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 60);
        }
      });
    });
    const forgotForm = document.getElementById('forgotForm');
    if (forgotForm) {
      forgotForm.addEventListener('input', (e) => {
        clearFieldInvalid(e.target);
        const box = document.getElementById('forgotError');
        if (box && !box.hidden) { box.hidden = true; box.textContent = ''; }
      });
      forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const uEl = document.getElementById('forgotUsername');
        const cEl = document.getElementById('forgotCode');
        const pEl = document.getElementById('forgotPassword');
        const cfEl = document.getElementById('forgotConfirm');
        const uname = uEl.value.trim();
        const code = cEl.value;
        const newPw = pEl.value;
        const reject = (msg, field) => showError('forgotError', M.I18n && M.I18n.say ? M.I18n.say(msg) : msg, field);
        if (!uname) { reject('Enter the username of the account you are locked out of.', uEl); return; }
        if (normalizeRecoveryCode(code).length < 12) { reject('Enter the full recovery code shown when you set it up.', cEl); return; }
        if (!newPw || newPw.length < 4) { reject('Choose a new password of at least 4 characters.', pEl); return; }
        if (newPw !== cfEl.value) { reject('The two new passwords do not match.', cfEl); return; }
        setAuthBusy(true);
        try {
          await recoverPassword(uname, code, newPw);
        } catch (err) {
          setAuthBusy(false);
          const lower = String(err.message || '').toLowerCase();
          reject(err.message || 'That recovery code does not match this account.',
            /username/.test(lower) ? uEl : /new password|at least/.test(lower) ? pEl : cEl);
          return;
        }
        /* Signed straight back in with the new password; the used wraps
           are already destroyed, so the fresh-code prompt follows. */
        forgotPanel.hidden = true;
        const mainUser = document.getElementById('authUsername');
        const mainPass = document.getElementById('authPassword');
        if (mainUser) mainUser.value = uname;
        if (mainPass) mainPass.value = newPw;
        setAuthMode('signin');
        document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      });
    }

    const bioButton = document.querySelector('[data-action="biometric-unlock"]');
    const bioWrap = document.getElementById('authBiometric');
    const usernameInput = document.getElementById('authUsername');
    const runBiometricUnlock = async (id) => {
      const result = await attemptBiometricUnlock(id, false);
      return result === true ? id : null;
    };
    if (usernameInput) usernameInput.addEventListener('input', paintBiometric);
    if (bioButton) {
      bioButton.addEventListener('click', async () => {
        showError('authError', '');
        const id = bioWrap.dataset.account || paintBiometric();
        setAuthBusy(true);
        try { await runBiometricUnlock(id); }
        finally { if (document.getElementById('authForm')) setAuthBusy(false); }
      });
    }

    const form = document.getElementById('authForm');
    /* Typing to fix a mistake clears its red ring and the rejection banner,
       so the card never scolds you for a problem you've already fixed. */
    form.addEventListener('input', (e) => {
      clearFieldInvalid(e.target);
      const box = document.getElementById('authError');
      if (box && !box.hidden) { box.hidden = true; box.textContent = ''; }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const usernameEl = document.getElementById('authUsername');
      const passwordEl = document.getElementById('authPassword');
      const display = document.getElementById('authDisplay').value.trim();
      const confirmEl = document.getElementById('authConfirm');
      const username = usernameEl.value.trim();
      const password = passwordEl.value;
      const reject = (message, fieldEl) => {
        showError('authError', M.I18n && M.I18n.say ? M.I18n.say(message) : message, fieldEl);
      };
      /* Empty or malformed details are refused instantly, in place, with
         the offending field ringed and focused — before any waiting. */
      if (!username) { reject('Enter your username.', usernameEl); return; }
      if (!USERNAME_RE.test(username)) { reject('Usernames are 3–24 letters, numbers, dots, dashes or underscores.', usernameEl); return; }
      if (!password) { reject('Enter your password.', passwordEl); return; }
      if (password.length < 4) { reject('Passwords must be at least 4 characters long.', passwordEl); return; }
      if (currentMode === 'signup') {
        if (!confirmEl.value) { reject('Confirm your password.', confirmEl); return; }
        if (password !== confirmEl.value) { reject('The two passwords do not match.', confirmEl); return; }
      }
      showError('authError', '');
      setAuthBusy(true);
      try {
        if (currentMode === 'signup') await signUp(username, display, password, confirmEl.value);
        else await signIn(username, password);
      } catch (error) {
        const message = error.message || 'Something went wrong.';
        const lower = message.toLowerCase();
        const fieldEl = /do not match|two passwords/.test(lower) ? confirmEl
          : /password/.test(lower) ? passwordEl
          : /username|already|no account|account called|exists/.test(lower) ? usernameEl
          : passwordEl;
        reject(message, fieldEl);
      } finally {
        if (document.getElementById('authForm')) setAuthBusy(false);
      }
    });
    setAuthMode(mode);
  }

  /**
   * Validates username and password
   * @param {string} username - Username
   * @param {string} password - Password
   * @throws {Error} If invalid
   */
  function validate(username, password) {
    if (!USERNAME_RE.test(username)) throw new Error('Usernames are 3–24 letters, numbers, dots, dashes or underscores.');
    if (!password || password.length < 4) throw new Error('Passwords must be at least 4 characters long.');
  }

  /**
   * Checks if ledger is completely empty
   * @param {object} s - Ledger state
   * @returns {boolean} True if empty
   */
  function isEmptyLedger(s) {
    return !!s && !s.income.length && !s.spending.length && !s.loans.length && !(s.assets || []).length;
  }

  /**
   * Checks if local changes are pending sync
   * @param {string} username - Username
   * @returns {boolean} True if dirty
   */
  function dirtyFlag(username) {
    try {
      return !!JSON.parse(localStorage.getItem('moneta.syncstate.v1.' + username.toLowerCase()) || '{}').dirty;
    } catch (e) { return false; }
  }

  /** @constant {string} UNPUBLISHED_KEY - LocalStorage prefix for unpublished changes */
  const UNPUBLISHED_KEY = 'moneta.unpublished.v1.';

  /**
   * Gets unpublished changes marker
   * @param {object} user - User record
   * @returns {object|null} Unpublished changes
   */
  function unpublished(user) {
    if (!user) return null;
    try {
      return JSON.parse(localStorage.getItem(UNPUBLISHED_KEY + ensureAccountId(user)) || 'null');
    } catch (e) { return null; }
  }

  /**
   * Notes unpublished change
   * @param {object} user - User record
   * @param {string} what - Change type
   */
  function noteUnpublished(user, what) {
    if (!user) return;
    try {
      const now = unpublished(user) || {};
      now[what] = new Date().toISOString();
      localStorage.setItem(UNPUBLISHED_KEY + ensureAccountId(user), JSON.stringify(now));
    } catch (e) { /* a marker is a convenience, never a blocker */ }
  }

  /**
   * Clears unpublished change marker
   * @param {object} user - User record
   * @param {string} what - Change type
   */
  function clearUnpublished(user, what) {
    if (!user) return;
    try {
      const now = unpublished(user);
      if (!now) return;
      delete now[what];
      if (Object.keys(now).length) localStorage.setItem(UNPUBLISHED_KEY + ensureAccountId(user), JSON.stringify(now));
      else localStorage.removeItem(UNPUBLISHED_KEY + ensureAccountId(user));
    } catch (e) { /* ignore */ }
  }

  /**
   * Signs in with username and password
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<object>} User record
   */
  async function signIn(username, password) {
    signingIn = true;
    try {
      return await signInInner(username, password);
    } finally {
      signingIn = false;
    }
  }

  /**
   * Internal sign-in logic
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<object>} User record
   */
  async function signInInner(username, password) {
    const name = normalizeUsername(username);
    freshAccount = false;
    if (!name || !password) throw new Error('Enter your username and password.');
    let user = findUser(name);

    if (!user) {
      if (!SYNC || !SYNC.isConfigured()) {
        throw new Error(`No account called "${name}" on this device. Create one, or connect cloud sync first.`);
      }
      const linked = await SYNC.login(name, password);
      if (!linked.ok) {
        if (linked.reason === 'bad-password') throw new Error('That password does not match the cloud account.');
        throw new Error(linked.message || 'Could not reach the cloud vault.');
      }
      if (!linked.vault) throw new Error('No cloud account matches that username and password.');
      user = await makeUser(name, name, password);
      const db = loadUsers();
      db.users.push(user);
      saveUsers(db);
      return await openWorkspace(user, linked.vault, name, password, linked.cipher);
    }

    let vault = null;
    let cipher = null;
    let cloudReason = 'not-configured';
    const localHashPromise = deriveForUser(user, password).catch(() => '');
    if (SYNC && SYNC.isConfigured()) {
      const linked = await SYNC.login(name, password);
      cloudReason = linked && linked.ok ? 'ok' : String((linked && linked.reason) || 'unreachable');
      if (linked.ok) {
        vault = linked.vault || null;
        cipher = linked.cipher || null;
      } else if (cloudReason === 'bad-password') {
        throw new Error('That password no longer matches this account. Use the password you set most recently.');
      }
      const cloudSaidVaultIsGone = cloudReason === 'no-vault' || cloudReason === 'no vault';
      if (!vault && cloudSaidVaultIsGone && (SYNC.lastSyncFor(name) || dirtyFlag(name))) {
        throw new Error('That password does not match, or the vault was moved on another device. Use the password you set most recently.');
      }
    } else if (!hashMatches(user, await localHashPromise)) {
      throw new Error('That password does not match this account.');
    }
    const localHash = await localHashPromise;
    if (cloudReason !== 'ok' && !hashMatches(user, localHash)) {
      throw new Error('That password does not match this account.');
    }
    return await openWorkspace(user, vault, name, password, cipher, localHash);
  }

  /**
   * Opens workspace after successful sign-in
   * @param {object} user - User record
   * @param {object|null} vault - Cloud vault data
   * @param {string} name - Username
   * @param {string} password - Password
   * @param {string|null} cipher - Vault ciphertext
   * @param {string} localHash - Local password hash
   * @returns {Promise<object>} User record
   */
  async function openWorkspace(user, vault, name, password, cipher, localHash) {
    setSession(name);
    S.loadUser(name); seedProfileName(user);

    if (SYNC && SYNC.isConfigured()) {
      const lastCipher = SYNC.stateFor(name).lastCipher;
      const remoteChanged = !!cipher && cipher !== lastCipher;
      const localEmpty = isEmptyLedger(S.get());
      /* Show the dashboard immediately; the cloud reconciliation below is
         bookkeeping and must never gate access. Hashing the whole ledger
         twice is exactly the multi-second pause users felt after entering
         their password or scanning a fingerprint. */
      enterApp();
      if (M.Notify) M.Notify.start();
      if (M.UI) M.UI.toast('Signed in · sync starting', 'info');
      /* Heal accounts created before vaults were made at sign-up (local
         only), and link devices whose login could not reach the cloud:
         ensure a session exists, then start the engine. */
      if (SYNC.ensureVaultSession && !SYNC.currentSession()) {
        SYNC.ensureVaultSession(name, password)
          .then(() => SYNC.start(name))
          .catch(() => SYNC.start(name));
      } else {
        SYNC.start(name);
      }
      promptRecoveryIfNeeded(user, password).catch(() => {});
      (async () => {
        try {
          let safeToPull = localEmpty;
          if (!safeToPull && vault && remoteChanged) {
            const nowHash = await SYNC.ledgerHash(S.get());
            const remoteHash = await SYNC.ledgerHash(vault.ledger || vault);
            const lastHash = SYNC.stateFor(name).lastHash;
            safeToPull = nowHash === remoteHash || (!!lastHash && nowHash === lastHash);
          }
          if (vault && (localEmpty || (!dirtyFlag(name) && remoteChanged && safeToPull))) {
            const applied = SYNC.applyRemote(vault, name);
            SYNC.setState(name, { lastSync: vault.updatedAt, dirty: false, lastCipher: cipher, lastHash: await SYNC.ledgerHash(S.get()) });
            if (applied && M.UI) { M.UI.toast('Cloud copy restored · sync keeping you current'); }
          }
          if (vault) await rememberVerifiedPassword(user, password, localHash);
        } catch (e) {
          console.warn('Background cloud reconciliation failed', e);
        }
      })();
      return user;
    }
    enterApp();
    if (M.Notify) M.Notify.start();
    if (M.UI) M.UI.toast((M.I18n && M.I18n.say) ? M.I18n.say(`Signed in as <${user.display || name}>`) : `Signed in as ${user.display || name}`);
    promptRecoveryIfNeeded(user, password).catch(() => {});
    return user;
  }

  /**
   * Updates local password hash to match verified cloud password
   * @param {object} user - User record
   * @param {string} password - Password
   * @param {string} knownHash - Known hash
   * @returns {Promise<void>}
   */
  async function rememberVerifiedPassword(user, password, knownHash) {
    if (!user) return;
    try {
      const hash = knownHash || (await deriveForUser(user, password));
      if (hashMatches(user, hash)) return;
    } catch (e) { /* fall through and rewrite it */ }
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await derive(password, salt, ITERATIONS);
    const db = loadUsers();
    const record = db.users.find((u) => u.username === user.username);
    if (!record) return;
    record.salt = salt;
    record.hash = hash;
    record.iterations = ITERATIONS;
    saveUsers(db);
  }

  /**
   * Creates a new account
   * @param {string} username - Username
   * @param {string} display - Display name
   * @param {string} password - Password
   * @param {string} confirm - Password confirmation
   * @returns {Promise<object>} Created user record
   */
  async function signUp(username, display, password, confirm) {
    if (!USERNAME_RE.test(username)) throw new Error('Usernames are 3–24 letters, numbers, dots, dashes or underscores.');
    if (findUser(username)) throw new Error(`"${username}" already exists on this device. Try signing in.`);
    if (password !== confirm) throw new Error('The two passwords do not match.');
    if (!password || password.length < 4) throw new Error('Passwords must be at least 4 characters long.');

    if (SYNC && SYNC.isConfigured()) {
      const existing = await SYNC.login(username, password);
      if (existing.ok && existing.vault) {
        throw new Error(`"${username}" already has a cloud account. Sign in instead of creating it again.`);
      }
    }

    const created = await makeUser(username, display || username, password);
    const db = loadUsers();
    db.users.push(created);
    saveUsers(db);
    setSession(username);
    S.loadUser(username); seedProfileName(created);
    if (SYNC && SYNC.isConfigured()) {
      /* A new account has no vault row yet, so login() can never succeed
         here — ensureVaultSession establishes the session and creates
         (or, when offline tonight, will create on first sync) the row,
         which is what lets other devices sign in at all. */
      try {
        const ensured = await SYNC.ensureVaultSession(username, password);
        if (ensured && ensured.ok) SYNC.start(username);
        else console.warn('Cloud vault creation at sign-up did not complete', ensured);
      } catch (e) { console.warn('Cloud vault creation at sign-up failed', e); }
    }
    /* Everyone is given a recovery code at sign-up, before anything else. */
    let recoveryCode = null, recoveryCloud = false;
    try {
      recoveryCode = generateRecoveryCode();
      const r = await setupRecoveryCode(username, password, recoveryCode);
      recoveryCloud = r.cloud;
    } catch (e) { console.warn('Recovery code setup at sign-up failed', e); }
    enterApp();
    freshAccount = true;
    if (M.Notify) M.Notify.start();
    if (M.UI) M.UI.toast('Account created — start adding your first entries');
    if (recoveryCode) showRecoveryGate(recoveryCode, { mandatory: true, cloud: recoveryCloud, username }).catch(() => {});
    return created;
  }

  /**
   * Renames signed-in account
   * @param {string} newUsername - New username
   * @returns {Promise<boolean>} True on success
   */
  async function renameAccount(newUsername) {
    const name = normalizeUsername(newUsername);
    if (!USERNAME_RE.test(name)) throw new Error('Usernames are 3–24 letters, numbers, dots, dashes or underscores.');
    const user = findUser(current());
    if (!user) throw new Error('Sign in first.');
    if (name.toLowerCase() === current()) throw new Error('That is already your username.');
    if (findUser(name)) throw new Error(`"${name}" is already used on this device.`);

    if (SYNC && SYNC.isConfigured() && SYNC.currentSession()) {
      const result = await SYNC.rekeyVault(name);
      if (!result.ok) throw new Error('Could not rename the cloud account. Sign in again and retry.');
    }

    const db = loadUsers();
    const entry = db.users.find((u) => u.username === current());
    const oldKey = dataKeyFor(entry.username);
    entry.username = name.toLowerCase();
    entry.display = name;
    saveUsers(db);
    try {
      const payload = localStorage.getItem(oldKey);
      if (payload) localStorage.setItem(dataKeyFor(name), payload);
      localStorage.removeItem(oldKey);
    } catch (e) { console.warn('Could not move the local ledger', e); }
    ['moneta.syncstate.v1.', 'moneta.backups.v1.'].forEach((prefix) => {
      try {
        const value = localStorage.getItem(prefix + current());
        if (value) localStorage.setItem(prefix + name.toLowerCase(), value);
        localStorage.removeItem(prefix + current());
      } catch (e) { console.warn(e); }
    });
    setSession(name);
    noteUnpublished(entry, 'username');
    if (M.UI) M.UI.updateChrome();
    if (M.UI) M.UI.refresh();
    return true;
  }

  /**
   * Signs out current user
   * @returns {Promise<void>}
   */
  async function signOut() {
    if (SYNC && SYNC.currentSession() && SYNC.isConfigured()) {
      try {
        /* Best-effort final sync, bounded: signing out must never wait on
           the network. A slow connection would otherwise delay the login
           screen (and its fingerprint prompt) by however long the sync
           takes to time out. */
        await Promise.race([
          SYNC.syncNow(),
          new Promise((resolve) => setTimeout(resolve, 6000)),
        ]);
      }
      catch (e) {
        console.warn('Could not sync before signing out', e);
        SYNC.signOutOfSession();
      }
    }
    if (SYNC) SYNC.signOutOfSession();
    currentUsername = null;
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { console.warn(e); }
    document.getElementById('modalRoot').innerHTML = '';
    document.getElementById('toastRoot').innerHTML = '';
    location.hash = '';
    S.clearState();
    if (M.Notify) {
      M.Notify.stop();
      M.Notify.markAllRead();
    }
    renderAuth('signin');
  }

  /**
   * Changes password for current user
   * @param {string} oldPassword - Current password
   * @param {string} newPassword - New password
   * @returns {Promise<boolean>} True on success
   */
  async function changePassword(oldPassword, newPassword) {
    const user = findUser(current());
    if (!user) throw new Error('Sign in first.');
    if (!newPassword || newPassword.length < 4) throw new Error('Passwords must be at least 4 characters long.');
    if (newPassword === oldPassword) throw new Error('Choose a password you have not used here.');
    if (!(await verifyPassword(user, oldPassword))) throw new Error('Your current password is not right.');

    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await derive(newPassword, salt, ITERATIONS);

    if (SYNC && SYNC.isConfigured() && SYNC.currentSession()) {
      const result = await SYNC.changePassword(current(), oldPassword, newPassword);
      if (!result.ok) throw new Error('Could not re-key the cloud vault. Try again when you are online.');
    }

    const db = loadUsers();
    const record = db.users.find((u) => u.username === user.username);
    record.salt = salt;
    record.iterations = ITERATIONS;
    record.hash = hash;
    saveUsers(db);

    if (M.Biometric && M.Biometric.saveRecords) {
      const map = M.Biometric.records();
      const id = record.accountId;
      if (id && map[id]) { map[id] = { username: record.username, stale: true }; M.Biometric.saveRecords(map); }
    }

    if (SYNC && SYNC.isConfigured() && SYNC.currentSession()) {
      try {
        await SYNC.push(current());
        clearUnpublished(record, 'password');
      } catch (e) { console.warn('Password hash publish failed', e); }
      noteUnpublished(record, 'password');
    } else {
      noteUnpublished(record, 'password');
    }
    /* The old wraps encrypted the *previous* password; leaving them would
       "recover" you straight back into the password you just replaced.
       They are destroyed, and the next sign-in prompts for a fresh code. */
    try { await clearRecovery(user.username); } catch (e) { console.warn('Recovery invalidation failed', e); }
    return true;
  }

  /**
   * Deletes account
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<void>}
   */
  async function deleteAccount(username, password) {
    const name = String(username || '').trim().toLowerCase();
    if (name !== current()) throw new Error('That does not match the signed-in account.');
    const user = findUser(name);
    if (!user || !(await verifyPassword(user, password))) throw new Error('Your password is not right.');
    if (SYNC && SYNC.isConfigured()) {
      try { await SYNC.deleteVaultFor(name, password); } catch (e) { console.warn('Cloud deletion failed', e); }
    }
    try { await clearRecovery(name); } catch (e) { /* best effort */ }
    const db = loadUsers();
    db.users = db.users.filter((u) => u.username !== name);
    saveUsers(db);
    ['moneta.data.v1.' + name, 'moneta.syncstate.v1.' + name, 'moneta.backups.v1.' + name].forEach((k) => {
      try { localStorage.removeItem(k); } catch (e) { console.warn(e); }
    });
    SYNC && SYNC.signOutOfSession();
    currentUsername = null;
    location.hash = '';
    renderAuth('signin');
  }

  /**
   * Sets current session username
   * @param {string} username - Username
   */
  function setSession(username) {
    currentUsername = username.toLowerCase();
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ username: currentUsername, at: Date.now() })); } catch (e) { console.warn(e); }
    try { localStorage.setItem(LAST_USER_KEY, currentUsername); } catch (e) { console.warn(e); }
  }

  /* A saved session restores only inside the idle window (the same
     minutes the idle sign-out uses, default 3). Closing the app entirely
     and coming back later therefore starts over at sign-in — exactly what
     "closing or reopening the app starts it over" asks — while a quick
     task-switch back keeps you in. Old sessions without a timestamp are
     treated as expired. */
  function restoredSession() {
    try {
      const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!raw || !raw.username) return null;
      const idleMinutes = M.Lock && M.Lock.settings ? Number(M.Lock.settings().after) || 0 : 3;
      if (!idleMinutes) return raw; /* idle sign-out off: session never expires */
      if (!raw.at || Date.now() - Number(raw.at) > idleMinutes * 60000) {
        try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
        return null;
      }
      return raw;
    } catch (e) { return null; }
  }

  /**
   * Gets current username
   * @returns {string|null} Current username
   */
  function current() { return currentUsername; }

  /**
   * Opens ledger after biometric verification
   * @param {string} accountId - Account ID
   * @param {object|null} vault - Vault info from biometric unlock
   * @returns {Promise<object>} User record
   */
  async function openWithBiometric(accountId, vault) {
    const record = M.Biometric && M.Biometric.recordFor ? M.Biometric.recordFor(accountId) : null;
    if (!record) throw new Error('Fingerprint unlock is not set up on this device.');
    const name = String(record.username || '').trim().toLowerCase();
    const user = findUser(name);
    if (!user) {
      const map = M.Biometric.records();
      delete map[String(accountId)];
      if (M.Biometric.saveRecords) M.Biometric.saveRecords(map);
      throw new Error('That account is no longer on this device. Sign in with your password.');
    }
    freshAccount = false;
    if (vault && vault.password && SYNC && SYNC.isConfigured()) {
      /* Open locally first; link the cloud in the background so a slow
         network never delays the dashboard after a fingerprint scan. */
      setSession(name);
      S.loadUser(name); seedProfileName(user);
      if (M.Notify) M.Notify.start();
      enterApp();
      if (M.UI) M.UI.toast('Unlocked with your fingerprint');
      (async () => {
        try {
          const linked = await SYNC.login(name, vault.password).catch(() => ({ ok: false, reason: 'unreachable' }));
          if (linked && linked.ok) {
            /* Adopt a newer cloud copy in the background when it is safe
               to (same guard as the password path's reconciliation). */
            const lastCipher = SYNC.stateFor(name).lastCipher;
            const remoteChanged = !!linked.cipher && linked.cipher !== lastCipher;
            let safeToPull = isEmptyLedger(S.get());
            if (!safeToPull && linked.vault && remoteChanged) {
              const nowHash = await SYNC.ledgerHash(S.get());
              const remoteHash = await SYNC.ledgerHash(linked.vault.ledger || linked.vault);
              const lastHash = SYNC.stateFor(name).lastHash;
              safeToPull = nowHash === remoteHash || (!!lastHash && nowHash === lastHash);
            }
            if (linked.vault && (safeToPull || (!dirtyFlag(name) && remoteChanged))) {
              const applied = SYNC.applyRemote(linked.vault, name);
              SYNC.setState(name, { lastSync: linked.vault.updatedAt, dirty: false, lastCipher: linked.cipher, lastHash: await SYNC.ledgerHash(S.get()) });
              if (applied && M.UI) M.UI.toast('Cloud copy restored · sync keeping you current');
            }
            SYNC.start(name);
            return;
          }
          const stale = linked && (linked.reason === 'bad-password' || linked.reason === 'no-vault');
          if (M.UI) {
            M.UI.toast(stale ? 'Your password changed — sign in with it once to sync again' : 'Signed in · will sync when you are online', stale ? 'error' : 'info');
          }
          /* No session was established by the failed login: link locally
             (creating the vault when it definitively does not exist) so
             sync can proceed instead of waiting on a session that never
             arrives. Never when the failure was a wrong password. */
          if (linked && linked.reason !== 'bad-password' && SYNC.ensureVaultSession) {
            SYNC.ensureVaultSession(name, vault.password).then(() => SYNC.start(name)).catch(() => SYNC.start(name));
          } else {
            SYNC.start(name);
          }
        } catch (e) {
          console.warn('Background cloud link after fingerprint unlock failed', e);
        }
      })();
      return user;
    } else if (SYNC && SYNC.isConfigured()) {
      SYNC.signOutOfSession();
    }
    setSession(name);
    S.loadUser(name); seedProfileName(user);
    if (M.Notify) M.Notify.start();
    enterApp();
    if (M.UI) M.UI.toast('Unlocked with your fingerprint');
    return user;
  }

  /**
   * Enters main app (removes auth screen)
   */
  function enterApp() {
    const app = document.getElementById('app');
    if (app) app.classList.remove('auth-active');
    if (M.UI) M.UI.enter();
    setTimeout(() => {
      if (currentUsername && needsSetup()) {
        M.UI.openOnboarding();
        let unsubscribe = null;
        const fire = () => {
          const s = M.Store.get();
          if (s && s.config.setupDone === true && currentUsername) {
            if (unsubscribe) unsubscribe();
            if (freshAccount) offerBiometric();
          }
        };
        unsubscribe = M.Store.subscribe(fire);
        fire();
      } else if (freshAccount) offerBiometric();
    }, 400);
  }

  /**
   * Offers biometric setup to fresh accounts
   * @returns {Promise<void>}
   */
  function offerBiometric() {
    if (!M.Biometric || !M.UI || !M.UI.openModal) return;
    const me = M.Biometric.currentAccount();
    if (!me || M.Biometric.recordFor(me.accountId)) return;
    /* Claim the screen before the question is even ready: the welcome tour
       opens at the same moment (both follow setup), and it checks this flag
       before taking the screen. Cleared when the question is answered. */
    M.UI.pendingOffer = true;
    const done = () => { M.UI.pendingOffer = false; };
    /* A question must never be replaced by the tour underneath it, so the
       offer also waits for a free screen instead of racing it. */
    const showOffer = () => {
      if (!M.Auth.current()) { done(); return; } /* signed out while waiting */
      if (document.querySelector('.walkthrough-modal')) { setTimeout(showOffer, 800); return; }
      M.UI.openModal({
        title: M.I18n.say('Unlock with your fingerprint'),
        subtitle: M.I18n.say('No typing next time — your phone asks instead.'),
        size: 'modal-sm',
        body: `<p class="confirm-text">${M.I18n.say('Use your fingerprint to open Moneta on this device. It stays on this device, and you can always sign in with your password.')}</p>`,
        footer: `<button class="btn ghost" data-action="bio-skip">${M.I18n.say('Skip')}</button>
                 <button class="btn primary" data-action="bio-setup">${M.I18n.say('Turn on')}</button>`,
      });
      M.UI.action('bio-skip', () => { done(); M.UI.closeModal(); });
      M.UI.action('bio-setup', async () => {
        try {
          await M.Biometric.enable();
          done();
          M.UI.closeModal();
          if (M.UI.toast) M.UI.toast(M.I18n.say('Fingerprint unlock on'));
        } catch (error) {
          if (M.UI.toast) M.UI.toast(M.I18n.say(error.message || 'That fingerprint was not saved'), 'error');
        }
      });
    };
    M.Biometric.availability().then((state) => {
      if (state !== 'available') { done(); return; } /* nothing to offer on this device */
      showOffer();
    });
  }

  /**
   * Checks if fresh account needs onboarding setup
   * @returns {boolean} True if setup needed
   */
  function needsSetup() {
    const s = S.get();
    return freshAccount && !!s && s.config.setupDone !== true;
  }

  M.Auth = {
    init: ensureAccounts,
    ensureAccounts,
    renderAuth,
    signIn, signUp, signOut, changePassword, deleteAccount, renameAccount,
    get signingIn() { return signingIn; },
    current, findUser, dataKeyFor, record, checkPassword,
    passwordStrength,
    adoptRemoteAccount,
    setSession, restoredSession, openWithBiometric,
    accountDisplayName, setDisplayName, seedProfileName,
    generateRecoveryCode, setupRecoveryCode, recoveryStatus,
    passwordFromRecoveryCode, recoverPassword, normalizeRecoveryCode, showRecoveryGate,
    USERNAME_RE,
  };
})(window.M);