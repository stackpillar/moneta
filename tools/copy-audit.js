/* Authoritative copy inventory: render each page in English, dump the exact
   text nodes and user-visible attributes, grouped by page, deduped.
   Then report which of them the translation table already knows. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const MODE = process.argv[2] === 'admin' ? 'admin' : 'fresh';
const OUT = 'D:/opencode/shots/copy-en' + (MODE === 'admin' ? '-admin' : '');
fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(os.tmpdir(), 'moneta-copy-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = ['dashboard', 'flow', 'income', 'spending', 'savings', 'assets',
  'loans', 'trends', 'people', 'plan', 'projects', 'settings'];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 1800, useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);
  await js(`window.fetch = () => Promise.reject(new Error('offline audit')); true`);
  if (MODE === 'admin') {
    await js(`(() => {
      const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
      f('authUsername','admin'); f('authPassword','admin');
      const form=document.getElementById('authForm'); if(form) form.requestSubmit(); return true; })()`);
  } else {
    await js(`(() => { const t=document.querySelector('[data-mode=signup]'); if(t) t.click();
      const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
      f('authUsername','audit'); f('authDisplay','Audit'); f('authPassword','audit1234'); f('authConfirm','audit1234');
      const form=document.getElementById('authForm'); if(form) form.requestSubmit(); return true; })()`);
  }
  for (let i = 0; i < 120; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);
  await js(`(() => { M.I18n.set('en'); M.UI.refresh(); return true; })()`);
  await sleep(900);

  const collect = `(() => {
    const seen = new Set(), out = [];
    const SKIP = new Set(['Moneta', 'Audit', 'Shot', 'Leo', 'KES']);
    const add = (s, kind) => {
      s = String(s || '').replace(/\\s+/g, ' ').trim();
      if (!s || s.length < 2) return;
      if (SKIP.has(s)) return;
      if (!/[A-Za-z]/.test(s)) return;
      const k = kind + '|' + s;
      if (seen.has(k)) return;
      seen.add(k); out.push({ kind, text: s });
    };
    const scope = document.body;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('[data-keep-language], input, textarea, select, option, script, style')) return NodeFilter.FILTER_REJECT;
        if (!String(n.nodeValue || '').trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (walker.nextNode()) add(walker.currentNode.nodeValue, 'text');
    scope.querySelectorAll('[placeholder]').forEach(e => add(e.getAttribute('placeholder'), 'placeholder'));
    scope.querySelectorAll('[title]').forEach(e => add(e.getAttribute('title'), 'title'));
    scope.querySelectorAll('[aria-label]').forEach(e => add(e.getAttribute('aria-label'), 'aria'));
    return out;
  })()`;

  const all = {};
  for (const r of ROUTES) {
    await js(`(() => { location.hash = '#/${r}'; return true; })()`);
    await sleep(1400);
    const list = await js(collect);
    all[r] = Array.isArray(list) ? list : [];
    fs.writeFileSync(path.join(OUT, r + '.json'), JSON.stringify(all[r], null, 2));
  }

  /* Modal copy too. */
  await js(`(() => { location.hash = '#/dashboard'; return true; })()`);
  await sleep(1000);
  const modal = async (action, name) => {
    await js(`(() => { const b=document.querySelector('[data-action=${action}]'); if(b) b.click(); return true; })()`);
    await sleep(800);
    const list = await js(collect);
    all[name] = Array.isArray(list) ? list : [];
    fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(all[name], null, 2));
    await js(`(() => { const b=document.querySelector('[data-action=close-modal]'); if(b) b.click(); return true; })()`);
    await sleep(400);
  };
  await modal('add-entry', 'modal-entry');

  /* Which page strings does the table already know? */
  const known = await js(`Object.keys(M.I18n.PROSE)`);
  const set = new Set(known);
  const summary = {};
  const unknown = {};
  Object.keys(all).forEach((p) => {
    const miss = all[p].filter((x) => !set.has(x.text));
    summary[p] = { total: all[p].length, known: all[p].length - miss.length, missing: miss.length };
    unknown[p] = miss.map((x) => x.text);
  });
  fs.writeFileSync(path.join(OUT, '_summary.json'), JSON.stringify({ summary, unknown }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.log('TOTAL MISSING:', Object.values(summary).reduce((a, b) => a + b.missing, 0));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
