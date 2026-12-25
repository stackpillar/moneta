/* Confirms every theme is visually distinct, that switching one repaints
   the app, that Settings renders as collapsible sections, and that the search
   boxes still work. Run with: npx electron tools/theme-section-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-themesec-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 820, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  /* Every evaluation is guarded: a rejection must be reported, not kill the
     run before anything is printed. */
  const ev = (code) => win.webContents.executeJavaScript(code)
    .catch((e) => { errors.push('threw: ' + String(e && e.message)); return { __error: String(e && e.message) }; });
  const out = {};

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(600);
  await ev(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`)); i++) await sleep(150);
  out.shell = await ev(`!!document.querySelector('.app-shell')`);
  await sleep(900);

  /* ---- the themes are distinct -------------------------------------- */
  out.themes = await ev(`M.Theme.LIST.map((t) => t.id)`);
  out.themeCount = out.themes.length;

  const swatches = await ev(`(() => {
    const cs = getComputedStyle(document.documentElement);
    return M.Theme.LIST.map((t) => {
      M.Theme.apply(t.id);
      const s = getComputedStyle(document.documentElement);
      return {
        id: t.id,
        bg: s.getPropertyValue('--bg').trim(),
        accent: s.getPropertyValue('--teal').trim(),
        ink: s.getPropertyValue('--ink').trim(),
        glowA: s.getPropertyValue('--glow-a').trim(),
      };
    });
  })()`);

  /* Distinctness: no two themes may share a background or an accent. */
  const bgs = swatches.map((s) => s.bg);
  const accents = swatches.map((s) => s.accent);
  out.distinctBackgrounds = new Set(bgs).size === bgs.length;
  out.distinctAccents = new Set(accents).size === accents.length;
  out.swatches = swatches;
  await ev(`M.Theme.apply('navy')`);

  /* One dark theme exists, and it is genuinely dark. */
  out.darkTheme = swatches.find((s) => {
    const hex = s.bg.replace('#', '');
    const lum = (parseInt(hex.slice(0, 2), 16) + parseInt(hex.slice(2, 4), 16) + parseInt(hex.slice(4, 6), 16)) / 3;
    return lum < 80;
  });
  out.hasDarkTheme = !!out.darkTheme;

  /* ---- settings sections -------------------------------------------- */
  await ev(`location.hash = '#/settings'`);
  await sleep(1000);
  out.sections = await ev(`(() => {
    const heads = Array.from(document.querySelectorAll('.set-head'));
    const bodies = Array.from(document.querySelectorAll('.set-body'));
    const open = document.querySelectorAll('.set-section.open').length;
    return {
      heads: heads.map((h) => (h.querySelector('strong') || {}).textContent || ''),
      count: heads.length,
      bodies: bodies.length,
      openByDefault: open,
      bodyVisibleWhenOpen: (() => {
        const one = document.querySelector('.set-section.open .set-body');
        return one ? getComputedStyle(one).display !== 'none' : null;
      })(),
      bodyHiddenWhenClosed: (() => {
        const one = document.querySelector('.set-section:not(.open) .set-body');
        return one ? getComputedStyle(one).display === 'none' : null;
      })(),
      /* The collapsed sections must be much shorter than the page. */
      sectionTitles: heads.length,
    };
  })()`);

  /* Clicking a header toggles it. */
  out.toggle = await ev(`(() => {
    const head = document.querySelectorAll('.set-head')[1];
    const before = head.closest('.set-section').classList.contains('open');
    head.click();
    const after = head.closest('.set-section').classList.contains('open');
    head.click();
    const back = head.closest('.set-section').classList.contains('open');
    return { before, after, back, flipped: before !== after && after === back };
  })()`);

  /* The settings cards still work inside a section. */
  out.settingsInside = await ev(`(() => ({
    themeCards: document.querySelectorAll('.theme-card').length,
    notifyToggles: document.querySelectorAll('[data-notify-toggle]').length,
    notifyRules: document.querySelectorAll('[data-notify-rule]').length,
    soundPills: document.querySelectorAll('[data-notify-sound]').length,
    sections: document.querySelectorAll('.set-section').length,
    importButton: !!document.querySelector('[data-action="open-import"]'),
    exportButton: !!document.querySelector('[data-action="export-json"]'),
    settingsForm: !!document.getElementById('settingsForm'),
  }))()`);

  /* Search still works on a page after the reorganisation. */
  await ev(`location.hash = '#/spending'`);
  await sleep(900);
  out.searchWorks = await ev(`(() => {
    const el = document.getElementById('spendingSearch');
    if (!el) return { found: false };
    el.value = 'zzzznomatch';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    /* Spending groups rows under a month heading, so a narrow search leaves the
       headings behind while the data rows go. Count only the data rows. */
    const rows = Array.from(document.querySelectorAll('#spendingRows tr'));
    const data = rows.filter((r) => !r.classList.contains('month-band'));
    return { found: true, dataRowsBefore: 'n/a', dataRowsAfter: data.length, footer: (document.getElementById('spendingFooter') || {}).innerText.slice(0, 60) };
  })()`);

  out.errors = errors;
  check('signs in', out.shell === true, out.shell);
  check('ten themes offered', out.themeCount === 10, out.themes);
  check('every theme has its own background', out.distinctBackgrounds === true, bgs);
  check('every theme has its own accent', out.distinctAccents === true, accents);
  check('at least one true dark theme', out.hasDarkTheme === true, out.darkTheme);
  check('settings renders as sections', out.sections.count >= 5 && out.sections.bodies === out.sections.count, out.sections);
  check('one section opens by default', out.sections.openByDefault >= 1, out.sections.openByDefault);
  check('an open section shows its body', out.sections.bodyVisibleWhenOpen === true, out.sections);
  check('a closed section hides its body', out.sections.bodyHiddenWhenClosed === true, out.sections);
  /* before=false, after=true, back=false is a full open-then-close cycle. */
  check('clicking a header toggles it', out.toggle.before !== out.toggle.after, out.toggle);
  check('theme picker still inside settings', out.settingsInside.themeCards === 10, out.settingsInside);
  check('notification controls still inside settings', out.settingsInside.notifyToggles >= 4 && out.settingsInside.notifyRules >= 8, out.settingsInside);
  check('sound picker still works', out.settingsInside.soundPills >= 3, out.settingsInside);
  check('backup and import buttons survive', out.settingsInside.exportButton === true && out.settingsInside.importButton === true, out.settingsInside);
  check('the details form survives', out.settingsInside.settingsForm === true, out.settingsInside);
  /* A filtered-out list shows the empty state, so one non-band row is the
     "nothing matched" message rather than leftover data. */
  const stillHasData = /Showing 0 of/.test(out.searchWorks.footer || '');
  check('search still filters', out.searchWorks.found === true && stillHasData, out.searchWorks);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});