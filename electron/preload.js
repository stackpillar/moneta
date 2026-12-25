/* The desktop shell's small bridge: notifications and the taskbar badge are
   posted from the main process, because that is the reliable Windows path.
   The renderer has no Node access; only these two calls cross over. */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('MonetaDesktop', {
  /* Show a real Windows toast. Returns true when the toast was raised. */
  notify: (payload) => ipcRenderer.invoke('moneta:notify', payload || {}),
  /* Paint (image is a PNG data URL) or clear the taskbar overlay. */
  badge: (image, count) => ipcRenderer.invoke('moneta:badge', { image: image || '', count: Number(count) || 0 }),
  /* Whether to stay alive in the tray, and how its menu should read. */
  setDesktopSettings: (payload) => ipcRenderer.invoke('moneta:desktop-settings', payload || {}),
  /* Windows Hello: the OS dialog is the proof, so the renderer only ever learns
     yes or no. */
  biometric: {
    availability: () => ipcRenderer.invoke('moneta:biometric-availability'),
    verify: (message) => ipcRenderer.invoke('moneta:biometric-verify', { message: message || '' }),
    seal: (text) => ipcRenderer.invoke('moneta:seal-secret', { text: text || '' }),
    unseal: (sealed) => ipcRenderer.invoke('moneta:unseal-secret', { sealed: sealed || '' }),
  },
  /* A toast click asks the renderer to open the page it was about. */
  onNavigate: (fn) => {
    if (typeof fn !== 'function') return;
    ipcRenderer.on('moneta:navigate', (_event, route) => fn(String(route || '')));
  },
});
