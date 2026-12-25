/* Moneta — the walkthrough.

   A first-time account has to be told where things are, or the first ten
   minutes are guesswork. This is six cards that point at the real pages, in
   the reader's own language, skippable, and re-openable from Settings so a
   newcomer can always come back to it. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const KEY = 'moneta.walkthrough.v1';

  /* Where each step lives, so it can go there on its own. */
  const STEPS = [
    {
      id: 'welcome', route: 'dashboard', icon: 'sparkles',
      title: 'Welcome to Moneta', body: 'A personal finance tracker that fills itself in as you add entries. This quick tour shows the five places everything lives. Skip it any time.',
    },
    {
      id: 'today', route: 'dashboard', icon: 'dashboard',
      title: 'Today', body: 'Your day at a glance: what came in this month, what went out, what you have kept, and anything overdue. The card at the top is your savings goal.',
    },
    {
      id: 'flow', route: 'flow', icon: 'flow',
      title: 'Money flow', body: 'The answer to "where did my money go": money in, money out, and what you kept — ranked by what it cost you. Nothing to maintain here.',
    },
    {
      id: 'in-out', route: 'income', icon: 'income',
      title: 'Money in and money out', body: 'Every entry lives here. Money in is what you earn; money out is what you spend. Pick a category, an account, and a currency — the rest of the app fills itself from these.',
    },
    {
      id: 'worth', route: 'savings', icon: 'savings',
      title: 'Savings, assets and loans', body: 'What you kept, what you own, and who owes whom. A savings goal counts only what you kept — assets are net worth, not progress.',
    },
    {
      id: 'find', route: 'dashboard', icon: 'search',
      title: 'Find anything', body: 'Press Ctrl+K anywhere (or the magnifier in the top bar) to search every entry, person, category and project at once, and to run things like "export workbook" or "convert currency".',
    },
  ];

  function seen() {
    try { return localStorage.getItem(KEY) === 'done'; } catch (e) { return false; }
  }
  function markDone() { try { localStorage.setItem(KEY, 'done'); } catch (e) { /* private mode */ } }
  function reset() { try { localStorage.removeItem(KEY); } catch (e) { /* private mode */ } }

  let step = 0;

  function show() {
    if (!M.UI || !M.UI.openModal || step >= STEPS.length) return;
    const s = STEPS[step];
    M.UI.openModal({
      title: s.title,
      sub: `Step ${step + 1} of ${STEPS.length}`,
      size: 'modal-sm',
      className: 'walkthrough-modal',
      body: `<div class="walk-hero">${M.Icon(s.icon, 30)}</div>
        <p class="walk-body">${U.esc(s.body)}</p>
        <p class="form-note">You can reopen this tour any time from Settings → Walkthrough.</p>`,
      footer: `<button class="btn ghost sm" data-action="walk-skip">Skip tour</button>
        <span class="toolbar-spacer"></span>
        ${step > 0 ? `<button class="btn ghost sm" data-action="walk-back">Back</button>` : ''}
        <button class="btn primary sm" data-action="walk-next">${step === STEPS.length - 1 ? 'Start using Moneta' : 'Show me this page'}</button>`,
      onMount(modal) {
        M.UI.action('walk-skip', () => { markDone(); M.UI.closeModal(); });
        M.UI.action('walk-back', () => { step = Math.max(0, step - 1); M.UI.closeModal(); show(); });
        M.UI.action('walk-next', () => {
          const route = s.route;
          const last = step === STEPS.length - 1;
          if (last) { markDone(); M.UI.closeModal(); return; }
          M.UI.closeModal();
          if (route) M.UI.go(route);
          step += 1;
          /* Give the page a moment to paint, so the point lands on the page
             the step is describing. */
          setTimeout(show, 450);
        });
      },
    });
  }

  function start() {
    if (seen()) return false;
    step = 0;
    show();
    return true;
  }

  M.Walkthrough = { start, show, reset, STEPS, seen, markDone };
  M.UI && M.UI.action && M.UI.action('walkthrough-open', () => { step = 0; show(); });
})(window.M);