/* Render every page in a chosen language and save screenshots + visible text.
   Usage: npx electron tools/shots.js [lang]
   Throwaway profile, offline, demo account. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const LANG = process.argv[2] || 'sw';
const MODE = process.argv[3] === 'admin' ? 'admin' : 'fresh';
const OUT = 'D:/opencode/shots/' + LANG + (MODE === 'admin' ? '-admin' : '');
fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(os.tmpdir(), 'moneta-shots-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = ['dashboard', 'flow', 'income', 'spending', 'savings', 'assets',
  'loans', 'trends', 'people', 'plan', 'projects', 'settings'];

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: true, width: 1440, height: 1800, useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);

  /* Offline, so the cloud never slows this down. */
  await js(`window.fetch = () => Promise.reject(new Error('offline shots')); true`);

  const tab = MODE === 'admin' ? null : await js(`(() => { const t = document.querySelector('[data-mode=signup]'); if (t) t.click(); return !!t; })()`);
  if (MODE === 'admin') {
    await js(`(() => {
      const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      fill('authUsername', 'admin'); fill('authPassword', 'admin');
      const f = document.getElementById('authForm'); if (f) f.requestSubmit();
      return true;
    })()`);
  } else if (tab) {
    await js(`(() => {
      const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      fill('authUsername', 'shot'); fill('authDisplay', 'Shot');
      fill('authPassword', 'shot1234'); fill('authConfirm', 'shot1234');
      const f = document.getElementById('authForm'); if (f) f.requestSubmit();
      return true;
    })()`);
  } else {
    await js(`(() => {
      const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      fill('authUsername', 'admin'); fill('authPassword', 'admin');
      const f = document.getElementById('authForm'); if (f) f.requestSubmit();
      return true;
    })()`);
  }
  for (let i = 0; i < 120; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(800);
  await js(`(() => { M.I18n.pick('${LANG}'); M.UI.refresh(); return true; })()`);
  await sleep(1200);

  const report = { lang: LANG, pages: {}, errs };

  /* A frame can only be captured once there is a frame to capture: a window
     that has just been shown has no display surface yet, and asking for one
     early returns an empty image that looks like a blank page. */
  async function snap(name) {
    let img = null;
    for (let i = 0; i < 12; i += 1) {
      try {
        img = await win.webContents.capturePage();
        if (img && !img.isEmpty()) break;
      } catch (e) { /* not ready yet */ }
      await sleep(200);
      /* Give the compositor something to do, so a frame really exists. */
      await js(`(() => { document.documentElement.style.opacity = '0.999'; document.documentElement.style.opacity = '1'; return true; })()`);
    }
    if (img && !img.isEmpty()) fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
    else report.blank = (report.blank || []).concat(name);
  }

  async function pageText() {
    return js(`(() => {
      const c = document.getElementById('content');
      if (!c) return '';
      return (c.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean).join('\\n');
    })()`);
  }

  for (const r of ROUTES) {
    await js(`(() => { location.hash = '#/${r}'; return true; })()`).catch(() => {});
    await sleep(1400);
    await js(`(() => { const s = document.scrollingElement || document.documentElement; s.scrollTop = 0; return true; })()`);
    await sleep(250);
    await snap(r);
    const txt = await pageText();
    fs.writeFileSync(path.join(OUT, r + '.txt'), String(txt || ''));
    await js(`(() => { const s = document.scrollingElement || document.documentElement; s.scrollTop = s.scrollHeight; return s.scrollTop; })()`);
    await sleep(350);
    await snap(r + '-bot');
    report.pages[r] = String(txt || '').split('\n').length;
  }

  /* Entry modal, the form every reader meets first. */
  await js(`(() => { location.hash = '#/dashboard'; return true; })()`);
  await sleep(1100);
  await js(`(() => { const b = document.querySelector('[data-action=add-entry]'); if (b) b.click(); return !!b; })()`);
  await sleep(900);
  await snap('modal-entry');
  fs.writeFileSync(path.join(OUT, 'modal-entry.txt'), String(await js(`(() => { const m = document.querySelector('.modal'); return m ? (m.innerText || '') : ''; })()`) || ''));
  await js(`(() => { const b = document.querySelector('[data-action=close-modal]'); if (b) b.click(); return true; })()`);
  await sleep(500);

  /* Income form. */
  await js(`(() => { location.hash = '#/income'; return true; })()`);
  await sleep(1200);
  await js(`(() => { const b = document.querySelector('[data-action=add-income]'); if (b) b.click(); return true; })()`);
  await sleep(900);
  await snap('modal-income');
  fs.writeFileSync(path.join(OUT, 'modal-income.txt'), String(await js(`(() => { const m = document.querySelector('.modal'); return m ? (m.innerText || '') : ''; })()`) || ''));
  await js(`(() => { const b = document.querySelector('[data-action=close-modal]'); if (b) b.click(); return true; })()`);
  await sleep(500);

  /* Import wizard. */
  await js(`(() => { const b = document.querySelector('[data-action=open-import]'); if (b) b.click(); return true; })()`);
  await sleep(1200);
  await snap('modal-import');
  fs.writeFileSync(path.join(OUT, 'modal-import.txt'), String(await js(`(() => { const m = document.querySelector('.modal'); return m ? (m.innerText || '') : ''; })()`) || ''));

  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
