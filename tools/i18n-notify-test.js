/* The notification layer, in every language.

   The page audit cannot see this surface: the rules fire from the ledger, and
   the copy is handed to the OS notification and the in-app card as strings
   built in JavaScript. This drives the rules for real (admin data has overdue
   loans, a savings goal and a daily insight), captures what the reader would
   actually be shown — the cards on screen, the list modal, the tooltip on the
   bell, and the words an OS notification would carry — and reports anything
   still English.

   Run: npx electron tools/i18n-notify-test.js [lang,lang,...] */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-notify-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await js(`window.fetch = () => Promise.reject(new Error('offline notify')); true`);
  await js(`(() => {
    const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
    f('authUsername','admin'); f('authPassword','admin');
    const form=document.getElementById('authForm'); if(form) form.requestSubmit(); return true; })()`);
  for (let i = 0; i < 120; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(800);

  /* Exactly what the app shows and sends, read back from the running page.
     "say" is the same call the app makes before handing copy to the reader
     or to the OS, so this measures the real thing and not a mock of it. */
  const shot = `(() => {
    const say = (t) => M.I18n.untag(M.I18n.tr(t || ''));
    const items = M.Notify.checkNow().map((n) => ({
      title: say(n.title), body: say(n.body), action: say(n.action || ''),
    }));
    M.Notify.preview('warn');
    const bell = document.querySelector('[data-action="notify-open"]');
    if (bell) bell.click();
    const cards = [...document.querySelectorAll('#notifyRoot .notif')].map((el) => el.innerText || '');
    const rows = [...document.querySelectorAll('.notif-row')].map((el) => el.innerText || '');
    const modal = document.querySelector('.modal');
    const modalText = modal ? (modal.innerText || '') : '';
    const close = document.querySelector('[data-action="close-modal"]');
    if (close) close.click();
    return {
      items,
      os: items.slice(0, 8).map((n) => n.title + ' — ' + n.body),
      cards, rows, modalText,
      badge: (document.getElementById('notifyBell') || {}).title || '',
    };
  })()`;

  const codes = process.argv[2] ? process.argv[2].split(',') : await js(`M.I18n.LIST.filter((c) => c !== 'en')`);
  const report = { langs: {}, ok: false };
  let total = 0;
  const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  for (const code of codes) {
    await js(`(() => { M.Notify.clearHistory(); M.I18n.set('${code}'); M.UI.refresh(); return true; })()`);
    await sleep(700);
    const got = await js(shot);
    const en = await js(`(() => { M.I18n.set('en'); ${shot.slice(3, -3)} })()`);

    const miss = [];
    const note = (a, b) => {
      a = plain(a); b = plain(b);
      if (!a || a !== b) return;
      /* Money, dates, counts and the reader's own words are not copy. */
      if (!/[A-Za-z]{2}/.test(a)) return;
      if (/^[A-Za-z]{2,4}\\d/.test(a)) return;
      miss.push(a);
    };
    if (!got || got.__err) {
      report.langs[code] = { miss: ['the page threw: ' + (got && got.__err)], counts: null };
      total += 1;
      continue;
    }
    (got.items || []).forEach((it, i) => {
      const base = (en.items || [])[i] || {};
      note(base.title, it.title);
      note(base.body, it.body);
      note(base.action, it.action);
    });
    (got.cards || []).forEach((c, i) => note((en.cards || [])[i], c));
    (got.rows || []).forEach((r, i) => note((en.rows || [])[i], r));
    note(en.modalText, got.modalText);
    note(en.badge, got.badge);

    report.langs[code] = {
      miss,
      counts: {
        rules: (en.items || []).length,
        cards: (got.cards || []).length,
        rows: (got.rows || []).length,
        os: (got.os || []).length,
      },
      sample: (got.items || []).slice(0, 3).map((n) => n.title + ' — ' + n.body),
    };
    total += miss.length;
  }
  report.ok = total === 0;
  console.log(JSON.stringify({
    ok: report.ok,
    total,
    summary: Object.fromEntries(Object.entries(report.langs).map(([c, v]) => [c, v.miss.length])),
    counts: Object.fromEntries(Object.entries(report.langs).map(([c, v]) => [c, v.counts])),
    samples: Object.fromEntries(Object.entries(report.langs).map(([c, v]) => [c, [...new Set(v.miss)].slice(0, 10)])),
    first: Object.fromEntries(Object.entries(report.langs).map(([c, v]) => [c, v.sample])),
  }, null, 2));
  fs.writeFileSync('D:/opencode/i18n-notify-report.json', JSON.stringify(report, null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });