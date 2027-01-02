/**
 * Moneta — encrypted cloud sync
 * @module sync
 * @description Encrypted cloud synchronization with end-to-end encryption
 * 
 * Your ledger is encrypted in this tab before it ever leaves the device, so the
 * vault only ever stores ciphertext. The vault id and the encryption key are
 * both derived from your username and password, which is why a wrong password
 * finds nothing at all.
 * 
 * That derivation is also what makes the whole thing stable: the same username
 * and password always point at the same vault on every device, so a phone and a
 * laptop agree on where your money lives without any extra bookkeeping.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /** @constant {string} CONFIG_KEY - LocalStorage key for sync configuration */
  const CONFIG_KEY = 'moneta.sync.v1';
  /** @constant {string} STATE_PREFIX - LocalStorage prefix for sync state */
  const STATE_PREFIX = 'moneta.syncstate.v1.';
  /** @constant {string} BACKUP_PREFIX - LocalStorage prefix for backups */
  const BACKUP_PREFIX = 'moneta.backups.v1.';
  /** @constant {string} TABLE - Supabase table name for vaults */
  const TABLE = 'moneta_vaults';
  /** @constant {number} ITERATIONS - PBKDF2 iterations for key derivation */
  const ITERATIONS = 250000;
  /** @constant {number} SYNC_INTERVAL_MS - Periodic sync interval (60 seconds) */
  const SYNC_INTERVAL_MS = 60000;
  /** @constant {number} FETCH_TIMEOUT_MS - Network request timeout in milliseconds */
  const FETCH_TIMEOUT_MS = 10000;

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /**
   * Converts byte array to base64 string
   * @param {Uint8Array|ArrayBuffer} bytes - Byte array
   * @returns {string} Base64 encoded string
   */
  function bytesToB64(bytes) {
    let out = '';
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) out += String.fromCharCode(arr[i]);
    return btoa(out);
  }

  /**
   * Converts base64 string to Uint8Array
   * @param {string} value - Base64 encoded string
   * @returns {Uint8Array} Decoded bytes
   */
  function b64ToBytes(value) {
    const raw = atob(String(value || ''));
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  /**
   * Converts ArrayBuffer to hex string
   * @param {ArrayBuffer} buffer - Buffer to convert
   * @returns {string} Hex string
   */
  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Computes SHA-256 hash of text
   * @param {string} text - Text to hash
   * @returns {Promise<ArrayBuffer>} SHA-256 digest
   */
  function sha256(text) { return crypto.subtle.digest('SHA-256', enc.encode(text)); }

  /**
   * Derives vault ID from username and password
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<string>} Vault ID (hex)
   */
  async function vaultIdFor(username, password) {
    const digest = await sha256(`moneta:vault:v1:${String(username).trim().toLowerCase()}\n${password}`);
    return toHex(digest);
  }

  /**
   * Generates deterministic salt for username
   * @param {string} username - Username
   * @returns {Promise<Uint8Array>} 16-byte salt
   */
  async function saltFor(username) {
    const digest = await sha256(`moneta:salt:v1:${String(username).trim().toLowerCase()}`);
    return new Uint8Array(digest).slice(0, 16);
  }

  /**
   * Derives AES-GCM key from username and password using PBKDF2
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<CryptoKey>} Derived CryptoKey
   */
  async function deriveKey(username, password) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: await saltFor(username), iterations: ITERATIONS, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  }

  /**
   * Encrypts data with AES-GCM
   * @param {CryptoKey} key - Encryption key
   * @param {object} data - Data to encrypt
   * @returns {Promise<{iv: string, cipher: string}>} IV and ciphertext (base64)
   */
  async function encryptData(key, data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data)));
    return { iv: bytesToB64(iv), cipher: bytesToB64(cipher) };
  }

  /**
   * Decrypts data with AES-GCM
   * @param {CryptoKey} key - Decryption key
   * @param {string} iv - Base64 IV
   * @param {string} cipher - Base64 ciphertext
   * @returns {Promise<object>} Decrypted data
   */
  async function decryptData(key, iv, cipher) {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(iv) }, key, b64ToBytes(cipher));
    return JSON.parse(dec.decode(plain));
  }

  /* ----------------------------------------------------------------- config */
  /**
   * Gets baked-in cloud config from build-time injection
   * @returns {object} Baked config
   */
  function baked() { return window.MONETA_CLOUD || {}; }

  /**
   * Gets sync configuration (merged with baked and stored)
   * @returns {object} Sync config object
   */
  function config() {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {}; } catch (e) { stored = {}; }
    const merged = Object.assign({ enabled: true }, baked(), stored);
    merged.url = String(merged.url || '').trim().replace(/\/+$/, '');
    return merged;
  }

  /**
   * Updates sync configuration
   * @param {object} patch - Settings to update
   * @returns {object} Updated config
   */
  function saveConfig(patch) {
    const next = Object.assign(config(), patch);
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(next)); } catch (e) { console.warn('Could not save sync settings', e); }
    return next;
  }

  /**
   * Checks if sync is configured
   * @returns {boolean} True if configured
   */
  function isConfigured() {
    const c = config();
    return !!(c.enabled && c.url && c.anonKey);
  }

  /* ------------------------------------------------------------------ state */
  /** @type {object|null} Current vault session */
  let session = null;
  /** @type {number|null} Periodic sync timer */
  let timer = null;
  /** @type {Function|null} Store subscription unsubscribe */
  let unsubscribe = null;
  /** @type {boolean} Suppress change detection during import */
  let suppress = false;
  /** @type {boolean} Sync in progress */
  let inFlight = false;
  /** @type {boolean} Push scheduled */
  let dirtyScheduled = false;
  /** @type {boolean} Offline toast already shown */
  let offlineNotified = false;

  /** @type {object} Sync status object */
  const status = { state: 'off', lastSync: null, error: null, username: null };
  /** @type {Set<Function>} Status change listeners */
  const statusListeners = new Set();

  /**
   * Emits status change to listeners
   */
  function emit() { statusListeners.forEach((fn) => { try { fn(status); } catch (e) { console.error(e); } }); }

  /**
   * Gets sync state for a username
   * @param {string} username - Username
   * @returns {object} State object
   */
  function stateFor(username) {
    try { return JSON.parse(localStorage.getItem(STATE_PREFIX + String(username).toLowerCase()) || '{}') || {}; } catch (e) { return {}; }
  }

  /**
   * Updates sync state for a username
   * @param {string} username - Username
   * @param {object} patch - State updates
   * @returns {object} Updated state
   */
  function setState(username, patch) {
    const next = Object.assign(stateFor(username), patch);
    try { localStorage.setItem(STATE_PREFIX + String(username).toLowerCase(), JSON.stringify(next)); } catch (e) { console.warn(e); }
    return next;
  }

  /**
   * Canonicalizes an object for consistent hashing (sorted keys)
   * @param {*} value - Value to canonicalize
   * @returns {*} Canonicalized value
   */
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).sort().forEach((k) => { if (value[k] !== undefined) out[k] = canonical(value[k]); });
      return out;
    }
    return value;
  }

  /**
   * Computes SHA-256 hash of ledger for change detection
   * @param {object} ledger - Ledger state
   * @returns {Promise<string>} Hex hash
   */
  async function ledgerHash(ledger) {
    const digest = await sha256(JSON.stringify(canonical(ledger || {})));
    return toHex(digest);
  }

  /* --------------------------------------------------------------- transport */
  /**
   * Builds request headers with optional vault ID for RLS
   * @param {string} [vaultId] - Vault ID for x-vault header
   * @returns {object} Headers object
   */
  function headers(vaultId) {
    const c = config();
    const h = { apikey: c.anonKey, Authorization: `Bearer ${c.anonKey}`, 'Content-Type': 'application/json' };
    if (vaultId) h['x-vault'] = String(vaultId);
    return h;
  }

  /**
   * Describes HTTP error for user
   * @param {Response} res - Fetch response
   * @returns {string} Error description
   */
  function describe(res) {
    if (res.status === 404) return 'The vault table is missing in that project.';
    if (res.status === 401) return 'That key was rejected. Check the publishable key.';
    if (res.status >= 500) return 'The cloud service is having trouble. Try again shortly.';
    return `Cloud request failed (${res.status}).`;
  }

  /**
   * Fetches with timeout (10 seconds)
   * @param {string} url - Request URL
   * @param {object} options - Fetch options
   * @returns {Promise<Response>} Fetch response
   */
  async function fetchTimed(url, options) {
    const timeoutMs = 10000;
    if (typeof AbortController === 'undefined') return fetch(url, options);
    const controller = new AbortController();
    const timer = setTimeout(() => { try { controller.abort(); } catch (e) { /* already done */ } }, timeoutMs);
    try {
      const opts = Object.assign({}, options || {});
      opts.signal = controller.signal;
      return await fetch(url, opts);
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('Cloud request timed out. You are still signed in on this device.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetches vault row from Supabase
   * @param {string} id - Vault ID
   * @returns {Promise<object|null>} Vault row or null
   */
  async function fetchVault(id) {
    const c = config();
    const res = await fetchTimed(`${c.url}/rest/v1/${TABLE}?id=eq.${encodeURIComponent(id)}&select=id,cipher,iv,updated_at`, { headers: headers(id) });
    if (!res.ok) throw new Error(describe(res));
    const rows = await res.json();
    return rows && rows.length ? rows[0] : null;
  }

  /**
   * Upserts vault row to Supabase
   * @param {string} id - Vault ID
   * @param {object} payload - Encrypted payload
   * @returns {Promise<object|null>} Written row
   */
  async function upsertVault(id, payload) {
    const c = config();
    const res = await fetchTimed(`${c.url}/rest/v1/${TABLE}?on_conflict=id`, {
      method: 'POST',
      headers: Object.assign({ Prefer: 'resolution=merge-duplicates,return=representation' }, headers(id)),
      body: JSON.stringify({ id, cipher: payload.cipher, iv: payload.iv }),
    });
    if (!res.ok) throw new Error(describe(res));
    const rows = await res.json();
    return rows && rows[0] ? rows[0] : null;
  }

  /**
   * Deletes vault row from Supabase
   * @param {string} id - Vault ID
   * @returns {Promise<boolean>} True on success
   */
  async function deleteVault(id) {
    const c = config();
    const res = await fetchTimed(`${c.url}/rest/v1/${TABLE}?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE', headers: headers(id),
    });
    return res.ok;
  }

  /* --------------------------------------------------------------- surviving */
  /**
   * Gets backups for a username
   * @param {string} username - Username
   * @returns {Array} Backup list
   */
  function backupsFor(username) {
    try { return JSON.parse(localStorage.getItem(BACKUP_PREFIX + username) || '[]') || []; } catch (e) { return []; }
  }

  /**
   * Keeps a backup before replacing local data
   * @param {string} username - Username
   * @param {object} data - Ledger data
   * @param {string} label - Backup label
   * @returns {Array} Updated backup list
   */
  function keepBackup(username, data, label) {
    const list = backupsFor(username);
    list.unshift({ at: new Date().toISOString(), label, data });
    const trimmed = list.slice(0, 3);
    try { localStorage.setItem(BACKUP_PREFIX + username, JSON.stringify(trimmed)); } catch (e) { console.warn(e); }
    return trimmed;
  }

  /**
   * Merges two lists by ID, keeping newer (remote) on collision
   * @param {Array} localList - Local list
   * @param {Array} remoteList - Remote list
   * @returns {Array} Merged list
   */
  function mergeById(localList, remoteList) {
    const remote = Array.isArray(remoteList) ? remoteList : [];
    const local = Array.isArray(localList) ? localList : [];
    const seen = new Set(remote.map((x) => x && x.id).filter(Boolean));
    const out = remote.slice();
    local.forEach((x) => { if (x && x.id && !seen.has(x.id)) out.push(x); });
    return out;
  }

  /** @type {Array} Collision records for conflict resolution */
  let collisions = [];

  /**
   * Finds records changed on both devices
   * @param {Array} localList - Local list
   * @param {Array} remoteList - Remote list
   * @returns {Array} Collision hits
   */
  function findCollisions(localList, remoteList) {
    const remote = Array.isArray(remoteList) ? remoteList : [];
    const local = Array.isArray(localList) ? localList : [];
    const byRemote = {};
    remote.forEach((x) => { if (x && x.id) byRemote[x.id] = x; });
    const hits = [];
    local.forEach((x) => {
      if (!x || !x.id || !byRemote[x.id]) return;
      if (JSON.stringify(x) !== JSON.stringify(byRemote[x.id])) {
        hits.push({ local: x, remote: byRemote[x.id] });
      }
    });
    return hits;
  }

  /**
   * Merges two ledgers, recording collisions
   * @param {object} local - Local ledger
   * @param {object} remote - Remote ledger
   * @returns {object} Merged ledger
   */
  function mergeLedgers(local, remote) {
    const l = local || {};
    const r = remote || {};
    collisions = [];
    const out = Object.assign({}, l, r);
    ['income', 'spending', 'loans', 'assets'].forEach((key) => {
      findCollisions(l[key], r[key]).forEach((hit) => {
        collisions.push({ list: key, id: hit.local.id, local: hit.local, remote: hit.remote });
      });
      out[key] = mergeById(l[key], r[key]);
    });
    /* Merge recurring rules same as other lists */
    out.recurring = mergeById(l.recurring || [], r.recurring || []);
    const rc = Object.assign({}, l.config || {}, r.config || {});
    const lc = l.config || {};
    ['incomeSources', 'accounts', 'groups'].forEach((key) => {
      rc[key] = Array.from(new Set([].concat(rc[key] || [], lc[key] || [])));
    });
    const categories = new Map();
    (lc.categories || []).forEach((c) => categories.set(c.name, c));
    (rc.categories || []).forEach((c) => categories.set(c.name, c));
    rc.categories = Array.from(categories.values());
    out.config = rc;
    out.savings = Object.assign({}, l.savings || {}, r.savings || {});
    out.plan = Object.assign({}, l.plan || {}, r.plan || {});
    out.projects = mergeById(l.projects, r.projects);
    out.projectTemplates = mergeById(l.projectTemplates, r.projectTemplates);
    return out;
  }

  /* ------------------------------------------------------------------ vault */
  /**
   * Opens vault for username and password
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<{id: string, key: CryptoKey, vault: object|null, updatedAt: string|null, cipher: string|null}>} Vault info
   */
  async function fetchWithSecrets(username, password) {
    const [id, key] = await Promise.all([vaultIdFor(username, password), deriveKey(username, password)]);
    const row = await fetchVault(id);
    if (!row) return { id, key, vault: null };
    const vault = await decryptData(key, row.iv, row.cipher);
    return { id, key, vault, updatedAt: row.updated_at, cipher: row.cipher };
  }

  /**
   * Checks if ledger holds any data
   * @param {object} ledger - Ledger state
   * @returns {boolean} True if empty
   */
  function isEmptyLedger(ledger) {
    const l = ledger || {};
    return !((l.income || []).length || (l.spending || []).length
      || (l.loans || []).length || (l.assets || []).length);
  }

  /**
   * Applies remote vault data to local store
   * @param {object} payload - Remote vault payload
   * @param {string} username - Username
   */
  function applyRemote(payload, username) {
    const data = payload && payload.ledger ? payload.ledger : payload;
    const previous = M.Store.get();
    keepBackup(username, previous, 'Replaced by the cloud copy');
    suppress = true;
    try { M.Store.importData(data); } finally { suppress = false; }
    /* Restore recurring rules from cloud if present — only overwrite local
       when the remote actually has rules, so a fresh cloud copy never wipes
       rules that only exist on this device. */
    if (payload && payload.recurring && Array.isArray(payload.recurring) && payload.recurring.length > 0) {
      try {
        const storageKey = (M.Auth && M.Auth.current ? M.Auth.current() : 'local');
        localStorage.setItem(`moneta.recurring.v1.${storageKey}`, JSON.stringify(payload.recurring));
      } catch (e) { /* private mode */ }
    }
    if (payload && M.Auth && M.Auth.adoptRemoteAccount) {
      M.Auth.adoptRemoteAccount(payload);
    }
    if (payload && payload.username) status.username = payload.username;
    if (M.UI && M.UI.refresh) M.UI.refresh();
    if (M.UI && M.UI.updateChrome) M.UI.updateChrome();
  }

  /**
   * Pushes local ledger to cloud vault
   * @param {string} username - Username
   * @returns {Promise<string>} Sync timestamp
   */
  async function push(username) {
    if (!session) throw new Error('Sign in again to re-link this device.');
    const ledger = M.Store.get();
    const recurring = M.Recurring && M.Recurring.rules ? M.Recurring.rules() : [];
    const payload = { ledger, recurring, username, updatedAt: new Date().toISOString() };
    const record = M.Auth && M.Auth.record ? M.Auth.record() : null;
    if (record) {
      payload.displayName = record.display;
      payload.password = { salt: record.salt, hash: record.hash, iterations: record.iterations };
    }
    const encrypted = await encryptData(session.key, payload);
    const row = await upsertVault(session.id, encrypted);
    const at = (row && row.updated_at) || new Date().toISOString();
    const token = (row && row.cipher) || encrypted.cipher;
    setState(username, { lastSync: at, dirty: false, lastCipher: token, lastHash: await ledgerHash(ledger) });
    status.lastSync = at;
    status.error = null;
    return at;
  }

  /**
   * Performs full sync (push/pull/merge)
   * @param {string} [reason] - Sync trigger reason
   * @returns {Promise<object>} Sync result
   */
  async function syncNow(reason) {
    if (!isConfigured()) return { skipped: true, reason: 'not-configured' };
    if (!session) return { skipped: true, reason: 'not-signed-in-to-cloud' };
    if (inFlight) return { skipped: true, reason: 'busy' };
    inFlight = true;
    status.state = 'syncing';
    emit();
    const username = session.username;
    let baseline = M.Store.revision;
    try {
      const row = await fetchVault(session.id);
      const st = stateFor(username);

      if (!row && (st.lastSync || st.dirty)) {
        session = null;
        stop();
        status.state = 'reauth';
        status.error = 'This account was re-keyed on another device. Sign in again with your current password.';
        status.username = null;
        emit();
        if (M.UI && M.UI.toast) {
          M.UI.toast('Your password changed on another device — sign in again to keep syncing', 'error');
        }
        const staleAccount = username;
        if (M.Auth && M.Auth.signOut && M.Auth.current) {
          setTimeout(() => {
            if (session || M.Auth.current() !== staleAccount || M.Auth.signingIn) return;
            M.Auth.signOut();
          }, 1400);
        }
        return { state: 'reauth' };
      }

      const remoteChanged = !!row && row.cipher !== st.lastCipher;
      let raw = null;
      let remoteData = null;
      let remoteHash = null;
      if (row) {
        raw = await decryptData(session.key, row.iv, row.cipher);
        remoteData = raw && raw.ledger ? raw.ledger : raw;
        remoteHash = await ledgerHash(remoteData);
      }
      const localHashNow = await ledgerHash(M.Store.get());
      const localChanged = st.dirty
        || (st.lastHash ? localHashNow !== st.lastHash : (remoteData ? remoteHash !== localHashNow : true));

      if (row && remoteChanged) {
        if (localChanged) {
          const merged = mergeLedgers(M.Store.get(), remoteData);
          applyRemote({ ledger: merged, username: (raw && raw.username) || username, password: raw && raw.password, displayName: raw && raw.displayName }, username);
          baseline = M.Store.revision;
          await push(username);
          if (collisions.length) setTimeout(reviewConflicts, 600);
        } else if (isEmptyLedger(remoteData) && !isEmptyLedger(M.Store.get())) {
          markDirty(username);
          await push(username);
          status.lastSync = new Date().toISOString();
          if (status.state !== 'error') status.state = 'idle';
        } else {
          applyRemote(raw, username);
          baseline = M.Store.revision;
          setState(username, { lastSync: row.updated_at, dirty: false, lastCipher: row.cipher, lastHash: await ledgerHash(M.Store.get()) });
          status.lastSync = row.updated_at;
        }
        status.state = 'idle';
      } else if (localChanged || !row) {
        await push(username);
        status.state = 'idle';
      } else {
        setState(username, { lastSync: row.updated_at, dirty: false, lastCipher: row.cipher, lastHash: localHashNow });
        status.lastSync = row.updated_at;
        status.state = 'idle';
      }
      if (M.Store.revision !== baseline && session) {
        markDirty(username);
        schedulePush();
      }
      status.error = null;
      offlineNotified = false;
    } catch (error) {
      status.state = 'error';
      status.error = error.message;
      if (M.UI && M.UI.toast && navigator.onLine === false && !offlineNotified) {
        offlineNotified = true;
        M.UI.toast('Offline — changes will sync when you are back online', 'info');
      }
    } finally {
      inFlight = false;
      emit();
    }
    return { state: status.state };
  }

  /**
   * Marks sync state as dirty
   * @param {string} username - Username
   */
  function markDirty(username) { setState(username, { dirty: true }); }

  /**
   * Handles store changes
   */
  function onStoreChange() {
    if (suppress || !session) return;
    markDirty(session.username);
    schedulePush();
  }

  /**
   * Handles online event
   */
  function onOnline() { if (session) syncNow('auto'); }

  /**
   * Handles visibility change
   */
  function onVisible() { if (session && !document.hidden) syncNow('auto'); }

  /** @type {boolean} Resume listener bound */
  let resumeBound = false;

  /**
   * Binds Capacitor resume listener
   */
  function bindResume() {
    if (resumeBound) return;
    resumeBound = true;
    try {
      const cap = window.Capacitor;
      const appPlugin = cap && cap.Plugins && cap.Plugins.App;
      if (appPlugin && typeof appPlugin.addListener === 'function') {
        appPlugin.addListener('appStateChange', (state) => {
          if (state && state.isActive && session) syncNow('auto');
        });
      }
    } catch (e) { /* web only */ }
  }

  /**
   * Handles focus event
   */
  function onFocus() {
    if (!session || document.hidden) return;
    syncNow('auto');
  }

  /**
   * Schedules a push after debounce
   */
  function schedulePush() {
    if (dirtyScheduled) return;
    dirtyScheduled = true;
    setTimeout(() => { dirtyScheduled = false; if (session) syncNow('auto'); }, 1500);
  }

  /**
   * Starts sync engine for a user
   * @param {string} username - Username
   */
  function start(username) {
    stop();
    status.username = username;
    status.state = isConfigured() ? 'idle' : 'off';
    status.lastSync = stateFor(username).lastSync || null;
    if (!isConfigured()) { emit(); return; }
    unsubscribe = M.Store.subscribe(onStoreChange);
    timer = setInterval(() => {
      if (session) syncNow('auto');
    }, 60000);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    bindResume();
    emit();
    syncNow('auto');
  }

  /**
   * Stops sync engine
   */
  function stop() {
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    if (timer) { clearInterval(timer); timer = null; }
    window.removeEventListener('online', onOnline);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisible);
  }

  /* ------------------------------------------------------------------ auth */
  /**
   * Links device to cloud vault
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<{ok: boolean, reason?: string, message?: string, vault?: object, updatedAt?: string, cipher?: string}>} Login result
   */
  async function login(username, password) {
    if (!isConfigured()) return { ok: false, reason: 'not-configured' };
    let opened = null;
    let failure = 'bad-password';
    try {
      opened = await fetchWithSecrets(username, password);
    } catch (error) {
      const text = String((error && error.message) || '');
      const transport = /fetch|network|timeout|timed out|took too long|failed to fetch|loading|dns|offline|ECONN|ENOTFOUND|aborterror/i;
      failure = transport.test(text) ? 'unreachable' : 'bad-password';
      return { ok: false, reason: failure, message: text };
    }
    if (!opened || !opened.vault) {
      return { ok: false, reason: 'no-vault', message: 'No cloud account matches that username and password.' };
    }
    session = { username: String(username).trim().toLowerCase(), id: opened.id, key: opened.key, password: String(password) };
    status.state = 'idle';
    status.error = null;
    status.username = session.username;
    emit();
    return { ok: true, vault: opened.vault, updatedAt: opened.updatedAt || null, cipher: opened.cipher || null };
  }

  /**
   * Establishes a cloud session from credentials alone, without fetching.
   * The id/key derivation is purely local, so this also works offline;
   * the first sync afterwards reconciles with whatever is (or is not)
   * actually in the vault before anything is overwritten.
   */
  async function openLocalSession(username, password) {
    const name = String(username || '').trim().toLowerCase();
    const [id, key] = await Promise.all([vaultIdFor(name, password), deriveKey(name, password)]);
    session = { username: name, id, key, password: String(password) };
    status.state = 'idle';
    status.error = null;
    status.username = name;
    emit();
    return { ok: true, id };
  }

  /**
   * Guarantees a usable cloud session for these credentials, creating the
   * vault row when none exists yet. This is the sign-up (and healing) path:
   * login() alone can never create a vault, because it only succeeds when
   * a row already decrypts — a brand-new account therefore stayed local
   * forever and no other device could ever sign in to it.
   *
   * Safety: a row is only created when the fetch *definitively* found no
   * row for this username+password id. A decrypt failure (bad-password)
   * or an unreachable network never overwrites anything: unreachable
   * merely establishes the local session and lets the normal sync cycle
   * (fetch -> merge -> push) reconcile first.
   */
  async function ensureVaultSession(username, password) {
    if (!isConfigured()) return { ok: false, reason: 'not-configured' };
    const name = String(username || '').trim().toLowerCase();
    let opened = null;
    let failure = null;
    try {
      opened = await fetchWithSecrets(name, password);
    } catch (error) {
      const text = String((error && error.message) || '');
      const transport = /fetch|network|timeout|timed out|took too long|failed to fetch|loading|dns|offline|ECONN|ENOTFOUND|aborterror/i;
      failure = transport.test(text) ? 'unreachable' : 'bad-password';
    }
    if (opened && opened.vault) {
      session = { username: name, id: opened.id, key: opened.key, password: String(password) };
      status.state = 'idle';
      status.error = null;
      status.username = name;
      emit();
      return { ok: true, created: false, vault: opened.vault, cipher: opened.cipher || null };
    }
    if (opened && !opened.vault) {
      /* No row for this id: creating it cannot clobber anyone's vault. */
      await openLocalSession(name, password);
      try {
        await push(name);
        return { ok: true, created: true };
      } catch (e) {
        return { ok: true, created: false, offline: true };
      }
    }
    if (failure === 'unreachable') {
      await openLocalSession(name, password);
      return { ok: true, offline: true };
    }
    return { ok: false, reason: 'bad-password' };
  }

  /**
   * Signs out of cloud session
   */
  function signOutOfSession() {
    stop();
    session = null;
    status.state = 'off';
    status.username = null;
    status.lastSync = null;
    emit();
  }

  /**
   * Changes vault password (re-encrypts)
   * @param {string} username - Username
   * @param {string} oldPassword - Current password
   * @param {string} newPassword - New password
   * @returns {Promise<{ok: boolean, reason?: string, moved?: boolean}>} Result
   */
  async function changePassword(username, oldPassword, newPassword) {
    const opened = await fetchWithSecrets(username, oldPassword);
    if (!opened.vault) return { ok: false, reason: 'no vault' };
    const newId = await vaultIdFor(username, newPassword);
    const newKey = await deriveKey(username, newPassword);
    const moved = await upsertVault(newId, await encryptData(newKey, opened.vault));
    await deleteVault(opened.id);
    session = { username: String(username).trim().toLowerCase(), id: newId, key: newKey, password: String(newPassword) };
    if (moved && moved.cipher) setState(username, { lastCipher: moved.cipher, dirty: false });
    return { ok: true, moved: newId !== opened.id };
  }

  /**
   * Renames vault (re-keys with new username)
   * @param {string} newUsername - New username
   * @returns {Promise<{ok: boolean, reason?: string}>} Result
   */
  async function rekeyVault(newUsername) {
    if (!session) return { ok: false, reason: 'not-linked' };
    if (!session.password) return { ok: false, reason: 'password-required' };
    const name = String(newUsername).trim().toLowerCase();
    if (!name) return { ok: false, reason: 'bad-username' };
    const row = await fetchVault(session.id);
    if (!row) return { ok: false, reason: 'no-vault' };
    const payload = await decryptData(session.key, row.iv, row.cipher);
    if (payload && typeof payload === 'object') {
      payload.username = name;
      payload.updatedAt = new Date().toISOString();
    }
    const newId = await vaultIdFor(name, session.password);
    const newKey = await deriveKey(name, session.password);
    const written = await upsertVault(newId, await encryptData(newKey, payload));
    if (newId !== session.id) await deleteVault(session.id);
    session = { username: name, id: newId, key: newKey, password: session.password };
    if (written && written.cipher) setState(name, { lastCipher: written.cipher, dirty: false });
    status.username = name;
    emit();
    return { ok: true };
  }

  /**
   * Checks if vault exists for credentials
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<boolean>} True if vault exists
   */
  async function vaultExists(username, password) {
    try {
      const opened = await fetchWithSecrets(username, password);
      return !!opened.vault;
    } catch (e) {
      return false;
    }
  }

  /**
   * Deletes vault for credentials
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<boolean>} True on success
   */
  async function deleteVaultFor(username, password) {
    const id = await vaultIdFor(username, password);
    return deleteVault(id);
  }

  /**
   * Forces cloud copy onto device
   * @param {string} username - Username
   * @param {string} password - Password
   * @returns {Promise<{ok: boolean, reason?: string}>} Result
   */
  async function restoreFromCloud(username, password) {
    if (!isConfigured()) return { ok: false, reason: 'not-configured' };
    if (!session) return { ok: false, reason: 'not-linked' };
    const row = await fetchVault(session.id);
    if (!row) return { ok: false, reason: 'no vault' };
    const raw = await decryptData(session.key, row.iv, row.cipher);
    applyRemote(raw, username);
    setState(username, { lastSync: row.updated_at, dirty: false, lastCipher: row.cipher, lastHash: await ledgerHash(M.Store.get()) });
    status.lastSync = row.updated_at;
    status.state = 'idle';
    emit();
    return { ok: true };
  }

  /**
   * Gets backups for username
   * @param {string} username - Username
   * @returns {Array} Backup list
   */
  function backups(username) { return backupsFor(username); }

  /**
   * Restores a backup
   * @param {string} username - Username
   * @param {number} index - Backup index
   * @returns {boolean} True on success
   */
  function restoreBackup(username, index) {
    const list = backups(username);
    const entry = list[index];
    if (!entry) return false;
    suppress = true;
    try { M.Store.importData(entry.data); } finally { suppress = false; }
    setState(username, { dirty: true });
    if (M.UI && M.UI.refresh) M.UI.refresh();
    if (M.UI && M.UI.toast) M.UI.toast('Backup restored on this device');
    return true;
  }

  /* ------------------------------------------------------------------ setup */
  /**
   * Connects to cloud backend
   * @param {string} url - Supabase URL
   * @param {string} anonKey - Publishable key
   * @returns {Promise<object>} Updated config
   */
  async function connect(url, anonKey) {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\//i.test(clean)) throw new Error('The cloud address must start with https://');
    if (!anonKey || String(anonKey).trim().length < 20) throw new Error('Paste the publishable (anon) key too.');
    return saveConfig({ url: clean, anonKey: String(anonKey).trim(), enabled: true });
  }

  /**
   * Tests cloud connection
   * @param {string} url - Supabase URL
   * @param {string} anonKey - Publishable key
   * @returns {Promise<{ok: boolean, message?: string}>} Test result
   */
  async function testConnection(url, anonKey) {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\//i.test(clean)) return { ok: false, message: 'The cloud address must start with https://' };
    try {
      const res = await fetch(`${clean}/rest/v1/${TABLE}?select=id&limit=1`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      });
      if (res.ok) return { ok: true };
      return { ok: false, message: describe(res) };
    } catch (e) {
      return { ok: false, message: `Could not reach that address. ${e.message}` };
    }
  }

  /**
   * Disconnects cloud sync
   */
  function disconnect() {
    saveConfig({ enabled: false });
    stop();
    status.state = 'off';
    status.lastSync = null;
    emit();
  }

  /**
   * Adopts remote username change
   * @param {string} newUsername - New username
   */
  function adoptRemoteUsernameHelper(newUsername) {
    if (M.Auth && M.Auth.adoptRemoteAccount) M.Auth.adoptRemoteAccount({ username: newUsername });
  }

  /**
   * Gets pending conflicts
   * @returns {Array} Conflict list
   */
  function conflicts() { return collisions.slice(); }

  /**
   * Resolves a conflict
   * @param {string} list - List name
   * @param {string} id - Record ID
   * @param {string} which - 'local' or 'remote'
   * @returns {boolean} True on success
   */
  function resolveConflict(list, id, which) {
    const hit = collisions.find((c) => c.list === list && c.id === id);
    if (!hit) return false;
    const chosen = which === 'local' ? hit.local : hit.remote;
    M.Store.commit((st) => {
      const rows = Array.isArray(st[list]) ? st[list] : [];
      const at = rows.findIndex((r) => r && r.id === id);
      if (at >= 0) rows[at] = chosen; else rows.push(chosen);
    });
    collisions = collisions.filter((c) => !(c.list === list && c.id === id));
    markDirty(session ? session.username : '');
    schedulePush();
    return true;
  }

  /**
   * Shows conflict resolution modal
   * @returns {boolean} True if shown
   */
  function reviewConflicts() {
    if (!collisions.length || !M.UI || !M.UI.openModal) return false;
    const U = M.U;
    const say = (name) => `${String(name || 'entry').replace(/-/g, ' ')}`;
    const list = (c) => {
      const a = c.local, b = c.remote;
      const amount = (r) => U.fmtMoney(r.amount != null ? r.amount : (r.balance != null ? r.balance : r.value));
      return `<tr>
        <td><div class="cell-main">${say(c.id)}</div><div class="cell-sub">${U.esc(c.list)}</div></td>
        <td class="num">${amount(a)}<div class="cell-sub">${a.date || ''}</div></td>
        <td class="num">${amount(b)}<div class="cell-sub">${b.date || ''}</div></td>
        <td><button class="btn ghost sm" data-action="conflict-local" data-list="${c.list}" data-id="${c.id}">This device</button>
            <button class="btn ghost sm" data-action="conflict-remote" data-list="${c.list}" data-id="${c.id}">Other device</button></td>
      </tr>`;
    };
    M.UI.openModal({
      title: `${collisions.length} record${collisions.length === 1 ? '' : 's'} changed on both devices`,
      sub: 'Both sides moved since the last sync, so neither is simply newer.',
      size: 'modal-lg',
      body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Record</th><th class="num">This device</th><th class="num">Other device</th><th>Keep</th></tr></thead>
          <tbody>${collisions.map(list).join('')}</tbody>
        </table></div>
        <p class="form-note">The other device's copy is in use until you say otherwise. Nothing is lost either way.</p>`,
      onMount(modal) {
        M.UI.action('conflict-local', (el) => { M.Sync.resolveConflict(el.dataset.list, el.dataset.id, 'local'); M.UI.closeModal(); M.UI.toast('Kept this device version'); reviewConflicts(); });
        M.UI.action('conflict-remote', (el) => { M.Sync.resolveConflict(el.dataset.list, el.dataset.id, 'remote'); M.UI.closeModal(); M.UI.toast('Kept the other device version'); reviewConflicts(); });
      },
    });
    return true;
  }

  /* ------------------------------------------------- recovery-code pointer
     A second, independent way back in if the password is forgotten. The
     row lives beside the vaults under an id derived from the username
     alone, and its cipher is the account password encrypted under a key
     derived from the user's one-time recovery code (derived in auth.js).
     Knowing a username gets you the ciphertext and nothing else; the code
     has 120 bits of entropy behind a 250k-round PBKDF2, so guessing it
     offline is not a practical attack. */
  async function recoveryRowId(username) {
    const digest = await sha256(`moneta:recovery:v1:${String(username || '').trim().toLowerCase()}`);
    return 'rec:' + toHex(digest).slice(0, 48);
  }
  async function putRecoveryRow(username, payload) {
    if (!isConfigured()) throw new Error('Cloud sync is not set up on this device.');
    const id = await recoveryRowId(username);
    const row = await upsertVault(id, payload);
    return !!row;
  }
  async function getRecoveryRow(username) {
    if (!isConfigured()) return null;
    const id = await recoveryRowId(username);
    return fetchVault(id);
  }
  async function deleteRecoveryRow(username) {
    if (!isConfigured()) return false;
    try { return await deleteVault(await recoveryRowId(username)); } catch (e) { return false; }
  }

  M.Sync = {
    config, saveConfig, isConfigured, testConnection, connect, disconnect,
    login, signOutOfSession, changePassword, vaultExists, deleteVaultFor, rekeyVault,
    openLocalSession, ensureVaultSession,
    putRecoveryRow, getRecoveryRow, deleteRecoveryRow, recoveryRowId,
    restoreFromCloud, restoreBackup,
    stateFor: stateFor, setState: setState,
    syncNow, start, stop, push,
    applyRemote, keepBackup, backups,
    adoptRemoteUsername: adoptRemoteUsernameHelper,
    conflicts, resolveConflict, reviewConflicts,
    lastSyncFor(username) { return stateFor(username).lastSync || null; },
    onStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); },
    status,
    setSession(s) { session = s; },
    /**
     * The live vault session, for a caller that needs to know whether this
     * device is linked — read through an accessor, because the session itself
     * is a private binding, not a property.
     */
    ledgerHash,
    currentSession() { return session ? {
      username: session.username,
      id: session.id,
      key: session.key,
      password: session.password,
    } : null; },
    get session() { return session; },
    _internals: { vaultIdFor, deriveKey, encryptData, decryptData, sha256, bytesToB64, b64ToBytes },
  };
})(window.M);