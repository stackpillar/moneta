/**
 * Moneta — the idle lock
 * @module lock
 * @description Locks the screen after a stretch of no activity
 *
 * This is a screen lock, not encryption: the ledger is already on this device
 * and already readable by whoever holds it. What it stops is a walk-away
 * leaving the books open on the desk, or a shared laptop showing salaries to
 * the next person who sits down. It never touches the vault or the session.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /** @constant {string} KEY - LocalStorage key for lock settings */
  const KEY = 'moneta.lock.v1';
  /** @constant {object} DEFAULTS - Sign out after 3 minutes idle by default */
  const DEFAULTS = { after: 3, onHide: false };
  /** @constant {number} POLL_MS - How often idleness is checked */
  const POLL_MS = 5000;
  /** @constant {number} WARN_MS - How long before sign-out the warning shows */
  const WARN_MS = 30000;
  /** @constant {number} WARN_REPEAT_MS - Warning banner refresh cadence */
  const WARN_REPEAT_MS = 1000;

  /** @type {number|null} Idle poll timer */
  let timer = null;
  /** @type {boolean} Whether the overlay is up */
  let locked = false;
  /** @type {number} Last activity timestamp */
  let lastActive = Date.now();
  /** @type {boolean} Activity listeners bound */
  let bound = false;

  /**
   * Gets lock settings
   * @returns {{after: number}} Settings, `after` in minutes (0 = off)
   */
  function settings() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }

  /**
   * Saves lock settings and re-arms the timer
   * @param {object} patch - Settings to change
   * @returns {{after: number}} Updated settings
   */
  function save(patch) {
    const next = Object.assign(settings(), patch);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
    arm();
    return next;
  }

  /**
   * Records activity
   */
  function touch() { lastActive = Date.now(); hideWarn(); }

  /**
   * Starts or stops the idle poll to match the settings
   */
  function arm() {
    if (timer) { clearInterval(timer); timer = null; }
    if (!(Number(settings().after) > 0)) { hideWarn(); return; }
    timer = setInterval(check, POLL_MS);
  }

  /**
   * Signs the user fully out (back to the login screen) once the idle
   * window passes — the lock screen is just the visual halfway house;
   * after the timeout the session itself ends. The password field stays
   * as the primary path; fingerprint is offered where set up.
   */
  function check() {
    const after = Number(settings().after) || 0;
    if (!after || locked) { hideWarn(); return; }
    if (!M.Auth || !M.Auth.current()) { hideWarn(); return; }
    const remaining = after * 60000 - (Date.now() - lastActive);
    if (remaining <= 0) {
      hideWarn();
      signOut();
      return;
    }
    /* The last half-minute gets a warning rather than a surprise. */
    if (remaining <= WARN_MS) showWarn(Math.ceil(remaining / 1000));
    else hideWarn();
  }

  /** Fully signs out through the shared Auth path (session cleared). */
  async function signOut() {
    if (locked) return; /* already signing out via the lock screen */
    locked = true;
    hideWarn();
    try {
      if (M.Auth && M.Auth.signOut) await M.Auth.signOut();
    } catch (e) {
      /* signOut renders the login screen itself; a failure there still
         leaves the session cleared by signOut's own teardown. */
      console.warn('idle sign-out failed', e);
    } finally {
      locked = false;
    }
  }

  /**
   * Gets (or creates) the overlay root
   * @returns {HTMLElement} Overlay root
   */
  function root() {
    let el = document.getElementById('lockRoot');
    if (!el) { el = document.createElement('div'); el.id = 'lockRoot'; document.body.appendChild(el); }
    return el;
  }

  /**
   * Gets (or creates) the warning root
   * @returns {HTMLElement} Warning root
   */
  function warnRoot() {
    let el = document.getElementById('lockWarnRoot');
    if (!el) { el = document.createElement('div'); el.id = 'lockWarnRoot'; document.body.appendChild(el); }
    return el;
  }

  /**
   * Shows the about-to-lock banner, or refreshes its countdown
   * @param {number} seconds - Seconds left before the lock
   */
  function showWarn(seconds) {
    const rootEl = warnRoot();
    let text = rootEl.querySelector('.lock-warn-text');
    if (!text) {
      rootEl.innerHTML = `
        <div class="lock-warn" role="alert">
          <span class="lock-warn-text"></span>
          <button type="button" class="btn primary sm" id="lockWarnStay">Stay signed in</button>
        </div>`;
      text = rootEl.querySelector('.lock-warn-text');
      const stay = rootEl.querySelector('#lockWarnStay');
      if (stay) stay.addEventListener('click', () => touch());
    }
    const msg = seconds >= 30 ? 'Still using Moneta?' : 'Signing out...';
    text.textContent = `Session expires in ${seconds} seconds — ${msg}`;
  }

  /**
   * Takes the warning banner down
   */
  function hideWarn() {
    const el = document.getElementById('lockWarnRoot');
    if (el) el.remove();
  }

  /**
   * Puts the lock screen up
   */
  function lock() {
    if (locked || !M.Auth || !M.Auth.current()) return;
    hideWarn();
    locked = true;
    const I = M.Icon || (() => '');
    const accountId = M.Biometric && M.Biometric.accountIdByUsername
      ? M.Biometric.accountIdByUsername(M.Auth.current()) : null;
    root().innerHTML = `
      <div class="lock-screen" role="dialog" aria-modal="true" aria-label="Moneta is locked">
        <div class="lock-card">
          <span class="lock-icon">${I('lock', 26)}</span>
          <h2>Moneta is locked</h2>
          <p>It locked itself after a stretch of no activity.</p>
          <form id="lockForm" class="lock-form" autocomplete="off">
            <input class="input" id="lockPassword" type="password" placeholder="Your password" autocomplete="current-password">
            <button class="btn primary" type="submit">Unlock</button>
          </form>
          ${accountId ? `<button type="button" class="btn ghost lock-bio" id="lockBio">${I('fingerprint', 16)} Use fingerprint</button>` : ''}
          <p class="lock-error" id="lockError" hidden></p>
          <button type="button" class="lock-signout" id="lockSignout">Sign out instead</button>
        </div>
      </div>`;
    const input = document.getElementById('lockPassword');
    if (input) setTimeout(() => { try { input.focus(); } catch (e) { /* ignore */ } }, 60);
    const error = (msg) => {
      const box = document.getElementById('lockError');
      if (!box) return;
      box.textContent = msg;
      box.hidden = !msg;
    };
    document.getElementById('lockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = document.getElementById('lockPassword').value;
      if (!value) return;
      if (await M.Auth.checkPassword(value)) { unlock(); return; }
      error(M.I18n && M.I18n.say ? M.I18n.say('That password does not match.') : 'That password does not match.');
    });
    const bio = document.getElementById('lockBio');
    if (bio) bio.addEventListener('click', async () => {
      if (bio.disabled) return;
      bio.disabled = true;
      try {
        const ok = await M.Biometric.verifyFor(accountId);
        if (ok) unlock();
        else error(M.I18n && M.I18n.say ? M.I18n.say('The fingerprint was not accepted.') : 'The fingerprint was not accepted.');
      } catch (err) {
        error(String((err && err.message) || err));
      } finally {
        bio.disabled = false;
      }
    });
    document.getElementById('lockSignout').addEventListener('click', () => {
      unlock();
      if (M.Auth && M.Auth.signOut) M.Auth.signOut();
    });
  }

  /**
   * Takes the lock screen down
   */
  function unlock() {
    locked = false;
    touch();
    hideWarn();
    root().innerHTML = '';
  }

  /**
   * Starts the idle watcher (called once at boot)
   */
  function init() {
    if (!bound) {
      bound = true;
      ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((name) => {
        document.addEventListener(name, touch, { passive: true, capture: true });
      });
      /* Ctrl+Shift+L locks on demand, for the walk-away that cannot wait for
         the idle timer. Signed in and not already locked, or it does nothing. */
      document.addEventListener('keydown', (e) => {
        if (!e.ctrlKey || !e.shiftKey || e.key.toLowerCase() !== 'l') return;
        if (locked || !M.Auth || !M.Auth.current()) return;
        e.preventDefault();
        lock();
      });
      /* A window that is minimised or switched away from is the commonest
         walk-away of all: cover the books the moment it is hidden, if asked. */
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && settings().onHide) lock();
      });
    }
    touch();
    arm();
  }

  /**
   * Whether the lock screen is currently up
   * @returns {boolean} True while locked
   */
  function isLocked() { return locked; }

  M.Lock = { init, lock, unlock, isLocked, settings, save, signOut, DEFAULTS };
})(window.M);
