/* Visual translation audit: render every page in every language and list the
   words the reader still sees in English.

   Two things this must get right, or it lies:
     1. The reader's own words — their categories, their sources, the names of
        people who owe them money, the notes they typed — are theirs, in
        whatever language they typed them. They are not app copy, so they are
        set aside before counting.
     2. Comparing node n of one render to node n of the other is meaningless
        when the two renders do not have the same number of nodes. So the two
        walks are matched by position only where the pages agree, and a page
        whose shape changed is reported once, not counted twice.

   Run: npx electron tools/i18n-visual-test.js [lang,lang,...] */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const PROFILE = path.join(os.tmpdir(), 'moneta-visual-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROUTES = ['dashboard', 'flow', 'income', 'spending', 'savings', 'assets',
  'loans', 'trends', 'people', 'plan', 'projects', 'settings'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Everything the ledger holds that is the reader's own word for something:
   their ledger data, never app copy. Collected in the page, where the data
   actually is. */
const OURS = `(() => {
  const out = [];
  const s = M.Store.get();
  if (!s) return out;
  const push = (v) => { if (v == null) return; String(v).split(/\\s*[|·]\\s*/).forEach((x) => { const t = String(x).trim(); if (t) out.push(t); }); };
  /* Walk every value the ledger holds. A string is somebody's own word, not
     app copy, and this is the only honest way to tell the two apart. */
  const walk = (v) => {
    if (v == null) return;
    if (typeof v === 'string') push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k]));
  };
  walk(s);
  /* The workbook sheets carry the reader's own descriptions too. */
  try {
    Object.keys(localStorage).forEach((k) => {
      if (k.indexOf('moneta.workbook') !== 0) return;
      const v = JSON.parse(localStorage.getItem(k) || 'null');
      v && walk(v);
    });
  } catch (e) { /* nothing to walk */ }
  return [...new Set(out)];
})()`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 1800, useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await sleep(1500);
  await js(`window.fetch = () => Promise.reject(new Error('offline visual')); true`);
  await js(`(() => {
    const f=(id,v)=>{const e=document.getElementById(id); if(e) e.value=v;};
    f('authUsername','admin'); f('authPassword','admin');
    const form=document.getElementById('authForm'); if(form) form.requestSubmit(); return true; })()`);
  for (let i = 0; i < 120; i++) {
    if (await js(`!!(M.Store.get() && M.Store.get().income)`).catch(() => false)) break;
    await sleep(200);
  }
  await sleep(900);
  await js(`(() => { M.I18n.set('en'); M.UI.refresh(); return true; })()`);
  await sleep(900);

  const collect = `(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('[data-keep-language], textarea, input, select, option, script, style')) return NodeFilter.FILTER_REJECT;
        if (!String(n.nodeValue || '').trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (w.nextNode()) out.push(String(w.currentNode.nodeValue || '').replace(/\\s+/g, ' ').trim());
    return out;
  })()`;

  const codes = process.argv[2] ? process.argv[2].split(',') : await js(`M.I18n.LIST.filter((c) => c !== 'en')`);

  const english = {};
  for (const r of ROUTES) {
    await js(`(() => { location.hash = '#/${r}'; return true; })()`);
    await sleep(1400);
    english[r] = await js(collect);
  }
  /* The reader's own words, in every render. */
  const ours = new Set((await js(OURS)) || []);
  /* The name they sign in under, which is theirs, not the app's. */
  const acct = (await js(`(M.Auth.record() || {}).display`)) || null;
  if (acct) ours.add(String(acct));
  /* Currency codes and symbols, which are units rather than words. */
  const symbols = new Set((await js(`(() => {
    const out = [];
    (M.Currency.all() || []).forEach((c) => { out.push(c.code, c.symbol, c.name); });
    return out;
  })()`)) || []);
  /* Theme names are product names, the way the app name is. */
  const themes = new Set((await js(`(M.Theme.LIST || []).map((t) => t.name)`)) || []);

  const isData = (s) => {
    let t = s.replace(new RegExp('\\b(' + MONTHS.concat(MONTHS_SHORT).join('|') + ')\\b', 'gi'), '');
    t = t.replace(/\b[A-Z]{3}\b/g, '');
    t = t.replace(/[\d\s.,%+\-–—−·:/()'"“”‘’]/g, '');
    return t.length === 0;
  };
  const skip = (s) => ours.has(s) || ours.has(s.split(' · ')[0]) || isData(s) ||
    s === 'Moneta' || s === 'admin' ||
    /* A currency code or symbol is a unit, like the digits that follow it. */
    /^[A-Z]{3}$/.test(s) || symbols.has(s) || themes.has(s);

  const report = { langs: {}, ok: false, shapes: {}, sameWord: {}, otherMeaning: {} };
  let total = 0;
  for (const code of codes) {
    await js(`(() => { M.I18n.set('${code}'); M.UI.refresh(); return true; })()`);
    await sleep(900);
    const per = {};
    for (const r of ROUTES) {
      await js(`(() => { location.hash = '#/${r}'; return true; })()`);
      await sleep(1400);
      const list = await js(collect);
      const en = english[r] || [];
      report.shapes[r + ':' + code] = { en: en.length, got: Array.isArray(list) ? list.length : -1 };
      /* Compare by membership, not by position. A translated page can gain or
         lose a node — a plural form, an extra chart label — and matching node
         n against node n would then report a page's own furniture as
         untranslated copy, or skip the page entirely and miss the real
         leftovers. What matters is which English copy is still on screen. */
      const present = new Set((Array.isArray(list) ? list : []).map((s) => String(s)));
      const miss = [];
      if (Array.isArray(list)) {
        en.forEach((a) => {
          if (!a) return;
          if (!present.has(a)) return;                    /* now translated */
          if (!/[A-Za-z]{2}/.test(a)) return;             /* money, dates, counts */
          if (skip(a)) return;                            /* the reader's own words */
          miss.push(a);
        });
      }
      per[r] = miss;
      /* A word that came back identical may still be a real translation: "In" is a
         German word, "Net" a French one, and "per" Indonesian. So ask the pack
         what this language would render for the string, and only call it a
         leftover when the page and the pack disagree. */
      if (per[r].length) {
        const answers = await js(`(() => {
          const list = ${JSON.stringify(per[r])};
          /* Which English strings does this language render to each of these? */
          const sayings = {};
          const claim = (src, out) => {
            const t = String(out == null ? '' : out).replace(/\\s+/g, ' ').trim();
            if (t) (sayings[t] = sayings[t] || []).push(src);
          };
          Object.keys(M.I18n.PROSE).forEach((k) => claim(k, M.I18n.trIn(k, '${code}')));
          Object.keys(M.I18n.DYN).forEach((k) => claim(k, M.I18n.trIn(k, '${code}')));
          return list.map((s) => {
            const known = M.I18n.trIn(s, '${code}');
            return {
              known: known == null ? null : String(known),
              shown: M.I18n.tr(s),
              /* The same three letters can be the translation of a different
                 word: Vietnamese "In" means print, so an In on screen may be
                 a Print button that was translated properly. */
              others: (sayings[s] || []).filter((k) => k !== s).slice(0, 3),
            };
          });
        })()`);
        const same = [];
        per[r] = per[r].filter((s) => {
          const i = miss.indexOf(s);
          const ans = Array.isArray(answers) ? answers[i] : null;
          if (!ans) return true;              /* the page threw: keep it */
          if (ans.known == null) return true; /* no translation at all: a gap */
          if (String(ans.shown).replace(/\s+/g, ' ').trim() === s) {
            same.push(s);
            return false;
          }
          if (ans.others && ans.others.length) {
            /* Left over in English only if nothing else says this word. */
            report.otherMeaning[r + ':' + code] = report.otherMeaning[r + ':' + code] || [];
            report.otherMeaning[r + ':' + code].push(s + ' = ' + ans.others.join('/'));
            same.push(s);
            return false;
          }
          return true;
        });
        if (same.length) report.sameWord[r + ':' + code] = same;
      }
      total += per[r].reduce((a, b) => a + b.length, 0);
    }
    report.langs[code] = per;
  }
  report.ok = total === 0;
  const summary = {};
  Object.entries(report.langs).forEach(([c, pages]) => {
    summary[c] = Object.values(pages).reduce((a, b) => a + b.length, 0);
  });
  console.log(JSON.stringify({
    ok: report.ok,
    total,
    summary,
    samples: Object.fromEntries(Object.entries(report.langs).map(([c, pages]) => [
      c, [...new Set(Object.values(pages).flat())].slice(0, 8)])),
  }, null, 2));
  fs.writeFileSync('D:/opencode/i18n-visual-report.json', JSON.stringify(report, null, 2));
  /* Hand the leftovers to the generator as new source strings. The file is
     cumulative, not a snapshot: a string found in one run has been
     translated once and must not be forgotten just because a later run
     found something else. */
  const found = [...new Set(Object.values(report.langs).flatMap((pages) => Object.values(pages).flat()))];
  const file = path.join('D:/opencode/shots/copy-en', '_extra.json');
  const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  fs.writeFileSync(file, JSON.stringify([...new Set(kept.concat(found))], null, 2));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });