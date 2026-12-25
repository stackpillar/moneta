/* Moneta — money in two places at once.

   A ledger is entered in one currency: the money that actually moved through
   the account. What a person *wants to read* is often another one — someone
   earning in shillings who wants to see the whole ledger in dollars, or the
   reverse. Those are two different questions, and the app has to keep them
   apart or the numbers start lying.

     · base currency    — what was typed. Never changed retroactively: an entry
                          of KES 5,000 stays KES 5,000 forever.
     · display currency — what is shown. Anything at all, independent of the
                          country, chosen because the reader thinks in it.

   Everything displayed passes through here, so changing the display currency
   changes the whole app at once and nothing else: totals, charts, the goal,
   the exports. The calculator that makes it work is `convert()`, and it is
   deliberately plain — it is the one function this whole file exists to get
   right.

   Rates are bundled approximations with a date, not a live feed: the app is
   offline-first, a stale rate beats no rate, and a wrong assumption beats a
   silent conversion. Any rate can be typed over by hand, and the app says how
   old its table is. */
window.M = window.M || {};
(function (M) {
  'use strict';

  /* Approximate units per 1 USD, as of the date below. These are a starting
     point for the reader to correct, not a claim to market accuracy. */
  const AS_OF = '2025-06-01';

  const TABLE = {
    USD: 1, EUR: 0.92, GBP: 0.79, KES: 129, TZS: 2620, UGX: 3710, RWF: 1310,
    NGN: 1540, ZAR: 18.2, GHS: 10.4, EGP: 30.9, MAD: 10.0, ETB: 57.5,
    XOF: 604, XAF: 604, CDF: 2230, AOA: 864, ZMW: 25.6, MWK: 1290,
    MZN: 63.8, BWP: 13.6, NAD: 18.2, LSL: 18.2, SZL: 18.2, MGA: 4470,
    MUR: 46.2, SCR: 13.6, DJF: 177.7, SOS: 571, SDG: 601, TND: 3.12,
    DZD: 134, LYD: 4.85, MRU: 39.7, GMD: 68.0, GNF: 8600, SLL: 22.4,
    LRD: 194, SLE: 22.4, CVE: 102, STN: 22.7, KMF: 452,
    INR: 83.5, PKR: 278, BDT: 109, LKR: 297, NPR: 133, BTN: 83.5,
    MMK: 2100, THB: 36.4, LAK: 21000, KHR: 4140, VND: 25400, MYR: 4.70,
    SGD: 1.35, IDR: 14200, PHP: 58.5, BND: 1.35, CNY: 7.24, HKD: 7.81,
    MOP: 8.05, TWD: 32.3, JPY: 156, KRW: 1360, MNT: 3450, KZT: 480,
    KGS: 89.4, TJS: 10.9, UZS: 12700, TMT: 3.50, AFN: 72.0, IQD: 1310,
    SYP: 13000, LBP: 89500, JOD: 0.709, ILS: 3.72, SAR: 3.75, YER: 250,
    OMR: 0.385, AED: 3.67, QAR: 3.64, BHD: 0.377, KWD: 0.307, IRR: 42000,
    TRY: 32.3, GEL: 2.70, AMD: 387, AZN: 1.70, RUB: 88.0, BYN: 3.28,
    UAH: 40.8, PLN: 3.95, CZK: 23.4, HUF: 365, RON: 4.60, BGN: 1.80,
    MKD: 56.9, RSD: 109, ALL: 93.5, BAM: 1.80, MDL: 17.9, CHF: 0.90,
    NOK: 10.7, SEK: 10.6, DKK: 6.86, ISK: 138, CAD: 1.36, AUD: 1.51,
    NZD: 1.64, FJD: 2.25, PGK: 3.95, SBD: 8.20, WST: 2.73, TOP: 2.36,
    VUV: 119, XPF: 110, CAD2: 1, AWG: 1.80, ANG: 1.79, XCG: 1.79,
    BMD: 1, KYD: 0.83, FKP: 0.79, BBD: 2.00, BSD: 1, DOP: 58.5,
    JMD: 156, TTD: 6.75, XCD: 2.70, BZD: 2.00, GTQ: 7.75, HNL: 24.7,
    NIO: 36.8, CRC: 514, PAB: 1, COP: 4250, VES: 36.2, PEN: 3.72,
    BOB: 6.91, BRL: 5.45, PYG: 7500, CLP: 930, ARS: 890, UYU: 39.5,
    GYD: 209, SRD: 37.0, MVR: 15.4, BIF: 2950, ERN: 15.0, SSP: 1400,
    DJF2: 1, SLB: 1, KPW: 130, TMT2: 1, IR2: 1,
  };
  /* Codes that were only listed to keep the table dense are dropped here. */
  const DEAD = /2$/;
  const RATES = {};
  Object.keys(TABLE).forEach((k) => { if (!DEAD.test(k)) RATES[k] = TABLE[k]; });

  /* The ledger's own currency: what was typed. Kept apart from the display
     currency so an entry never silently changes meaning. */
  function cfg() {
    const s = M.Store && M.Store.get ? M.Store.get() : null;
    return (s && s.config) || {};
  }

  function base() {
    return String(cfg().baseCurrency || cfg().currency || M.Currency.DEFAULT).toUpperCase();
  }

  /* What the reader sees. The country picks the currency, and that is what is
     displayed — the calculator converts the ledger into it. A stored
     displayCurrency only wins when someone deliberately set one that differs
     from the ledger's own. */
  function display() {
    const b = base();
    const chosen = String(cfg().currency || b).toUpperCase();
    const stored = String(cfg().displayCurrency || '').toUpperCase();
    if (stored && stored !== b) return stored;
    return chosen || b;
  }

  function overrides() {
    return (cfg().rateOverrides && typeof cfg().rateOverrides === 'object') ? cfg().rateOverrides : {};
  }

  /* Units of `to` per one unit of `from`. A rate the reader typed wins over
     everything; then live rates; then the bundled table. */
  function rate(from, to) {
    const a = String(from || base()).toUpperCase();
    const b = String(to || display()).toUpperCase();
    if (a === b) return 1;
    const manual = overrides()[b];
    if (manual && a === base()) {
      const typed = Number(manual);
      if (typed > 0) return 1 / typed;
    }
    const pair = (ra, rb) => (ra && rb ? rb / ra : null);
    /* Live rates are quoted per USD, so both sides are read against that. */
    if (live) {
      const via = pair(live.rates[a], live.rates[b]);
      if (via != null) return via;
    }
    const ra = RATES[a];
    const rb = RATES[b];
    if (!ra || !rb) return null;   /* unknown pair — say so rather than guess */
    return rb / ra;
  }

  function known(code) { return !!RATES[String(code || '').toUpperCase()]; }

  function convert(amount, from, to) {
    const n = Number(amount);
    if (!isFinite(n)) return null;
    if (n === 0) return 0;
    const r = rate(from, to);
    if (r == null) return null;
    return n * r;
  }

  /* The one number the rest of the app needs: this money, in the currency the
     reader is looking at.

     `asOf` is the currency the entry was *typed in*. Stored money never moves:
     a KES 5,000 entry stays KES 5,000 in the ledger forever. When the reader
     is looking in another currency, that one entry is converted from its own
     currency — so a book that has always been KES converts once, and a book
     that was partly typed in USD and partly in KES converts each entry from
     the right side. Nothing is recalculated, and nothing is guessed. */
  function shown(amount, asOf) {
    const value = Number(amount);
    if (!isFinite(value)) return value;
    const want = display();
    const have = String(asOf || base()).toUpperCase();
    if (want === have) return value;
    const converted = convert(value, have, want);
    return converted == null ? value : converted;
  }

  /* The currency an entry was recorded in. Older rows were written before
     entries carried their own currency, so they fall back to the ledger's. */
  function entryCurrency(row) {
    return String((row && row.currency) || cfg().baseCurrency || cfg().currency || M.Currency.DEFAULT).toUpperCase();
  }

  /* One entry, in the currency the reader is looking at. Every total, chart
     and export is a sum of these, so a mixed-currency book adds up correctly
     without any single place knowing about the others. */
  function displayAmount(row) {
    const value = Number(row && row.amount);
    if (!isFinite(value)) return 0;
    return shown(value, entryCurrency(row)) || 0;
  }

  /* Is the app currently translating money for the reader? */
  function translating() { return display() !== base(); }

  /* How fresh the bundled table is, in words. */
  function age() {
    const days = Math.max(0, Math.round((Date.now() - new Date(AS_OF).getTime()) / 86400000));
    if (days <= 1) return 'today';
    if (days < 30) return days + ' days ago';
    if (days < 365) return Math.round(days / 30) + ' months ago';
    return (days / 365).toFixed(1) + ' years ago';
  }

  /* ------------------------------------------------------------------- rates */
  /* Live rates, honestly.

     The app is offline-first, so it cannot *depend* on a rate feed. What it
     does instead: try a public endpoint, cache whatever comes back with the
     time it arrived, and fall back to the bundled table when there is no
     network. The reader always sees which of the three they are looking at,
     because a stale rate presented as today's rate is a lie. */
  const RATE_KEY = 'moneta.rates.v1';
  const RATE_URL = 'https://open.er-api.com/v6/latest/USD';
  let live = null;   /* { asOf: 'ISO', base: 'USD', rates: {CODE: perUSD} } */

  function loadCache() {
    try {
      const saved = JSON.parse(localStorage.getItem(RATE_KEY) || 'null');
      if (saved && saved.rates && saved.asOf) live = saved;
    } catch (e) { /* nothing cached */ }
    return live;
  }

  function saveCache(data) {
    try { localStorage.setItem(RATE_KEY, JSON.stringify(data)); } catch (e) { /* private mode */ }
  }

  /* Pulls today's rates. Returns a plain result — never throws, because a
     failed fetch is an ordinary outcome, not an error. */
  async function refresh() {
    try {
      const res = await fetch(RATE_URL, { headers: { Accept: 'application/json' } });
      if (!res.ok) return { ok: false, reason: 'server said ' + res.status };
      const body = await res.json();
      if (!body || !body.rates || !body.rates.KES) return { ok: false, reason: 'unusable reply' };
      live = {
        asOf: body.time_last_update_utc ? new Date(body.time_last_update_utc).toISOString() : new Date().toISOString(),
        base: 'USD',
        rates: body.rates,
      };
      saveCache(live);
      return { ok: true, asOf: live.asOf };
    } catch (error) {
      return { ok: false, reason: error.message || 'no network' };
    }
  }

  function liveRates() { return live ? live.rates : null; }

  /* Where the current numbers come from, for the reader. */
  function source() {
    if (live) return { kind: 'live', asOf: live.asOf };
    return { kind: 'bundled', asOf: AS_OF };
  }

  function setOverride(code, perUnit) {
    M.Store.commit((st) => {
      if (!st.config.rateOverrides) st.config.rateOverrides = {};
      const value = Number(perUnit);
      if (value > 0) st.config.rateOverrides[code] = value;
      else delete st.config.rateOverrides[code];
    });
  }

  /* The calculator in Settings: one amount, from one currency to another. */
  function calculate(amount, from, to) {
    const value = Number(amount);
    if (!isFinite(value)) return null;
    const r = rate(from, to);
    if (r == null) return null;
    return {
      from: String(from || base()).toUpperCase(),
      to: String(to || display()).toUpperCase(),
      rate: r,
      inverse: r ? 1 / r : null,
      result: value * r,
      exact: known(from) && known(to),
    };
  }

  M.Rates = {
    RATES, AS_OF, TABLE,
    base, display, rate, known, convert, shown, entryCurrency, displayAmount, translating, age,
    setOverride, overrides, calculate,
    refresh, liveRates, source, loadCache,
    /* Everything the settings picker needs: a code with a name and rate. */
    pickable: () => (M.Countries ? M.Countries.everyCurrency() : Object.keys(RATES).map((c) => ({
      code: c, name: c, symbol: c, decimals: 2,
    }))).filter((c) => known(c.code) || c.code === display() || c.code === base()),
  };

  /* The cached feed is read immediately, so a restart does not lose it. */
  loadCache();
})(window.M);