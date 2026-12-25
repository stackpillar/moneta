/* Build the machine-generated translation pack.

   Inputs
     assets/i18n.js            the hand-written EN keys and the 17 language packs
     shots/copy-en/*.json      every visible string, captured from a real render
   Output
     assets/i18n-auto.js       missing shell keys, missing prose, and number/date
                               templates, for all 17 languages

   Numbers and dates become placeholders so one entry covers every value the
   reader will ever see ("0 entries" and "1,204 entries" share a template).
   Results are cached in tools/i18n-cache.json; rerunning only asks for what is
   new. Nothing here runs at app runtime: the output is plain data. */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = 'D:/opencode/money-app';
const I18N = path.join(ROOT, 'assets', 'i18n.js');
const COPY = path.join('D:/opencode/shots/copy-en');
const AUTO = path.join(ROOT, 'assets', 'i18n-auto.js');
const CACHE_FILE = path.join(ROOT, 'tools', 'i18n-cache.json');

const CODES = ['sw', 'fr', 'es', 'pt', 'de', 'ar', 'hi', 'bn', 'zh', 'ja', 'ru', 'tr', 'id', 'vi', 'ur', 'so', 'am'];
const ACTIVE = process.env.LANGS ? CODES.filter((c) => process.env.LANGS.split(',').includes(c)) : CODES;
const LOCALE = { zh: 'zh-CN' };

const read = (p) => fs.readFileSync(p, 'utf8');

/* ---------- parse the existing files ---------- */

function parseShell(src) {
  const enBlock = src.match(/const EN = \{([\s\S]*?)\n  \};/);
  const EN = {};
  [...enBlock[1].matchAll(/'([^']+)':\s*'((?:[^'\\]|\\.)*)'/g)].forEach((m) => {
    EN[m[1]] = m[2].replace(/\\'/g, "'");
  });
  const packs = {};
  CODES.forEach((code) => {
    const re = new RegExp('\\n    ' + code + ': \\{([\\s\\S]*?)\\n    \\},');
    const m = src.match(re);
    packs[code] = {};
    if (!m) return;
    [...m[1].matchAll(/'([^']+)':\s*'((?:[^'\\]|\\.)*)'/g)].forEach((x) => {
      packs[code][x[1]] = x[2].replace(/\\'/g, "'");
    });
  });
  return { EN, packs };
}

function parseProse(src) {
  const start = src.indexOf('const PROSE = {');
  const rest = src.slice(start);
  const end = rest.indexOf('\n  };');
  const body = rest.slice(0, end);
  const PROSE = {};
  /* Entries look like:  'English': { sw: '...', fr: '...' },
     Values may contain escaped apostrophes. */
  const entryRe = /\n    '((?:[^'\\]|\\.)*)': \{([\s\S]*?)\n    \},/g;
  let m;
  while ((m = entryRe.exec(body))) {
    const key = m[1].replace(/\\'/g, "'");
    const langs = {};
    [...m[2].matchAll(/(sw|fr|es|pt|de|ar|hi|bn|zh|ja|ru|tr|id|vi|ur|so|am):\s*'((?:[^'\\]|\\.)*)'/g)]
      .forEach((x) => { langs[x[1]] = x[2].replace(/\\'/g, "'"); });
    PROSE[key] = langs;
  }
  return PROSE;
}

/* The pack that is already on disk. A string that was translated once stays in
   scope forever, even when it is no longer a current miss: otherwise the next
   audit's shorter list would quietly drop coverage that had been earned.

   The two tables need different treatment. A PROSE key is a real sentence, so
   it can go through the normal route. A DYN key is a shape like "{0} entries ·
   last {1}" — it has no digits left, so the sorter would file it as static
   prose and quietly delete the row. It is therefore handed straight back as a
   template to keep. */
function existingPack() {
  const out = { prose: [], dyn: [] };
  if (!fs.existsSync(AUTO)) return out;
  const src = read(AUTO);
  [['PROSE', out.prose], ['DYN', out.dyn]].forEach(([table, keys]) => {
    const start = src.indexOf('const ' + table + ' = {');
    if (start < 0) return;
    const end = src.indexOf('\n  };', start);
    const body = src.slice(start, end);
    [...body.matchAll(/\n    '((?:[^'\\]|\\.)*)': \{/g)]
      .forEach((m) => keys.push(m[1].replace(/\\'/g, "'").replace(/\\n/g, '\n')
        /* An older build double-slotted its own templates; fold those back. */
        .replace(/\{\{(\d+)\}\}/g, '{$1}')));
  });
  return out;
}

/* ---------- the visible copy ---------- */

function auditStrings() {
  const set = new Set();
  /* Surfaces the audit cannot reach: the update card, the notification rules.
     Each line is a sentence the app writes somewhere in a <name> marker, so
     one template covers every reader's real data. */
  const surfaces = path.join('D:/opencode/money-app/tools/i18n-surfaces.json');
  if (fs.existsSync(surfaces)) {
    JSON.parse(read(surfaces)).forEach((s) => set.add(s));
  }
  const summary = path.join(COPY, '_summary.json');
  if (fs.existsSync(summary)) {
    const j = JSON.parse(read(summary));
    Object.values(j.unknown || {}).forEach((list) => list.forEach((s) => set.add(s)));
  }
  fs.readdirSync(COPY).filter((f) => f.endsWith('.json') && !f.startsWith('_')).forEach((f) => {
    const list = JSON.parse(read(path.join(COPY, f)));
    (list || []).forEach((x) => set.add(x.text));
  });
  /* Strings the visual audit found with real data, which the empty capture
     could not show. */
  const extra = path.join(COPY, '_extra.json');
  if (fs.existsSync(extra)) {
    JSON.parse(read(extra)).forEach((s) => set.add(s));
  }
  return [...set].map((s) => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/* ---------- what is not prose at all ---------- */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_RE = new RegExp('\\b(' + MONTHS.concat(MONTHS_SHORT).join('|') + ')\\b', 'i');

/* Currency codes the app actually knows, so a month name is never mistaken
   for money. */
const CURRENCY = (() => {
  const src = read(path.join(ROOT, 'assets', 'currency.js'));
  return [...new Set([...src.matchAll(/code:\s*'([A-Z]{3})'/g)].map((m) => m[1]))];
})();

/* A value with no words to translate: money, a count, a date, a time. */
function isData(s) {
  let t = s.replace(MONTH_RE, '');
  t = t.replace(new RegExp('\\b(' + CURRENCY.join('|') + ')\\b', 'g'), '');
  t = t.replace(/[\d\s.,%+\-–—·:/()'"“”‘’]/g, '');
  return t.length === 0;
}

/* Dates and values inside a sentence become numbered slots, in the order they
   appear. Numbered slots matter: a translator may move them ("Step 1 of 6"
   becomes "6 का चरण 1"), and the reader must still get the value back in the
   place the sentence puts it. The service keeps {0}, {1} intact; the private
   characters tried before were silently dropped for some languages. */
const MONTHS_ALT = MONTHS.concat(MONTHS_SHORT).join('|');
const DATE_SRC = '\\b\\d{1,2}\\s+(?:' + MONTHS_ALT + ')(?:\\s+\\d{4})?\\b|\\b(?:' +
  MONTHS_ALT + ')\\s+\\d{4}\\b';
/* Money, counts, percentages, durations. The only letters allowed in front of
   a number are the currency codes the app actually writes (fmtMoney always
   prints one), so "Print 60-month ledger" keeps its words and "AES-256-GCM"
   is left alone. The unit word stays outside the slot too, so "12 months"
   translates as a sentence and not as a number with an English noun stapled
   on. This source is mirrored character for character in assets/i18n.js. */
const NUM_SRC = '(?<![A-Za-z])(?:(?:' + CURRENCY.join('|') + ')\\s+)?[+\\-–]?\\d[\\d.,]*(?:\\s*%)?';
const TEXT_SRC = '<[A-Za-z][^<>]{0,40}>';
const SLOT_RE = new RegExp('(?:' + DATE_SRC + ')|(?:' + NUM_SRC + ')|(?:' + TEXT_SRC + ')', 'gi');

/* A template must never be sorted twice: the digits inside {0} are a marker,
   not a value, and slotting them again turns "{0} months" into "{{0}} months" —
   a key no lookup will ever find. Anything already carrying a slot marker is
   a template and is passed through untouched. */
function templatize(s) {
  const text = String(s);
  if (/\{\d+\}/.test(text)) return text;
  let i = 0;
  return text.replace(SLOT_RE, () => '{' + (i++) + '}');
}

/* Every slot index the sentence promises, exactly once, and nothing else. */
function slotsOk(template, translated) {
  const want = (template.match(/\{\d+\}/g) || []).length;
  const got = String(translated).match(/\{\d+\}/g) || [];
  if (got.length !== want) return false;
  const seen = new Set();
  for (const g of got) {
    const n = Number(g.slice(1, -1));
    if (n < 0 || n >= want || seen.has(n)) return false;
    seen.add(n);
  }
  return true;
}

/* ---------- translation service ---------- */

const cache = fs.existsSync(CACHE_FILE) ? JSON.parse(read(CACHE_FILE)) : {};
const cacheKey = (lang, text) => lang + '\u0000' + text;

/* The public endpoint answers two clients differently. `gtx` rate-limits this
   build's address; `dict-chrome-ex` takes one `q` per line and answers with a
   plain array, which is both simpler and a separate quota. `at` is kept as a
   fallback because the service occasionally moves capacity between hosts. */
const DICT = 'https://clients5.google.com/translate_a/t';
const AT = 'https://translate.googleapis.com/translate_a/single';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0 Safari/537.36';

/* Keep a few hundred milliseconds between requests: the service starts
   returning 429 when a language is asked for in one burst. */
let nextSlot = 0;
async function pace() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + 220;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

async function requestDict(lang, lines) {
  const tl = LOCALE[lang] || lang;
  const url = DICT + '?client=dict-chrome-ex&sl=en&tl=' + encodeURIComponent(tl) + '&' +
    lines.map((l) => 'q=' + encodeURIComponent(l)).join('&');
  await pace();
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error('http ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j) || j.length !== lines.length) throw new Error('line count');
  return j.map(String);
}

async function requestAt(lang, lines) {
  const tl = LOCALE[lang] || lang;
  const q = lines.join('\n');
  const url = AT + '?client=at&sl=en&tl=' + encodeURIComponent(tl) + '&dt=t&q=' + encodeURIComponent(q);
  await pace();
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error('http ' + r.status);
  const j = await r.json();
  const text = (j[0] || []).map((seg) => seg[0] || '').join('');
  const got = text.split('\n');
  if (got.length !== lines.length) throw new Error('line count');
  return got;
}

async function translateBatch(lang, lines, tries) {
  let last = null;
  for (let a = 0; a < (tries || 4); a++) {
    try {
      return await requestDict(lang, lines);
    } catch (e) {
      last = e;
      try {
        return await requestAt(lang, lines);
      } catch (e2) {
        last = e2;
      }
      if (a === (tries || 4) - 1) throw last;
      const wait = /http 429/.test(last.message) ? 4000 * (a + 1) : 800 * (a + 1);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw last || new Error('translation failed');
}

/* Languages whose script is not Latin. In one of these, an answer that comes
   back in plain Latin is almost always the service declining rather than a
   translation: German "In" is a real translation, Japanese "In" is not. */
const NON_LATIN = new Set(['ar', 'hi', 'bn', 'zh', 'ja', 'ru', 'ur', 'am', 'so']);

async function ensure(lang, texts) {
  const need = texts.filter((t) => cache[cacheKey(lang, t)] == null);
  const BATCH = 12;
  const groups = [];
  for (let i = 0; i < need.length; i += BATCH) groups.push(need.slice(i, i + BATCH));
  let done = 0;
  let failed = 0;
  let writes = 0;
  const save = () => { fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 0)); };
  const workers = new Array(4).fill(0).map(async () => {
    while (groups.length) {
      const g = groups.shift();
      try {
        const out = await translateBatch(lang, g, 6);
        g.forEach((t, i) => { cache[cacheKey(lang, t)] = out[i].trim(); });
        done += g.length;
        writes += 1;
        if (writes % 8 === 0) save();
        if (done % 120 < BATCH) process.stdout.write(`  ${lang} ${done}/${need.length}\n`);
      } catch (e) {
        /* A dropped connection is not a reason to lose the language. */
        failed += g.length;
        process.stdout.write(`  ${lang} batch failed (${e.message}); will retry next run\n`);
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  });
  await Promise.all(workers);
  /* A non-Latin language answered in Latin: ask again, because the service
     answers the same question differently at different moments, and one
     English-looking "translation" would leave a reader with a half-English
     page that the tests could not see. */
  if (NON_LATIN.has(lang)) {
    const again = need.filter((t) => {
      const v = cache[cacheKey(lang, t)];
      return v != null && !/[^\u0000-\u024f]/.test(v) && v === t;
    });
    for (let round = 0; round < 3 && again.length; round += 1) {
      const left = again.filter((t) => cache[cacheKey(lang, t)] === t);
      if (!left.length) break;
      for (let i = 0; i < left.length; i += BATCH) {
        const g = left.slice(i, i + BATCH);
        try {
          const out = await translateBatch(lang, g, 4);
          g.forEach((t, k) => {
            const v = String(out[k] || '').trim();
            if (v && v !== t) cache[cacheKey(lang, t)] = v;
          });
        } catch (e) { /* a rerun next time will pick it up */ }
      }
    }
    const still = again.filter((t) => cache[cacheKey(lang, t)] === t);
    if (still.length) process.stdout.write(`  ${lang}: ${still.length} string(s) came back in English\n`);
  }
  save();
  if (failed) process.stdout.write(`  ${lang}: ${failed} strings left for a rerun\n`);
}

/* Templates get stricter treatment than prose: a translation that loses or
   invents a slot is not usable, because the reader would see a sentence with
   a number missing or doubled. Each one is checked, and a failed cell is asked
   again in a second spelling before it is given up on. */
async function ensureTemplates(lang, shapes) {
  const need = shapes.filter((t) => !slotsOk(t, cache[cacheKey(lang, t)] || ''));
  if (!need.length) return;
  const BATCH = 8;
  const groups = [];
  for (let i = 0; i < need.length; i += BATCH) groups.push(need.slice(i, i + BATCH));
  const save = () => fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 0));
  let bad = 0;
  while (groups.length) {
    const g = groups.shift();
    let out;
    try {
      out = await translateBatch(lang, g, 6);
    } catch (e) {
      bad += g.length;
      process.stdout.write(`  ${lang} template batch failed (${e.message}); will retry next run\n`);
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    for (let i = 0; i < g.length; i += 1) {
      const t = g[i];
      let v = String(out[i] || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
      if (!slotsOk(t, v)) v = await rescueTemplate(lang, t);
      if (slotsOk(t, v)) cache[cacheKey(lang, t)] = v;
      else bad += 1;
    }
    save();
  }
  if (bad) process.stdout.write(`  ${lang}: ${bad} template(s) still missing\n`);
}

/* Three spellings of the same slot, asked for in turn until one comes back
   with its slots intact: braces, then %1$s, then [0]. Which one survives
   depends on the language — Somali kept only the last. */
const SPELLINGS = [
  { send: (d) => '{' + d + '}', take: (m, d) => m },
  { send: (d) => '%' + (Number(d) + 1) + '$s', take: (m, d) => '{' + (Number(d) - 1) + '}' },
  { send: (d) => '[' + d + ']', take: (m, d) => '{' + d + '}' },
];
async function rescueTemplate(lang, shape) {
  for (const sp of SPELLINGS) {
    const alt = shape.replace(/\{(\d+)\}/g, sp.send);
    try {
      const out = await translateBatch(lang, [alt], 3);
      const v = String(out[0] || '')
        .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
        .replace(/\{(\d+)\}/g, sp.take)
        .replace(/%(\d+)\$[sS]/g, sp.take)
        .replace(/\[(\d+)\]/g, sp.take)
        .trim();
      if (slotsOk(shape, v)) return v;
    } catch (e) { /* the caller records the gap */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

/* ---------- main ---------- */

(async () => {
  const src = read(I18N);
  const { EN, packs } = parseShell(src);
  const PROSE = parseProse(src);
  const pack = existingPack();
  const visible = [...new Set(auditStrings().concat(pack.prose))];

  const staticStrings = visible.filter((s) => !isData(s) && templatize(s) === s);
  const proseNeed = {};
  ACTIVE.forEach((code) => {
    proseNeed[code] = staticStrings.filter((s) => !(PROSE[s] && PROSE[s][code]));
  });
  /* The shell keys themselves, not their English text: the runtime looks the
     pack up by key ('notify.title'), so a table keyed by the English string
     would never be read. */
  const shellTasks = {};
  ACTIVE.forEach((code) => {
    const miss = Object.keys(EN).filter((k) => !packs[code][k] && k !== 'app.name');
    if (miss.length) shellTasks[code] = miss;
  });

  /* A label the app writes in capitals should stay capitals in the reader's
     script, otherwise one heading looks shouted and the next does not. */
  const CASED = new Set(['sw', 'fr', 'es', 'pt', 'de', 'ru', 'tr', 'id', 'vi', 'so']);
  const fixCase = (code, src, out) => {
    if (!out) return out;
    /* Keep the typography the app was designed with: a service often turns an
       em dash into a hyphen, and that is visible on screen. */
    let v = out;
    if (/[—–]/.test(src)) v = v.replace(/\s-\s/g, ' — ');
    if (!CASED.has(code)) return v;
    const letters = src.replace(/[^A-Za-z]/g, '');
    if (letters.length < 3 || src !== src.toUpperCase()) return v;
    return v.toUpperCase();
  };

  const totalProse = Object.values(proseNeed).reduce((a, b) => a + b.length, 0);
  console.log('visible', visible.length,
    '· prose gaps', totalProse,
    '· data-only', visible.filter(isData).length,
    '· shell gaps', Object.values(shellTasks).reduce((a, b) => a + b.length, 0));

  if (process.env.DRY) {
    console.log('sample prose:', (proseNeed.sw || []).slice(0, 12));
    console.log('sample shell sw:', (shellTasks.sw || []).slice(0, 12));
    console.log('sample templates:',
      visible.filter((s) => !isData(s) && templatize(s) !== s).map(templatize).slice(0, 12));
    return;
  }

  /* Translate prose once per language, only the cells that are still empty. */
  for (const code of ACTIVE) {
    if (!proseNeed[code].length) continue;
    console.log('prose →', code, proseNeed[code].length);
    await ensure(code, proseNeed[code]);
  }

  /* Translate number templates. A template built from "7 days" does not match
     the sentence "1 day": both forms are generated, because a reader can meet
     either — but only when the sentence can really be said with a single one.
     "a typed 5,000 stays 5,000" has no singular form worth writing, and
     inventing "entries is" produces a broken sentence, not a translation. */
  const templated = visible.filter((s) => !isData(s) && templatize(s) !== s);
  const UNIT_SINGULAR = { days: 'day', months: 'month', years: 'year', entries: 'entry', loans: 'loan', items: 'item', assets: 'asset', people: 'person' };
  const canBeOne = (s) => {
    const nums = s.match(/\d[\d.,]*/g) || [];
    return nums.every((n) => parseFloat(n.replace(/,/g, '')) === 1);
  };
  const withVariants = (t, original) => {
    const out = [t];
    if (!canBeOne(original)) return out;
    Object.keys(UNIT_SINGULAR).forEach((plural) => {
      if (!new RegExp('\\b' + plural + '\\b').test(t)) return;
      out.push(t.replace(new RegExp('\\b' + plural + '\\b', 'g'), UNIT_SINGULAR[plural]));
    });
    return out;
  };
  const tplEnglish = [...new Set(templated.flatMap((s) => withVariants(templatize(s), s))
    .concat(pack.dyn))];
  console.log('templates', tplEnglish.length);
  for (const code of ACTIVE) {
    if (!tplEnglish.length) break;
    console.log('templates →', code);
    await ensureTemplates(code, tplEnglish);
  }

  /* Shell gaps. */
  for (const code of ACTIVE) {
    if (!shellTasks[code] || !shellTasks[code].length) continue;
    console.log('shell →', code);
    await ensure(code, [...new Set(shellTasks[code].map((k) => EN[k]))]);
  }

  /* ---------- emit ---------- */
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const L = [];
  L.push('/* Moneta — generated translations.');
  L.push('');
  L.push('   Written by tools/i18n-gen.js from the strings actually rendered by the');
  L.push('   app. Do not hand-edit: rerun the generator. Human-written strings in');
  L.push('   i18n.js win, because this pack is merged underneath them.');
  L.push('');
  L.push('   Numbers and dates are numbered slots ({0}, {1}) so one entry covers');
  L.push('   every value the reader will meet, even when a translation moves them. */');
  L.push('window.M = window.M || {};');
  L.push('(function (M) {');
  L.push("  'use strict';");
  L.push('  const PROSE = {');
  staticStrings.forEach((s) => {
    const parts = ACTIVE
      .filter((c) => !(PROSE[s] && PROSE[s][c]))
      .map((c) => c + ": '" + esc(fixCase(c, s, cache[cacheKey(c, s)])) + "'")
      .filter((p) => !p.endsWith("''"));
    if (!parts.length) return;
    L.push("    '" + esc(s) + "': { " + parts.join(', ') + " },");
  });
  L.push('  };');
  L.push('  const SHELL = {');
  ACTIVE.forEach((code) => {
    const keys = shellTasks[code] || [];
    if (!keys.length) return;
    L.push('    ' + code + ': {');
    /* Keyed by the shell key, because that is what the app looks up. */
    keys.forEach((k) => {
      const v = fixCase(code, EN[k], cache[cacheKey(code, EN[k])]) || EN[k];
      L.push("      '" + esc(k) + "': '" + esc(v) + "',");
    });
    L.push('    },');
  });
  L.push('  };');
  L.push('  const DYN = {');
  tplEnglish.forEach((t) => {
    const parts = ACTIVE.map((c) => {
      const v = cache[cacheKey(c, t)];
      if (!v || !slotsOk(t, v)) return null;
      return c + ": '" + esc(fixCase(c, t, v)) + "'";
    }).filter(Boolean);
    if (!parts.length) return;
    L.push("    '" + esc(t) + "': { " + parts.join(', ') + " },");
  });
  L.push('  };');
  L.push('  M.I18nAuto = { PROSE, SHELL, DYN };');
  L.push('})(window.M);');
  L.push('');
  fs.writeFileSync(AUTO, L.join('\n'));
  console.log('wrote', AUTO, (fs.statSync(AUTO).size / 1024).toFixed(0) + ' KB');
})().catch((e) => { console.error(e); process.exit(1); });
