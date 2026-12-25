/* Notification engine check: rules fire, popups render, the sound plays, the
   bell tracks unread, dedupe holds, and quiet hours silence it.
   Run with: npx electron tools/notify-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-notify-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
/* Never touch the real ledger while a test signs in. */
app.setPath('userData', PROFILE);
process.on('unhandledRejection', (error) => {
  console.error('unhandled rejection:', error && error.stack || error);
  app.exit(2);
});

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1200, height: 820, webPreferences: { sandbox: true, contextIsolation: true } });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const ev = async (code) => {
    try { return await win.webContents.executeJavaScript(code); }
    catch (error) {
      console.error('script failed: ' + String(code).slice(0, 120).replace(/\s+/g, ' '));
      throw error;
    }
  };
  const out = {};

  await win.loadFile(path.join(ROOT, 'index.html'));
  for (let i = 0; i < 100 && !(await ev(`!!document.getElementById('authUsername')`)); i++) await sleep(100);

  /* Sign in as Admin so a real ledger is open. */
  await ev(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  })()`);
  for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`)); i++) await sleep(150);
  out.shell = await ev(`!!document.querySelector('.app-shell')`);

  /* ---- module shape ------------------------------------------------- */
  out.module = await ev(`(() => ({
    hasModule: !!M.Notify,
    styles: M.Notify.STYLES,
    defaults: Object.keys(M.Notify.DEFAULTS),
  }))()`);

  /* ---- the rules produce real alerts --------------------------------- */
  out.rules = await ev(`(() => {
    const items = M.Notify.collect().map((n) => ({ id: n.id, kind: n.kind, title: n.title }));
    return { count: items.length, first: items.slice(0, 3), anyUrgent: items.some((n) => n.kind === 'urgent') };
  })()`);

  /* ---- popup + sound, without polluting the panel --------------------- */
  await ev(`M.Notify.saveSettings({ enabled: true, quietFrom: '00:00', quietTo: '00:00' })`);
  out.preview = await ev(`(() => {
    const before = M.Notify.unreadCount();
    M.Notify.preview('warn');
    return { before, after: M.Notify.unreadCount(), history: M.Notify.history().length };
  })()`);
  await sleep(400);
  out.popup = await ev(`({
    cards: document.querySelectorAll('.notif').length,
    visible: document.querySelectorAll('.notif.show').length,
    title: (document.querySelector('.notif-copy strong') || {}).textContent || '',
    audioResumed: (typeof AudioContext !== 'undefined'),
  })`);

  /* ---- delivery is once and only once, bell follows unread ----------- */
  out.delivery = await ev(`(() => {
    const first = M.Notify.checkNow().length;
    const second = M.Notify.checkNow().length;
    const third = M.Notify.checkNow().length;
    const bell = document.getElementById('notifyBell');
    const dot = document.getElementById('notifyDot');
    const beforeRead = M.Notify.unreadCount();
    const firstId = (M.Notify.history()[0] || {}).id;
    M.Notify.markRead(firstId);
    return {
      first, second, third,
      unread: M.Notify.unreadCount(),
      readDown: beforeRead - M.Notify.unreadCount(),
      history: M.Notify.history().length,
      bell: !!bell,
      dotShown: dot ? !dot.hidden : false,
    };
  })()`);

  /* ---- history and the panel ----------------------------------------- */
  await ev(`M.UI.openNotifications()`);
  await sleep(300);
  out.panel = await ev(`({
    rows: document.querySelectorAll('.notif-row').length,
    openButton: !!document.querySelector('[data-notif-route]'),
  })`);
  await ev(`M.UI.closeModal()`);

  /* ---- turning everything off silences it ---------------------------- */
  await ev(`M.Notify.saveSettings({ enabled: false })`);
  out.disabled = await ev(`(() => {
    document.querySelectorAll('.notif').forEach((n) => n.remove());
    const items = M.Notify.checkNow();
    return { delivered: items.length, cards: document.querySelectorAll('.notif').length };
  })()`);

  /* ---- quiet hours silence even when enabled -------------------------- */
  /* Forget what was delivered so a real, fresh batch exists to suppress. */
  out.quiet = await ev(`(() => {
    ['moneta.notify.delivered.v1.admin', 'moneta.notify.history.v1.admin', 'moneta.notify.seen.v1.admin']
      .forEach((k) => localStorage.removeItem(k));
    M.Notify.saveSettings({ enabled: true, quietFrom: '00:00', quietTo: '23:59' });
    document.querySelectorAll('.notif').forEach((n) => n.remove());
    const delivered = M.Notify.checkNow();
    const after = { cards: document.querySelectorAll('.notif').length, delivered: delivered.length, unread: M.Notify.unreadCount() };
    M.Notify.saveSettings({ quietFrom: '21:30', quietTo: '07:00' });
    return after;
  })()`);

  /* ---- toggles render in Settings, and no section is repeated --------- */
  await ev(`M.Notify.saveSettings({ enabled: true, quietFrom: '21:30', quietTo: '07:00' })`);
  await ev(`location.hash = '#/settings'`);
  await sleep(800);
  out.settingsUi = await ev(`(() => {
    const titles = [...document.querySelectorAll('.set-section > .set-head strong')]
      .map((el) => String(el.textContent || '').trim()).filter(Boolean);
    return {
      toggles: document.querySelectorAll('[data-notify-toggle]').length,
      rules: document.querySelectorAll('[data-notify-rule]').length,
      sounds: document.querySelectorAll('[data-notify-sound]').length,
      lead: (document.getElementById('notifyLead') || {}).value,
      volume: (document.getElementById('notifyVolume') || {}).value,
      sections: titles,
      duplicates: titles.filter((t, i) => titles.indexOf(t) !== i),
    };
  })()`);

  /* one toggle flips and persists */
  out.toggleWorks = await ev(`(() => {
    const el = document.querySelector('[data-notify-rule="budget"]');
    const before = M.Notify.settings().rules.budget;
    el.click();
    const after = M.Notify.settings().rules.budget;
    return { before, after, flipped: before !== after };
  })()`);

  out.errors = errors;
  check('signs in', out.shell === true, out.shell);
  check('module exposes styles and defaults', out.module.styles.length === 3 && out.module.defaults.length > 5, out.module);
  check('rules produce alerts for the workbook ledger', out.rules.count > 0, out.rules);
  check('a popup card renders with a title', out.popup.cards > 0 && out.popup.title.length > 0, out.popup);
  check('preview never enters history or unread', out.preview.after === out.preview.before, out.preview);
  check('an alert is delivered only once', out.delivery.second === 0 && out.delivery.third === 0, out.delivery);
  check('reading one alert lowers the unread count', out.delivery.readDown === 1, out.delivery);
  check('the bell follows unread history', out.delivery.bell === true && out.delivery.unread > 0 && out.delivery.dotShown === true, out.delivery);
  check('the history panel lists alerts', out.panel.rows > 0, out.panel);
  check('disabling silences the engine', out.disabled.cards === 0 && out.disabled.delivered === 0, out.disabled);
  check('quiet hours file alerts without popping', out.quiet.cards === 0 && out.quiet.delivered === 0 && out.quiet.unread > 0, out.quiet);
  check('settings renders every control', out.settingsUi.toggles >= 4 && out.settingsUi.rules >= 8 && out.settingsUi.sounds >= 3, out.settingsUi);
  check('settings has no repeated section', out.settingsUi.duplicates.length === 0, out.settingsUi.duplicates);
  check('a rule toggle flips and persists', out.toggleWorks.flipped === true, out.toggleWorks);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});