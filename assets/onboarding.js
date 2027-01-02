/* Moneta — first-run setup for a fresh account.
   Every new account starts with sensible starter lists, so the forms already
   work. This walks the owner through checking them, adding their own, and
   removing what does not apply — everything they change is remembered and
   reused in every dropdown. Skippable, and re-openable from Settings. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  const STEPS = [
    {
      key: 'about',
      title: 'Set up your workspace',
      sub: 'A few details so the dashboard greets you properly. You can change all of this later.',
    },
    {
      key: 'accounts',
      title: 'Where does your money sit?',
      sub: 'Moneta starts with the usual ones — M-Pesa, cash, a bank account. Keep the ones you use, add your own, or delete what does not apply.',
    },
    {
      key: 'sources',
      title: 'Where does income come from?',
      sub: 'Salary, business, freelance and the rest are already listed. These become the choices on every income entry.',
    },
    {
      key: 'categories',
      title: 'What do you spend on?',
      sub: 'A full starter set is in place — rent, food, transport, family support and more, each inside a group. Delete what you never use and add your own.',
    },
    {
      key: 'goal',
      title: 'Your target',
      sub: 'A savings goal and monthly essentials make the dashboard cards meaningful. The goal counts what you actually keep — assets count towards net worth instead.',
    },
    {
      key: 'flow',
      title: 'Where your money goes',
      sub: 'The page this app was really built for. Open it any time from the menu.',
    },
  ];

  let step = 0;

  /* Chips with a remove control, so starter lists can be pruned right here. */
  function chips(name) {
    const list = S.get().config[name] || [];
    if (!list.length) return '<span class="muted small">Nothing yet — add one below.</span>';
    return list.map((v) => `<span class="chip">${U.esc(v)}
      <button type="button" class="chip-x" data-onb-remove="${name}" data-value="${U.esc(v)}" title="Remove ${U.esc(v)}">${M.Icon('close', 12)}</button>
    </span>`).join('');
  }

  function categoryChips() {
    const list = S.get().config.categories || [];
    if (!list.length) return '<span class="muted small">Nothing yet — add one below.</span>';
    return list.map((c) => `<span class="chip">${U.esc(c.name)}<span class="chip-sub">${U.esc(c.group)}</span>
      <button type="button" class="chip-x" data-onb-remove="category" data-value="${U.esc(c.name)}" title="Remove ${U.esc(c.name)}">${M.Icon('close', 12)}</button>
    </span>`).join('');
  }

  function stepBody(key) {
    const s = S.get();
    if (key === 'about') {
      /* No defaults. A country that is already filled in from the device is
         offered as a suggestion the reader can change, but nothing is picked
         for them — a money app that guesses at your money has already failed.
         A brand-new account starts unset, so the three are blank here. */
      const isNew = !s.config.setupDone && !(s.income || []).length && !(s.spending || []).length;
      const guess = M.Countries.guess();
      const country = isNew ? '' : (s.config.country || '');
      const currency = isNew ? '' : (s.config.currency || '');
      /* The name from the sign-up screen follows the reader in here —
         pre-filled, never re-asked from blank. */
      const accountName = (M.Auth && M.Auth.accountDisplayName) ? M.Auth.accountDisplayName() : '';
      const nameVal = (s.config.name || '').trim() || accountName;
      return `<form id="onbForm" class="form-grid" novalidate>
        <div class="field"><label>Your name</label><input class="input" name="name" value="${U.esc(nameVal)}" placeholder="e.g. Alex"></div>
        <div class="field"><label>Language</label>
          <select class="input" name="language" id="onbLanguage">
            <option value=""${s.config.language ? '' : ' selected'}>Choose your language…</option>
            ${M.I18n.options(isNew ? '' : (s.config.language || ''))}
          </select>
          <span class="hint">Every word in the app follows this. Independent of country — choose whichever you read.</span></div>
        <div class="field"><label>Country</label>
          <select class="input" name="country" id="onbCountry">
            <option value=""${country ? '' : ' selected'}>Choose your country…</option>
            ${M.Countries.options(country)}
          </select>
          <span class="hint">${guess && !country ? `Your device suggests <strong>${U.esc((M.Countries.findCountry(guess) || {}).name || '')}</strong> — pick it or choose another. ` : ''}Sets your currency.</span></div>
        <div class="field"><label>Currency</label>
          <select class="input" name="currency" id="onbCurrency">
            <option value=""${currency ? '' : ' selected'}>Choose your currency…</option>
            ${M.Currency.options(currency)}
          </select>
          <span class="hint">What you type is stored in exactly this. Change it later and old entries convert.</span></div>
        <div class="field"><label>Tracking starts on</label><input class="input" type="date" name="trackingStart" value="${U.esc(s.config.trackingStart || U.todayISO())}"></div>
        <div class="field"><label>Grace days for late borrowers</label><input class="input" type="number" name="graceDays" min="0" max="60" value="${Number(s.config.graceDays) || 3}"></div>
      </form>`;
    }
    if (key === 'accounts') {
      return `<div class="chip-list">${chips('accounts')}</div>
        <form class="inline-form" id="onbForm"><input class="input" name="value" placeholder="e.g. M-Pesa, Equity bank, Cash" autocomplete="off"><button class="btn ghost sm" type="submit">${M.Icon('plus', 14)} Add</button></form>`;
    }
    if (key === 'sources') {
      return `<div class="chip-list">${chips('incomeSources')}</div>
        <form class="inline-form" id="onbForm"><input class="input" name="value" placeholder="e.g. Salary, Freelance" autocomplete="off"><button class="btn ghost sm" type="submit">${M.Icon('plus', 14)} Add</button></form>`;
    }
    if (key === 'categories') {
      return `<div class="chip-list">${categoryChips()}</div>
        <form class="form-grid" id="onbForm">
          <div class="field"><label>Category</label><input class="input" name="name" placeholder="e.g. Rent, Transport" autocomplete="off"></div>
          <div class="field"><label>Group</label><input class="input" name="group" list="onbGroups" placeholder="e.g. Bills & fees" autocomplete="off">
            <datalist id="onbGroups">${S.get().config.groups.map((g) => `<option value="${U.esc(g)}">`).join('')}</datalist></div>
          <div class="field full"><label class="checkline"><input type="checkbox" name="asset"> Count anything in this category as an asset I own</label></div>
          <div class="form-actions full"><button class="btn ghost sm" type="submit">${M.Icon('plus', 14)} Add category</button></div>
        </form>`;
    }
    if (key === 'goal') {
      return `<form id="onbForm" class="form-grid" novalidate>
      <div class="field"><label>Savings goal</label><input class="input" type="number" name="goal" min="0" step="1000" value="${Number(s.config.goal) || ''}" placeholder="Optional"><span class="hint">Counts savings only — assets are net worth, not goal progress.</span></div>
      <div class="field"><label>Monthly essentials</label><input class="input" type="number" name="essentials" min="0" step="100" value="${Number(s.config.essentials) || ''}" placeholder="Rent, food, fees"></div>
    </form>`;
    }
    if (key === 'flow') {
      /* No form: this step explains rather than asks. */
      return `<div class="onb-flow">
        <p class="onb-flow-lead">Earning well and still wondering where it went is the most common money problem there is. This page is the answer.</p>
        <div class="onb-flow-row"><span class="onb-flow-dot in"></span><div><strong>Money in</strong><small>Everything you earned in the period.</small></div></div>
        <div class="onb-flow-row"><span class="onb-flow-dot out"></span><div><strong>Money out</strong><small>Everything you spent, ranked by what it cost you.</small></div></div>
        <div class="onb-flow-row"><span class="onb-flow-dot kept"></span><div><strong>Kept</strong><small>The part still yours — and the only number a savings goal should be measured on.</small></div></div>
        <p class="form-note">It fills itself from the entries you make. There is nothing to maintain.</p>
      </div>`;
    }
  }

  function footer(key) {
    const last = STEPS[step].key === 'flow';
    return `<div class="onb-dots">${STEPS.map((s, i) => `<span class="${i === step ? 'on' : ''}"></span>`).join('')}</div>
      <div class="onb-actions">
        <button class="btn ghost sm" data-action="onboarding-skip">Skip for now</button>
        <button class="btn ghost sm" data-action="onboarding-back"${step === 0 ? ' disabled' : ''}>Back</button>
        <button class="btn primary sm" data-action="onboarding-next" data-last="${last ? '1' : ''}">${last ? 'Finish' : 'Next'}</button>
      </div>`;
  }

  function show() {
    const s = STEPS[step];
    M.UI.openModal({
      title: s.title,
      sub: s.sub,
      size: 'modal-sm',
      className: 'onboarding-modal',
      body: `<div class="onb-step">Step ${step + 1} of ${STEPS.length}</div>${stepBody(s.key)}`,
      footer: footer(s.key),
      onMount(modal) {
        bindRemove(modal);
        const form = modal.querySelector('#onbForm');
        /* A country pick updates the currency line as you go. The field is a
           select on the first step, so it is found by name, not by tag. */
        const country = modal.querySelector('#onbCountry');
        const currency = modal.querySelector('[name="currency"]');
        if (country && currency) {
          country.addEventListener('change', () => {
            const fund = M.Countries.currencyFor(country.value);
            if (fund) currency.value = fund.code;
          });
        }
        /* One submit path, shared with the footer's Next button: a second copy
           here is how the reader's language and country choices used to be
           silently dropped - the footer called the other one. */
        if (form) form.addEventListener('submit', handleSubmit);
      },
    });
    renderFooter();
  }

  function redraw(modal) {
    const body = modal.querySelector('.modal-body');
    if (!body) return;
    const s = STEPS[step];
    body.innerHTML = `<div class="onb-step">Step ${step + 1} of ${STEPS.length}</div>` + stepBody(s.key);
    const form = body.querySelector('#onbForm');
    if (form) form.addEventListener('submit', handleSubmit);
    bindRemove(modal);
    const foot = modal.querySelector('.onb-foot');
    if (foot) foot.innerHTML = footer(s.key);
    bindFooter(modal);
  }

  /* Removing a starter entry is a first-class action, so onboarding can prune any
     list down to exactly what the owner uses. */
  function bindRemove(modal) {
    modal.querySelectorAll('[data-onb-remove]').forEach((button) => {
      button.addEventListener('click', () => {
        const kind = button.dataset.onbRemove;
        const value = button.dataset.value;
        S.commit((st) => {
          if (kind === 'category') {
            st.config.categories = st.config.categories.filter((c) => c.name !== value);
          } else {
            st.config[kind] = (st.config[kind] || []).filter((v) => v !== value);
          }
        });
        redraw(modal);
      });
    });
  }

  function handleSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    const modal = document.querySelector('.modal');
    if (!modal) return;
    const form = modal.querySelector('#onbForm');
    const d = Object.fromEntries(new FormData(form).entries());
    const key = STEPS[step].key;
    if (key === 'about') {
      const chosen = (d.currency || '').trim().toUpperCase();
      S.commit((st) => {
        st.config.name = (d.name || '').trim();
        st.config.language = (d.language || st.config.language || 'en');
        st.config.country = (d.country || st.config.country || '').trim().toUpperCase();
        /* The country suggests the currency; the reader's choice wins, and
           neither is ever filled in for them. */
        const picked = (d.country || st.config.country || '').trim().toUpperCase();
        const fund = picked ? M.Countries.currencyFor(picked) : null;
        st.config.currency = chosen || (fund ? fund.code : st.config.currency || '');
        /* What is typed and what is read both start in that currency. */
        st.config.baseCurrency = st.config.currency;
        st.config.displayCurrency = st.config.currency;
        st.config.trackingStart = d.trackingStart || U.todayISO();
        st.config.graceDays = Number(d.graceDays) || 0;
      });
      /* The words on screen follow the choice immediately. */
      if (d.language) M.I18n.set(d.language);
      /* Keep the account's greeting name in step with the profile. */
      if (M.Auth && M.Auth.setDisplayName) M.Auth.setDisplayName((d.name || '').trim());
    } else if (key === 'goal') {
      S.commit((st) => {
        st.config.goal = Number(d.goal) || 0;
        st.config.essentials = Number(d.essentials) || 0;
      });
    } else if (key === 'categories') {
      const name = (d.name || '').trim();
      const group = (d.group || '').trim() || 'Other';
      if (!name) return;
      S.commit((st) => {
        if (!st.config.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
          st.config.categories.push({ name, group, budget: 0, asset: !!d.asset });
        }
        if (!st.config.groups.includes(group)) st.config.groups.push(group);
      });
    } else {
      const value = (d.value || '').trim();
      if (!value) return;
      const list = key === 'accounts' ? 'accounts' : 'incomeSources';
      S.commit((st) => {
        if (!st.config[list].includes(value)) st.config[list].push(value);
      });
    }
    redraw(modal);
  }

  function renderFooter() {
    const modal = document.querySelector('.modal');
    if (modal) bindFooter(modal);
  }

  function bindFooter(modal) {
    const foot = modal.querySelector('.modal-foot');
    if (!foot) return;
    foot.classList.add('onb-foot');
    foot.innerHTML = footer(STEPS[step].key);
    foot.querySelector('[data-action="onboarding-next"]')?.addEventListener('click', () => {
      /* Save whatever this step holds before moving on. */
      const form = modal.querySelector('#onbForm');
      if (form) handleSubmit({ preventDefault: () => {}, target: form });
      const isLast = STEPS[step].key === 'flow';
      if (isLast) return finish();
      step += 1;
      show();
    });
    foot.querySelector('[data-action="onboarding-back"]')?.addEventListener('click', () => {
      if (step === 0) return;
      step -= 1;
      show();
    });
    foot.querySelector('[data-action="onboarding-skip"]')?.addEventListener('click', () => {
      S.commit((st) => { st.config.setupDone = true; });
      M.UI.closeModal();
      M.UI.toast('You can set these up any time in Settings', 'info');
    });
    const form = modal.querySelector('#onbForm');
    if (form) form.addEventListener('submit', handleSubmit);
  }

  function finish() {
    /* The three choices that define the account are not allowed to be
       skipped: without them the app would be guessing at money, and money is
       the one thing it must never guess. Country sets the currency, the
       currency sets the decimals, and the language sets every word on screen.
       Everything else can be changed later; these three start honest. */
    const cfg = S.get().config;
    const missing = [];
    if (!cfg.language) missing.push('language');
    if (!cfg.country) missing.push('country');
    if (!cfg.currency) missing.push('currency');
    if (missing.length) {
      const first = missing[0];
      const at = STEPS.findIndex((s) => s.key === first);
      if (at >= 0) step = at;
      show();
      M.UI.toast('Choose your language, country and currency to continue', 'error');
      return;
    }
    S.commit((st) => { st.config.setupDone = true; });
    /* The country and its currency are one decision, so they are recorded
       together: the money the ledger is written in is the money of the country
       that was chosen. */
    S.commit((st) => {
      st.config.baseCurrency = st.config.currency;
      st.config.displayCurrency = st.config.currency;
    });
    M.UI.closeModal();
    M.UI.render();
    /* The onboarding asked the questions; the walkthrough shows where
       everything lives. One after the other, and never on top of each other:
       the fingerprint offer also opens right after setup, so the tour keeps
       waiting while any dialog is up rather than replacing it mid-question. */
    const openTour = () => {
      if (!M.Walkthrough || M.Walkthrough.seen()) return;
      /* The fingerprint offer claims the screen through pendingOffer, even
         before its dialog exists; a dialog of any kind also blocks the tour. */
      if ((M.UI && M.UI.pendingOffer) || document.querySelector('.modal')) { setTimeout(openTour, 600); return; }
      M.Walkthrough.start();
    };
    setTimeout(openTour, 500);
    M.UI.toast('Workspace ready — start adding entries');
  }

  M.UI.openOnboarding = function () {
    /* Nothing to set up if no ledger is open (the account was signed out
       before this ran). */
    if (!S.get() || !S.currentUser()) return;
    step = 0;
    show();
  };
})(window.M);