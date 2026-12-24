/* Moneta — recurring entries.

   Rent, salary, school fees, a subscription: money that arrives or leaves on
   the same day every month. Each rule holds what to create and when; on launch
   (and on demand) Moneta checks whether the current month's copy exists yet and
   adds it if not. Nothing is added twice, and a rule can be paused or deleted
   without touching the entries it already made. */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U;
  const S = M.Store;

  const KEY = (name) => `moneta.recurring.v1.${String(name || 'local').toLowerCase()}`;

  /* kind: 'income' | 'spending'. The rest maps onto an entry of that kind. */
  function blank(kind) {
    return {
      id: U.uid('r'),
      kind,
      name: '',
      amount: 0,
      /* day of month, 1..28 (safe in every month) */
      day: 1,
      source: '', category: '', account: '', paidTo: '', notes: '',
      active: true,
      lastRun: null,   /* YYYY-MM of the last month it was added for */
    };
  }

  function rules() {
    const name = M.Auth && M.Auth.current ? M.Auth.current() : 'local';
    try { return JSON.parse(localStorage.getItem(KEY(name)) || '[]') || []; }
    catch (e) { return []; }
  }

  function save(list) {
    const name = M.Auth && M.Auth.current ? M.Auth.current() : 'local';
    try { localStorage.setItem(KEY(name), JSON.stringify(list || [])); } catch (e) { /* private mode */ }
  }

  function monthOf(iso) { return String(iso || '').slice(0, 7); }

  /* Today as the ledger writes it: local year, month and day. Using the UTC
     date instead makes a rule set for the 1st read as a future one every
     evening in a timezone east of UTC, which is the whole point of "due". */
  function localISO(now) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /* The date this month's copy should carry. Day 31 falls back to the month end. */
  function thisMonthDate(rule, now) {
    const y = now.getFullYear();
    const m = now.getMonth();
    const last = new Date(y, m + 1, 0).getDate();
    const day = Math.max(1, Math.min(Number(rule.day) || 1, last));
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  /* The next date this rule should post, or null while it is paused. This
     month's copy rolls to next month when its day has already passed, when
     it was already entered (lastRun), or when it was skipped (skipMonth). */
  function nextDate(rule, from) {
    if (!rule || rule.active === false) return null;
    const now = from instanceof Date ? from
      : typeof from === 'string' && from ? new Date(`${from.slice(0, 10)}T12:00:00`) : new Date();
    if (Number.isNaN(now.getTime())) return null;
    const today = localISO(now);
    const month = monthOf(today);
    const date = thisMonthDate(rule, now);
    if (date >= today && rule.lastRun !== month && rule.skipMonth !== month) return date;
    return thisMonthDate(rule, new Date(now.getFullYear(), now.getMonth() + 1, 1));
  }

  /* Posts one rule's entry for this month and says what it made. This is the
     one path a posting takes, so "add this month now" and the launch check
     can never disagree about what an entry looks like. Callers decide
     whether the rule may post (active, due, not already run); this just
     posts it. */
  function postRule(rule, now) {
    const date = thisMonthDate(rule, now);
    const amount = Number(rule.amount) || 0;
    const id = U.uid(rule.kind === 'income' ? 'i' : 's');
    if (rule.kind === 'income') {
      S.commit((st) => st.income.push({
        id, date, amount, source: rule.source || rule.name,
        account: rule.account || '', notes: rule.notes || rule.name + ' (recurring)',
      }));
    } else {
      S.commit((st) => st.spending.push({
        id, date, amount, category: rule.category || 'Uncategorised',
        paidTo: rule.paidTo || '', account: rule.account || '',
        notes: rule.notes || rule.name + ' (recurring)', assetFlag: '', assetValue: null,
      }));
    }
    /* Remember the source or category so the dropdowns grow with it. */
    if (rule.source && S.remember) S.remember('source', rule.source);
    if (rule.category && S.remember) S.remember('category', rule.category);
    return { rule: rule.name, kind: rule.kind, amount, date, id };
  }

  /* Adds any rule that has not run for the current month. Returns what it made. */
  function runDue(now) {
    const today = now || new Date();
    const todayStr = localISO(today);
    const month = monthOf(todayStr);
    const list = rules();
    const made = [];
    list.forEach((rule) => {
      /* A rule skipped for this month (skipMonth is YYYY-MM) waits for the
         next one: nothing is added and lastRun stays where it was. */
      if (!rule.active || rule.lastRun === month || rule.skipMonth === month) return;
      const date = thisMonthDate(rule, today);
      /* Only add it once its date has arrived, so a rule set for the 28th does
         not appear on the 1st. Both dates are local, so they compare honestly. */
      if (date > todayStr) return;
      if ((Number(rule.amount) || 0) <= 0) return;
      const posted = postRule(rule, today);
      rule.lastRun = month;
      made.push(posted);
    });
    if (made.length) save(list);
    return made;
  }

  /* Adds one rule's entry for this month now, ahead of its day if need be.
     Returns the entry it made (the same shape runDue returns), false when
     this month's entry is already in — lastRun is this month, so nothing is
     added twice — and null when there is nothing to add: no such rule, a
     paused rule, or an amount of zero. Asking now lifts a skip for this
     month: the skip said "not this month", and this says the opposite. */
  function runNow(id) {
    const list = rules();
    const rule = list.find((r) => r.id === id);
    if (!rule || !rule.active) return null;
    const now = new Date();
    const month = monthOf(localISO(now));
    if (rule.lastRun === month) return false;
    if ((Number(rule.amount) || 0) <= 0) return null;
    const posted = postRule(rule, now);
    rule.lastRun = month;
    delete rule.skipMonth;
    save(list);
    return posted;
  }

  /* Adds one rule's entry for an arbitrary month, from the panel's "run now". */
  function runOne(id) {
    const list = rules();
    const rule = list.find((r) => r.id === id);
    if (!rule) return false;
    postRule(rule, new Date());
    return true;
  }

  function add(rule) {
    const list = rules();
    const clean = Object.assign(blank(rule.kind || 'spending'), rule, { lastRun: rule.lastRun || null, active: true });
    list.push(clean);
    save(list);
    return clean;
  }

  function update(id, patch) {
    const list = rules().map((r) => Object.assign({}, r, r.id === id ? patch : {}));
    save(list);
    return list.find((r) => r.id === id) || null;
  }

  function remove(id) {
    save(rules().filter((r) => r.id !== id));
  }

  /* The monthly total a set of rules adds or removes, for the panel's header. */
  function totals() {
    const list = rules().filter((r) => r.active);
    return {
      in: U.sum(list.filter((r) => r.kind === 'income'), (r) => Number(r.amount) || 0),
      out: U.sum(list.filter((r) => r.kind === 'spending'), (r) => Number(r.amount) || 0),
      count: list.length,
    };
  }

  M.Recurring = {
    KEY, blank, rules, save, runDue, runNow, runOne, add, update, remove, totals,
    thisMonthDate, nextDate, monthOf,
  };
})(window.M);