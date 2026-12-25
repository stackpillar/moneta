/* Moneta — hiding the numbers.

   A money app is often open in public. One tap replaces every amount on screen
   with a soft blur, so balances and totals are no longer readable over a
   shoulder. The data is untouched — it is a mask, not a deletion — and the
   choice is remembered on this device. */
window.M = window.M || {};
(function (M) {
  'use strict';

  const KEY = 'moneta.mask.v1';
  let masked = false;
  let listeners = new Set();

  function read() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function write(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* private mode */ } }

  function apply(state) {
    masked = state;
    const root = document.documentElement;
    if (state) root.setAttribute('data-mask', '1');
    else root.removeAttribute('data-mask');
    listeners.forEach((fn) => { try { fn(masked); } catch (e) {} });
    /* Keep the button's own label honest. */
    const btn = document.getElementById('maskToggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(state));
      btn.title = state ? 'Show amounts' : 'Hide amounts';
      btn.innerHTML = state ? M.Icon('eye', 17) : M.Icon('eyeOff', 17);
    }
  }

  function isMasked() { return masked; }

  function toggle() { write(!masked); apply(!masked); return masked; }

  /* Paint the saved state before the first paint, like the theme does. */
  function init() {
    apply(read());
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'h' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (document.activeElement || {}).tagName || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      e.preventDefault();
      toggle();
    });
  }

  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  M.Privacy = { init, toggle, isMasked, onChange };
})(window.M);