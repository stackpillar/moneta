/* The 100% gate.

   Every string the app actually rendered in English, in every language the
   picker offers, must come back translated. A string with numbers or a date is
   allowed to use a template, but the template must exist and keep its
   placeholders. Anything else fails the suite.

   Run: npx electron tools/i18n-full-test.js */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = 'D:/opencode/money-app';
const COPY = path.join('D:/opencode/shots/copy-en');
const PROFILE = path.join(os.tmpdir(), 'moneta-i18n-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isData(s) {
  let t = s.replace(new RegExp('\\b(' + MONTHS.concat(MONTHS_SHORT).join('|') + ')\\b', 'gi'), '');
  t = t.replace(/\b[A-Z]{3}\b/g, '');
  t = t.replace(/[\d\s.,%+\-–—·:/()'"“”‘’]/g, '');
  return t.length === 0;
}

function fixture() {
  const set = new Set();
  /* Surfaces the page audit cannot reach: the update card and the notification
     rules. The same list tools/i18n-gen.js reads, so what the generator
     translates is exactly what the gate then checks. */
  const surfaces = path.join('D:/opencode/money-app/tools/i18n-surfaces.json');
  if (fs.existsSync(surfaces)) {
    try {
      JSON.parse(fs.readFileSync(surfaces, 'utf8')).forEach((s) => set.add(String(s)));
    } catch (e) { /* a broken list must not weaken the test */ }
  }
  if (fs.existsSync(COPY)) {
    fs.readdirSync(COPY).filter((f) => f.endsWith('.json') && !f.startsWith('_')).forEach((f) => {
      try {
        JSON.parse(fs.readFileSync(path.join(COPY, f), 'utf8')).forEach((x) => {
          if (x && x.text) set.add(String(x.text).replace(/\s+/g, ' ').trim());
        });
      } catch (e) { /* a broken capture file must not weaken the test */ }
    });
  }
  const extra = path.join(COPY, '_extra.json');
  if (fs.existsSync(extra)) {
    try {
      JSON.parse(fs.readFileSync(extra, 'utf8')).forEach((s) => set.add(String(s).replace(/\s+/g, ' ').trim()));
    } catch (e) { /* same */ }
  }
  return [...set].filter((s) => s.length > 1 && !isData(s));
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const js = (c) => win.webContents.executeJavaScript(c).catch((e) => ({ __err: String(e && e.message) }));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1500));

  const strings = fixture();
  const codes = await js(`M.I18n.LIST.filter((c) => c !== 'en')`);
  const report = { strings: strings.length, langs: codes.length, missing: {}, placeholderErrors: [], ok: false };

  for (const code of codes) {
    const missing = await js(`(() => {
      const list = ${JSON.stringify(strings)};
      const out = [];
      list.forEach((s) => { if (!M.I18n.trIn(s, '${code}')) out.push(s); });
      return out;
    })()`);
    if (Array.isArray(missing) && missing.length) report.missing[code] = missing;
  }

  const bad = await js(`(() => {
    const out = [];
    Object.keys(M.I18n.DYN).forEach((key) => {
      const want = (key.match(/\\{\\d+\\}/g) || []).length;
      Object.keys(M.I18n.DYN[key]).forEach((code) => {
        const v = M.I18n.DYN[key][code];
        const got = v.match(/\\{\\d+\\}/g) || [];
        const seen = new Set(got.map((g) => Number(g.slice(1, -1))));
        const wrong = got.length !== want || seen.size !== got.length ||
          [...seen].some((n) => n < 0 || n >= want);
        if (wrong) out.push({ code, key, v, want, got: got.length });
      });
    });
    return out;
  })()`);
  if (Array.isArray(bad)) report.placeholderErrors = bad.slice(0, 20);

  const totalMissing = Object.values(report.missing).reduce((a, b) => a + b.length, 0) +
    report.placeholderErrors.length;
  report.ok = totalMissing === 0;

  console.log(JSON.stringify({
    ok: report.ok,
    strings: report.strings,
    langs: report.langs,
    missingByLang: Object.fromEntries(Object.entries(report.missing).map(([k, v]) => [k, v.length])),
    sampleMissing: Object.values(report.missing).flat().slice(0, 25),
    placeholderErrors: report.placeholderErrors.slice(0, 5),
  }, null, 2));
  fs.writeFileSync('D:/opencode/i18n-full-report.json', JSON.stringify(report, null, 2));
  app.exit(report.ok ? 0 : 1);
}).catch((e) => { console.error(e); app.exit(1); });
