/**
 * Moneta — reminders, warnings and alerts
 * @module notify
 * @description Three-layer notification system: in-app popup, browser sound, OS notifications
 * 
 * Three layers, because three platforms:
 * 1. An in-app popup that always works (web, PC, phone).
 * 2. A sound synthesised in the browser — no audio file to ship, so it sounds
 *    identical everywhere, including inside the Android WebView.
 * 3. An OS-level notification: the web Notification API on PC and browser, and
 *    scheduled local notifications on Android that survive the app closing.
 * 
 * Everything is rate-limited and remembered, so a loan that is late tells you
 * once — not every time you breathe on the app.
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  /** @constant {string} CFG_KEY - LocalStorage key for notification settings */
  const CFG_KEY = 'moneta.notify.v1';
  /** @constant {string} SEEN_PREFIX - LocalStorage prefix for seen notifications (legacy) */
  const SEEN_PREFIX = 'moneta.notify.seen.v1.';
  /** @constant {string} HIST_PREFIX - LocalStorage prefix for notification history */
  const HIST_PREFIX = 'moneta.notify.history.v1.';
  /** @constant {string} DELIVERED_PREFIX - LocalStorage prefix for delivered notifications */
  const DELIVERED_PREFIX = 'moneta.notify.delivered.v1.';
  /** @constant {string} SNOOZE_PREFIX - LocalStorage prefix for snoozed alerts */
  const SNOOZE_PREFIX = 'moneta.notify.snooze.v1.';
  /** @constant {string} CHANNEL_ID - Android notification channel ID */
  const CHANNEL_ID = 'moneta-alerts';

  /**
   * Default notification settings
   * @type {object}
   */
  const DEFAULTS = {
    enabled: true,
    sound: true,
    soundStyle: 'chime',
    volume: 0.7,
    vibrate: true,
    os: true,            // also send an OS-level notification
    background: false,   // desktop only: keep running in the tray when closed
    leadDays: 3,         // "approaching due" window
    dailyAfter: '14:00', // remind about an empty day only after this time
    insightAt: '08:00',  // the daily read on their money
    quietFrom: '21:30',
    quietTo: '07:00',
    criticalOnly: false, // pop up only urgent/warn; the rest is filed quietly
    digest: true,        // say how many more were filed when a batch arrives
    snoozeMinutes: 60,   // how long the snooze button sleeps an alert
    rules: {
      overdue: true, dueToday: true, dueSoon: true,
      budget: true, essentials: true, milestone: true,
      recurring: true,
      daily: true, insight: true, sync: true, backup: true,
    },
  };

  /**
   * Reads a JSON value from LocalStorage
   * @param {string} key - LocalStorage key
   * @param {*} fallback - Fallback value
   * @returns {*} Parsed value or fallback
   */
  function read(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }

  /**
   * Writes a JSON value to LocalStorage
   * @param {string} key - LocalStorage key
   * @param {*} value - Value to write
   */
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  /**
   * Gets account-scoped LocalStorage key
   * @param {string} prefix - Key prefix
   * @returns {string} Account-scoped key
   */
  function accountKey(prefix) { return prefix + String(M.Auth && M.Auth.current() || 'local').toLowerCase(); }

  /**
   * Syncs settings with desktop shell (tray, menu labels)
   * @returns {Promise<void>}
   */
  function syncDesktop() {
    const bridge = window.MonetaDesktop;
    if (!bridge || typeof bridge.setDesktopSettings !== 'function') return;
    const cfg = settings();
    let labels = {};
    try {
      labels = { open: M.I18n.say('Open Moneta'), quit: M.I18n.say('Quit Moneta') };
    } catch (e) { /* the shell falls back to English */ }
    try {
      const sent = bridge.setDesktopSettings({
        background: !!cfg.background,
        os: !!cfg.os,
        labels,
      });
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch (e) { /* no shell */ }
  }

  /**
   * Gets current notification settings (merged with defaults)
   * @returns {object} Settings object
   */
  function settings() { return Object.assign({}, DEFAULTS, read(CFG_KEY, {})); }

  /**
   * Updates notification settings
   * @param {object} patch - Settings to update
   * @returns {object} Updated settings
   */
  function saveSettings(patch) {
    const next = Object.assign(settings(), patch);
    next.rules = Object.assign({}, DEFAULTS.rules, next.rules || {});
    write(CFG_KEY, next);
    if (patch && ('background' in patch || 'os' in patch || 'enabled' in patch)) syncDesktop();
    return next;
  }

  /**
   * AudioContext singleton for sound synthesis
   * @type {AudioContext|null}
   */
  let actx = null;

  /**
   * Gets or creates AudioContext
   * @returns {AudioContext|null} Audio context or null
   */
  function audio() {
    if (actx) return actx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try { actx = new Ctx(); } catch (e) { return null; }
    return actx;
  }

  /**
   * Creates a partial tone for bell synthesis
   * @param {AudioContext} ctx - Audio context
   * @param {number} freq - Base frequency
   * @param {number} at - Start time
   * @param {number} dur - Duration
   * @param {number} gain - Gain level
   */
  function partial(ctx, freq, at, dur, gain) {
    const ratios = [1, 2.76, 5.40, 8.93];
    const levels = [1, 0.46, 0.22, 0.1];
    ratios.forEach((ratio, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const peak = (gain * levels[i]) / (1 + i * 1.4);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur / (1 + i * 0.9));
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + dur + 0.08);
    });
  }

  /**
   * Sound style definitions (frequency pairs/triplets)
   * @type {object}
   */
  const STYLES = {
    chime: [[659.25, 0], [987.77, 0.16]],   // E5 → B5: bright, friendly
    soft: [[523.25, 0], [784, 0.22]],       // C5 → G5: warmer, longer
    alert: [[880, 0], [659.25, 0.13], [880, 0.26]], // A5 → E5 → A5: insistent
  };

  /**
   * Plays notification sound
   * @param {string} kind - Sound kind ('urgent', 'warn', 'info', 'good')
   */
  function playSound(kind) {
    const cfg = settings();
    if (!cfg.sound) return;
    const ctx = audio();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const style = STYLES[cfg.soundStyle] || STYLES.chime;
    const gain = Math.max(0, Math.min(1, Number(cfg.volume) || 0.7)) * 0.5;
    const base = ctx.currentTime + 0.03;
    style.forEach(([freq, delay]) => {
      const dur = kind === 'urgent' ? 0.7 : 1.1;
      partial(ctx, freq, base + delay, dur, gain);
    });
    if (kind === 'urgent' && cfg.vibrate && isNative() && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate([120, 80, 120]); } catch (e) { /* motor absent */ }
    }
  }

  /**
   * Parses HH:MM time string to minutes since midnight
   * @param {string} hhmm - Time string
   * @returns {number|null} Minutes or null
   */
  function minutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    return m ? (Number(m[1]) * 60) + Number(m[2]) : null;
  }

  /**
   * Checks if current time is within quiet hours
   * @param {object} cfg - Settings object
   * @returns {boolean} True if in quiet hours
   */
  function inQuietHours(cfg) {
    const from = minutes(cfg.quietFrom);
    const to = minutes(cfg.quietTo);
    if (from == null || to == null || from === to) return false;
    const now = new Date();
    const at = now.getHours() * 60 + now.getMinutes();
    return from < to ? (at >= from && at < to) : (at >= from || at < to);
  }

  /**
   * Wraps a name in angle brackets for translation
   * @param {*} value - Name value
   * @param {string} generic - Generic fallback
   * @returns {string} Wrapped name
   */
  function name(value, generic) {
    const s = String(value == null ? '' : value).trim();
    return '<' + (s || generic) + '>';
  }

  /**
   * Gets "from" or "to" for loan type
   * @param {object} l - Loan object
   * @returns {string} "from" or "to"
   */
  const from = (l) => (l.type === 'I lent' ? 'from' : 'to');

  /**
   * Collects all active notifications for current state
   * @returns {Array<object>} Array of notification objects
   */
  function collect() {
    const s = S.get();
    if (!s) return [];
    const cfg = settings();
    const out = [];
    const money = U.fmtMoney;
    const cur = s.config.currency || 'KES';
    const today = U.todayISO();
    const lead = Math.max(0, Number(cfg.leadDays) || 0);
    const loans = S.loansSummary();
    const push = (n) => out.push(n);

    // --- loans ---
    loans.rows.forEach((l) => {
      if (l.balance <= 0 || !l.dueDate) return;
      const what = l.type === 'I lent' ? 'owed to you' : 'you owe';
      const days = U.daysBetween(today, l.dueDate);
      if (days < 0) {
        if (!cfg.rules.overdue) return;
        push({
          id: `loan-overdue-${l.id}`,
          kind: 'urgent', icon: 'alert',
          title: `Loan ${from(l)} ${name(l.person, 'a loan')} is ${l.daysOverdue} day${l.daysOverdue === 1 ? '' : 's'} late`,
          body: `${money(l.balance)} ${what} · was due ${U.fmtDate(l.dueDate, 'short')}`,
          route: 'loans', query: 'loan=' + encodeURIComponent(l.id), action: 'Review loans',
        });
      } else if (days === 0) {
        if (!cfg.rules.dueToday) return;
        push({
          id: `loan-today-${l.id}`,
          kind: 'warn', icon: 'calendarDays',
          title: `Loan ${from(l)} ${name(l.person, 'a loan')} is due today`,
          body: `${money(l.balance)} ${what} · ${l.type === 'I lent' ? 'chase it up' : 'arrange to pay'}`,
          route: 'loans', query: 'loan=' + encodeURIComponent(l.id), action: 'Review loans',
        });
      } else if (days <= lead) {
        if (!cfg.rules.dueSoon) return;
        push({
          id: `loan-soon-${l.id}-${l.dueDate}`,
          kind: 'info', icon: 'calendarDays',
          title: `Loan ${from(l)} ${name(l.person, 'a loan')} is due in ${days} day${days === 1 ? '' : 's'}`,
          body: `${money(l.balance)} ${what} · due ${U.fmtDate(l.dueDate, 'short')}`,
          route: 'loans', query: 'loan=' + encodeURIComponent(l.id), action: 'Review loans',
        });
      }
    });

    // --- payroll ---
    if (M.Payroll && M.Payroll.summary) {
      M.Payroll.summary(s).rows.forEach((r) => {
        if (!r.emp.active || r.days == null) return;
        const days = r.days;
        const who = name(r.emp.name, 'an employee');
        if (days < 0) {
          if (!cfg.rules.overdue) return;
          push({
            id: `payroll-overdue-${r.emp.id}-${r.due}`,
            kind: 'urgent', icon: 'alert',
            title: `${who} has not been paid`,
            body: `${money(r.balance != null ? r.balance : r.emp.amount)} outstanding · was due ${U.fmtDate(r.due, 'short')}`,
            route: 'payroll', query: 'employee=' + encodeURIComponent(r.emp.id), action: 'Pay now',
          });
        } else if (days === 0) {
          if (!cfg.rules.dueToday) return;
          push({
            id: `payroll-today-${r.emp.id}-${r.due}`,
            kind: 'warn', icon: 'calendarDays',
            title: `${who} is due to be paid today`,
            body: `${money(r.emp.amount)} · ${M.Payroll.PERIODS[r.emp.period].label.toLowerCase()}`,
            route: 'payroll', query: 'employee=' + encodeURIComponent(r.emp.id), action: 'Pay now',
          });
        } else if (days <= lead) {
          if (!cfg.rules.dueSoon) return;
          push({
            id: `payroll-soon-${r.emp.id}-${r.due}`,
            kind: 'info', icon: 'calendarDays',
            title: `${who} is due in ${days} day${days === 1 ? '' : 's'}`,
            body: `${money(r.emp.amount)} · due ${U.fmtDate(r.due, 'short')}`,
            route: 'payroll', query: 'employee=' + encodeURIComponent(r.emp.id), action: 'Review payroll',
          });
        }
      });
    }

    // --- recurring entries ---
    if (cfg.rules.recurring && M.Recurring && M.Recurring.rules) {
      const month = U.currentMonthKey();
      const nowDate = new Date();
      let list = [];
      try { list = M.Recurring.rules(); } catch (e) { list = []; }
      list.forEach((r) => {
        if (!r.active || r.lastRun === month) return;
        const label = String(r.name || '').trim();
        const amount = Number(r.amount) || 0;
        if (!label || amount <= 0) return;
        const date = M.Recurring.thisMonthDate(r, nowDate);
        const days = U.daysBetween(today, date);
        if (days < 1 || days > lead) return;
        const income = r.kind === 'income';
        const unit = days === 1 ? 'day' : 'days';
        push({
          id: `recurring-${r.id}-${date}`,
          kind: income ? 'good' : 'info',
          icon: income ? 'trendUp' : 'calendarDays',
          title: income
            ? `Your ${name(label, 'recurring entry')} arrives in ${days} ${unit}`
            : `Your ${name(label, 'recurring entry')} is due in ${days} ${unit}`,
          body: income
            ? `${money(amount)} expected · ${U.fmtDate(date, 'short')}`
            : `${money(amount)} due · ${U.fmtDate(date, 'short')}`,
          route: 'settings', query: 'section=recurring&row=' + encodeURIComponent(r.id), action: 'Review recurring',
        });
      });
    }

    // --- this month's money ---
    const stats = S.monthlyStats(U.currentMonthKey(), s);
    if (cfg.rules.budget) {
      (s.config.categories || []).forEach((c) => {
        if (!(c.budget > 0)) return;
        const spent = stats.categories[c.name] || 0;
        if (spent > c.budget) {
          push({
            id: `budget-${c.name}-${stats.key}`,
            kind: 'warn', icon: 'alert',
            title: `Budget for ${name(c.name, 'this category')} is over`,
            body: `${money(spent - c.budget)} past your ${money(c.budget)} limit this month`,
            route: 'spending', query: 'category=' + encodeURIComponent(c.name) + '&month=' + stats.key, action: 'See the breakdown',
          });
        }
      });
    }

    if (cfg.rules.essentials && s.config.essentials > 0) {
      const essentials = Number(s.config.essentials) || 0;
      if (stats.income > 0 && stats.income < essentials) {
        push({
          id: `essentials-${stats.key}`,
          kind: 'warn', icon: 'shield',
          title: 'This month is not covering essentials',
          body: `Income of ${money(stats.income)} is ${money(essentials - stats.income)} short of your ${money(essentials)} essentials`,
          route: 'settings', query: 'focus=essentials', action: 'Review essentials',
        });
      }
    }

    // --- savings goal ---
    if (cfg.rules.milestone && s.config.goal > 0) {
      const value = S.goalState(s).saved;
      const pct = U.clamp(value / s.config.goal, 0, 1);
      const step = Math.floor(pct * 4); /* 0,1,2,3,4 → 25% steps */
      if (step > 0) {
        push({
          id: `milestone-${s.config.goal}-${step}`,
          kind: 'good', icon: 'trendUp',
          title: step >= 4 ? 'Savings goal reached' : `${step * 25}% of your savings goal`,
          body: step >= 4
            ? `${money(value)} against a ${money(s.config.goal)} goal`
            : `${money(value)} of ${money(s.config.goal)} — keep going`,
          route: 'savings', query: 'target=goal', action: 'See savings',
        });
      }
    }

    // --- the daily insight ---
    if (cfg.rules.insight) {
      const afterInsight = minutes(cfg.insightAt);
      const nowMinute = new Date().getHours() * 60 + new Date().getMinutes();
      if (afterInsight == null || nowMinute >= afterInsight) {
        const book = S.goalState(s);
        const worth = book.netWorth;
        const month = S.monthlyStats(U.currentMonthKey(), s);
        const overspent = month.spending > month.income;
        const focus = overspent
          ? `Spending is ${money(month.spending - month.income)} ahead of income this month`
          : (book.goal > 0
            ? `${U.pct(book.progress, 0)} of your ${money(book.goal)} goal — ${money(book.remaining)} to go`
            : `${money(month.net)} kept out of ${money(month.income)} earned this month`);
        push({
          id: `insight-${today}`,
          kind: overspent ? 'warn' : 'good',
          icon: overspent ? 'alert' : 'lineChart',
          title: `Your money today: ${money(worth)}`,
          body: focus,
          route: 'dashboard', query: 'target=worth', action: 'See the dashboard',
        });
      }
    }

    // --- nothing logged today ---
    if (cfg.rules.daily) {
      const after = minutes(cfg.dailyAfter);
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (after == null || nowMin >= after) {
        const logged = s.income.some((t) => t.date === today) || s.spending.some((t) => t.date === today);
        if (!logged) {
          push({
            id: `daily-empty-${today}`,
            kind: 'info', icon: 'fileText',
            title: 'Nothing logged today',
            body: 'A quick entry keeps the dashboard honest — it takes ten seconds.',
            route: 'income', action: 'Add an entry',
          });
        }
      }
    }

    // --- sync needs a human ---
    if (cfg.rules.sync && M.Sync && M.Sync.isConfigured()) {
      const st = M.Sync.status;
      if (st.state === 'reauth') {
        push({
          id: 'sync-reauth',
          kind: 'warn', icon: 'cloudOff',
          title: 'Sync needs your password again',
          body: 'Sign in again to start syncing this device.',
          route: 'settings', query: 'section=cloud&target=cloud', action: 'Open settings',
        });
      } else if (st.state === 'error' && st.error) {
        push({
          id: 'sync-error-' + String(st.error).slice(0, 24),
          kind: 'warn', icon: 'cloudOff',
          title: 'Sync could not finish',
          body: st.error,
          route: 'settings', query: 'section=cloud&target=cloud', action: 'Open settings',
        });
      }
    }

    /* --- a backup that is getting old --------------------------------- */
    /* Cloud sync is a copy, not a backup: a mistyped delete syncs too. One
       JSON file a month is the cheap insurance worth nagging about. */
    if (cfg.rules.backup && (s.income.length || s.spending.length || s.loans.length)) {
      let at = null;
      try { at = localStorage.getItem('moneta.backup.last.v1'); } catch (e) { at = null; }
      const days = at ? U.daysBetween(String(at).slice(0, 10), today) : null;
      if (days == null || days >= 30) {
        push({
          id: `backup-old-${today.slice(0, 7)}`,
          kind: 'info', icon: 'download',
          title: at ? `Your last backup was ${days} days ago` : 'No backup has been downloaded yet',
          body: 'One JSON file holds everything, and it takes a second to download.',
          route: 'settings', query: 'section=data', action: 'Open settings',
        });
      }
    }

    void cur;
    return out;
  }

  /**
   * Gets notification history for current account
   * @returns {Array<object>} History array
   */
  function history() { return read(accountKey(HIST_PREFIX), []); }

  /**
   * Remembers a notification in history
   * @param {object} item - Notification item
   */
  function remember(item) {
    const list = history();
    if (list.some((h) => h.id === item.id)) return;
    list.unshift({ id: item.id, kind: item.kind, icon: item.icon, title: item.title, body: item.body, route: item.route, query: item.query || '', action: item.action || '', at: Date.now(), read: false });
    write(accountKey(HIST_PREFIX), list.slice(0, 40));
    emitUnread();
  }

  /**
   * Gets count of unread notifications
   * @returns {number} Unread count
   */
  function unreadCount() { return history().filter((h) => !h.read).length; }

  /**
   * Marks a notification as read
   * @param {string} id - Notification ID
   */
  function markRead(id) {
    const list = history();
    let changed = false;
    list.forEach((h) => { if (h.id === id && !h.read) { h.read = true; changed = true; } });
    if (changed) { write(accountKey(HIST_PREFIX), list); emitUnread(); }
  }

  /**
   * Marks all notifications as read
   */
  function markAllRead() {
    write(accountKey(HIST_PREFIX), history().map((h) => Object.assign(h, { read: true })));
    emitUnread();
  }

  /**
   * Clears notification history
   */
  function clearHistory() { write(accountKey(HIST_PREFIX), []); emitUnread(); }

  /** @type {Set<Function>} Unread count listeners */
  let unreadListeners = new Set();

  /**
   * Emits unread count change to listeners
   */
  function emitUnread() {
    const n = unreadCount();
    unreadListeners.forEach((fn) => { try { fn(n); } catch (e) {} });
    if (M.UI && M.UI.updateNotifyBadge) M.UI.updateNotifyBadge(n);
    syncBadge(n);
  }

  /**
   * Subscribes to unread count changes
   * @param {Function} fn - Callback function
   * @returns {Function} Unsubscribe function
   */
  function onUnread(fn) { unreadListeners.add(fn); return () => unreadListeners.delete(fn); }

  /**
   * Gets delivered notifications map
   * @returns {object} Delivered map
   */
  function deliveredMap() {
    const saved = read(accountKey(DELIVERED_PREFIX), null);
    if (saved && typeof saved === 'object') return saved;
    const seeded = {};
    history().forEach((h) => { seeded[h.id] = h.at || Date.now(); });
    Object.keys(seenMap()).forEach((id) => { seeded[id] = Date.now(); });
    write(accountKey(DELIVERED_PREFIX), seeded);
    return seeded;
  }

  /**
   * Saves delivered notifications map with size cap
   * @param {object} map - Delivered map
   */
  function saveDelivered(map) {
    const keys = Object.keys(map);
    if (keys.length > 1500) {
      keys.sort((a, b) => (map[a] || 0) - (map[b] || 0));
      keys.slice(0, keys.length - 1500).forEach((k) => delete map[k]);
    }
    write(accountKey(DELIVERED_PREFIX), map);
  }

  /**
   * Gets legacy seen map (for migration)
   * @returns {object} Seen map
   */
  function seenMap() { return read(accountKey(SEEN_PREFIX), {}); }

  /* ------------------------------------------------------------- snoozing */
  /* A snoozed alert is not delivered, not shown and not remembered as
     delivered: it simply waits until its time is up and then arrives as if it
     were new. Sleeping is per account, like everything else here. */

  /**
   * Gets the snooze map (alert id to wake timestamp)
   * @returns {object} Snooze map
   */
  function snoozeMap() { return read(accountKey(SNOOZE_PREFIX), {}); }

  /**
   * Gets the wake timestamp of a snooze entry (old builds stored a bare number)
   * @param {number|object} entry - Snooze entry
   * @returns {number} Wake timestamp
   */
  function wakeOf(entry) { return Number(entry && entry.until != null ? entry.until : entry) || 0; }

  /**
   * Checks whether an alert is snoozed, dropping expired entries on the way
   * @param {string} id - Alert id
   * @returns {boolean} True while it sleeps
   */
  function isSnoozed(id) {
    const map = snoozeMap();
    const until = wakeOf(map[id]);
    if (!until) return false;
    if (until > Date.now()) return true;
    delete map[id];
    write(accountKey(SNOOZE_PREFIX), map);
    return false;
  }

  /**
   * Snoozes an alert, keeping enough of it to show in the bell while it sleeps
   * @param {string} id - Alert id
   * @param {number} [minutes] - How long to sleep it
   * @param {object} [meta] - The alert itself (title, kind, icon, route, query)
   * @returns {number} Wake timestamp
   */
  function snooze(id, minutes, meta) {
    const span = Math.max(1, Number(minutes) || Number(settings().snoozeMinutes) || 60);
    const map = snoozeMap();
    const until = Date.now() + span * 60000;
    const m = meta || {};
    map[id] = {
      until,
      title: String(m.title || ''), kind: String(m.kind || 'info'),
      icon: String(m.icon || 'info'), route: String(m.route || ''), query: String(m.query || ''),
    };
    write(accountKey(SNOOZE_PREFIX), map);
    /* A copy already queued with the OS would arrive mid-nap, which is the
       opposite of what sleeping it asked for: withdraw it. */
    cancelNative(id);
    return until;
  }

  /**
   * Wakes a snoozed alert now
   * @param {string} id - Alert id
   */
  function unsnooze(id) {
    const map = snoozeMap();
    delete map[id];
    write(accountKey(SNOOZE_PREFIX), map);
  }

  /**
   * Lists the alerts still sleeping, soonest first
   * @returns {Array<{id: string, until: number, title: string, kind: string, icon: string, route: string, query: string}>} Sleeping alerts
   */
  function snoozedList() {
    const map = snoozeMap();
    const now = Date.now();
    return Object.keys(map)
      .filter((id) => wakeOf(map[id]) > now)
      .map((id) => {
        const entry = map[id];
        const e = entry && typeof entry === 'object' ? entry : {};
        return { id, until: wakeOf(entry), title: e.title || id, kind: e.kind || 'info', icon: e.icon || 'info', route: e.route || '', query: e.query || '' };
      })
      .sort((a, b) => a.until - b.until);
  }

  /**
   * Ensures Android notification channel exists
   * @returns {Promise<void>}
   */
  let channelPromise = null;
  function ensureChannel() {
    const native = nativePlugin();
    if (!native || typeof native.createChannel !== 'function') return Promise.resolve();
    if (!channelPromise) {
      channelPromise = Promise.resolve(native.createChannel({
        id: CHANNEL_ID,
        name: M.I18n.t('notify.title'),
        description: M.I18n.t('notify.sub'),
        importance: 3,
        visibility: 1,
        vibration: true,
        lights: true,
        lightColor: '#0E9F9A',
      })).catch(() => { channelPromise = null; });
    }
    return channelPromise;
  }

  /**
   * Checks native notification permission
   * @param {boolean} request - Whether to request permission
   * @returns {Promise<string|null>} Permission status
   */
  async function nativePermission(request) {
    const native = nativePlugin();
    if (!native) return null;
    try {
      if (typeof native.checkPermissions === 'function') {
        const status = await native.checkPermissions();
        const value = status && status.display;
        if (value === 'granted' || value === 'denied') return value;
      }
      if (!request || typeof native.requestPermissions !== 'function') return 'prompt';
      const result = await native.requestPermissions();
      return (result && result.display) || 'prompt';
    } catch (e) { return 'denied'; }
  }

  /**
   * Gets OS notification permission (web or native)
   * @returns {Promise<string>} Permission status
   */
  async function osPermission() {
    const native = await nativePermission(true);
    if (native !== null) return native;
    if (typeof Notification === 'function') {
      if (Notification.permission === 'granted') return 'granted';
      if (Notification.permission === 'denied') return 'denied';
      try { return await Notification.requestPermission(); } catch (e) { return 'denied'; }
    }
    return 'unsupported';
  }

  /**
   * Requests notification permission once per install
   * @returns {Promise<void>}
   */
  async function ensurePermissionOnce() {
    if (!isNative()) return;
    const key = CFG_KEY + '.asked';
    if (read(key, false)) return;
    write(key, true);
    await nativePermission(true);
  }

  /**
   * App name (never translated)
   * @returns {string} App name
   */
  function T() {
    return 'Moneta';
  }

  /**
   * Checks if running on native platform (Android/iOS)
   * @returns {boolean} True if native
   */
  function isNative() {
    const c = window.Capacitor;
    return !!(c && c.isNativePlatform && c.isNativePlatform());
  }

  /**
   * Gets Capacitor LocalNotifications plugin
   * @returns {object|null} Plugin or null
   */
  function nativePlugin() {
    const c = window.Capacitor;
    if (!c || !c.isNativePlatform || !c.isNativePlatform()) return null;
    const p = c.Plugins && c.Plugins.LocalNotifications;
    return p && typeof p.schedule === 'function' ? p : null;
  }

  /**
   * Cancels a native notification by alert ID
   * @param {string} alertId - Alert ID
   */
  function cancelNative(alertId) {
    const native = nativePlugin();
    if (!native || typeof native.cancel !== 'function') return;
    try { native.cancel({ notifications: [{ id: hashId(alertId) }] }); } catch (e) { /* not queued */ }
  }

  /**
   * Sends notification to OS (desktop toast or Android notification)
   * @param {object} item - Notification item
   * @param {boolean} force - Force send even if app is visible
   * @returns {Promise<void>}
   */
  async function sendOs(item, force) {
    const cfg = settings();
    if (!cfg.os) return;
    if (!force && typeof document !== 'undefined' && !document.hidden) return;
    const title = M.I18n.say(item.title || '');
    const body = M.I18n.say(item.body || '');
    const text = `${title}${item.body ? ' — ' + body : ''}`;

    const desk = window.MonetaDesktop;
    if (desk && typeof desk.notify === 'function') {
      try {
        const posted = await desk.notify({ title: T(), body: text, route: (item.route || '') + (item.query ? '?' + item.query : ''), kind: item.kind || 'info' });
        if (posted) return;
      } catch (e) { /* fall through */ }
    }

    try {
      if (!isNative() && typeof Notification === 'function' && Notification.permission === 'granted') {
        const note = new Notification(T(), { body: text, tag: item.id, icon: iconUrl() });
        note.onclick = () => {
          try { window.focus(); } catch (e) { /* ignore */ }
          if (item.route) window.location.hash = '#/' + item.route + (item.query ? '?' + item.query : '');
          note.close();
        };
        return;
      }
    } catch (e) { /* fall through to the plugin */ }
    const native = nativePlugin();
    if (native) {
      try {
        await ensureChannel();
        await native.schedule({
          notifications: [{
            id: hashId(item.id),
            title,
            body,
            smallIcon: 'ic_stat_moneta',
            channelId: CHANNEL_ID,
            autoCancel: true,
            extra: {
              alertId: item.id, kind: item.kind || 'info', icon: item.icon || 'info',
              route: item.route || '', query: item.query || '', action: item.action || '',
            },
          }],
        });
      } catch (e) { /* already surfaced in-app */ }
    }
  }

  /**
   * Clears delivered notifications from Android tray
   * @returns {Promise<void>}
   */
  async function clearTray() {
    const native = nativePlugin();
    if (!native || typeof native.removeAllDeliveredNotifications !== 'function') return;
    try { await native.removeAllDeliveredNotifications(); } catch (e) { /* nothing shown */ }
  }

  /**
   * Sets up listeners for notification taps on Android
   */
  function listenTaps() {
    const native = nativePlugin();
    if (!native || typeof native.addListener !== 'function' || listenTaps.done) return;
    listenTaps.done = true;
    try {
      native.addListener('localNotificationActionPerformed', (event) => {
        const note = event && event.notification;
        const extra = (note && note.extra) || {};
        const id = extra.alertId || (extra.dailyInsight ? `insight-${U.todayISO()}` : null);
        if (id) {
          const known = deliveredMap();
          known[id] = Date.now();
          saveDelivered(known);
          markRead(id);
        }
        try {
          if (note && note.id != null && typeof native.removeDeliveredNotificationsById === 'function') {
            native.removeDeliveredNotificationsById({ ids: [note.id] });
          }
          if (id && typeof native.cancel === 'function') native.cancel({ notifications: [{ id: hashId(id) }] });
        } catch (e) { /* already gone */ }
        if (extra.route) openRoute(extra.route + (extra.query ? '?' + extra.query : ''));
      });
    } catch (e) { /* the tap still opens the app */ }
  }

  /**
   * Sets up listener for desktop toast navigation
   */
  function listenDesktop() {
    const desk = window.MonetaDesktop;
    if (!desk || typeof desk.onNavigate !== 'function' || listenDesktop.done) return;
    listenDesktop.done = true;
    try {
      desk.onNavigate((route) => openRoute(route));
    } catch (e) { /* the toast still opens the app */ }
  }

  /**
   * Adopts OS-delivered notifications into history on app start
   * @returns {Promise<void>}
   */
  async function adoptDeliveredOs() {
    const native = nativePlugin();
    if (!native || typeof native.getDeliveredNotifications !== 'function') return;
    try {
      const res = await native.getDeliveredNotifications();
      const known = deliveredMap();
      const removeIds = [];
      let changed = false;
      (res.notifications || []).forEach((note) => {
        const extra = note.extra || {};
        const id = extra.alertId || (extra.dailyInsight ? `insight-${U.todayISO()}` : null);
        if (!id) return;
        removeIds.push(note.id);
        if (known[id]) return;
        known[id] = Date.now();
        changed = true;
        remember({
          id,
          kind: extra.kind || 'info',
          icon: extra.icon || 'info',
          title: note.title,
          body: note.body,
          route: extra.route || '',
          query: extra.query || '',
          action: extra.action || '',
        });
      });
      if (changed) saveDelivered(known);
      if (removeIds.length && typeof native.removeDeliveredNotificationsById === 'function') {
        await native.removeDeliveredNotificationsById({ ids: removeIds });
      } else if (typeof native.removeAllDeliveredNotifications === 'function') {
        await native.removeAllDeliveredNotifications();
      }
    } catch (e) { /* nothing to adopt */ }
  }

  /* A notification tapped while the app is closed or signed out has no page
     to land on yet: the destination is kept and followed after the next
     sign-in instead of being dropped. */
  const PENDING_KEY = 'moneta.notify.pending.v1';

  /**
   * Opens the page a notification is about, stashing it when no ledger is open
   * @param {string} route - Route, optionally with a ?query
   */
  function openRoute(route) {
    const target = String(route || '');
    if (!target) return;
    if (!M.Auth || !M.Auth.current()) { write(PENDING_KEY, target); return; }
    window.location.hash = '#/' + target;
  }

  /**
   * Takes (and clears) the destination stashed before sign-in
   * @returns {string} Route or empty string
   */
  function takePendingRoute() {
    const target = read(PENDING_KEY, '');
    if (target) write(PENDING_KEY, '');
    return target;
  }

  /**
   * Hashes string to stable numeric ID for Android
   * @param {string} text - Text to hash
   * @returns {number} Numeric ID
   */
  function hashId(text) {
    let h = 0;
    const str = String(text);
    for (let i = 0; i < str.length; i++) h = ((h * 31) + str.charCodeAt(i)) | 0;
    return Math.abs(h) % 1000000;
  }

  /**
   * Gets app icon URL for web notifications
   * @returns {string|undefined} Icon URL
   */
  function iconUrl() {
    try {
      return new URL('assets/icon.png', document.baseURI).href;
    } catch (e) { return undefined; }
  }

  /**
   * Debounced native notification scheduler
   */
  let scheduleTimer = null;
  function scheduleNativeSoon(delay) {
    clearTimeout(scheduleTimer);
    scheduleTimer = setTimeout(scheduleNative, delay || 1200);
  }

  /**
   * Rebuilds Android scheduled notifications from current ledger state
   * @returns {Promise<void>}
   */
  async function scheduleNative() {
    const native = nativePlugin();
    if (!native || !S.get()) return;
    const cfg = settings();
    const now = Date.now();
    const pending = [];
    const known = deliveredMap();
    const add = (alertId, title, body, at, extra) => {
      if (known[alertId]) return;
      /* Sleeping alerts are not queued with the OS either: they are rescheduled
         on the next rebuild after they wake. */
      if (isSnoozed(alertId)) return;
      if (!(at && at.getTime() > now + 60000)) return;
      pending.push({
        id: hashId(alertId),
        title: M.I18n.say(title),
        body: M.I18n.say(body),
        schedule: { at, allowWhileIdle: true },
        channelId: CHANNEL_ID,
        smallIcon: 'ic_stat_moneta',
        autoCancel: true,
        extra: Object.assign({ alertId }, extra || {}),
      });
    };
    const eightOn = (dateISO) => new Date(`${dateISO}T08:00:00`);
    /* Exact device alarms: the OS drops allowWhileIdle schedules to
       inexact windows unless the exact-alarm permission is granted, which
       would make payment reminders drift. Ask once, politely; inexact is
       the fallback and the in-app bell still covers everything. */

    if (cfg.enabled && cfg.os) {
      const loans = S.loansSummary();
      loans.rows.forEach((l) => {
        if (l.balance <= 0 || !l.dueDate) return;
        const what = l.type === 'I lent' ? 'owed to you' : 'you owe';
        const lead = Math.max(0, Number(cfg.leadDays) || 0);
        const money = `${U.fmtMoney(l.balance)} ${what}`;
        if (cfg.rules.dueSoon && lead > 0) {
          add(`loan-soon-${l.id}-${l.dueDate}`,
            `Loan ${from(l)} ${name(l.person, 'a loan')} is due in ${lead} day${lead === 1 ? '' : 's'}`,
            money,
            eightOn(U.addDaysISO(l.dueDate, -lead)),
            { kind: 'warn', icon: 'calendarDays', route: 'loans', query: 'loan=' + encodeURIComponent(l.id), action: 'Review loans' });
        }
        if (cfg.rules.dueToday) {
          add(`loan-today-${l.id}`,
            `Loan ${from(l)} ${name(l.person, 'a loan')} is due today`,
            money,
            eightOn(l.dueDate),
            { kind: 'warn', icon: 'calendarDays', route: 'loans', query: 'loan=' + encodeURIComponent(l.id), action: 'Review loans' });
        }
        if (cfg.rules.overdue) {
          add(`loan-overdue-${l.id}`,
            `Loan ${from(l)} ${name(l.person, 'a loan')} is overdue`,
            `${money} · due ${U.fmtDate(l.dueDate, 'short')}`,
            eightOn(U.addDaysISO(l.dueDate, 1)),
            { kind: 'urgent', icon: 'alert', route: 'loans', query: 'loan=' + encodeURIComponent(l.id), action: 'Review loans' });
        }
      });

      if (M.Payroll && M.Payroll.summary) {
        const leadPay = Math.max(0, Number(cfg.leadDays) || 0);
        M.Payroll.summary().rows.forEach((r) => {
          if (!r.emp.active || r.days == null) return;
          const who = name(r.emp.name, 'an employee');
          const moneyTxt = U.fmtMoney(r.emp.amount);
          if (cfg.rules.dueSoon && leadPay > 0 && r.days > 0) {
            add(`payroll-soon-${r.emp.id}-${r.due}`,
              `${who} is due in ${leadPay} day${leadPay === 1 ? '' : 's'}`,
              `${moneyTxt} · due ${U.fmtDate(r.due, 'short')}`,
              eightOn(U.addDaysISO(r.due, -leadPay)),
              { kind: 'warn', icon: 'calendarDays', route: 'payroll', query: 'employee=' + encodeURIComponent(r.emp.id), action: 'Review payroll' });
          }
          if (cfg.rules.dueToday && r.days === 0) {
            add(`payroll-today-${r.emp.id}-${r.due}`,
              `${who} is due to be paid today`,
              moneyTxt,
              eightOn(r.due),
              { kind: 'warn', icon: 'calendarDays', route: 'payroll', query: 'employee=' + encodeURIComponent(r.emp.id), action: 'Pay now' });
          }
          if (cfg.rules.overdue && r.days < 0) {
            add(`payroll-overdue-${r.emp.id}-${r.due}`,
              `${who} has not been paid`,
              `${moneyTxt} · was due ${U.fmtDate(r.due, 'short')}`,
              eightOn(U.addDaysISO(r.due, 1)),
              { kind: 'urgent', icon: 'alert', route: 'payroll', query: 'employee=' + encodeURIComponent(r.emp.id), action: 'Pay now' });
          }
        });
      }

      /* Daily workers: one evening reminder to record close of day, on
         days when at least one daily worker still has no entry. */
      if (cfg.rules.dueSoon && M.Payroll && M.Payroll.ensure) {
        const pr = M.Payroll.ensure(S.get());
        const dailyActive = pr.employees.filter((e) => e.active && e.payType === 'daily');
        if (dailyActive.length) {
          const todayISO = U.todayISO();
          const missing = dailyActive.filter((e) => !pr.payments.some((p) => p.employeeId === e.id && p.date === todayISO)
            && !pr.attendance.some((a) => a.employeeId === e.id && a.date === todayISO && !a.worked));
          if (missing.length) {
            add(`payroll-cod-${todayISO}`,
              'Close of day: record today’s daily pay',
              `${missing.length} daily worker${missing.length === 1 ? '' : 's'} still to record`,
              new Date(todayISO + 'T18:00:00'),
              { kind: 'warn', icon: 'calendarDays', route: 'payroll', query: 'type=daily', action: 'Record close of day' });
          }
        }
      }

      const recurringLead = Math.max(0, Number(cfg.leadDays) || 0);
      if (cfg.rules.recurring && recurringLead > 0 && M.Recurring && M.Recurring.rules) {
        const month = U.currentMonthKey();
        const nowDate = new Date();
        let list = [];
        try { list = M.Recurring.rules(); } catch (e) { list = []; }
        list.forEach((r) => {
          if (!r.active || r.lastRun === month) return;
          const label = String(r.name || '').trim();
          const amount = Number(r.amount) || 0;
          if (!label || amount <= 0) return;
          const date = M.Recurring.thisMonthDate(r, nowDate);
          const income = r.kind === 'income';
          add(`recurring-${r.id}-${date}`,
            income
              ? `Your ${name(label, 'recurring entry')} arrives in ${recurringLead} day${recurringLead === 1 ? '' : 's'}`
              : `Your ${name(label, 'recurring entry')} is due in ${recurringLead} day${recurringLead === 1 ? '' : 's'}`,
            `${U.fmtMoney(amount)} ${income ? 'expected' : 'due'} · ${U.fmtDate(date, 'short')}`,
            eightOn(U.addDaysISO(date, -recurringLead)),
            { kind: income ? 'good' : 'info', icon: income ? 'trendUp' : 'calendarDays', route: 'settings', query: 'section=recurring&row=' + encodeURIComponent(r.id), action: 'Review recurring' });
        });
      }
    }

    const insightAt = cfg.enabled && cfg.os && cfg.rules.insight ? nextAt(cfg.insightAt) : null;
    if (insightAt) {
      pending.push({
        id: hashId('native-daily-insight'),
        title: M.I18n.say('Your money today'),
        body: M.I18n.say('A short read on net worth and this month — open Moneta to see it.'),
        schedule: { at: insightAt, allowWhileIdle: true, every: 'day' },
        channelId: CHANNEL_ID,
        smallIcon: 'ic_stat_moneta',
        autoCancel: true,
        extra: { dailyInsight: true, kind: 'good', icon: 'lineChart', route: 'dashboard', query: 'target=worth' },
      });
    }

    try {
      await ensureChannel();
      const listed = await native.getPending ? await native.getPending() : { notifications: [] };
      const keep = new Set(pending.map((n) => n.id));
      (listed.notifications || []).forEach((n) => {
        if (!keep.has(n.id)) native.cancel({ notifications: [{ id: n.id }] });
      });
      if (pending.length) await native.schedule({ notifications: pending });
    } catch (e) { /* not fatal — in-app alerts still work */ }
  }

  /**
   * Gets next occurrence of HH:MM time
   * @param {string} hhmm - Time string
   * @returns {Date|null} Next occurrence
   */
  function nextAt(hhmm) {
    const m = minutes(hhmm);
    if (m == null) return null;
    const now = new Date();
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    at.setMinutes(m);
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
    return at;
  }

  /** @type {number|null} Timer ID for periodic checks */
  let timer = null;
  /** @type {boolean} Whether notification engine is running */
  let running = false;
  /** @type {Function|null} Store subscription unsubscribe */
  let storeUnsub = null;

  /** @constant {object} Notification priority ranking */
  const RANK = { urgent: 0, warn: 1, info: 2, good: 3 };

  /**
   * Delivers notifications (in-app popup, sound, OS)
   * @param {Array<object>} items - Notification items
   * @returns {Array<object>} Shown notifications (max 2)
   */
  function deliver(items) {
    const cfg = settings();
    const quiet = inQuietHours(cfg);
    const known = deliveredMap();
    /* A snoozed alert is not delivered at all: it is filtered before it can be
       remembered, so it comes back after its nap as if it were new. */
    const live = (items || []).filter((item) => item && !isSnoozed(item.id));
    const fresh = live.filter((item) => !known[item.id]);
    live.forEach(remember);
    fresh.forEach((item) => { known[item.id] = Date.now(); cancelNative(item.id); });
    saveDelivered(known);
    if (quiet || !fresh.length) return [];
    const rankOf = (item) => (RANK[item.kind] == null ? 2 : RANK[item.kind]);
    /* Critical-only keeps the room for the two kinds that need a person now;
       everything else stays in the bell without a popup. */
    const pool = cfg.criticalOnly ? fresh.filter((item) => rankOf(item) <= 1) : fresh;
    const shown = pool.slice().sort((a, b) => rankOf(a) - rankOf(b)).slice(0, 2);
    shown.forEach((item) => {
      if (M.UI && M.UI.showNotification) M.UI.showNotification(item);
      playSound(item.kind);
      sendOs(item);
    });
    /* One batch is one event: say how much more is waiting rather than
       letting a wall of cards stack up. */
    const rest = fresh.length - shown.length;
    if (rest > 0 && cfg.digest && M.UI && M.UI.toast) {
      M.UI.toast(`${rest} more alert${rest === 1 ? '' : 's'} filed in the bell`, 'info');
    }
    return shown;
  }

  /**
   * Performs a notification check
   */
  function tick() {
    if (!running) return;
    const cfg = settings();
    if (!cfg.enabled) return;
    if (inQuietHours(cfg)) return;
    const s = S.get();
    if (!s || !M.Auth || !M.Auth.current()) return;
    let items = [];
    try { items = collect(); } catch (e) { return; }
    deliver(items);
  }

  let tickSoon = null;
  function tickSoonAfter(delay) {
    clearTimeout(tickSoon);
    tickSoon = setTimeout(tick, delay || 800);
  }

  /**
   * Starts notification engine
   */
  function start() {
    stop();
    running = true;
    document.addEventListener('visibilitychange', onVisibility);
    const begin = () => {
      setTimeout(tick, 1200);
      timer = setInterval(tick, 60000);
      scheduleNativeSoon(2000);
    };
    if (isNative()) adoptDeliveredOs().then(begin, begin); else begin();
    if (!storeUnsub && M.Store && M.Store.subscribe) {
      storeUnsub = M.Store.subscribe(() => {
        if (!running) return;
        scheduleNativeSoon(1500);
        tickSoonAfter(900);
      });
    }
    listenTaps();
    listenDesktop();
    if (S.get() && M.Auth && M.Auth.current()) ensurePermissionOnce();
    emitUnread();
    syncDesktop();
    /* A destination stashed by a tap before sign-in is followed now that the
       ledger is open. */
    const pending = takePendingRoute();
    if (pending) setTimeout(() => { window.location.hash = '#/' + pending; }, 700);
  }

  /**
   * Handles visibility change events
   */
  function onVisibility() {
    emitUnread();
    if (!document.hidden && running) adoptDeliveredOs().then(tick, tick);
  }

  /**
   * Stops notification engine
   */
  function stop() {
    running = false;
    if (timer) { clearInterval(timer); timer = null; }
    if (tickSoon) { clearTimeout(tickSoon); tickSoon = null; }
    document.removeEventListener('visibilitychange', onVisibility);
  }

  /**
   * Manual notification check (for bell refresh)
   * @returns {Array<object>} Shown notifications
   */
  function checkNow() {
    const cfg = settings();
    if (!cfg.enabled || !S.get()) return [];
    return deliver(collect());
  }

  /**
   * Preview notification (for settings demo)
   * @param {string} kind - Notification kind
   * @returns {object} Preview notification
   */
  function preview(kind) {
    const item = {
      id: 'preview-' + Date.now(),
      kind: kind || 'info',
      icon: kind === 'urgent' ? 'alert' : kind === 'warn' ? 'shield' : kind === 'good' ? 'trendUp' : 'info',
      title: {
        urgent: 'This is an urgent alert',
        warn: 'This is a warning',
        good: 'This is good news',
        info: 'This is a heads-up',
      }[kind || 'info'],
      body: 'Sounds and popups like this one are what you will get for due dates, budgets and reminders.',
      route: 'settings', action: 'Notification settings',
    };
    if (M.UI && M.UI.showNotification) M.UI.showNotification(item);
    playSound(item.kind);
    sendOs(item, true);
    return item;
  }

  /**
   * Enables notifications and requests OS permission
   * @returns {Promise<{permission: string, settings: object}>} Result
   */
  async function enable() {
    const result = await osPermission();
    const next = saveSettings({ enabled: true });
    if (result === 'granted') saveSettings({ os: true });
    scheduleNativeSoon(300);
    return { permission: result, settings: next };
  }

  /**
   * Disables notifications
   * @returns {object} Updated settings
   */
  function disable() { stop(); return saveSettings({ enabled: false }); }

  /**
   * Generates badge painting (canvas PNG data URL)
   * @param {number} n - Count
   * @returns {string} Data URL
   */
  function badgePainting(n) {
    try {
      const size = 32;
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const g = canvas.getContext('2d');
      if (!g) return '';
      g.fillStyle = '#C93A3F';
      g.beginPath();
      g.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#FFFFFF';
      g.font = `bold ${n > 9 ? 14 : 18}px -apple-system, Segoe UI, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(n > 99 ? '99+' : String(n), size / 2, size / 2 + 1);
      return canvas.toDataURL('image/png');
    } catch (e) { return ''; }
  }

  /**
   * Sets app icon badge count (desktop taskbar or Android)
   * @param {number} count - Badge count
   * @returns {Promise<void>}
   */
  async function setBadge(count) {
    const n = Math.max(0, Number(count) || 0);
    try {
      const desk = window.MonetaDesktop;
      if (desk && typeof desk.badge === 'function') {
        await desk.badge(n ? badgePainting(n) : '', n);
        return;
      }
      const c = window.Capacitor;
      const plugins = (c && c.Plugins) || {};
      const badge = plugins.MonetaBadge;
      if (badge && typeof badge.set === 'function') {
        await badge.set({
          count: n,
          title: n ? M.I18n.tr(`${n} new in Moneta`) : T(),
          body: n ? M.I18n.tr('Open Moneta to see what changed') : '',
        });
        return;
      }
      const push = plugins.PushNotifications || plugins.LocalNotifications;
      if (push && typeof push.setBadge === 'function') await push.setBadge({ count: n });
    } catch (e) { /* a badge is never worth failing over */ }
  }

  /**
   * Syncs badge with unread count
   * @param {number} n - Unread count
   */
  function syncBadge(n) {
    setBadge(Math.max(0, Number(n) || 0));
  }

  M.Notify = {
    DEFAULTS, settings, saveSettings, syncDesktop,
    collect, checkNow, preview,
    start, stop, enable, disable,
    history, markRead, markAllRead, clearHistory, unreadCount, onUnread,
    snooze, unsnooze, isSnoozed, snoozedList,
    osPermission, scheduleNative, scheduleNativeSoon,
    isNative, nextAt, setBadge, syncBadge, ensureChannel,
    adoptDeliveredOs, clearTray, deliveredMap,
    STYLES: Object.keys(STYLES),
  };
})(window.M);