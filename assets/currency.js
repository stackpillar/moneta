/* Moneta — currencies.

   One ledger, any currency. The account picks its own, and every amount — the
   dashboard, the tables, the charts, the exports — is formatted with it. The
   list covers the currencies the app is actually used with; the setting stays
   free-text so a currency not listed can still be typed. */
window.M = window.M || {};
(function (M) {
  'use strict';

  /* United States dollar is the widest default for an unset account. */
  const DEFAULT = 'USD';

  /* code, name, symbol, decimals — decimals because some currencies are not
     written with two. */
  const LIST = [
    { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', decimals: 2 },
    { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2 },
    { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
    { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2 },
    { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh', decimals: 2 },
    { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh', decimals: 0 },
    { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', decimals: 2 },
    { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2 },
    { code: 'GHS', name: 'Ghanaian Cedi', symbol: '₵', decimals: 2 },
    { code: 'RWF', name: 'Rwandan Franc', symbol: 'FRw', decimals: 0 },
    { code: 'ETB', name: 'Ethiopian Birr', symbol: 'Br', decimals: 2 },
    { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2 },
    { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ', decimals: 2 },
    { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2 },
    { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2 },
    { code: 'JPY', name: 'Japanese Yen', symbol: '¥', decimals: 0 },
    { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', decimals: 2 },
    { code: 'CHF', name: 'Swiss Franc', symbol: 'Fr', decimals: 2 },
    { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', decimals: 2 },
    { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', decimals: 2 },
    { code: 'DKK', name: 'Danish Krone', symbol: 'kr', decimals: 2 },
    { code: 'PLN', name: 'Polish Złoty', symbol: 'zł', decimals: 2 },
    { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2 },
    { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2 },
    { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2 },
    { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', decimals: 2 },
    { code: 'PHP', name: 'Philippine Peso', symbol: '₱', decimals: 2 },
    { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', decimals: 0 },
    { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', decimals: 2 },
    { code: 'MAD', name: 'Moroccan Dirham', symbol: 'DH', decimals: 2 },
  ];

  /* Every currency in the world, from the country table, so a currency not on
     the curated list above is still known — decimals and all. Read at call
     time, never at load time: this file loads before the country table. */
  function world() { return M.Countries ? M.Countries.FUNDS.byCode : {}; }

  function find(code) {
    const key = String(code || '').trim().toUpperCase();
    const known = LIST.find((c) => c.code === key);
    if (known) return known;
    const big = world()[key];
    if (big) {
      return { code: key, name: M.Countries.NAMES[key] || key, symbol: big.symbol || '', decimals: big.decimals };
    }
    return null;
  }

  function info(code) {
    const found = find(code);
    if (found) return found;
    return { code: String(code || DEFAULT).toUpperCase(), name: code || DEFAULT, symbol: '', decimals: 2 };
  }

  /* The whole list, in a sensible order: the curated ones first, then the rest
     of the world alphabetically, which is how someone scans a dropdown. */
  function all() {
    const seen = {};
    const list = LIST.slice().map((c) => { seen[c.code] = 1; return c; });
    if (M.Countries) {
      M.Countries.everyCurrency().forEach((c) => {
        if (!seen[c.code]) { seen[c.code] = 1; list.push({ code: c.code, name: c.name, symbol: c.symbol, decimals: c.decimals }); }
      });
    }
    return list.sort((a, b) => a.code.localeCompare(b.code));
  }

  M.Currency = { LIST, DEFAULT, find, info, symbol, decimals, all, options, picker };

  function symbol(code) { const c = info(code); return c.symbol || c.code; }

  /* How many decimals this currency is written with. */
  function decimals(code) { return info(code).decimals; }

  function options(selected) {
    const sel = String(selected || '').toUpperCase();
    return all().map((c) => `<option value="${c.code}"${c.code === sel ? ' selected' : ''}>${c.code} — ${c.name}</option>`).join('');
  }

  /* A picker input: the list is browsable, but any code can still be typed. */
  function picker(value) {
    const seq = 'cur' + Math.random().toString(36).slice(2, 8);
    return `<input class="input currency-input" list="${seq}" name="currency" maxlength="6"
        value="${M.U.esc(String(value || DEFAULT).toUpperCase())}" autocomplete="off" spellcheck="false"
        placeholder="KES, USD, EUR…">
      <datalist id="${seq}">${all().map((c) => `<option value="${c.code}">${c.symbol} ${c.code} · ${c.name}</option>`).join('')}</datalist>`;
  }

  M.Currency = { LIST, DEFAULT, find, info, symbol, decimals, all, options, picker };
})(window.M);