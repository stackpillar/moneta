/**
 * Moneta — shared helpers
 * @module utils
 * @description Core utility functions for date formatting, number formatting, and data manipulation
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /** @constant {number} MS_DAY - Milliseconds in one day */
  const MS_DAY = 86400000;
  /** @constant {string[]} MONTHS - Full month names in English */
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  /** @constant {string[]} MONTHS_SHORT - Abbreviated month names in English */
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** @constant {string[]} WEEKDAYS - Abbreviated weekday names in English */
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /**
   * Pads a number with leading zeros
   * @param {number} n - Number to pad
   * @param {number} [width=2] - Target width
   * @returns {string} Padded string
   */
  const pad = (n, width = 2) => String(n).padStart(width, '0');

  /**
 * Maps language codes to Intl locale tags
 * @constant {Object.<string, string>}
 */
const INTL_LOCALE = { zh: 'zh-CN' };

/**
 * Gets the current locale tag for Intl formatting
 * @returns {string} BCP 47 locale tag
 */
function localeTag() {
  const code = (M.I18n && M.I18n.get && M.I18n.get()) || 'en';
  return INTL_LOCALE[code] || code;
}

/** @type {Object<string, Intl.DateTimeFormat>} */
const dateFmtCache = {};

/**
 * Gets or creates a cached Intl.DateTimeFormat instance
 * @param {Intl.DateTimeFormatOptions} opts - Formatting options
 * @returns {Intl.DateTimeFormat} Cached formatter
 */
function dtf(opts) {
  const tag = localeTag() + JSON.stringify(opts);
  if (!dateFmtCache[tag]) {
    try {
      dateFmtCache[tag] = new Intl.DateTimeFormat(localeTag(),
        Object.assign({ numberingSystem: 'latn', timeZone: 'UTC' }, opts));
    } catch (e) {
      dateFmtCache[tag] = new Intl.DateTimeFormat('en',
        Object.assign({ numberingSystem: 'latn', timeZone: 'UTC' }, opts));
    }
  }
  return dateFmtCache[tag];
}

/**
 * Gets month name in current locale
 * @param {number} index - Month index (0-11)
 * @param {boolean} short - Whether to use short form
 * @returns {string} Month name in current locale
 */
function monthName(index, short) {
  if (localeTag() === 'en') return (short ? MONTHS_SHORT : MONTHS)[index];
  return dtf({ month: short ? 'short' : 'long' }).format(new Date(Date.UTC(2020, index, 15)));
}

/**
 * Gets weekday name in current locale
 * @param {number} day - Day index (0-6, 0=Sunday)
 * @returns {string} Weekday name in current locale
 */
function weekdayName(day) {
  if (localeTag() === 'en') return WEEKDAYS[day];
  return dtf({ weekday: 'short' }).format(new Date(Date.UTC(2020, 5, 7 + day)));
}

  /**
 * Parses an ISO date string (YYYY-MM-DD) into a Date object
 * @param {string} iso - ISO date string (YYYY-MM-DD)
 * @returns {Date|null} Parsed Date object or null if invalid
 */
function parseISO(iso) {
  if (!iso) return null;
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/**
 * Formats a Date object as ISO string (YYYY-MM-DD)
 * @param {Date} date - Date object
 * @returns {string|null} ISO date string or null if invalid
 */
function toISO(date) {
  if (!date) return null;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Gets today's date as ISO string
 * @returns {string} Today's date in ISO format (YYYY-MM-DD)
 */
function todayISO() { return toISO(new Date()); }

/**
 * Adds days to an ISO date string
 * @param {string} iso - ISO date string
 * @param {number} days - Number of days to add (can be negative)
 * @returns {string} New ISO date string
 */
function addDaysISO(iso, days) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return toISO(d);
}

/**
 * Adds months to an ISO date string
 * @param {string} iso - ISO date string
 * @param {number} months - Number of months to add
 * @returns {string} New ISO date string
 */
function addMonthsISO(iso, months) {
  const d = parseISO(iso);
  d.setMonth(d.getMonth() + months);
  return toISO(d);
}

/**
 * Extracts year-month key from ISO date
 * @param {string} iso - ISO date string
 * @returns {string} Year-month key (YYYY-MM)
 */
function monthKeyOf(iso) { return String(iso || '').slice(0, 7); }

/**
 * Gets current month key
 * @returns {string} Current month key (YYYY-MM)
 */
function currentMonthKey() { return todayISO().slice(0, 7); }

/**
 * Adds months to a month key
 * @param {string} key - Month key (YYYY-MM)
 * @param {number} delta - Months to add
 * @returns {string} New month key
 */
function monthKeyAdd(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/**
 * Gets first day of month as ISO string
 * @param {string} key - Month key (YYYY-MM)
 * @returns {string} ISO date string for first day
 */
function monthStart(key) { return key + '-01'; }

/**
 * Gets last day of month as ISO string
 * @param {string} key - Month key (YYYY-MM)
 * @returns {string} ISO date string for last day
 */
function monthEnd(key) {
  const [y, m] = key.split('-').map(Number);
  return toISO(new Date(y, m, 0));
}

/**
 * Gets number of days in month
 * @param {string} key - Month key (YYYY-MM)
 * @returns {number} Number of days in month
 */
function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/**
 * Formats month label with year
 * @param {string} key - Month key (YYYY-MM)
 * @param {boolean} short - Whether to use short month name
 * @returns {string} Formatted month label
 */
function monthLabel(key, short) {
  const [y, m] = key.split('-').map(Number);
  return `${monthName(m - 1, short)} ${y}`;
}

/**
 * Gets short month name from month key
 * @param {string} key - Month key (YYYY-MM)
 * @returns {string} Short month name
 */
function monthShort(key) {
  const [, m] = key.split('-').map(Number);
  return monthName(m - 1, true);
}

/**
 * Gets short weekday name from ISO date
 * @param {string} iso - ISO date string
 * @returns {string} Short weekday name
 */
function weekdayShort(iso) {
  const d = parseISO(iso);
  return weekdayName(d.getDay());
}

/**
 * Formats date according to style and locale
 * @param {string} iso - ISO date string
 * @param {string} style - Format style ('month', 'short', 'long', or default)
 * @returns {string} Formatted date string
 */
function fmtDate(iso, style) {
  if (!iso) return '\u2014';
  const d = parseISO(iso);
  if (!d) return '\u2014';
  if (localeTag() === 'en') {
    if (style === 'month') return `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
    if (style === 'short') return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
    if (style === 'long') return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  if (style === 'month') return dtf({ month: 'short', year: 'numeric' }).format(utc);
  if (style === 'short') return dtf({ day: 'numeric', month: 'short' }).format(utc);
  if (style === 'long') return dtf({ day: 'numeric', month: 'long', year: 'numeric' }).format(utc);
  return dtf({ day: 'numeric', month: 'short', year: 'numeric' }).format(utc);
}

/**
 * Calculates days between two ISO dates
 * @param {string} aISO - First ISO date
 * @param {string} bISO - Second ISO date
 * @returns {number} Days between dates (positive if bISO is later)
 */
function daysBetween(aISO, bISO) {
  const a = parseISO(aISO), b = parseISO(bISO);
  if (!a || !b) return 0;
  return Math.round((b - a) / MS_DAY);
}

/**
 * Gets relative day description
 * @param {string} iso - ISO date string
 * @returns {string} Relative day description
 */
function relativeDay(iso) {
  if (!iso) return '\u2014';
  const diff = daysBetween(iso, todayISO());
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff === -1) return 'Tomorrow';
  if (diff > 1) return `${diff} days ago`;
  return `In ${Math.abs(diff)} days`;
}

/**
 * Clamps a number between min and max
 * @param {number} n - Number to clamp
 * @param {number} min - Minimum value
 * @param {number} max - Maximum value
 * @returns {number} Clamped value
 */
function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

/**
 * Sums array values with optional mapper
 * @template T
 * @param {T[]} arr - Array to sum
 * @param {function(T):number} [fn] - Optional mapper function
 * @returns {number} Sum of values
 */
function sum(arr, fn) {
  return (arr || []).reduce((total, item) => total + (fn ? fn(item) : item), 0);
}

/**
 * Groups array items by key function
 * @template T
 * @param {T[]} arr - Array to group
 * @param {function(T):string} fn - Key function
 * @returns {Object.<string, T[]>} Grouped object
 */
function groupBy(arr, fn) {
  return (arr || []).reduce((out, item) => {
    const key = fn(item);
    (out[key] = out[key] || []).push(item);
      return out;
    }, {});
  }

  /**
   * Returns unique values from array
   * @template T
   * @param {T[]} arr - Array to deduplicate
   * @returns {T[]} Unique values
   */
  function unique(arr) { return Array.from(new Set((arr || []).filter(Boolean))); }

  /**
   * Escapes HTML special characters
   * @param {*} value - Value to escape
   * @returns {string} Escaped string
   */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /**
   * Generates unique ID with optional prefix
   * @param {string} [prefix] - ID prefix
   * @returns {string} Unique ID
   */
  function uid(prefix) {
    return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /**
   * Formats number as percentage
   * @param {number} n - Number (0-1)
   * @param {number} [digits] - Decimal places
   * @returns {string} Percentage string
   */
  function pct(n, digits) {
    if (n == null || !isFinite(n)) return '—';
    return `${(n * 100).toFixed(digits == null ? 1 : digits)}%`;
  }

  /**
   * Formats number with locale
   * @param {number} n - Number to format
   * @param {number} [digits] - Fraction digits
   * @returns {string} Formatted number
   */
  function fmtNum(n, digits) {
    if (n == null || !isFinite(n)) return '—';
    return Number(n).toLocaleString(localeTag(), {
      numberingSystem: 'latn',
      minimumFractionDigits: digits || 0,
      maximumFractionDigits: digits == null ? 0 : digits,
    });
  }

  /**
   * Formats number compactly (K, M, B)
   * @param {number} n - Number to format
   * @returns {string} Compact string
   */
  function fmtCompact(n) {
    if (n == null || !isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1e9) return (n / 1e9).toFixed(abs >= 1e10 ? 0 : 1).replace(/\.0$/, '') + 'B';
    if (abs >= 1e6) return (n / 1e6).toFixed(abs >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
    if (abs >= 1e3) return (n / 1e3).toFixed(abs >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(Math.round(n));
  }

  /**
   * Gets current ledger currency
   * @returns {string} Currency code
   */
  function currency() {
    const cfg = M.Store && M.Store.get ? M.Store.get().config : null;
    const cur = (cfg && cfg.currency) || (M.Currency ? M.Currency.DEFAULT : 'KES');
    return String(cur).toUpperCase();
  }

  /**
   * Gets decimal places for a currency
   * @param {string} cur - Currency code
   * @returns {number} Decimal places
   */
  function currencyDecimals(cur) {
    if (M.Currency && M.Currency.decimals) return M.Currency.decimals(cur);
    return 2;
  }

  /**
   * Formats money amount with currency
   * @param {number} n - Amount
   * @param {object} [opts] - Options
   * @param {string} [opts.currency] - Override currency
   * @param {number} [opts.decimals] - Override decimals
   * @param {boolean} [opts.compact] - Use compact notation
   * @returns {string} Formatted money string
   */
  function fmtMoney(n, opts) {
    opts = opts || {};
    if (n == null || !isFinite(n)) return '—';
    const raw = Number(n);
    let amount = raw;
    let cur;
    if (opts.currency) {
      cur = String(opts.currency).toUpperCase();
      if (M.Rates && M.Rates.translating && M.Rates.translating()) amount = M.Rates.shown(raw, cur);
    } else if (M.Rates) {
      amount = M.Rates.shown(raw);
      cur = M.Rates.display();
    }
    if (!cur) cur = String(opts.currency || currency()).toUpperCase();
    const sign = amount < 0 ? '-' : '';
    const abs = Math.abs(amount);
    if (opts.compact) return `${sign}${cur} ${fmtCompact(abs)}`;
    const digits = opts.decimals == null ? currencyDecimals(cur) : opts.decimals;
    return `${sign}${cur} ${abs.toLocaleString(localeTag(), {
      numberingSystem: 'latn',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })}`;
  }

  /**
   * Formats money with explicit sign
   * @param {number} n - Amount
   * @param {object} [opts] - Options
   * @returns {string} Formatted money with + or - prefix
   */
  function fmtSignedMoney(n, opts) {
    if (n == null || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + fmtMoney(n, opts);
  }

  /**
   * Parses amount from string (removes non-numeric)
   * @param {string} value - Amount string
   * @returns {number} Parsed amount or NaN
   */
  function parseAmount(value) {
    if (value == null) return NaN;
    const cleaned = String(value).replace(/[^0-9.\-]/g, '');
    return parseFloat(cleaned);
  }

  /**
   * Parses percentage input (removes % and divides by 100)
   * @param {string} value - Percentage string
   * @returns {number} Decimal value (0-1)
   */
  function percentInput(value) {
    const n = parseFloat(String(value).replace('%', ''));
    return isFinite(n) ? n / 100 : 0;
  }

  /**
   * Gets initials from name
   * @param {string} name - Full name
   * @returns {string} Initials (1-2 chars)
   */
  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'M';
    return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }

  /**
   * Converts string to title case
   * @param {string} value - String to convert
   * @returns {string} Title case string
   */
  function titleCase(value) {
    return String(value || '').replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
  }

  M.U = {
    MS_DAY, MONTHS, MONTHS_SHORT, WEEKDAYS,
    parseISO, toISO, todayISO, addDaysISO, addMonthsISO,
    monthKeyOf, currentMonthKey, monthKeyAdd, monthStart, monthEnd,
    daysInMonth, monthLabel, monthShort, weekdayShort, fmtDate, daysBetween,
    relativeDay, clamp, sum, groupBy, unique, esc, uid, pct, fmtNum, fmtCompact,
    currency, currencyDecimals, fmtMoney, fmtSignedMoney, parseAmount, percentInput, initials, titleCase,
  };
})(window.M);

/* Moneta — appearance themes. Each palette is one block of CSS variables in
   styles.css, so switching is a single attribute on <html>. The choice is
   remembered per device (it is a display preference, not ledger data). */
(function (M) {
  'use strict';

  const KEY = 'moneta.theme';
  const DEFAULT = 'navy';
  /* `dark` is a property of the palette, not its name: everything that has to
     invert (the CSS under html[data-dark], the window chrome colour) keys off
     it, so adding a dark theme is one entry and one variable block. */
  const LIST = [
    { id: 'navy', name: 'Midnight Navy', note: 'Cool, calm, the fintech default', swatch: ['#EDF3F9', '#FFFFFF', '#0B93A8', '#0C1C33'] },
    { id: 'forest', name: 'Deep Forest', note: 'Sage and green, quiet and grounded', swatch: ['#EAF3EC', '#FFFFFF', '#0E8F63', '#0C2419'] },
    { id: 'plum', name: 'Plum Royal', note: 'Lavender and violet, quietly premium', swatch: ['#F3EEFA', '#FFFFFF', '#6A46D6', '#1A1230'] },
    { id: 'ivory', name: 'Ivory Paper', note: 'Warm cream and copper, like stationery', swatch: ['#FAF4EA', '#FFFDF9', '#B5732A', '#241B10'] },
    { id: 'slate', name: 'Slate Pro', note: 'Blue-grey and precise, corporate calm', swatch: ['#E9EEF4', '#FFFFFF', '#1F66C9', '#0E1720'] },
    { id: 'sakura', name: 'Sakura', note: 'Blush paper and rose accents', swatch: ['#FBF1F4', '#FFFFFF', '#D4487C', '#241018'] },
    { id: 'tide', name: 'Tide', note: 'Ocean blue, clean and bright', swatch: ['#EAF4F6', '#FFFFFF', '#0E7FA8', '#0A1E24'] },
    { id: 'obsidian', name: 'Obsidian Dark', note: 'Night mode: cyan on near-black', dark: true, swatch: ['#0E1216', '#161C23', '#29C2C8', '#E8EEF5'] },
    { id: 'aurora', name: 'Aurora', note: 'Dark: green-violet night lights', dark: true, swatch: ['#0D1412', '#131C19', '#35C48F', '#E4F0EA'] },
    { id: 'ember', name: 'Ember', note: 'Dark: warm amber on charcoal', dark: true, swatch: ['#15100C', '#1D1611', '#E98A3F', '#F2E9DF'] },
  ];
  const ids = LIST.map((t) => t.id);

  function current() {
    let saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch (e) { saved = ''; }
    return ids.includes(saved) ? saved : DEFAULT;
  }

  /* One painting path for both: apply() remembers the choice, preview()
     only shows it. The event is dispatched either way — nothing in the app
     listens for it today, but keeping it means anything that paints from
     the theme (canvas colours, window chrome) follows a preview too, and
     costs nothing when nobody is listening. */
  function paint(id, save) {
    const theme = LIST.find((t) => t.id === (ids.includes(id) ? id : DEFAULT)) || LIST[0];
    document.documentElement.setAttribute('data-theme', theme.id);
    if (theme.dark) document.documentElement.setAttribute('data-dark', 'true');
    else document.documentElement.removeAttribute('data-dark');
    if (save) {
      try { localStorage.setItem(KEY, theme.id); } catch (e) { /* private mode */ }
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.dark ? '#14181D' : '#F4F7FA');
    document.dispatchEvent(new CustomEvent('moneta:theme', { detail: { theme: theme.id, dark: !!theme.dark } }));
    return theme.id;
  }

  function apply(id) { return paint(id, true); }

  /* A look, not a choice: paints exactly as apply() does but leaves the
     saved theme alone, so the caller can put the saved one back by simply
     applying current() again when the look is over. */
  function preview(id) { return paint(id, false); }

  function init() { return apply(current()); }

  M.Theme = { KEY, LIST, DEFAULT, current, apply, preview, init };
})(window.M);
