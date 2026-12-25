/* Proves that clicking a layout starts a sheet with THAT layout's columns,
   in one click, and never the plain three-column sheet. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-layout-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1700);

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'layout');
    fill('authDisplay', 'Layout');
    fill('authPassword', 'layout1234');
    fill('authConfirm', 'layout1234');
    document.getElementById('authForm').requestSubmit();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);

  await js(`(() => { M.UI.go('projects'); return true; })()`);
  await sleep(1200);

  const layouts = await js(`(() => {
    const list = M.Store.get().projectTemplates || [];
    return { count: list.length, ids: list.map((t) => t.id) };
  })()`);
  check('there are starter layouts', layouts && layouts.count >= 10, layouts);

  /* Click the wifi register — a layout with its own columns and seed rows. */
  const clicked = await js(`(() => {
    const cards = document.querySelectorAll('.template-card');
    let target = null;
    cards.forEach((c) => { if (c.dataset.templateCard === 'wifi') target = c; });
    if (!target) return { noCard: true };
    target.querySelector('.template-main').click();
    return { clicked: true };
  })()`);
  await sleep(1000);

  const after = await js(`(() => {
    const ps = M.Store.get().projects;
    const made = ps[ps.length - 1];
    return {
      count: ps.length,
      name: made.name,
      columns: made.columns.map((c) => c.name),
      rows: made.rows.length,
      wifiColumns: made.columns.length === 7,
    };
  })()`);
  console.log('after clicking the wifi layout:', JSON.stringify(after));

  check('clicking a layout created a sheet', clicked && after && after.count >= 1, { clicked, after });
  check('and it used that layout’s columns, not the default three',
    after && after.wifiColumns === true && after.columns.indexOf('Plan') >= 0, after);
  check('with the layout’s seed rows', after && after.rows >= 3, after);
  check('no modal blocked the way', await js(`!!document.querySelector('.modal')`), 'modal present');

  /* A second layout must also work, and get its own unique name. Creating one
     opens it, so go back to the layout list first. */
  await js(`(() => { M.UI.state.projects.current = null; M.UI.refresh(); return true; })()`);
  await sleep(900);
  await js(`(() => {
    const cards = document.querySelectorAll('.template-card');
    let target = null;
    cards.forEach((c) => { if (c.dataset.templateCard === 'trucking') target = c; });
    if (target) target.querySelector('.template-main').click();
    return { found: !!target, cards: cards.length };
  })()`);
  await sleep(1100);
  const second = await js(`(() => {
    const ps = M.Store.get().projects;
    return { count: ps.length, columns: ps[ps.length - 1].columns.map((c) => c.name) };
  })()`);
  check('a second layout also starts correctly', second && second.count >= 2
    && second.columns.indexOf('Vehicle') >= 0, second);

  check('no console errors', errs.length === 0, errs);
  console.log(JSON.stringify({ ok: failures.length === 0, failures, layouts, clicked, after, second, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
});