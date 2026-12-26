/**
 * Moneta — Aura.
 *
 * Moneta's own points: Aura Points, earned for the habits that make the
 * ledger trustworthy (downloading backups, generating reports) and for
 * inviting people in. Points climb through tiers — Spark, Glow, Radiant,
 * Luminous, Halo — up to AUREA, the Definitive Aura, for the truly
 * committed. Points live in the ledger state, so they sync with the
 * encrypted vault like everything else; they are a measure of stewardship,
 * not money, and can never be bought.
 *
 * Referrals: every account has a short code derived from its username.
 * Sharing the link https://stackpillar.github.io/moneta/?ref=CODE makes
 * the visitor's browser remember the code; when they sign in or create an
 * account in Moneta, the code is adopted once and they earn welcome
 * points. Sharing the link from the app itself earns a small daily bonus.
 * (There is no server looking over shoulders to verify invites — the
 * points are an honour-system celebration of good habits, kept entirely
 * inside each person's own synced ledger.)
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store;

  const TIERS = [
    { min: 0, name: 'Spark' },
    { min: 50, name: 'Glow' },
    { min: 150, name: 'Radiant' },
    { min: 350, name: 'Luminous' },
    { min: 700, name: 'Halo' },
    { min: 1200, name: 'AUREA' },
  ];
  const POINT_VALUES = { backup: 25, report: 15, referral: 50, share: 5, payroll: 10, welcome: 20 };

  function ensure(s) {
    if (!s.aura || typeof s.aura !== 'object') s.aura = { points: 0, referredBy: '', events: [] };
    if (!Array.isArray(s.aura.events)) s.aura.events = [];
    return s.aura;
  }
  function codeFor(s) {
    const raw = String((S.currentUser && S.currentUser()) || (s.config && s.config.name) || 'moneta');
    const slug = raw.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'moneta';
    let h = 7;
    for (let i = 0; i < raw.length; i++) h = ((h * 31) + raw.charCodeAt(i)) >>> 0;
    return (slug + h.toString(36).slice(0, 4)).toUpperCase();
  }
  function referralLink(s) {
    return `https://stackpillar.github.io/moneta/?ref=${codeFor(s || S.get())}`;
  }
  function tierFor(points) {
    let current = TIERS[0];
    let next = null;
    for (const t of TIERS) {
      if (points >= t.min) current = t;
      else { next = t; break; }
    }
    return { current, next, index: TIERS.indexOf(current) };
  }
  function award(kind, label, points) {
    const value = points == null ? (POINT_VALUES[kind] || 0) : points;
    if (!value || !S.get()) return 0;
    let total = 0;
    S.commit((st) => {
      const aura = ensure(st);
      aura.points += value;
      aura.events.unshift({
        id: U.uid('a'), kind, label: label || kind, points: value, date: U.todayISO(),
      });
      if (aura.events.length > 200) aura.events.length = 200;
      total = aura.points;
    });
    return total;
  }
  /* Adopt a referral code captured from the website (?ref=...) exactly
     once per ledger, crediting the welcome points described above. */
  function init() {
    const s = S.get();
    if (!s) return;
    const aura = ensure(s);
    let ref = '';
    try { ref = localStorage.getItem('moneta.ref') || ''; } catch (e) {}
    if (!ref || aura.referredBy) return;
    const mine = codeFor(s);
    if (ref.toUpperCase() === mine) return; /* my own link */
    S.commit((st) => { ensure(st).referredBy = ref.toUpperCase(); });
    award('referral', `Joined via a friend's invite (${ref.toUpperCase()})`, POINT_VALUES.referral);
    try { localStorage.removeItem('moneta.ref'); } catch (e) {}
    if (M.UI && M.UI.toast) M.UI.toast(`+${POINT_VALUES.referral} Aura — welcome, via a friend's invite`);
  }
  function view(s) {
    s = s || S.get();
    const aura = ensure(s);
    const tier = tierFor(aura.points);
    const progress = tier.next
      ? Math.min(1, Math.max(0, (aura.points - tier.current.min) / (tier.next.min - tier.current.min)))
      : 1;
    return {
      points: aura.points,
      code: codeFor(s),
      link: referralLink(s),
      referredBy: aura.referredBy || '',
      tier: tier.current.name,
      tierIndex: tier.index,
      nextTier: tier.next ? tier.next.name : null,
      toNext: tier.next ? tier.next.min - aura.points : 0,
      progress,
      events: aura.events.slice(0, 6),
    };
  }

  M.Aura = { ensure, codeFor, referralLink, tierFor, award, init, view, TIERS, POINT_VALUES };
})(window.M);
