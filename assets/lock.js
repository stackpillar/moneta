/**
 * Moneta — the idle lock
 * @module lock
 * @description Locks the screen after a stretch of no activity, then signs out
 *
 * Two stages, by design: idle for `after` minutes brings up the lock screen
 * (quick password/fingerprint unlock, session intact), and the lock screen
 * itself stays up for a further `grace` minutes of easy return — after
 * which the session ends properly and you are back at the normal login.
 *
 * This is a screen lock, not encryption: the ledger is already on this device
 * and already readable by whoever holds it. What it stops is a walk-away
 * leaving the books open on the desk, or a shared laptop showing salaries to
 * the next person who sits down.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /** @constant {string} KEY - LocalStorage key for lock settings */
  const KEY = 'moneta.lock.v1';
  /** @constant {object} DEFAULTS - Lock after 3 idle minutes; the lock screen then stays for 10 more before signing out */
  const DEFAULTS = { after: 3, grace: 10, onHide: false };
  /** @constant {number} POLL_MS - How often idleness is checked */
  const POLL_MS = 2000;
  /** @constant {number} WARN_MS - How long before the lock the warning shows */
  const WARN_MS = 30000;
  /** @constant {number} WARN_REPEAT_MS - Warning banner refresh cadence */
  const WARN_REPEAT_MS = 1000;

  const say = (s) => (M.I18n && M.I18n.say) ? M.I18n.say(s) : s;

  /** @type {number|null} Idle poll timer */
  let timer = null;
  /** @type {boolean} Whether the overlay is up */
  let locked = false;
  /** @type {number} When the overlay went up (the grace clock starts here) */
  let lockedAt = 0;
  /** @type {boolean} Whether a full sign-out is already running */
  let signingOut = false;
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
   * Records activity. Activity *on* the lock screen deliberately does not
   * count: typing your password into it must not extend the grace window.
   */
  function touch() {
    if (locked || signingOut) return;
    lastActive = Date.now();
    hideWarn();
  }

  /**
   * Starts or stops the idle poll to match the settings
   */
  function arm() {
    if (timer) { clearInterval(timer); timer = null; }
    if (!(Number(settings().after) > 0) && !locked) { hideWarn(); return; }
    timer = setInterval(check, POLL_MS);
  }

  function graceMs() {
    const g = Number(settings().grace);
    return (Number.isFinite(g) && g >= 0) ? g * 60000 : DEFAULTS.grace * 60000;
  }

  /**
   * The two-stage idle flow:
   *   stage 1 — `after` idle minutes: the lock screen goes up (session
   *             intact, quick unlock by password or fingerprint);
   *   stage 2 — `grace` further minutes on that screen: the session ends
   *             and you are returned to the normal login screen.
   * A grace of 0 skips stage 1 entirely (straight to sign-out).
   */
  function check() {
    if (signingOut) return;
    const st = settings();
    const after = Number(st.after) || 0;
    if (!M.Auth || !M.Auth.current()) {
      hideWarn();
      if (locked) { locked = false; lockedAt = 0; const r = document.getElementById('lockRoot'); if (r) r.innerHTML = ''; }
      return;
    }
    if (locked) {
      const grace = graceMs();
      if (grace <= 0) { signOut(); return; }
      const left = grace - (Date.now() - lockedAt);
      if (left <= 0) { signOut(); return; }
      paintLockCountdown(left);
      return;
    }
    if (!after) { hideWarn(); return; }
    const remaining = after * 60000 - (Date.now() - lastActive);
    if (remaining <= 0) {
      hideWarn();
      if (graceMs() <= 0) signOut();
      else lock();
      return;
    }
    /* The last half-minute gets a warning rather than a surprise. */
    if (remaining <= WARN_MS) showWarn(Math.ceil(remaining / 1000));
    else hideWarn();
  }

  function paintLockCountdown(leftMs) {
    const el = document.getElementById('lockCountdown');
    if (!el) return;
    const secs = Math.max(0, Math.ceil(leftMs / 1000));
    const mins = Math.floor(secs / 60);
    const text = mins >= 1
      ? say(`You'll be signed out in ${mins} minute${mins === 1 ? '' : 's'} unless you unlock.`)
      : say(`You'll be signed out in ${secs} seconds unless you unlock.`);
    if (el.textContent !== text) el.textContent = text;
  }

  /** Fully signs out through the shared Auth path (session cleared). */
  async function signOut() {
    if (signingOut) return;
    signingOut = true;
    locked = false;
    lockedAt = 0;
    hideWarn();
    const r = document.getElementById('lockRoot');
    if (r) r.innerHTML = '';
    try {
      if (M.Auth && M.Auth.signOut) await M.Auth.signOut();
    } catch (e) {
      /* signOut renders the login screen itself; a failure there still
         leaves the session cleared by signOut's own teardown. */
      console.warn('idle sign-out failed', e);
    } finally {
      signingOut = false;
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
    const full = seconds >= 30
      ? `Moneta locks in ${seconds} seconds — Still using Moneta?`
      : `Moneta locks in ${seconds} seconds — Locking...`;
    text.textContent = say(full);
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
    if (locked || signingOut || !M.Auth || !M.Auth.current()) return;
    hideWarn();
    locked = true;
    lockedAt = Date.now();
    arm(); /* guarantee the grace poll runs even if `after` is 0 */
    const I = M.Icon || (() => '');
    const accountId = M.Biometric && M.Biometric.accountIdByUsername
      ? M.Biometric.accountIdByUsername(M.Auth.current()) : null;
    root().innerHTML = `
      <div class="lock-screen" role="dialog" aria-modal="true" aria-label="Moneta is locked">
        <div class="lock-card">
          <span class="lock-icon">${I('lock', 26)}</span>
          <h2>Moneta is locked</h2>
          <p>It locked itself after a stretch of no activity.</p>
          <p class="lock-countdown" id="lockCountdown"></p>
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
    document.getElementById('lockSignout').addEventListener('click', () => { signOut(); });
    paintLockCountdown(graceMs());
  }

  /**
   * Takes the lock screen down
   */
  function unlock() {
    locked = false;
    lockedAt = 0;
    lastActive = Date.now();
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
