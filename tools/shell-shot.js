/* Creates a throwaway account in an isolated profile, then captures the shell.
   Uses offscreen rendering so the capture is never a stale frame. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-shot-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1360, height: 860, frame: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true },
  });
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);

  await win.webContents.executeJavaScript(`(() => {
    document.querySelector('[data-mode=signup]').click();
    document.getElementById('authUsername').value = 'demo';
    document.getElementById('authDisplay').value = 'Demo';
    document.getElementById('authPassword').value = 'demo1234';
    document.getElementById('authConfirm').value = 'demo1234';
    document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    return true;
  })()`).catch((e) => errs.push('signup: ' + e.message));

  for (let i = 0; i < 100; i++) {
    if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell')`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(1500);

  const shot1 = await win.webContents.capturePage();
  fs.writeFileSync('D:/opencode/shell-check.png', shot1.toPNG());

  // Open Projects to inspect the workbook list
  await win.webContents.executeJavaScript(`location.hash = '#/projects'; true`).catch(() => {});
  await sleep(1400);
  const shot2 = await win.webContents.capturePage();
  fs.writeFileSync('D:/opencode/projects-check.png', shot2.toPNG());

  const state = await win.webContents.executeJavaScript(`(() => ({
    shell: !!document.querySelector('.app-shell'),
    avatarImgs: document.querySelectorAll('.avatar img').length,
    brandW: (document.querySelector('.sidebar .brand-mark img') || {}).naturalWidth || 0,
    route: location.hash,
    projectsItems: document.querySelectorAll('[data-project], .project-card, .wb-tab').length,
  }))()`).catch((e) => ({ err: e.message }));

  console.log(JSON.stringify({ state, errs }));
  app.exit(0);
});
