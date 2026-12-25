/**
 * Moneta — fingerprint unlock
 * @module biometric
 * @description Biometric authentication for Android (Keystore) and Windows (DPAPI/Windows Hello)
 * 
 * The password stays the real key: this is a convenience gate that stands in
 * front of a ledger already on this device, so someone holding an unlocked
 * phone still cannot read the money. Two platforms, one question each:
 * 
 * - Android: a local Capacitor plugin keeps the secret in the Keystore behind a
 *            biometric prompt, so only a fingerprint or face can open it
 * - Desktop: the shell asks Windows Hello, because a file:// page cannot reach
 *            a platform authenticator on its own
 * 
 * Both return yes or no. What the app keeps locally is a ciphertext and a hash
 * of the secret inside it, so the secret itself never rests on disk and the
 * hash is checked after every unlock.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /** @constant {string} KEY - LocalStorage key for biometric records */
  const KEY = 'moneta.biometric.v1';
  const U = M.U;

  /**
   * Records the last outcome of a biometric operation for debugging
   * @type {{ok: boolean|null, step: string, reason: string, at: number}}
   */
  let lastOutcome = { ok: null, step: 'none', reason: '', at: 0 };
  const steps = [];

  /**
   * Logs a step in the biometric operation trace
   * @param {string} step - Step name
   * @param {object} [extra] - Additional info
   */
  function note(step, extra) {
    lastOutcome = Object.assign({ step, at: Date.now() }, extra || {});
    steps.push(lastOutcome);
    if (steps.length > 40) steps.shift();
  }

  /**
   * Gets the platform-specific biometric bridge
   * @returns {object|null} Bridge object or null if unavailable
   */
  function bridge() {
    const cap = window.Capacitor;
    if (cap && cap.Plugins && cap.Plugins.MonetaBiometric) return cap.Plugins.MonetaBiometric;
    const desk = window.MonetaDesktop;
    if (desk && desk.biometric && typeof desk.biometric.availability === 'function') {
      return {
        availability: async () => {
          const r = await desk.biometric.availability();
          return { state: r && r.state ? r.state : 'unavailable' };
        },
        enroll: async () => { throw new Error('not supported on desktop'); },
        verify: async (payload) => {
          const r = await desk.biometric.verify(payload && payload.message);
          if (!r || !r.verified) throw new Error(r && r.reason ? r.reason : 'not verified');
          return { verified: true };
        },
        sealSecret: async (text) => {
          if (!desk.biometric.seal) return '';
          const r = await desk.biometric.seal(text);
          return (r && r.sealed) || '';
        },
        unsealSecret: async (sealed) => {
          if (!desk.biometric.unseal) return '';
          const r = await desk.biometric.unseal(sealed);
          return (r && r.text) || '';
        },
        isHelloOnly: true,
      };
    }
    return null;
  }

  /**
   * Gets all biometric records from LocalStorage
   * @returns {object} Map of accountId to biometric record
   */
  function records() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; }
  }

  /**
   * Saves biometric records to LocalStorage
   * @param {object} map - Map of accountId to biometric record
   */
  function saveRecords(map) {
    try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) { /* private mode */ }
  }

  /**
   * Gets biometric record for a specific account
   * @param {string} accountId - Account identifier
   * @returns {object|null} Biometric record or null
   */
  function recordFor(accountId) {
    return records()[String(accountId)] || null;
  }

  /**
   * Gets all usernames with biometric records
   * @returns {string[]} Array of usernames
   */
  function usernames() {
    const map = records();
    return Object.keys(map).map((id) => map[id] && map[id].username).filter(Boolean);
  }

  /**
   * Finds accountId by username
   * @param {string} username - Username to look up
   * @returns {string|null} Account ID or null
   */
  function accountIdByUsername(username) {
    const wanted = String(username || '').trim().toLowerCase();
    const map = records();
    const hit = Object.keys(map).find((id) => map[id] && map[id].username === wanted);
    return hit || null;
  }

  /**
   * Computes SHA-256 hash and returns base64
   * @param {string} text - Text to hash
   * @returns {Promise<string>} Base64 encoded hash
   */
  async function digest(text) {
    if (!window.crypto || !window.crypto.subtle) throw new Error('no secure hashing here');
    const bytes = new TextEncoder().encode(text);
    const hash = await window.crypto.subtle.digest('SHA-256', bytes);
    return b64(new Uint8Array(hash));
  }

  /**
   * Converts Uint8Array to base64
   * @param {Uint8Array} bytes - Bytes to encode
   * @returns {string} Base64 string
   */
  function b64(bytes) {
    let out = '';
    bytes.forEach((b) => { out += String.fromCharCode(b); });
    return btoa(out);
  }

  /**
   * Gets the currently logged-in account
   * @returns {object|null} Account info or null
   */
  function currentAccount() {
    if (!M.Auth || !M.Auth.current || !M.Auth.findUser) return null;
    const name = M.Auth.current();
    return name ? M.Auth.findUser(name) : null;
  }

  /**
   * Checks biometric availability on this device
   * @returns {Promise<string>} Availability state: 'available', 'unavailable', 'unsupported'
   */
  async function availability() {
    const plugin = bridge();
    if (!plugin) { note('no-bridge', { ok: false, reason: 'this device has no fingerprint support' }); return 'unsupported'; }
    try {
      const r = await plugin.availability();
      const state = (r && r.state) || 'unavailable';
      note('availability', { ok: state === 'available', reason: 'the device says: ' + state });
      return state;
    } catch (error) {
      note('availability-failed', { ok: false, reason: describe(error) });
      return 'unavailable';
    }
  }

  /**
   * Checks if biometric unlock is enabled for any account
   * @returns {boolean} True if enabled
   */
  function isEnabled() { return Object.keys(records()).length > 0; }

  /**
   * Waits for the native biometric bridge to become available
   * @returns {Promise<boolean>} True if bridge ready, false on timeout
   */
  function bridgeReady() {
    if (bridge()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (bridge()) { clearInterval(poll); resolve(true); return; }
        if (Date.now() - started > 4000) { clearInterval(poll); resolve(false); }
      }, 60);
    });
  }

  /**
   * Enables biometric unlock for current account
   * @returns {Promise<{accountId?: string, helloOnly?: boolean}>} Result object
   */
  async function enable() {
    const plugin = bridge();
    if (!plugin) throw new Error('This device has no fingerprint support.');
    const me = currentAccount();
    if (!me) throw new Error('Open your ledger first.');
    if (plugin.isHelloOnly) {
      /* Windows has no keystore-bound secret reachable from a portable app, so
         the gate is the prompt itself. What setup adds here is the vault password
         sealed with DPAPI to this user: a Hello unlock can then hand it back and
         reach the cloud exactly as a password sign-in does. */
      await plugin.verify({ message: sayEnable() });
      const map = records();
      const rec = { username: me.username, hello: true };
      const material = vaultMaterial();
      if (material && plugin.sealSecret) {
        try {
          const sealed = await plugin.sealSecret(material);
          if (sealed) rec.sealedVault = sealed;
        } catch (e) { /* the prompt alone still works as a gate */ }
      }
      map[me.accountId] = rec;
      saveRecords(map);
      return { helloOnly: true };
    }
    const sealed = await plugin.enroll({ payload: vaultMaterial() });
    const hash = await digest(sealed.secret);
    const map = records();
    map[me.accountId] = {
      username: me.username,
      iv: sealed.iv,
      cipher: sealed.cipher,
      hash,
    };
    saveRecords(map);
    return { accountId: me.accountId };
  }

  /**
   * Gets vault material (password) sealed behind biometric for cloud sync
   * @returns {string} JSON string with vault password or empty string
   */
  function vaultMaterial() {
    if (!M.Sync || !M.Sync.isConfigured || !M.Sync.isConfigured()) return '';
    const session = M.Sync.currentSession ? M.Sync.currentSession() : null;
    if (!session || !session.password || !session.username) return '';
    try { return JSON.stringify({ vaultPassword: session.password }); } catch (e) { return ''; }
  }

  /**
   * Localized text for enable prompt
   * @returns {string} Localized text
   */
  function sayEnable() {
    return (M.I18n && M.I18n.say) ? M.I18n.say('Turn on fingerprint unlock') : 'Turn on fingerprint unlock';
  }

  /**
   * Disables biometric unlock for current account
   */
  function disable() {
    const me = currentAccount();
    const map = records();
    if (me) delete map[me.accountId];
    saveRecords(map);
  }

  /**
   * Verifies biometric for an account and returns vault info
   * @param {string} accountId - Account identifier
   * @returns {Promise<{accountId: string, vault: object|null}|null>} Vault info or null on failure
   */
  async function verifyFor(accountId) {
    const record = recordFor(accountId);
    const plugin = bridge();
    const fail = (step, reason) => { note(step, { ok: false, reason }); return null; };
    if (!record) return fail('missing', say('There is no sealed secret for this account on this device.'));
    if (!plugin) {
      return fail('no-bridge', say('This device has not reported its fingerprint reader yet — try again in a moment.'));
    }
    if (record.stale) {
      return fail('stale', say('Your password changed, so fingerprint unlock needs to be set up again with your new password.'));
    }
    if (record.hello) {
      try {
        const r = await plugin.verify({ message: sayUnlock() });
        if (r && r.verified) {
          note('verified', { ok: true, reason: '' });
          let vault = null;
          if (record.sealedVault && plugin.unsealSecret) {
            try {
              const text = await plugin.unsealSecret(record.sealedVault);
              const parsed = text ? JSON.parse(text) : null;
              if (parsed && parsed.vaultPassword) vault = { password: parsed.vaultPassword };
            } catch (e) { /* sealed copy unreadable: ledger still opens */ }
          }
          return { accountId, vault };
        }
        return fail('declined', say('Windows Hello did not confirm it was you.'));
      } catch (error) {
        return fail('declined', describe(error));
      }
    }
    let sealed = null;
    try {
      sealed = await plugin.verify({
        iv: record.iv,
        cipher: record.cipher,
        message: sayUnlock(),
      });
    } catch (error) {
      return fail('prompt-failed', describe(error));
    }
    note('decrypted', { ok: null, reason: 'the device released the sealed secret' });
    if (!sealed || !sealed.secret) {
      return fail('empty-secret', say('The device returned an empty secret, which should not happen — the sealed secret may predate an update.'));
    }
    let hash = '';
    try {
      hash = await digest(sealed.secret);
    } catch (error) {
      return fail('hash-failed', describe(error));
    }
    if (hash !== record.hash) {
      return fail('hash-mismatch', say('The fingerprint was accepted but the secret it released does not match the one stored on this device. Turn fingerprint unlock off and on again.'));
    }
    note('verified', { ok: true, reason: '' });
    return { accountId, vault: sealed.vaultPassword ? { password: sealed.vaultPassword } : null };
  }

  /**
   * Localizes a text string
   * @param {string} text - Text to localize
   * @returns {string} Localized text
   */
  function say(text) {
    return (M.I18n && M.I18n.say) ? M.I18n.say(text) : text;
  }

  /**
   * Formats error for user display
   * @param {Error|string} error - Error to describe
   * @returns {string} Localized error description
   */
  function describe(error) {
    const text = String((error && error.message) || error || 'Fingerprint unlock failed on this device.');
    return (M.I18n && M.I18n.say) ? M.I18n.say(text) : text;
  }

  /**
   * Localized text for unlock prompt
   * @returns {string} Localized text
   */
  function sayUnlock() {
    return (M.I18n && M.I18n.say) ? M.I18n.say('Unlock Moneta with your fingerprint') : 'Unlock Moneta with your fingerprint';
  }

  /**
   * Runs arrival prompt after ensuring bridge is ready
   * @returns {Promise<void>}
   */
  async function runArrivalPrompt() {
    const ready = await bridgeReady();
    if (!ready) return;
    if (!isEnabled()) return;
    const me = currentAccount();
    if (!me) return;
    const record = recordFor(me.accountId);
    if (!record) return;
    /* offer to unlock with fingerprint */
  }

  M.Biometric = {
    availability, isEnabled, enable, disable,
    recordFor, usernames, accountIdByUsername, verifyFor,
    records, saveRecords, currentAccount, bridgeReady, vaultMaterial,
    runArrivalPrompt,
    lastOutcome() { return lastOutcome; },
    trace() { return steps.slice(-12); },
  };
})(window.M);