/* Proves body copy reaches the screen in the reader's language, on a real
   render, in a throwaway profile. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-prose-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  const errs = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(String(e.message)); });

  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1600);

  const meta = await js(`(() => ({
    proseKeys: Object.keys(M.I18n.PROSE).length,
    prose: M.I18n.LIST.map((c) => c + ':' + M.I18n.proseCoverage(c)).join(' '),
  }))()`);

  await js(`window.fetch = () => Promise.reject(new Error('offline test')); true`);
  await js(`(() => {
    const tab = document.querySelector('[data-mode=signup]');
    if (tab) tab.click();
    const fill = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    fill('authUsername', 'demo');
    fill('authDisplay', 'Demo');
    fill('authPassword', 'demo1234');
    fill('authConfirm', 'demo1234');
    document.getElementById('authForm').requestSubmit();
    return true;
  })()`);
  for (let i = 0; i < 90; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);

  /* Kiswahili: the dashboard body copy. */
  await js(`(() => { M.I18n.pick('sw'); M.UI.refresh(); return true; })()`);
  await sleep(1500);
  const sw = await js(`(() => {
    const t = document.getElementById('content').textContent || '';
    return { translated: t.indexOf('mwezi') >= 0, sample: t.slice(0, 160) };
  })()`);

  /* Kiswahili on the Settings page — the part that used to stay English. */
  await js(`(() => { location.hash = '#/settings'; return true; })()`).catch(() => {});
  await sleep(1600);
  const swSettings = await js(`(() => {
    const t = document.getElementById('content').textContent || '';
    return {
      account: t.indexOf('Akaunti yako') >= 0,
      language: t.indexOf('Lugha') >= 0,
      lists: t.indexOf('Orodha zako') >= 0,
      data: t.indexOf('Data na nakala') >= 0,
      signedIn: t.indexOf('Umeingia kwenye kifaa') >= 0,
    };
  })()`);

  /* French on the Trends/graphs page — the part that used to stay English. */
  await js(`(() => { M.I18n.pick('fr'); location.hash = '#/trends'; M.UI.refresh(); return true; })()`).catch(() => {});
  await sleep(1800);
  const fr = await js(`(() => {
    const t = document.getElementById('content').textContent || '';
    return {
      incomeVs: t.indexOf('Revenus contre') >= 0,
      netFlow: t.indexOf('Flux de trésorerie net') >= 0,
      eyebrow: t.indexOf('AVANT ET ARRIÈRE') >= 0,
      subtitle: t.indexOf('Le même registre à trois tailles') >= 0,
      anyFrench: /[àâçéèêëîïôûùüÿœ]/.test(t),
    };
  })()`);

  /* English round-trip. */
  await js(`(() => { M.I18n.pick('en'); location.hash = '#/dashboard'; return true; })()`).catch(() => {});
  await sleep(1400);
  const en = await js(`(() => {
    const t = document.getElementById('content').textContent || '';
    return t.indexOf('money is doing this month') >= 0;
  })()`);

  const failures = [];
  const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
  check('every language covers all the body copy',
    meta && String(meta.prose).split(' ').every((p) => /:\d+$/.test(p) && p.endsWith(':100')), meta);
  check('Kiswahili body copy reached the dashboard', sw && sw.translated === true, sw);
  check('Kiswahili reached the Settings sections',
    swSettings && swSettings.account && swSettings.language && swSettings.lists && swSettings.data && swSettings.signedIn, swSettings);
  check('French reached the graphs',
    fr && fr.incomeVs && fr.netFlow && fr.eyebrow && fr.subtitle, fr);
  check('English round-trips', en === true, en);
  check('no console errors', errs.length === 0, errs);

  console.log(JSON.stringify({ ok: failures.length === 0, failures, meta, sw, swSettings, fr, en, errs }, null, 1));
  app.exit(failures.length === 0 ? 0 : 1);
});