/* Moneta — app shell, components, modal system and router */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, C = M.Charts;

  const PAGE_TITLES = {
    dashboard: 'Today', income: 'Money in', spending: 'Money out', flow: 'Money flow',
    savings: 'Savings & goals', loans: 'Loans', assets: 'Assets & net worth', payroll: 'Payroll',
    trends: 'Trends', trendStrength: 'Trend strength', people: 'People & projects', plan: '5-Year plan',
    projects: 'Projects', settings: 'Settings', correlation: 'Correlation',
    landing: 'Moneta', about: 'About Moneta',
    /* Kept so the old bookmarks still land somewhere sensible. */
    monthly: 'Trends', daily: 'Trends', yearly: 'Trends',
  };

  /* Five places, not thirteen. Month, day and year were one idea at three
     sizes, so they are one page with a dial. Loans and Assets answer one
     question — what do I own and what do I owe — so they sit beside Savings
     where the goal now lives. */
  /* The shell's words, in the reader's language. English is the fallback, so
     a language nobody has written yet still renders something true. */
  const T = (key, fallback) => (M.I18n ? M.I18n.t(key, fallback) : fallback);
  const NAV_LABELS = {
    dashboard: ['nav.today', 'Today'], flow: ['nav.flow', 'Money flow'],
    income: ['nav.in', 'Money in'], spending: ['nav.out', 'Money out'],
    savings: ['nav.savings', 'Savings & goals'], assets: ['nav.assets', 'Assets & net worth'],
    loans: ['nav.loans', 'Loans'], payroll: ['nav.payroll', 'Payroll'], trends: ['nav.trends', 'Trends'], trendStrength: ['nav.trendStrength', 'Trend strength'],
    people: ['nav.people', 'People & projects'], plan: ['nav.plan', '5-year plan'],
    projects: ['nav.projects', 'Projects'], settings: ['nav.settings', 'Settings'], correlation: ['nav.correlation', 'Correlation'],
    landing: ['page.landing', 'Moneta'], about: ['page.about', 'About Moneta'],
  };
  const GROUP_LABELS = {
    overview: ['nav.group.overview', 'Overview'], money: ['nav.group.money', 'Money'],
    worth: ['nav.group.worth', 'Worth'], insight: ['nav.group.insight', 'Insight'],
    sheets: ['nav.group.sheets', 'Your own sheets'],
  };
  const navLabel = (id) => { const p = NAV_LABELS[id] || [null, id]; return T(p[0], p[1]); };
  const groupLabel = (id) => { const p = GROUP_LABELS[id] || [null, id]; return T(p[0], p[1]); };

  const NAV = [
    { key: 'overview', items: [
      { id: 'dashboard', icon: 'dashboard' },
      { id: 'flow', icon: 'flow' },
    ] },
    { key: 'money', items: [
      { id: 'income', icon: 'income' },
      { id: 'spending', icon: 'spending' },
    ] },
    { key: 'worth', items: [
      { id: 'savings', icon: 'savings' },
      { id: 'assets', icon: 'assets' },
      { id: 'loans', icon: 'loans', badge: 'loans' },
      { id: 'payroll', icon: 'briefcase', badge: 'payroll' },
    ] },
    { key: 'insight', items: [
      { id: 'trends', icon: 'trends' },
      { id: 'people', icon: 'people' },
      { id: 'plan', icon: 'plan' },
    ] },
    { key: 'sheets', items: [
      { id: 'projects', icon: 'layers' },
    ] },
  ];

  /* The phone's bottom bar: four tabs and a door to the rest. A drawer with
     nine items is fine on a desktop and a thumb-destroyer on a phone. */
  const TABS = [
    { id: 'dashboard', icon: 'dashboard', label: T('tab.today', 'Today') },
    { id: 'income', icon: 'income', label: T('tab.in', 'In') },
    { id: 'spending', icon: 'spending', label: T('tab.out', 'Out') },
    { id: 'savings', icon: 'savings', label: T('tab.savings', 'Savings') },
    { id: 'more', icon: 'layers', label: T('tab.more', 'More') },
  ];

  const state = {
    route: 'dashboard',
    filters: {
      income: { q: '', source: 'all', month: 'all', sort: 'date-desc' },
      spending: { q: '', category: 'all', group: 'all', month: 'all', sort: 'date-desc' },
      savings: { q: '' },
      loans: { q: '', tab: 'all', fund: 'all', sort: 'urgency' },
      assets: { q: '' },
    },
    monthlyYear: Number(U.currentMonthKey().slice(0, 4)),
    dailyMonth: U.currentMonthKey(),
    plan: {},
    projects: {},
    sidebarOpen: false,
    lastSaved: null,
  };

  const actions = {};
  function action(name, fn) { actions[name] = fn; }

  /* A collapsible settings section: a tappable header that expands one group of
     cards. Keeps a long Settings page from becoming an endless scroll, which
     matters most on a phone. */
  function section(opts) {
    const id = 'sec' + (sectionSeq += 1);
    return `<section class="set-section${opts.open ? ' open' : ''}" data-section="${id}"${opts.key ? ` data-section-key="${U.esc(opts.key)}"` : ''}>
      <button type="button" class="set-head" data-action="toggle-section" data-target="${id}" aria-expanded="${!!opts.open}">
        <span class="set-head-icon">${I(opts.icon || 'settings', 17)}</span>
        <span class="set-head-copy">
          <strong>${U.esc(opts.title)}</strong>
          ${opts.sub ? `<small>${U.esc(opts.sub)}</small>` : ''}
        </span>
        <span class="set-chev">${I('chevronDown', 16)}</span>
      </button>
      <div class="set-body" id="${id}">${opts.body || ''}</div>
    </section>`;
  }
  var sectionSeq = 0;

/* ------------------------------------------------------------ components */
  function pageHead(opts) {
    return `<div class="page-head">
      <div class="page-head-copy">
        <p class="eyebrow">${opts.eyebrow || ''}</p>
        <h1 class="page-title">${opts.title || ''}</h1>
        ${opts.subtitle ? `<p class="page-sub">${opts.subtitle}</p>` : ''}
      </div>
      ${opts.actions ? `<div class="head-actions">${opts.actions}</div>` : ''}
    </div>`;
  }

  function kpi(opts) {
    const tone = opts.tone || 'teal';
    const hasSpark = !!(opts.spark && String(opts.spark).trim());
    /* href makes the whole card a quiet in-page deep link (same language
       as everywhere else: #/route?params). No nav-panel involvement. */
    const tag = opts.href ? 'a' : 'article';
    const extra = opts.href ? ` href="${U.esc(opts.href)}" title="${U.esc(opts.hrefTitle || opts.label || '')}"` : '';
    const attrs = `${opts.target ? ` data-target="${U.esc(opts.target)}"` : ''}${extra}`;
    return `<${tag} class="kpi-card tone-${tone}${opts.dark ? ' dark' : ''}${hasSpark ? ' has-spark' : ''}${opts.href ? ' kpi-link' : ''}"${attrs}>
      <div class="kpi-head">
        <span class="kpi-icon">${I(opts.icon || 'dot', 18)}</span>
        <span class="kpi-label">${opts.label}</span>
        ${opts.badge ? `<span class="kpi-badge">${opts.badge}</span>` : ''}
      </div>
      <div class="kpi-value">${opts.value}</div>
      <div class="kpi-foot">${opts.foot || ''}</div>
      ${hasSpark ? `<div class="kpi-spark">${opts.spark}</div>` : ''}
    </${tag}>`;
  }

  function trend(delta, inverse, label) {
    if (delta == null || !isFinite(delta)) return `<span class="trend flat">${I('dot', 12)} ${label || 'No prior data'}</span>`;
    const up = delta >= 0;
    const good = inverse ? !up : up;
    return `<span class="trend ${good ? 'good' : 'bad'}">${I(up ? 'trendUp' : 'trendDown', 13)} ${U.pct(Math.abs(delta), 1)} <span class="trend-muted">${label || 'vs last month'}</span></span>`;
  }

  function card(opts) {
    return `<section class="card ${opts.className || ''}"${opts.target ? ` data-target="${U.esc(opts.target)}"` : ''}>
      ${(opts.title || opts.actions) ? `<div class="card-head">
        <div><h3 class="card-title">${opts.title || ''}</h3>${opts.sub ? `<p class="card-sub">${opts.sub}</p>` : ''}</div>
        ${opts.actions ? `<div class="card-actions">${opts.actions}</div>` : ''}
      </div>` : ''}
      <div class="card-body">${opts.body || ''}</div>
    </section>`;
  }

  /* tone is a colour; the third argument explains the badge when the words
     alone would not. */
  function badge(text, tone, title) {
    const t = title ? ` title="${U.esc(title)}"` : '';
    return `<span class="badge badge-${tone || 'gray'}"${t}>${U.esc(text)}</span>`;
  }

  function statusBadge(status) {
    const map = {
      Cleared: 'green', Open: 'gray', 'Due soon': 'orange', Overdue: 'red',
      Owned: 'teal', Sold: 'gray', Actual: 'green', Current: 'teal', Projected: 'purple',
    };
    return badge(status, map[status] || 'gray');
  }

  function emptyState(opts) {
    return `<div class="empty-state">
      <div class="empty-icon">${I(opts.icon || 'sparkles', 24)}</div>
      <h4>${opts.title || 'Nothing here yet'}</h4>
      <p>${opts.text || ''}</p>
      ${opts.action || ''}
    </div>`;
  }

  function progress(value, tone) {
    const pct = U.clamp(Number(value) || 0, 0, 1) * 100;
    return `<div class="progress"><div class="progress-fill ${tone || ''}" style="width:${pct}%"></div></div>`;
  }

  function healthItem(label, value, status, tone, icon, target) {
    /* target may be a '#/route?params' deep link (item opens that view) or a
       bare anchor name (scrolls to [data-target]) — either way every health
       item is a doorway to the thing it describes. */
    const link = target && String(target).startsWith('#/');
    const cls = link ? 'health-item health-link' : 'health-item';
    const attrs = target ? (link ? ` href="${U.esc(target)}"` : ` data-target="${U.esc(target)}"`) : '';
    const tag = link ? 'a' : 'div';
    return `<${tag} class="${cls}"${attrs}>
      <span class="health-icon tone-${tone || 'teal'}">${I(icon || 'shield', 16)}</span>
      <div class="health-copy"><span class="health-label">${label}</span><strong>${value}</strong></div>
      <span class="health-status tone-${tone || 'teal'}">${status}</span>
    </${tag}>`;
  }

  function avatar(name, small) {
    return '<span class="avatar ' + (small ? 'avatar-sm' : '') + '"><img src="' + M.LogoSrc + '" alt="" draggable="false"></span>';
  }

  function money(n, opts) { return U.fmtMoney(n, opts); }
  function moneyOrDash(n) { return n ? U.fmtMoney(n) : '—'; }

  /* --------------------------------------------------------------- shell */
  function navItem(item) {
    /* Labelled at render time, not at load time, so switching language
       relabels the menu without a reload. */
    const label = NAV_LABELS[item.id] ? navLabel(item.id) : item.label;
    return `<a class="nav-item" href="#/${item.id}" data-route="${item.id}">
      <span class="nav-icon">${I(item.icon, 18)}</span>
      <span class="nav-text">${label}</span>
      ${item.badge ? `<span class="nav-badge" id="${item.badge}Badge"></span>` : ''}
    </a>`;
  }

  /* Browser-only install banner. The site is app-first: a web visitor is
     nudged to the native build for their platform (biometric unlock,
     offline, auto-updates), with the direct file for that OS. Installed
     apps never see it — Electron exposes MonetaDesktop and Capacitor
     reports a native platform; a plain browser has neither. Dismissing it
     is remembered per browser. */
  function webAppBanner() {
    const cap = window.Capacitor;
    const installed = !!window.MonetaDesktop
      || !!(cap && cap.isNativePlatform && cap.isNativePlatform());
    if (installed) return '';
    try { if (localStorage.getItem('moneta.webbanner.dismissed') === '1') return ''; } catch (e) {}
    const ua = navigator.userAgent || '';
    const REL = 'https://github.com/stackpillar/moneta/releases/download/v2.0.18/';
    let label = 'Get the Moneta app';
    let url = 'https://stackpillar.github.io/moneta/download.html';
    if (/android/i.test(ua)) { label = 'Download for Android'; url = REL + 'Moneta-debug.apk'; }
    else if (/iphone|ipad|ipod/i.test(ua)) { label = 'Download for iPhone & iPad'; url = REL + 'Moneta-ios-unsigned.ipa'; }
    else if (/macintosh|mac os x/i.test(ua)) { label = 'Download for macOS'; url = REL + 'Moneta-darwin-universal.zip'; }
    else if (/windows/i.test(ua)) { label = 'Download for Windows'; url = REL + 'Moneta-win64-portable.zip'; }
    else if (/linux/i.test(ua)) { label = 'Download for Linux'; url = REL + 'Moneta-linux-x64.tar.gz'; }
    return `<div class="web-banner" role="note">
      <span class="web-banner-icon">${I('smartphone', 18)}</span>
      <span class="web-banner-text"><strong>You're using the browser version.</strong> The app adds biometric unlock, offline mode and automatic updates.</span>
      <a class="btn primary web-banner-btn" href="${url}" target="_blank" rel="noopener">${I('download', 15)} ${label}</a>
      <button class="icon-btn web-banner-close" data-action="web-banner-dismiss" aria-label="Dismiss install suggestion">${I('close', 15)}</button>
    </div>`;
  }

  function renderShell() {
    const s = S.get();
    const account = S.currentUser() || s.config.name || 'Your workspace';
    const cloud = M.Sync && M.Sync.isConfigured()
      ? `<button class="icon-btn cloud-btn" data-action="cloud-sync" title="Sync now">${M.Icon('cloud', 17)}</button>`
      : '';
    const auraView = (M.Aura && M.Aura.view) ? M.Aura.view(s) : null;
    document.getElementById('app').innerHTML = `
      <div class="app-shell">
        <div class="sidebar-backdrop" data-action="close-sidebar"></div>
        <aside class="sidebar" id="sidebar">
          <a class="brand" href="#/dashboard">
            <span class="brand-mark brand-logo-mark">${M.Logo(38)}</span>
            <span class="brand-copy"><strong>Moneta</strong><small>Personal finance</small></span>
          </a>
          <nav class="nav">
            ${NAV.map((group) => `<div class="nav-group">
              <p class="nav-label">${GROUP_LABELS[group.key] ? groupLabel(group.key) : group.label}</p>
              ${group.items.map(navItem).join('')}
            </div>`).join('')}
          </nav>
          <div class="sidebar-foot">
            <a class="nav-item nav-settings" href="#/settings" data-route="settings">
              <span class="nav-icon">${I('settings', 18)}</span><span class="nav-text">${navLabel('settings')}</span>
            </a>
            <div class="user-card">
              <span class="avatar avatar-sm" id="sidebarAvatar"><img src="${M.LogoSrc}" alt=""></span>
              <div class="user-copy"><strong id="sidebarName">${U.esc(account)}</strong><span id="sidebarSub">${U.esc(s.config.currency)} · ${cloud ? 'synced across devices' : 'saved on this device'}${auraView && auraView.tierIndex > 0 ? ` · Aura ${U.esc(auraView.tier)}` : ''}</span></div>
              <button class="icon-btn sm user-logout" data-action="logout" title="Sign out" aria-label="Sign out">${I('logout', 15)}</button>
            </div>
          </div>
        </aside>
        <div class="main">
          <header class="topbar">
            <div class="topbar-left">
              <button class="icon-btn mobile-menu" data-action="toggle-sidebar" aria-label="Open menu">${I('menu', 20)}</button>
              <div>
                <div class="breadcrumb"><span>Workspace</span><span class="sep">/</span><span id="crumb">Dashboard</span></div>
                <h2 id="topbarTitle">Dashboard</h2>
              </div>
            </div>
            <div class="topbar-right">
              <span class="live-pill"><span class="live-dot"></span>Auto-updating</span>
              <button class="icon-btn notify-bell" id="notifyBell" data-action="notify-open" title="Notifications" aria-label="Notifications">
                ${I('sparkles', 17)}
                <span class="notify-dot" id="notifyDot" hidden></span>
              </button>
              <button class="icon-btn" data-action="lock-now" title="Lock now" aria-label="Lock now">${I('lock', 18)}</button>
              <button class="icon-btn mask-btn" id="maskToggle" data-action="toggle-mask" title="Hide amounts" aria-label="Hide amounts" aria-pressed="false">
                ${I('eyeOff', 17)}
              </button>
              <button class="icon-btn search-btn" data-action="open-palette" title="Find anything (Ctrl+K)" aria-label="Find anything">
                ${I('search', 17)}
              </button>
              ${cloud}
              <span class="date-pill">${I('calendarDays', 14)} ${U.fmtDate(U.todayISO(), 'long')}</span>
              <button class="btn primary" data-action="add-entry">${I('plus', 16)} ${T('action.add', 'Add entry')}</button>
              <button class="avatar avatar-btn" id="topAvatar" data-action="go-settings" title="Settings"><img src="${M.LogoSrc}" alt=""></button>
            </div>
          </header>
          ${webAppBanner()}
          <main class="content" id="content"></main>
          <footer class="app-footer">
            <span>Moneta · your money, your devices</span>
            <span class="footer-sep">·</span>
            <span id="footerStats">${U.esc(s.income.length)} income · ${U.esc(s.spending.length)} spending · ${U.esc(s.loans.length)} loans</span>
          </footer>
        </div>
        <nav class="tabbar" id="tabbar" aria-label="Main">
          ${TABS.map((t) => (t.id === 'more'
            ? `<button class="tab tab-more" type="button" data-action="toggle-sidebar" aria-label="Every section">
                <span class="tab-icon">${I(t.icon, 19)}</span>
                <span class="tab-label">${t.label}</span>
              </button>`
            : `<a class="tab" href="#/${t.id}" data-route="${t.id}">
                <span class="tab-icon">${I(t.icon, 19)}</span>
                <span class="tab-label">${t.label}</span>
              </a>`)).join('')}
        </nav>
      </div>`;
  }

  function updateChrome() {
    if (!S.get()) return; /* signed out — auth screen is showing */
    const route = state.route;
    document.querySelectorAll('.nav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
    /* The phone's tab bar follows the same route, so the two agree on where
       you are whichever device you are holding. */
    document.querySelectorAll('.tab[data-route]').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
    let title = PAGE_TITLES[route] || 'Dashboard';
    /* The plan is however many years the reader chose, so its name follows
       that choice rather than being fixed at five. */
    if (route === 'plan') {
      const years = Math.max(1, Math.min(20, Number(state.plan.years) || 5));
      title = `${years}-year plan`;
    }
    /* Every page title is translated, so the frame of the app is fully in the
       reader's language even where a page's own copy is not. */
    if (M.I18n && route !== 'plan') {
      const key = 'page.' + route;
      const translated = M.I18n.t(key, '');
      if (translated) title = translated;
    }
    const top = document.getElementById('topbarTitle');
    const crumb = document.getElementById('crumb');
    if (top) top.textContent = title;
    if (crumb) crumb.textContent = title;
    document.title = `${title} · Moneta`;
    const s = S.get();
    const name = S.currentUser() || s.config.name || 'Your workspace';
    const loans = S.loansSummary();
    const badge = document.getElementById('loansBadge');
    if (badge) {
      badge.textContent = loans.overdueCount ? String(loans.overdueCount) : '';
      badge.classList.toggle('show', loans.overdueCount > 0);
    }
    const payrollBadge = document.getElementById('payrollBadge');
    if (payrollBadge && M.Payroll && M.Payroll.summary) {
      const overdueCount = M.Payroll.summary().overdue.length;
      payrollBadge.textContent = overdueCount ? String(overdueCount) : '';
      payrollBadge.classList.toggle('show', overdueCount > 0);
    }
    if (M.Aura && M.Aura.init) M.Aura.init();
    const sidebarName = document.getElementById('sidebarName');
    if (sidebarName) sidebarName.textContent = name;
    const sidebarAvatar = document.getElementById('sidebarAvatar');
    if (sidebarAvatar) sidebarAvatar.innerHTML = '<img src="' + M.LogoSrc + '" alt="">';
    const topAvatar = document.getElementById('topAvatar');
    if (topAvatar) topAvatar.innerHTML = '<img src="' + M.LogoSrc + '" alt="">';
    const footerStats = document.getElementById('footerStats');
    if (footerStats) {
      footerStats.textContent = `${s.income.length} income · ${s.spending.length} spending · ${s.loans.length} loans`;
    }
    /* The print button lives in the top bar, which is rebuilt on every page. */
    if (M.Print && M.Print.mount) M.Print.mount();
    /* Any card marked [data-print] prints itself; bind after the page renders.
       The content node is looked up, not assumed: `content` only resolves as a
       named-element global once the shell is in the document, and updateChrome
       also runs from sign-in, rename and sync — before that. */
    if (M.Print && M.Print.bind) {
      const main = document.getElementById('content');
      if (main) M.Print.bind(main);
    }
  }

  /* The query half of a deep link: #/loans?loan=l21, #/settings?section=recurring&row=r3.
     Notifications carry one so opening them lands on the thing they are about,
     not merely on the page it lives on. */
  function routeQuery() {
    const out = {};
    const qs = (location.hash || '').split('?')[1] || '';
    qs.split('&').forEach((part) => {
      if (!part) return;
      const at = part.indexOf('=');
      const k = at >= 0 ? part.slice(0, at) : part;
      const v = at >= 0 ? part.slice(at + 1) : '';
      try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { out[k] = v; }
    });
    return out;
  }

  function cssEscape(value) {
    const s = String(value);
    if (window.CSS && CSS.escape) return CSS.escape(s);
    return s.replace(/["\\]/g, '\\$&');
  }

  /* Some targets are folded away when the page paints: a row inside a
     collapsed month band, a card in a closed settings section. A deep link
     that lands on a hidden row is the same as no deep link, so the ancestors
     are opened first. Returns the first visible match, or null. */
  function revealTarget(selector) {
    let el = document.querySelector(selector);
    if (!el) return null;
    if (el.offsetParent === null) {
      /* A month band collapses the rows after it: walk back to the band that
         owns this row and open it if it is closed. */
      const row = el.closest('tr');
      let band = row ? row.previousElementSibling : null;
      while (band && !(band.classList && band.classList.contains('month-band'))) band = band.previousElementSibling;
      const toggle = band && band.querySelector('.month-toggle.collapsed');
      if (toggle) toggle.click();
      /* A settings section is collapsible too. */
      const section = el.closest('.set-section');
      if (section && !section.classList.contains('open')) {
        const head = section.querySelector('.set-head');
        if (head) head.click();
      }
      el = document.querySelector(selector);
    }
    return el;
  }

  /* One filter-clearing retry per deep link. Set while the retry renders, so
     the nested render cannot clear the filters again and paint forever over
     a row that simply is not there; cleared in the finally, so the next
     navigation gets its own retry. */
  let highlightFilterRetry = false;

  /* Scroll to (and briefly highlight) whatever a deep link named. Returns true
     when something was found, so the caller knows not to jump to the top. */
  function highlightTarget(root) {
    const q = state.query || {};
    const entity = q.row || q.loan || q.id;
    const selector = entity ? `[data-entity-id="${cssEscape(entity)}"]`
      : q.category ? `[data-category="${cssEscape(q.category)}"]`
      : q.target ? `[data-target="${cssEscape(q.target)}"]` : null;
    if (!selector) return false;
    let el = revealTarget(selector);
    if (!el && entity && !highlightFilterRetry) {
      /* The reader's income/spending filters may hide the very row a palette
         or notification link came for, leaving nothing in the DOM to flash.
         Clear those filters — but keep the sort they chose, which hid
         nothing — and paint once more so the row exists. Only entity links
         earn this: an ordinary navigation, or a category/target link, keeps
         the page exactly as the reader left it. */
      const filters = state.filters && state.filters[state.route];
      if (filters && (state.route === 'income' || state.route === 'spending' || state.route === 'payroll')) {
        highlightFilterRetry = true;
        try {
          Object.assign(filters, state.route === 'income'
            ? { q: '', source: 'all', month: 'all' }
            : state.route === 'payroll'
              ? {}
              : { q: '', category: 'all', group: 'all', month: 'all' });
          render();
          el = revealTarget(selector);
        } finally {
          highlightFilterRetry = false;
        }
      }
    }
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); }
    el.classList.add('target-flash');
    setTimeout(() => el.classList.remove('target-flash'), 4000);
    return true;
  }

  function render() {
    if (!S.get()) { M.Auth.renderAuth('signin'); return; } /* signed out */
    const raw = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
    const route = M.Pages[raw] ? raw : 'dashboard';
    state.route = route;
    state.query = routeQuery();
    updateChrome();
    const content = document.getElementById('content');
    if (!content) return;
    const out = M.Pages[route]();
    content.innerHTML = out.html;
    content.classList.remove('page-enter');
    void content.offsetWidth;
    content.classList.add('page-enter');
    if (out.after) {
      try { out.after(); } catch (e) { console.error('Page after-render failed', e); }
    }
    /* Long body copy is translated after the page exists, so every page speaks
       the chosen language without any page file knowing about it. */
    if (M.I18n && M.I18n.translateDom) M.I18n.translateDom(content);
    /* Row checkboxes for the selection analyser. Both render paths need this,
       because navigation uses render() while an edit uses refresh(). */
    if (M.Analysis && M.Analysis.decorate) M.Analysis.decorate(content);
    /* A deep link lands on its target; an ordinary navigation lands at the top. */
    const landed = highlightTarget(content);
    if (!landed) window.scrollTo(0, 0);
    /* ?open=1&row=<entry id> (or ?openLoan=<loan id>) finishes the journey
       a deep link started: the row was located/flashed above (including
       any filter-clearing redraw), now its editor opens — the same editor
       the row's own Edit button opens, via the shared openEntry. */
    const openId = state.query && (state.query.open === '1' ? (state.query.row || state.query.id) : (state.query.open && state.query.open !== '1' ? state.query.open : state.query.openLoan));
    if (openId && M.PH && M.PH.openEntry) {
      const kind = route === 'income' ? 'income' : route === 'spending' ? 'spending' : 'loan';
      const entry = kind === 'income' ? (S.get().income || []).find((t) => t.id === openId)
        : kind === 'spending' ? (S.get().spending || []).find((t) => t.id === openId) : null;
      /* Loan/payroll-sourced entries are edited at their source, not here:
         skip entirely rather than opening a blank Add form. */
      const editable = !entry || !(entry.auto || entry.payrollId);
      if (entry && editable) setTimeout(() => { try { M.PH.openEntry(kind, openId); } catch (e) { console.warn('deep-link open failed', e); } }, 60);
    }
    if (state.query && state.query.openLoan && M.Pages && route === 'loans') {
      const loanId = state.query.openLoan;
      setTimeout(() => {
        const btn = document.querySelector(`[data-action="view-loan"][data-id="${cssEscape(loanId)}"]`);
        if (btn) btn.click();
      }, 120);
    }
    updateChrome();
  }

  function go(route, query) {
    if (!S.get()) return; /* signed out */
    const target = `#/${route}` + (query ? `?${query}` : '');
    if (location.hash === target) render();
    else location.hash = target;
  }

  /* ---------------------------------------------------------------- refresh */
  /* Saving should never throw the reader back to the top. refresh() redraws the
     current page in place: scroll position and focus are preserved, and any
     value that actually changed gets a brief highlight so the eye lands on it
     without the whole page reloading. */
  function snapshotValues(root) {
    const out = [];
    (root || document).querySelectorAll('.kpi-value, .hbar-value, .cell-main, .comp-top strong, .sheet-stat strong, .data-stats strong, .worth-total strong, .activity-amount, .legend-val, .hero-value, td.num, .result-pill').forEach((el, i) => {
      out[i] = el.textContent;
    });
    return out;
  }

  function flashChanged(root, before) {
    const nodes = (root || document).querySelectorAll('.kpi-value, .hbar-value, .cell-main, .comp-top strong, .sheet-stat strong, .data-stats strong, .worth-total strong, .activity-amount, .legend-val, .hero-value, td.num, .result-pill');
    nodes.forEach((el, i) => {
      if (before[i] !== undefined && before[i] !== el.textContent) {
        el.classList.add('value-flash');
        setTimeout(() => el.classList.remove('value-flash'), 900);
      }
    });
  }

  function refresh() {
    const content = document.getElementById('content');
    if (!content || !S.get()) { render(); return; }
    const scrollY = window.scrollY;
    const before = snapshotValues(content);
    const active = document.activeElement;
    const activeName = active && active.name ? active.name : null;
    const activeTag = active ? active.tagName : null;

    const raw = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
    const route = M.Pages[raw] ? raw : 'dashboard';
    state.route = route;
    state.query = routeQuery();
    updateChrome();
    const out = M.Pages[route]();
    content.innerHTML = out.html;
    if (out.after) {
      try { out.after(); } catch (e) { console.error('Page after-render failed', e); }
    }
    if (M.I18n && M.I18n.translateDom) M.I18n.translateDom(content);
    flashChanged(content, before);
    /* Row checkboxes for the selection analyser, added after the page has
       painted so no row renderer needs to know about it. */
    if (M.Analysis && M.Analysis.decorate) M.Analysis.decorate(content);
    /* Put the reader back where they were, and back in the field they were in. */
    window.scrollTo(0, scrollY);
    if (activeTag === 'INPUT' && activeName) {
      const again = content.querySelector(`input[name="${activeName}"]`);
      if (again) { again.focus(); again.setSelectionRange?.(again.value.length, again.value.length); }
    }
    updateChrome();
  }

  /* Builds the workspace shell for the account that just signed in. */
  function enter() {
    renderShell();
    if (!hashBound) {
      window.addEventListener('hashchange', onHashChange);
      hashBound = true;
    }
    render();
    if (!location.hash) location.hash = '#/dashboard';
  }

  let hashBound = false;

  function onHashChange() {
    state.sidebarOpen = false;
    document.body.classList.remove('sidebar-open');
    render();
  }

  /* --------------------------------------------------------------- modal */
  function openModal(opts) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `<div class="modal-backdrop" data-action="close-modal"></div>
      <div class="modal ${opts.size || ''}${opts.className ? ' ' + opts.className : ''}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
        <div class="modal-head">
          <div><h3 id="modalTitle">${opts.title || ''}</h3>${opts.subtitle ? `<p>${opts.subtitle}</p>` : ''}</div>
          <button class="icon-btn" data-action="close-modal" aria-label="Close">${I('close', 18)}</button>
        </div>
        <div class="modal-body">${opts.body || ''}</div>
        ${opts.footer ? `<div class="modal-foot">${opts.footer}</div>` : ''}
      </div>`;
    document.body.classList.add('modal-open');
    const modal = root.querySelector('.modal');
    setTimeout(() => {
      const focusable = modal.querySelector('input:not([type=hidden]), select, textarea, button');
      if (focusable) focusable.focus();
    }, 40);
    if (opts.onMount) opts.onMount(modal);
    return modal;
  }

  function closeModal() {
    const root = document.getElementById('modalRoot');
    if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  function confirmDialog(opts) {
    return new Promise((resolve) => {
      openModal({
        title: opts.title || 'Are you sure?',
        subtitle: opts.subtitle || '',
        size: 'modal-sm',
        body: `<p class="confirm-text">${opts.message || ''}</p>`,
        footer: `<button class="btn ghost" data-confirm="no">Cancel</button>
          <button class="btn ${opts.tone === 'danger' ? 'danger' : 'primary'}" data-confirm="yes">${opts.confirmLabel || 'Confirm'}</button>`,
        onMount(modal) {
          modal.querySelector('[data-confirm="no"]').addEventListener('click', () => { closeModal(); resolve(false); });
          modal.querySelector('[data-confirm="yes"]').addEventListener('click', () => { closeModal(); resolve(true); });
        },
      });
    });
  }

  /* --------------------------------------------------------------- toasts */
  function toast(message, type) {
    const root = document.getElementById('toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type || 'success'}`;
    el.innerHTML = `${I(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check', 16)}<span>${U.esc(message)}</span>`;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 240);
    }, 3400);
  }

  /* A toast with an Undo button, for a deletion the reader may want back.
     restore() brings the deleted thing back; it runs only if Undo is pressed
     inside the window, and the caller snapshots whatever it needs first. */
  function undoToast(message, restore) {
    const root = document.getElementById('toastRoot');
    if (!root) { toast(message); return; }
    const el = document.createElement('div');
    el.className = 'toast show undo-toast';
    el.innerHTML = `<span>${U.esc(message)}</span>`;
    const undo = document.createElement('button');
    undo.className = 'toast-undo';
    undo.type = 'button';
    undo.textContent = 'Undo';
    undo.addEventListener('click', () => {
      if (typeof restore === 'function') restore();
      refresh();
      toast('Restored');
      el.remove();
    });
    el.appendChild(undo);
    root.appendChild(el);
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, 9000);
  }

  /* -------------------------------------------------------- notifications */
  /**
   * Converts a snooze pick to minutes
   * @param {string} pick - One of '15', '60' or 'tomorrow'
   * @returns {number} Minutes to sleep; tomorrow is the next day at eight
   */
  function snoozeMinutesFor(pick) {
    if (pick === 'tomorrow') {
      const now = new Date();
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8, 0, 0, 0);
      return Math.max(1, Math.round((at.getTime() - now.getTime()) / 60000));
    }
    const configured = M.Notify && M.Notify.settings ? Number(M.Notify.settings().snoozeMinutes) : 0;
    return Math.max(1, Number(pick) || configured || 60);
  }

  /* A card, not a toast: a warning deserves an icon you can read at a glance
     and a button that takes you to the thing that needs attention. */
  function showNotification(item) {
    const root = document.getElementById('notifyRoot');
    if (!root) return;
    /* Never pile up: the newest card replaces the one before it in the slot. */
    while (root.children.length >= 3) root.firstElementChild.remove();
    const title = M.I18n.say(item.title || '');
    const body = M.I18n.say(item.body || '');
    const action = M.I18n.say(item.action || '');
    const el = document.createElement('div');
    el.className = `notif notif-${item.kind || 'info'}`;
    /* The popup asks how long, like the bell does. Its usual nap is the one
       from Settings, where a matching pick exists. */
    const snoozeDefault = M.Notify && M.Notify.settings ? Number(M.Notify.settings().snoozeMinutes) : 0;
    const snoozePick = snoozeDefault === 15 ? '15' : '60';
    el.innerHTML = `
      <span class="notif-icon">${I(item.icon || 'info', 18)}</span>
      <div class="notif-copy">
        <strong>${U.esc(title)}</strong>
        ${body ? `<p>${U.esc(body)}</p>` : ''}
        ${action ? `<button class="btn ghost sm notif-action" data-route="${U.esc(item.route || '')}">${I('arrowRight', 14)} ${U.esc(action)}</button>` : ''}
      </div>
      <span class="notif-snooze-picker">${I('clock', 15)}<select class="select notif-snooze-pick" aria-label="Snooze for"><option value="15"${snoozePick === '15' ? ' selected' : ''}>15 minutes</option><option value="60"${snoozePick === '60' ? ' selected' : ''}>1 hour</option><option value="tomorrow">Tomorrow</option></select></span>
      <button class="icon-btn sm notif-close" aria-label="Dismiss">${I('close', 15)}</button>`;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const close = () => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 280);
    };
    /* Acting on a card, or dismissing it by hand, means it has been read. The
       timed fade is not a read: it may close while nobody is looking. */
    el.querySelector('.notif-close').addEventListener('click', () => {
      if (M.Notify && M.Notify.markRead) M.Notify.markRead(item.id);
      close();
    });
    /* A snooze keeps it out of the way without losing it: the alert comes back
       after its nap, because nothing marked it delivered. */
    const napper = el.querySelector('.notif-snooze-pick');
    if (napper) napper.addEventListener('change', () => {
      if (M.Notify && M.Notify.snooze) {
        const minutes = snoozeMinutesFor(napper.value);
        M.Notify.snooze(item.id, minutes, item);
        toast(M.I18n.say(`Snoozed for ${minutes < 60 ? minutes + ' minutes' : Math.round(minutes / 60) + ' hours'}`));
      }
      close();
    });
    const leaper = el.querySelector('.notif-action');
    if (leaper) leaper.addEventListener('click', () => {
      if (M.Notify && M.Notify.markRead) M.Notify.markRead(item.id);
      go(item.route, item.query);
      close();
    });
    /* The card itself is the link: a click anywhere that is not one of its
       buttons lands on the thing it is about, exactly like its Open button. */
    el.addEventListener('click', (e) => {
      if (e.target.closest('button, select')) return;
      if (M.Notify && M.Notify.markRead) M.Notify.markRead(item.id);
      if (item.route) go(item.route, item.query);
      close();
    });
    /* Urgent stays longer: it is the one worth interrupting for. */
    setTimeout(close, item.kind === 'urgent' ? 13000 : 8000);
  }

  function updateNotifyBadge(count) {
    const bell = document.getElementById('notifyBell');
    const dot = document.getElementById('notifyDot');
    if (bell) {
      bell.dataset.count = String(count || 0);
      bell.title = count
        ? M.I18n.tr(`${count} notification${count === 1 ? '' : 's'}`)
        : M.I18n.t('notify.bell');
    }
    if (dot) dot.hidden = !(count > 0);
  }

  /* The bell panel: one place for everything the engine has filed, with the
     same powers the popup card has. Filters are by weight, not by page, so a
     reader who only wants what is on fire finds it in one tap. */
  const NOTIF_FILTERS = [
    ['all', 'All'],
    ['urgent', 'Urgent'],
    ['warn', 'Warnings'],
    ['filed', 'Filed'],
  ];

  /**
   * Groups a timestamp into a readable day label
   * @param {number} ts - Timestamp
   * @returns {string} 'Today', 'Yesterday' or a date
   */
  function notifDayLabel(ts) {
    const iso = U.toISO(new Date(ts));
    const diff = U.daysBetween(iso, U.todayISO());
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    return U.fmtDate(iso, 'long');
  }

  /**
   * Checks whether a history row passes the active filter
   * @param {object} h - History row
   * @param {string} filter - Filter id
   * @returns {boolean} True if it matches
   */
  function notifMatches(h, filter) {
    if (filter === 'urgent') return h.kind === 'urgent';
    if (filter === 'warn') return h.kind === 'warn';
    if (filter === 'filed') return h.kind === 'info' || h.kind === 'good';
    return true;
  }

  /**
   * Checks whether a history row matches the bell search text
   * @param {object} h - History row
   * @param {string} query - Search text
   * @returns {boolean} True if the title or body contains it
   */
  function notifMatchesSearch(h, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return true;
    /* Search what the reader sees as well as the words it was filed with: a
       translation should not hide an alert from its own search. */
    const haystack = `${h.title || ''} ${h.body || ''} ${M.I18n.say(h.title || '')} ${M.I18n.say(h.body || '')}`.toLowerCase();
    return haystack.includes(needle);
  }

  /**
   * Describes when a snoozed alert comes back
   * @param {number} until - Wake timestamp
   * @returns {string} Readable label
   */
  function notifWakeLabel(until) {
    const mins = Math.max(1, Math.round((until - Date.now()) / 60000));
    if (mins < 60) return `back in ${mins} min`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `back in ${hrs} h`;
    const d = new Date(until);
    return `back ${U.fmtDate(U.toISO(d), 'short')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function openNotifications() {
    /* Opening the panel is reading: the dot and the icon badge clear now, and
       the tray copies that were already adopted are no longer needed. */
    M.Notify.markAllRead();
    if (M.Notify.clearTray) M.Notify.clearTray();

    let filter = 'all';
    /* The search lives with the panel, not in the input: repainting rebuilds
       the input, and closing the panel takes the words with it. */
    let search = '';

    /* Snoozing from the bell asks how long, not just whether: fifteen
       minutes for a nudge, an hour for the usual, or tomorrow at eight —
       when the day's read on the money arrives anyway. */
    const snoozeFor = (pick) => {
      const id = pick.dataset.notifSnooze;
      if (!id || !M.Notify.snooze) return;
      const minutes = snoozeMinutesFor(pick.value);
      const hit = M.Notify.history().find((h) => h.id === id);
      M.Notify.snooze(id, minutes, hit);
      paint();
      toast(M.I18n.say('Snoozed'));
    };

    /* Repainted in place so changing a filter, snoozing or waking never
       closes the panel the reader is working in. */
    const paint = () => {
      const box = document.getElementById('notifList');
      if (!box) return;
      /* Typing rebuilds this box, input and all: remember where the caret
         was so the next keystroke lands where the reader left it. */
      const staleSearch = box.querySelector('#notifSearch');
      const hadFocus = !!staleSearch && document.activeElement === staleSearch;
      let caret = null;
      if (hadFocus) {
        try { caret = [staleSearch.selectionStart, staleSearch.selectionEnd]; } catch (e) { caret = null; }
      }
      const sleeping = M.Notify.snoozedList ? M.Notify.snoozedList() : [];
      const sleepingIds = new Set(sleeping.map((x) => x.id));
      const groups = [];
      M.Notify.history().filter((h) => !sleepingIds.has(h.id) && notifMatches(h, filter) && notifMatchesSearch(h, search)).forEach((h) => {
        const label = notifDayLabel(h.at);
        let g = groups[groups.length - 1];
        if (!g || g.label !== label) { g = { label, rows: [] }; groups.push(g); }
        g.rows.push(h);
      });
      const rowHtml = (h) => {
        const when = new Date(h.at);
        const time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
        return `<div class="notif-row notif-${h.kind}">
          <span class="notif-icon sm">${I(h.icon || 'info', 16)}</span>
          <div class="notif-copy">
            <strong>${U.esc(M.I18n.say(h.title))}</strong>
            ${h.body ? `<p>${U.esc(M.I18n.say(h.body))}</p>` : ''}
            <small>${time}</small>
          </div>
          <div class="notif-row-actions">
            ${h.route ? `<button class="btn ghost sm" data-notif-route="${U.esc(h.route)}" data-notif-query="${U.esc(h.query || '')}">Open</button>` : ''}
            ${I('clock', 15)}<select class="select notif-snooze-pick" data-notif-snooze="${U.esc(h.id)}" aria-label="Snooze for"><option value="15">15 minutes</option><option value="60">1 hour</option><option value="tomorrow">Tomorrow</option></select>
          </div>
        </div>`;
      };
      const listHtml = groups.length
        ? groups.map((g) => `<div class="notif-group"><div class="notif-group-label">${U.esc(g.label)}</div>${g.rows.map(rowHtml).join('')}</div>`).join('')
        : `<div class="empty-state"><span class="empty-icon">${I('inbox', 20)}</span><strong>Nothing to catch up on</strong><p>Due dates, budgets and reminders will show up here.</p></div>`;
      const sleepingHtml = sleeping.length ? `<div class="notif-group notif-snoozed">
          <div class="notif-group-label">${I('clock', 13)} ${M.I18n.say('Snoozed')}<button type="button" class="btn ghost sm" data-notif-wake-all style="margin-left:auto">${M.I18n.say('Wake all')}</button></div>
          ${sleeping.map((x) => `<div class="notif-row notif-${x.kind}">
            <span class="notif-icon sm">${I(x.icon || 'clock', 16)}</span>
            <div class="notif-copy">
              <strong>${U.esc(M.I18n.say(x.title))}</strong>
              <small>${notifWakeLabel(x.until)}</small>
            </div>
            <div class="notif-row-actions"><button class="btn ghost sm" data-notif-wake="${U.esc(x.id)}">Wake now</button></div>
          </div>`).join('')}
        </div>` : '';
      const filtersHtml = NOTIF_FILTERS.map(([id, label]) => `<button type="button" class="notif-chip${filter === id ? ' on' : ''}" data-notif-filter="${id}">${M.I18n.say(label)}</button>`).join('');
      box.innerHTML = `<div class="search-box">${I('search', 16)}<input id="notifSearch" placeholder="Search alerts…" value="${U.esc(search)}"></div><div class="notif-filters">${filtersHtml}</div>${listHtml}${sleepingHtml}`;
      /* The repaint rebuilt these, so they are wired again with the rows
         they belong to — and a search still being typed keeps its caret. */
      const freshSearch = box.querySelector('#notifSearch');
      if (freshSearch) {
        freshSearch.addEventListener('input', () => { search = freshSearch.value; paint(); });
        if (hadFocus) {
          freshSearch.focus();
          if (caret) {
            try { freshSearch.setSelectionRange(caret[0], caret[1]); } catch (e) { /* a text box keeps its caret */ }
          }
        }
      }
      box.querySelectorAll('.notif-snooze-pick').forEach((pick) => {
        pick.addEventListener('change', () => snoozeFor(pick));
      });
    };

    openModal({
      title: M.I18n.t('notify.title'),
      sub: M.I18n.t('notify.sub'),
      size: 'modal-sm',
      body: `<div class="notif-list" id="notifList"></div>`,
      footer: `<button class="btn ghost" data-action="notify-clear">${I('trash', 15)} Clear</button>
        <button class="btn primary" data-action="close-modal">${I('check', 15)} ${M.I18n.t('Close')}</button>`,
      onMount(modal) {
        paint();
        modal.addEventListener('click', (e) => {
          const chip = e.target.closest('[data-notif-filter]');
          if (chip) { filter = chip.dataset.notifFilter; paint(); return; }
          const wakeAll = e.target.closest('[data-notif-wake-all]');
          if (wakeAll) {
            /* Wake the whole group in one go, then check at once so the
               alerts that are due come straight back instead of waiting
               for the next pass. */
            const woken = M.Notify.snoozedList ? M.Notify.snoozedList() : [];
            woken.forEach((x) => M.Notify.unsnooze(x.id));
            paint();
            M.Notify.checkNow();
            toast(woken.length === 1 ? '1 alert woken' : `${woken.length} alerts woken`);
            return;
          }
          const wake = e.target.closest('[data-notif-wake]');
          if (wake) { M.Notify.unsnooze(wake.dataset.notifWake); paint(); M.Notify.checkNow(); return; }
          const open = e.target.closest('[data-notif-route]');
          if (open) { const r = open.dataset.notifRoute; const q = open.dataset.notifQuery || ''; closeModal(); go(r, q || undefined); }
        });
      },
    });
  }

  /* --------------------------------------------------------------- files */
  function mimeForName(name) {
    const n = String(name || '').toLowerCase();
    if (n.endsWith('.pdf')) return 'application/pdf';
    if (n.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (n.endsWith('.csv')) return 'text/csv;charset=utf-8';
    if (n.endsWith('.json')) return 'application/json';
    if (n.endsWith('.xls')) return 'application/vnd.ms-excel';
    return 'text/plain;charset=utf-8';
  }
  /* The only way files leave the app. On the phone the native bridge saves
     first and confirms; the promise resolves true only once the file is
     on disk, so callers can safely toast “downloaded” afterwards. On web
     and desktop the classic blob anchor is used (and is instant). */
  async function saveDownload(filename, content, mime) {
    const type = mime || mimeForName(filename);
    const native = M.NativeFiles && M.NativeFiles.isNative();
    if (native) {
      try {
        const res = await M.NativeFiles.save(filename, content, type);
        showSavedDownload(filename, res);
        return true;
      } catch (e) {
        toast(`Could not save ${filename}: ${(e && e.message) || e}`, 'error');
        return false;
      }
    }
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
  function downloadFile(filename, content, mime) {
    return saveDownload(filename, content, mime);
  }
  function showSavedDownload(filename, res) {
    openModal({
      title: 'Downloaded',
      sub: filename,
      body: `<p class="form-note">Saved to <strong>${U.esc(res.label || res.path || 'this device')}</strong>${res.bytes ? ` · ${(res.bytes / 1024).toFixed(0)} KB` : ''}.</p>`,
      footer: `<button class="btn ghost" data-action="close-modal">Close</button>
        <button class="btn ghost" data-action="saved-share">Share</button>
        <button class="btn primary" data-action="saved-open">Open</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="saved-open"]').addEventListener('click', async () => {
          try { await M.NativeFiles.open(res.path); }
          catch (e) { toast(`Could not open the file: ${(e && e.message) || e}`, 'error'); }
        });
        modal.querySelector('[data-action="saved-share"]').addEventListener('click', async () => {
          try { await M.NativeFiles.share(res.path, filename); }
          catch (e) { toast(`Could not share the file: ${(e && e.message) || e}`, 'error'); }
        });
      },
    });
  }

  function csvValue(v) {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCSV(filename, headers, rows) {
    const content = '\uFEFF' + [headers, ...rows].map((r) => r.map(csvValue).join(',')).join('\r\n');
    return downloadFile(filename, content, 'text/csv;charset=utf-8');
  }

  /* Exports a grid that already contains its own header row. */
  function exportRows(filename, rows) {
    const content = '\uFEFF' + rows.map((r) => r.map(csvValue).join(',')).join('\r\n');
    return downloadFile(filename, content, 'text/csv;charset=utf-8');
  }

  async function exportJSON() {
    const s = S.get();
    const payload = {
      app: 'Moneta', version: 1, exportedAt: new Date().toISOString(),
      config: s.config, income: s.income, spending: s.spending, loans: s.loans,
      savings: s.savings, plan: s.plan, assets: s.assets || [], projects: s.projects || [],
      payroll: s.payroll || { employees: [], payments: [] },
    };
    const ok = await downloadFile(`moneta-backup-${U.todayISO()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    if (!ok) return false;
    /* Remember when a backup last left the device: Settings shows it, and the
       reminder rule reads it. Best-effort - a private window has no storage. */
    try { localStorage.setItem('moneta.backup.last.v1', new Date().toISOString()); } catch (e) { /* private mode */ }
    toast('Backup downloaded');
    if (M.Aura) M.Aura.award('backup', 'Backup downloaded', 25);
    return true;
  }

  function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        S.importData(data);
        render();
        toast('Backup imported — dashboard updated');
      } catch (e) {
        toast('That file could not be read as a Moneta backup.', 'error');
      }
    };
    reader.readAsText(file);
  }

  /* --------------------------------------------------------------- helpers */
  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  /* Every list in this app is a "typeable picker": a text input with a datalist,
     so the owner either picks something they have already set up, or types a
     brand new value — which is remembered back into Settings on save. */
  var pickerSeq = 0;

  /* The dropdown contents are this account's own lists: what they curated in
     Settings is exactly what they can pick here, everywhere in the app. */
  function pickerOptions(kind) {
    const s = S.get();
    if (!s) return [];
    const byKind = {
      source: s.config.incomeSources || [],
      account: s.config.accounts || [],
      group: s.config.groups || [],
      /* "Mine" is not a fund in the list — it is the absence of one, so it is
         always the first choice and every fund follows it. */
      fund: ['Mine'].concat((s.config.funds || []).filter((f) => f && f !== 'Mine')),
      category: (s.config.categories || []).map((c) => c.name),
      /* People are not a Settings list: they are whoever the ledger already
         knows, so the dropdown grows as they are used. */
      person: (s.loans || []).map((l) => l.person)
        .concat((s.spending || []).map((t) => t.paidTo))
        .filter(Boolean),
    };
    return U.unique((byKind[kind] || []).filter(Boolean));
  }

  function picker(opts) {
    pickerSeq += 1;
    const id = 'pick' + pickerSeq;
    const values = U.unique((opts.options || pickerOptions(opts.kind)).filter(Boolean));
    const value = opts.value || '';
    return `<input class="input picker-input" list="${id}" id="${opts.id || ''}" name="${opts.name || ''}"
        value="${U.esc(value)}" autocomplete="off" spellcheck="false"
        placeholder="${U.esc(opts.placeholder || 'Pick one or type a new one')}"
        data-picker-kind="${U.esc(opts.kind || '')}">
      <datalist id="${id}">${values.map((v) => `<option value="${U.esc(v)}"></option>`).join('')}</datalist>`;
  }

  /* Binds every [data-jump-route] shortcut in a container: a row or bar that
     summarises something elsewhere lands on it when clicked, going through
     go(route, query) so the destination reads the same deep link a
     notification or the palette would carry. A click that starts on a button
     inside the row is that button's own business — the edit pencil on a
     budget bar opens its editor, it does not also navigate away. */
  function bindJumps(root) {
    (root || document).querySelectorAll('[data-jump-route]').forEach((el) => {
      if (el.dataset.jumpBound) return;
      el.dataset.jumpBound = '1';
      el.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        go(el.dataset.jumpRoute, el.dataset.jumpQuery);
      });
    });
  }

  /* Reads a value back out of a picker input by name. */
  function pickerValue(form, name) {
    const el = form.querySelector(`[name="${name}"]`);
    return el ? el.value.trim() : '';
  }

  /* Binds every picker in a container so a typed value is remembered. */
  function bindPickers(root) {
    (root || document).querySelectorAll('.picker-input').forEach((input) => {
      if (input.dataset.bound) return;
      input.dataset.bound = '1';
      input.addEventListener('change', () => {
        const value = input.value.trim();
        if (!value) return;
        const kind = input.dataset.pickerKind;
        S.commit((st) => { S.remember(kind, value); });
      });
    });
  }

  function sourceOptions(selected, includeAll) {
    const sources = S.get().config.incomeSources;
    return `${includeAll ? '<option value="all">All sources</option>' : ''}` +
      sources.map((s) => `<option value="${U.esc(s)}"${selected === s ? ' selected' : ''}>${U.esc(s)}</option>`).join('');
  }

  function accountOptions(selected, includeBlank) {
    const accounts = S.get().config.accounts;
    return `${includeBlank ? '<option value="">No account</option>' : ''}` +
      accounts.map((a) => `<option value="${U.esc(a)}"${selected === a ? ' selected' : ''}>${U.esc(a)}</option>`).join('');
  }

  function categoryOptions(selected, includeAll) {
    const cats = S.get().config.categories;
    return `${includeAll ? '<option value="all">All categories</option>' : ''}` +
      cats.map((c) => `<option value="${U.esc(c.name)}"${selected === c.name ? ' selected' : ''}>${U.esc(c.name)}</option>`).join('');
  }

  function groupOptions(selected, includeAll) {
    const groups = S.get().config.groups;
    return `${includeAll ? '<option value="all">All groups</option>' : ''}` +
      groups.map((g) => `<option value="${U.esc(g)}"${selected === g ? ' selected' : ''}>${U.esc(g)}</option>`).join('');
  }

  function monthOptions(selected, includeAll) {
    const set = {};
    S.get().income.concat(S.get().spending).forEach((t) => { if (t.date) set[t.date.slice(0, 7)] = true; });
    const keys = Object.keys(set).sort().reverse();
    return `${includeAll ? '<option value="all">All months</option>' : ''}` +
      keys.map((k) => `<option value="${k}"${selected === k ? ' selected' : ''}>${U.monthLabel(k)}</option>`).join('');
  }

  function setFilter(page, key, value) {
    state.filters[page][key] = value;
  }

  function debounce(fn, ms) {
    let t;
    return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms || 180); };
  }

  /* --------------------------------------------------------------- events */
  function bindGlobal() {
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.dl-menu')) closeDlMenus();
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const name = el.dataset.action;
      if (actions[name]) {
        e.preventDefault();
        actions[name](el, e);
        return;
      }
      switch (name) {
        case 'toggle-sidebar':
          state.sidebarOpen = !state.sidebarOpen;
          document.body.classList.toggle('sidebar-open', state.sidebarOpen);
          break;
        case 'close-sidebar':
          state.sidebarOpen = false;
          document.body.classList.remove('sidebar-open');
          break;
        case 'close-modal': closeModal(); break;
        case 'go-settings': go('settings'); break;
        case 'web-banner-dismiss': {
          const banner = el.closest('.web-banner');
          if (banner) banner.remove();
          try { localStorage.setItem('moneta.webbanner.dismissed', '1'); } catch (e) {}
          break;
        }
        case 'add-entry': actions['add-entry'] ? actions['add-entry'](el, e) : null; break;
        case 'print': {
          if (M.NativeFiles && M.NativeFiles.print) {
            M.NativeFiles.print('Moneta report')
              .then((native) => { if (!native) window.print(); })
              .catch((e) => toast(`Printing failed: ${(e && e.message) || e}`, 'error'));
          } else {
            window.print();
          }
          break;
        }
        case 'dl-menu': {
          const pop = el.closest('.dl-menu').querySelector('.dl-menu-pop');
          const willOpen = pop.hidden;
          closeDlMenus();
          pop.hidden = !willOpen;
          if (willOpen) clampDlMenu(pop);
          el.setAttribute('aria-expanded', String(willOpen));
          break;
        }
        case 'dl-csv': {
          closeDlMenus();
          const act = actions['export-' + el.dataset.kind];
          if (act) act(el, e);
          break;
        }
        case 'dl-pdf': {
          closeDlMenus();
          if (M.PdfReport) M.PdfReport.download(el.dataset.kind);
          break;
        }
        case 'dl-xlsx': {
          closeDlMenus();
          if (M.XlsxWorkbook) {
            (async () => {
              try {
                const n = await M.XlsxWorkbook.download(`Moneta-${U.todayISO()}.xlsx`);
                if (n) {
                  toast(`Excel workbook downloaded — ${n} sheets, with charts`);
                  if (M.Aura) M.Aura.award('report', 'Excel workbook exported', 15);
                }
              } catch (err) { toast(err.message || 'Could not build the workbook', 'error'); }
            })();
          }
          break;
        }
        default: break;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.getElementById('modalRoot').innerHTML) closeModal();
        else if (state.sidebarOpen) { state.sidebarOpen = false; document.body.classList.remove('sidebar-open'); }
      }
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || document.activeElement.isContentEditable;
      if (!typing && e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (actions['add-entry']) actions['add-entry'](null, e);
      }
      if (!typing && e.key === '/' && !e.metaKey && !e.ctrlKey) {
        const search = document.querySelector('[data-search]');
        if (search) { e.preventDefault(); search.focus(); }
      }
    });

    window.addEventListener('hashchange', () => {
      state.sidebarOpen = false;
      document.body.classList.remove('sidebar-open');
      render();
    });
  }

  /* One-time global wiring. Account handling happens in auth.js, which calls
     M.UI.enter() once a workspace is open. */
  function init() {
    C.initTooltips();
    bindGlobal();
    action('logout', async () => {
      const ok = await confirmDialog({
        title: 'Sign out?',
        message: 'Your ledger is saved. You will need your password to get back in.',
        confirmLabel: 'Sign out',
      });
      if (ok) M.Auth.signOut();
    });
    action('go-settings', () => go('settings'));
    action('toggle-section', (el) => {
      const box = document.getElementById(el.dataset.target);
      const wrap = el.closest('.set-section');
      const open = wrap.classList.toggle('open');
      el.setAttribute('aria-expanded', String(open));
      if (box) box.hidden = !open;
    });
    action('notify-open', () => openNotifications());
    action('lock-now', () => { if (M.Lock) M.Lock.lock(); });
    action('toggle-mask', () => {
      const on = M.Privacy.toggle();
      toast(on ? 'Amounts hidden' : 'Amounts shown', 'info');
    });
    action('notify-read', () => { M.Notify.markAllRead(); toast(M.I18n.t('notify.markedAll')); closeModal(); });
    action('notify-clear', () => { M.Notify.clearHistory(); closeModal(); toast(M.I18n.t('notify.cleared')); });
    /* Syncs on request. Internal reason codes never reach the screen: the user
     sees plain language, and a cloud problem is named rather than hidden. */
  action('cloud-sync', async () => {
    if (!M.Sync) { toast('Cloud sync is unavailable in this build.', 'error'); return; }
    const result = await M.Sync.syncNow();
    if (result.state === 'syncing') return; /* a later toast reports the outcome */
    if (result.state === 'idle') { toast('Sync complete'); return; }
    if (result.state === 'setup') { toast('Cloud vault table is missing — check Settings → Cloud sync', 'error'); return; }
    if (result.reason === 'not-configured') { toast('Cloud sync is not connected. Open Settings → Cloud sync.', 'info'); return; }
    if (result.reason === 'not-signed-in-to-cloud') { toast('This device is not linked to the vault yet. Sign in with your password to link it.', 'info'); return; }
    toast(M.Sync.status.error || 'Nothing to sync yet', 'info');
  });
  }

  /* The one download control used by every ledger page: a dropdown pairing
     the CSV (for spreadsheets) with a formatted PDF report (for reading,
     printing and sharing), plus the combined all-sections PDF. `kind` is
     the page's own export action name ('income', 'spending', 'loans',
     'assets'); the CSV item reuses that page's existing export action. */
  function downloadMenu(kind) {
    return `<div class="dl-menu">
      <button class="btn ghost" data-action="dl-menu" aria-haspopup="menu" aria-expanded="false">${I('download', 16)} Download ${I('chevronDown', 14)}</button>
      <div class="dl-menu-pop" role="menu" hidden>
        <button class="dl-menu-item" role="menuitem" data-action="dl-csv" data-kind="${kind}"><span class="dl-menu-item-main">CSV</span><span class="dl-menu-item-sub">This section, for a spreadsheet</span></button>
        <button class="dl-menu-item" role="menuitem" data-action="dl-pdf" data-kind="${kind}"><span class="dl-menu-item-main">PDF report</span><span class="dl-menu-item-sub">This section, formatted to read or print</span></button>
        <button class="dl-menu-item" role="menuitem" data-action="dl-pdf" data-kind="all"><span class="dl-menu-item-main">PDF report — everything</span><span class="dl-menu-item-sub">Summary plus money in, money out, loans and assets</span></button>
        <button class="dl-menu-item" role="menuitem" data-action="dl-xlsx"><span class="dl-menu-item-main">Excel workbook (.xlsx)</span><span class="dl-menu-item-sub">All sheets, formatted, with native charts</span></button>
      </div>
    </div>`;
  }
  function closeDlMenus() {
    document.querySelectorAll('.dl-menu-pop:not([hidden])').forEach((pop) => { pop.hidden = true; pop.style.transform = ''; });
    document.querySelectorAll('[data-action="dl-menu"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  /* Keep the popover fully on screen: anchored to its button by default,
     shifted just enough (never off either edge) when the button sits near
     a screen edge, which is exactly the phone case. */
  function clampDlMenu(pop) {
    pop.style.transform = '';
    const r = pop.getBoundingClientRect();
    const pad = 8;
    let shift = 0;
    if (r.left < pad) shift = pad - r.left;
    else if (r.right > window.innerWidth - pad) shift = (window.innerWidth - pad) - r.right;
    if (shift) pop.style.transform = `translateX(${Math.round(shift)}px)`;
  }

  M.UI = {
    state, action, init, render, go, updateChrome, enter, renderShell,
    pageHead, kpi, trend, card, badge, statusBadge, emptyState, progress, section,
    healthItem, avatar, money, moneyOrDash,
    openModal, closeModal, confirmDialog, toast, undoToast, refresh,
    showNotification, openNotifications, updateNotifyBadge,
    downloadFile, exportCSV, exportRows, exportJSON, importJSON, downloadMenu,
    greeting, sourceOptions, accountOptions, categoryOptions, groupOptions, monthOptions,
    picker, pickerOptions, pickerValue, bindPickers, bindJumps,
    setFilter, debounce, PAGE_TITLES,
  };
})(window.M);
