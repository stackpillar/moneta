/* The desktop shell path, without clicking a real toast: the preload bridge,
   the main-process handlers, the click-to-open route and the taskbar badge.
   Run with: npx electron tools/desktop-notify-test.js */
'use strict';

const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-desktop-notify-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

/* A stand-in for Electron's Notification that records what it was asked to
   show, so the test can inspect the copy and fire the click without an OS. */
const shown = [];
class FakeNotification {
  static isSupported() { return true; }
  constructor(options) { this.options = options; this.handlers = {}; this.visible = false; }
  on(event, fn) { this.handlers[event] = fn; return this; }
  show() { this.visible = true; shown.push(this); }
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 900, height: 600,
    webPreferences: {
      preload: path.join(ROOT, 'electron', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(String(e.message)); });
  const ev = async (code) => {
    try { return await win.webContents.executeJavaScript(code); }
    catch (error) { console.error('script failed:', error && error.message); throw error; }
  };

  const desktop = require(path.join(ROOT, 'electron', 'desktop-notify')).register({
    ipcMain, Notification: FakeNotification, nativeImage, root: ROOT, getWindow: () => win,
  });

  await win.loadURL('data:text/html,<meta charset="utf-8"><title>desktop</title>');

  const out = {};
  out.bridge = await ev(`(() => ({
    present: !!window.MonetaDesktop,
    notify: typeof (window.MonetaDesktop || {}).notify,
    badge: typeof (window.MonetaDesktop || {}).badge,
    navigate: typeof (window.MonetaDesktop || {}).onNavigate,
    settings: typeof (window.MonetaDesktop || {}).setDesktopSettings,
  }))()`);

  out.posted = await ev(`window.MonetaDesktop.notify({
    title: 'Moneta', body: 'Loan from Test is due today', route: 'loans', kind: 'warn',
  })`);
  out.note = shown.length ? { title: shown[0].options.title, body: shown[0].options.body, visible: shown[0].visible } : null;

  /* A click focuses the window and tells the renderer which page to open. */
  await ev(`window.MonetaDesktop.onNavigate((route) => { window.__route = route; })`);
  if (shown[0] && shown[0].handlers.click) shown[0].handlers.click();
  await sleep(150);
  out.route = await ev(`window.__route || ''`);

  /* A one-pixel PNG stands in for the painted count badge. */
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  out.badgeOn = await ev(`window.MonetaDesktop.badge(${JSON.stringify(pixel)}, 4)`);
  out.badgeOff = await ev(`window.MonetaDesktop.badge('', 0)`);

  /* The renderer tells the shell whether to keep the tray alive, and how the
     menu should read; the shell mirrors it and reports it back. */
  out.desktop = await ev(`window.MonetaDesktop.setDesktopSettings({
    background: true, os: true, labels: { open: 'Fungua Moneta', quit: 'Toka' },
  })`);
  out.desktopState = desktop.state();
  out.desktopOff = await ev(`window.MonetaDesktop.setDesktopSettings({ background: false, os: true })`);
  out.desktopStateOff = desktop.state();

  out.errors = errors;
  check('preload exposes notify, badge, navigate and the tray setting',
    out.bridge.present && out.bridge.notify === 'function' && out.bridge.badge === 'function'
    && out.bridge.navigate === 'function' && out.bridge.settings === 'function', out.bridge);
  check('a toast is posted by the main process', out.posted === true && out.note && out.note.visible, out.note);
  check('the toast carries the alert copy', !!out.note && out.note.body.indexOf('Test') >= 0, out.note);
  check('clicking a toast opens its page', out.route === 'loans', out.route);
  check('the taskbar badge can be set and cleared', out.badgeOn === true && out.badgeOff === true, { on: out.badgeOn, off: out.badgeOff });
  check('the shell records the tray preference and menu copy',
    out.desktop === true && out.desktopState.background === true && out.desktopState.os === true
    && out.desktopState.labels.open === 'Fungua Moneta' && out.desktopState.labels.quit === 'Toka', out.desktopState);
  check('the shell drops the tray preference when it is turned off',
    out.desktopOff === true && out.desktopStateOff.background === false, out.desktopStateOff);
  check('no console errors', errors.length === 0, errors);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  app.exit(failures.length === 0 ? 0 : 1);
});
