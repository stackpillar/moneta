/* Verifies the new icon wiring and the repaired linked workbook. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-icon-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 800,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));

  const pre = await win.webContents.executeJavaScript(`(() => {
    const out = {};
    try {
      const wb = M.Store.__linkedWorkbook();
      out.sheets = wb.map((s) => s.name + ':' + s.rows.length);
    } catch (e) { out.wbErr = e.message; }
    out.favicon = (document.querySelector('link[rel=icon]') || {}).href ? 'png' : 'none';
    out.logoSrc = typeof M.LogoSrc === 'string' && M.LogoSrc.slice(0, 22);
    return out;
  })()`).catch((e) => ({ err: String(e && e.message) }));

  await win.webContents.executeJavaScript(`(() => {
    document.getElementById('authUsername').value = 'admin';
    document.getElementById('authPassword').value = 'admin';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 900));

  const post = await win.webContents.executeJavaScript(`(() => {
    const img = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return 'missing';
      const i = el.querySelector('img');
      return i ? (i.naturalWidth + 'x' + i.naturalHeight) : 'no img';
    };
    return {
      brand: img('.sidebar .brand-mark') || 'n/a',
      authBrand: img('.auth-brand .brand-mark'),
      sidebarAvatar: img('#sidebarAvatar'),
      topAvatar: img('#topAvatar'),
      navLogo: !!document.querySelector('.brand-logo'),
    };
  })()`).catch((e) => ({ err: String(e && e.message) }));

  await win.webContents.capturePage().then((img) => {
    fs.writeFileSync('D:/opencode/icon-check.png', img.toPNG());
  });

  fs.writeFileSync('D:/opencode/icon-check.json', JSON.stringify({ pre, post, errs }, null, 2));
  app.exit(0);
});
