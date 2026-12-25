/* The desktop shell's notifications, taskbar badge and background preference.
   Kept in one place so the main process and the tests exercise the same code.
   The renderer asks for these over IPC; nothing here touches the ledger. */
'use strict';

const path = require('path');

function register(options) {
  const { ipcMain, Notification, nativeImage, getWindow, root, onSettings } = options;
  const icon = path.join(root, 'assets', 'icon.png');
  const iconImage = nativeImage.createFromPath(icon);
  let desktop = { background: false, os: true, labels: {} };

  ipcMain.handle('moneta:desktop-settings', (_event, payload) => {
    /* Only the renderer knows the per-device preference and the reader's
       language. The shell mirrors it; it never decides for itself. */
    desktop = {
      background: !!(payload && payload.background),
      os: !(payload && payload.os === false),
      labels: (payload && payload.labels) || {},
    };
    try { if (typeof onSettings === 'function') onSettings(desktop); } catch (e) { /* non-fatal */ }
    return true;
  });

  ipcMain.handle('moneta:notify', (_event, payload) => {
    try {
      if (!Notification.isSupported()) return false;
      const note = new Notification(Object.assign({
        title: String((payload && payload.title) || 'Moneta'),
        body: String((payload && payload.body) || ''),
      }, iconImage.isEmpty() ? {} : { icon: iconImage }));
      note.on('click', () => {
        const win = getWindow();
        if (!win || win.isDestroyed()) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        if (payload && payload.route) win.webContents.send('moneta:navigate', payload.route);
      });
      note.show();
      return true;
    } catch (error) { return false; }
  });

  ipcMain.handle('moneta:badge', (_event, payload) => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return false;
    const count = Number((payload && payload.count) || 0);
    try {
      if (count > 0 && payload && payload.image) {
        const image = nativeImage.createFromDataURL(String(payload.image));
        win.setOverlayIcon(image.isEmpty() ? null : image, `${count} unread`);
      } else {
        win.setOverlayIcon(null, '');
      }
      return true;
    } catch (error) { return false; }
  });

  return { state: () => desktop };
}

module.exports = { register };
