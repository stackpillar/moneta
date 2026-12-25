/* Moneta — Electron desktop shell. No server, no network, no hosting. */
'use strict';

const { app, BrowserWindow, Menu, dialog, shell, ipcMain, Notification, nativeImage, Tray } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');

let mainWindow = null;
let tray = null;
let quitting = false;
let desktopState = { background: false, os: true, labels: {} };

function readWindowState() {
  try {
    const raw = fs.readFileSync(STATE_FILE(), 'utf8');
    const state = JSON.parse(raw);
    if (state && Number.isFinite(state.width) && Number.isFinite(state.height)) return state;
  } catch (e) { /* first run */ }
  return { width: 1440, height: 900 };
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.getNormalBounds();
    fs.writeFileSync(STATE_FILE(), JSON.stringify({
      width: bounds.width, height: bounds.height,
      x: bounds.x, y: bounds.y, maximized: win.isMaximized(),
    }), 'utf8');
  } catch (e) { /* non-fatal */ }
}

/* --- staying alive for desktop alerts ----------------------------------- */
function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function ensureTray() {
  if (tray || !app.isReady()) return;
  const ico = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.ico'));
  const png = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png'));
  const image = !ico.isEmpty() ? ico : png;
  tray = new Tray(image);
  tray.setToolTip('Moneta');
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
  updateTrayMenu();
}

function updateTrayMenu() {
  if (!tray) return;
  const labels = desktopState.labels || {};
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: labels.open || 'Open Moneta', click: showWindow },
    { type: 'separator' },
    { label: labels.quit || 'Quit Moneta', click: () => { quitting = true; app.quit(); } },
  ]));
}

function dropTray() {
  if (!tray) return;
  try { tray.destroy(); } catch (e) { /* already gone */ }
  tray = null;
}

/* Windows draws a toast only for an app it can find in the Start menu (or one
   installed by Squirrel). A portable build has no installer, so create the
   shortcut once, carrying the same AppUserModelID the app sets. */
function ensureShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const dir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const target = path.join(dir, 'Moneta.lnk');
    if (fs.existsSync(target)) return;
    fs.mkdirSync(dir, { recursive: true });
    shell.writeShortcutLink(target, 'create', {
      target: process.execPath,
      cwd: path.dirname(process.execPath),
      description: 'Moneta',
      icon: process.execPath,
      iconIndex: 0,
      appUserModelId: 'com.moneta.finance',
    });
  } catch (e) { /* the toast still tries */ }
}

function applyDesktopState() {
  if (desktopState.background) {
    ensureTray();
    ensureShortcut();
  } else {
    dropTray();
  }
  updateTrayMenu();
}

function createWindow() {
  const saved = readWindowState();
  mainWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 1024,
    minHeight: 660,
    show: false,
    title: 'Moneta',
    backgroundColor: '#F4F7FA',
    icon: path.join(ROOT, 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      /* Sync timers and reminder ticks must keep running while the window is
         minimised or hidden in the tray; Chromium would otherwise throttle
         them to a crawl and the app would quietly stop syncing. */
      backgroundThrottling: false,
    },
  });

  mainWindow.loadFile(path.join(ROOT, fs.existsSync(path.join(ROOT, 'app.html')) ? 'app.html' : 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (saved.maximized) mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    saveWindowState(mainWindow);
    /* When the reader asked Moneta to stay in the tray, closing the window
       must not end the process: the alerts are posted by the running shell,
       so an ended process would mean silence. */
    if (!quitting && desktopState.background) {
      event.preventDefault();
      mainWindow.hide();
      ensureTray();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  /* Keep the app inside its own pages. Links to the wider web open in the
     user's normal browser, never inside the finance workspace. */
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  /* CSV and JSON exports get a normal Save dialog instead of silently
     dropping into the Downloads folder. */
  mainWindow.webContents.session.on('will-download', (event, item) => {
    const suggested = path.join(app.getPath('downloads'), item.getFilename());
    const target = dialog.showSaveDialogSync(mainWindow, {
      title: 'Save export',
      defaultPath: suggested,
      filters: item.getFilename().endsWith('.json')
        ? [{ name: 'Moneta backup', extensions: ['json'] }]
        : [{ name: 'Spreadsheet', extensions: ['csv'] }],
    });
    if (!target) { item.cancel(); return; }
    item.setSavePath(target);
  });
}

/* --- desktop notifications and the taskbar badge ------------------------ */
/* The renderer asks for these; the main process owns the real Windows toast
   and the overlay icon, so they work the same in the packaged app. */
require('./desktop-notify').register({
  ipcMain,
  Notification,
  nativeImage,
  root: ROOT,
  getWindow: () => mainWindow,
  onSettings: (state) => { desktopState = state; applyDesktopState(); },
});

/* Fingerprint unlock: Windows Hello, asked by the shell rather than by the
   renderer (a file:// origin cannot reach a platform authenticator). */
require('./desktop-auth').register({ ipcMain });

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.setAppUserModelId('com.moneta.finance');

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    /* Keep the app current: checks the published version feed on launch and
       every few hours, and applies the update with permission. */
    try { require('./updater').init(mainWindow); } catch (e) { console.warn('Updater unavailable', e); }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => { quitting = true; });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !desktopState.background) app.quit();
  });
}
