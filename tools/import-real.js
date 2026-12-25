/* Reads a real .xlsx with Node's own zip handling and reports what the header
   detector picks. Usage: node tools/import-real.js "path\file.xlsx" */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('usage: node tools/import-real.js <file.xlsx>'); process.exit(1); }

/* Minimal stored/deflate zip reader: enough for an .xlsx. */
function readZip(buf) {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 65558; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('no end-of-central-directory: not a zip');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = Buffer.from(bytes.subarray(offset + 46, offset + 46 + nameLength)).toString('utf8');
    offset += 46 + nameLength + extraLength + commentLength;
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = Buffer.from(bytes.subarray(dataStart, dataStart + compressedSize));
    try {
      files[name] = method === 0 ? raw : zlib.inflateRawSync(raw);
    } catch (e) { files[name] = Buffer.alloc(0); }
  }
  return files;
}

const buf = fs.readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
let files;
try { files = readZip(ab); } catch (e) { console.log('NOT A ZIP:', e.message); process.exit(0); }

const names = Object.keys(files);
console.log('file:', path.basename(file), '|', (buf.length / 1024).toFixed(0), 'KB |', names.length, 'parts');
console.log('parts:', names.slice(0, 14).join(', '));

const sheetName = names.find((n) => /^xl\/worksheets\/.*\.xml$/.test(n));
if (!sheetName) { console.log('no worksheet found'); process.exit(0); }
const xml = files[sheetName].toString('utf8');

const shared = [];
const ssName = names.find((n) => n === 'xl/sharedStrings.xml');
if (ssName) {
  const ss = files[ssName].toString('utf8');
  [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].forEach((m) => {
    shared.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
  });
}

const rows = [];
[...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].forEach((rm) => {
  const cells = [];
  [...rm[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)].forEach((cm) => {
    const attrs = cm[2] || '';
    const inner = cm[3] || '';
    let v = '';
    if (/t="s"/.test(attrs)) { const vm = /<v>(\d+)<\/v>/.exec(inner); v = vm ? (shared[Number(vm[1])] || '') : ''; }
    else if (/t="inlineStr"/.test(attrs)) { v = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''); }
    else if (/t="str"/.test(attrs)) { const vm = /<v>([\s\S]*?)<\/v>/.exec(inner); v = vm ? vm[1] : ''; }
    else { const vm = /<v>([\s\S]*?)<\/v>/.exec(inner); v = vm ? vm[1] : ''; }
    const idx = cm[1].split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
    cells[idx] = v;
  });
  rows.push(cells);
});

console.log('\nrows:', rows.length);
console.log('\nfirst 10 rows as the app sees them:');
rows.slice(0, 10).forEach((r, i) => {
  const filled = r.filter((c) => String(c || '').trim()).length;
  console.log('  row ' + String(i + 1).padStart(2) + ' (' + filled + ' filled): ' + JSON.stringify((r || []).slice(0, 12)));
});

function looksLikeHeader(row) {
  const filled = (row || []).filter((c) => String(c || '').trim());
  if (filled.length < 2) return false;
  const words = filled.filter((c) => {
    const t = String(c).trim();
    if (/^[A-Za-z]/.test(t)) return true;
    if (/^[-+(]?\s*[\d.,\s]+$/.test(t)) return false;
    return /[A-Za-z]/.test(t);
  });
  return words.length >= Math.max(2, Math.ceil(filled.length * 0.6));
}

let chosen = 0;
for (let i = 0; i < Math.min(12, rows.length); i++) {
  if (looksLikeHeader(rows[i])) { chosen = i; break; }
}
console.log('\nHEADER DETECTION');
console.log('  new (word-based) picks row ' + (chosen + 1) + ': ' + JSON.stringify((rows[chosen] || []).slice(0, 12)));

let old = 0;
for (let i = 0; i < Math.min(10, rows.length); i++) {
  if ((rows[i] || []).filter((c) => c).length >= 2) { old = i; break; }
}
console.log('  old (first-2-filled) picked row ' + (old + 1) + ': ' + JSON.stringify((rows[old] || []).slice(0, 6)));
console.log('\n  FIX ' + (chosen !== old ? 'CHANGES THE RESULT' : 'makes no difference on this file'));