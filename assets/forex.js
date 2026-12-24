/* Moneta — the currency calculator, one tap away from anywhere.

   A money app used in more than one country needs a converter that is not
   buried three screens deep: somebody paid in shillings who is shopping in
   dollars, or splitting a bill in euros, needs the number now. It is on the
   palette (Ctrl+K → "convert") and reachable from Settings.

   Every figure here comes from the same rate engine the ledger uses, so the
   two can never disagree: what the calculator says one dollar is worth is
   what the app converts with. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;

  /* The currencies worth showing first, then everything else after. */
  const COMMON = ['USD', 'EUR', 'GBP', 'KES', 'TZS', 'UGX', 'NGN', 'ZAR', 'GHS',
    'XOF', 'XAF', 'EGP', 'MAD', 'INR', 'PKR', 'BDT', 'CNY', 'JPY', 'KRW',
    'AUD', 'NZD', 'CAD', 'CHF', 'BRL', 'MXN', 'AED', 'SAR', 'TRY', 'RUB'];

  function options(selected) {
    const sel = String(selected || '').toUpperCase();
    const all = M.Currency.all().map((c) => c.code);
    const rest = all.filter((c) => COMMON.indexOf(c) < 0).sort();
    const order = COMMON.filter((c) => all.indexOf(c) >= 0).concat(rest);
    return order.map((code) => {
      const info = M.Currency.info(code);
      const name = M.Countries && M.Countries.NAMES[code] ? M.Countries.NAMES[code] : info.name;
      return `<option value="${code}"${code === sel ? ' selected' : ''}>${code} · ${U.esc(name)}</option>`;
    }).join('');
  }

  function open() {
    if (!M.UI || !M.UI.openModal) return;
    const from = M.Rates.base();
    const to = M.Rates.display();
    const src = M.Rates.source();
    M.UI.openModal({
      title: 'Currency calculator',
      sub: 'Convert any amount between any two currencies.',
      size: 'modal-sm',
      body: `<form id="fxForm" class="fx-form" novalidate>
        <div class="fx-row">
          <div class="field fx-amount"><label>Amount</label>
            <input class="input" type="number" id="fxAmount" step="any" value="1"></div>
          <div class="field"><label>From</label>
            <select class="input" id="fxFrom">${options(from)}</select></div>
          <div class="field fx-swap"><label>&nbsp;</label>
            <button type="button" class="btn ghost sm" data-action="fx-swap" title="Swap the two currencies">${M.Icon('refresh', 15)}</button></div>
          <div class="field"><label>To</label>
            <select class="input" id="fxTo">${options(to)}</select></div>
        </div>
        <output class="fx-result" id="fxResult">—</output>
        <p class="fx-rate" id="fxRate"></p>
        <p class="form-note" id="fxNote"></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Close</button>
        <button class="btn primary" data-action="fx-use" id="fxUse">Set as reading currency</button>`,
      onMount(modal) {
        const amount = modal.querySelector('#fxAmount');
        const fromEl = modal.querySelector('#fxFrom');
        const toEl = modal.querySelector('#fxTo');
        const result = modal.querySelector('#fxResult');
        const rate = modal.querySelector('#fxRate');
        const note = modal.querySelector('#fxNote');
        const src2 = M.Rates.source();
        note.textContent = src2.kind === 'live'
          ? `Live rates, updated ${U.fmtDate(src2.asOf.slice(0, 10), 'medium')}.`
          : `Offline — bundled table from ${U.fmtDate(M.Rates.AS_OF, 'medium')}. Update from Settings when connected.`;

        function paint() {
          const value = Number(amount.value);
          const a = fromEl.value;
          const b = toEl.value;
          const r = M.Rates.rate(a, b);
          if (r == null) {
            result.textContent = '—';
            rate.textContent = `No rate between ${a} and ${b} is available on this device.`;
            return;
          }
          const out = M.Rates.convert(value, a, b);
          result.textContent = U.fmtMoney(out == null ? value : out, { currency: b, decimals: M.Currency.decimals(b) });
          rate.textContent = `1 ${a} = ${r.toPrecision(6)} ${b}  ·  1 ${b} = ${(1 / r).toPrecision(6)} ${a}`;
        }
        [amount, fromEl, toEl].forEach((el) => {
          el.addEventListener('input', paint);
          el.addEventListener('change', paint);
        });
        modal.querySelector('[data-action="fx-swap"]').addEventListener('click', () => {
          const keep = fromEl.value;
          fromEl.value = toEl.value;
          toEl.value = keep;
          paint();
        });
        modal.querySelector('[data-action="fx-use"]').addEventListener('click', () => {
          M.Store.commit((st) => { st.config.displayCurrency = toEl.value; });
          M.UI.closeModal();
          M.UI.refresh();
          M.UI.toast(`Everything now reads in ${toEl.value}`);
        });
        paint();
      },
    });
  }

  M.Forex = { open, options, COMMON };
  M.UI && M.UI.action && M.UI.action('forex-open', () => open());
})(window.M);