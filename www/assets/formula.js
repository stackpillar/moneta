/* Moneta — spreadsheet formulas.

   The Projects workspace is an Excel-like grid, so a cell has to be able to
   say what it means rather than only holding what was typed: `=SUM(B2:B13)`,
   `=Expenses!C4-A1`, `=IF(A1>0,B1,0)`. Without that, a multi-sheet workbook is
   four unrelated tables instead of one connected book.

   Three stages, each small enough to be right:

     · tokenise   "A1+B1*2"      → [ref, +, ref, *, 2]
     · parse      tokens         → an expression tree, respecting precedence
     · evaluate   tree + a cell lookup → a number

   Cell references resolve against the whole workbook, so `Sheet.A1` reaches
   across sheets, and a bare `A1` means the sheet the formula sits in. Ranges
   (`A1:A9`) collect every cell in the block.

   Anything it cannot understand returns null rather than a guess: a wrong
   number in a money book is worse than a visible blank. */
window.M = window.M || {};
(function (M) {
  'use strict';

  /* ---------------------------------------------------------------- tokens */
  /* A reference is a column of letters and a row of digits: A1, AB12. */
  const CELL = /^[A-Z]{1,3}[0-9]{1,7}$/i;

  /* A range is two cells with a colon: A2:A9, or Sheet.A2:Sheet.A9. */
  function isRange(word) {
    const parts = String(word).split(':');
    if (parts.length !== 2) return false;
    return parts.every((p) => {
      const last = p.split('.').pop();
      return last.length > 0 && CELL.test(last);
    });
  }

  /* Sheet.A2 — a cell qualified by the sheet it lives in. */
  function isSheetCell(word) {
    const parts = String(word).split('.');
    return parts.length >= 2 && CELL.test(parts[parts.length - 1]) && parts.slice(0, -1).every((p) => p.length > 0);
  }

  const FUNCTIONS = ['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX', 'ROUND', 'IF', 'ABS', 'TODAY'];

  function tokenise(input) {
    const out = [];
    let i = 0;
    const text = String(input || '');
    while (i < text.length) {
      const ch = text[i];

      if (ch === ' ' || ch === '\t') { i += 1; continue; }

      if (ch === '(' || ch === ')' || ch === ',' || ch === '+' || ch === '-' || ch === '*' || ch === '/') {
        out.push({ type: ch });
        i += 1;
        continue;
      }
      /* Comparisons, longest first so <= and >= are not read as < and >. */
      if (ch === '>' || ch === '<' || ch === '=') {
        let op = ch;
        if (text[i + 1] === '=') { op += '='; i += 2; }
        else if (ch === '<' && text[i + 1] === '>') { op = '<>'; i += 2; }
        else i += 1;
        out.push({ type: 'cmp', op });
        continue;
      }
      /* A quoted sheet name, so a name with a space can be referenced:
         'My sheet'!A1, or the dotted form 'My sheet'.A1. */
      if (ch === "'") {
        const end = text.indexOf("'", i + 1);
        if (end < 0) throw new Error('a quote was left open');
        const name = text.slice(i + 1, end);
        let j = end + 1;
        const sep = text[j];
        if (sep === '!' || sep === '.') {
          j += 1;
          const start = j;
          while (j < text.length && /[A-Za-z0-9:]/.test(text[j])) j += 1;
          out.push({ type: 'ref', text: name + '!' + text.slice(start, j) });
          i = j;
          continue;
        }
        throw new Error('a quoted sheet name must be followed by ! or .');
      }
      /* An identifier: a sheet name, a cell, a range, or a function. The colon
         stays inside the word so A2:A9 and Sheet.A2:A9 arrive whole. */
      if (/[A-Za-z_$]/.test(ch)) {
        let j = i;
        while (j < text.length && /[A-Za-z0-9_$.:]/.test(text[j])) j += 1;
        const word = text.slice(i, j);
        /* Sheet!A1 — the name before the ! belongs to the reference. */
        if (text[j] === '!') {
          j += 1;
          const start = j;
          while (j < text.length && /[A-Za-z0-9:]/.test(text[j])) j += 1;
          out.push({ type: 'ref', text: word + '!' + text.slice(start, j) });
          i = j;
          continue;
        }
        if (CELL.test(word)) out.push({ type: 'ref', text: word.toUpperCase() });
        else if (isRange(word)) out.push({ type: 'ref', text: word.toUpperCase() });
        else if (isSheetCell(word)) out.push({ type: 'ref', text: word.toUpperCase() });
        else if (FUNCTIONS.indexOf(word.toUpperCase()) >= 0) out.push({ type: 'fn', text: word.toUpperCase() });
        else throw new Error(`"${word}" is not a cell, a range, a function, or a sheet I know`);
        i = j;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        let j = i;
        while (j < text.length && /[0-9.]/.test(text[j])) j += 1;
        out.push({ type: 'num', value: Number(text.slice(i, j)) });
        i = j;
        continue;
      }
      throw new Error(`"${ch}" is not something I can read`);
    }
    return out;
  }

  /* ----------------------------------------------------------------- parse */
  /* Recursive descent: comparison, then +-, then */ /*, then unary, then atom. */
  function parse(tokens) {
    let at = 0;
    const peek = () => tokens[at];
    const eat = (type) => {
      if (!peek() || peek().type !== type) throw new Error(`expected ${type}`);
      return tokens[at++];
    };

    function atom() {
      const t = peek();
      if (!t) throw new Error('the formula ended too soon');
      if (t.type === 'num') { at += 1; return { kind: 'num', value: t.value }; }
      if (t.type === 'ref') { at += 1; return { kind: 'ref', text: t.text }; }
      if (t.type === 'fn') {
        at += 1;
        eat('(');
        const args = [];
        if (peek() && peek().type !== ')') {
          for (;;) {
            args.push(expr());
            if (peek() && peek().type === ',') { at += 1; continue; }
            break;
          }
        }
        eat(')');
        return { kind: 'fn', name: t.text, args };
      }
      if (t.type === '(') {
        at += 1;
        const inner = expr();
        eat(')');
        return inner;
      }
      if (t.type === '-') { at += 1; return { kind: 'neg', arg: atom() }; }
      throw new Error(`did not expect ${t.type}`);
    }

    function term() {
      let left = atom();
      while (peek() && (peek().type === '*' || peek().type === '/')) {
        const op = eat(peek().type).type;
        left = { kind: op, left, right: atom() };
      }
      return left;
    }

    function expr() {
      let left = term();
      while (peek() && (peek().type === '+' || peek().type === '-')) {
        const op = eat(peek().type).type;
        left = { kind: op, left, right: term() };
      }
      /* A comparison is the loosest binding, so IF(A2>5,...) compares the
         whole arithmetic result rather than just its last term. */
      if (peek() && peek().type === 'cmp') {
        const op = eat('cmp').op;
        return { kind: 'cmp', op, left, right: expr() };
      }
      return left;
    }

    const tree = expr();
    if (at < tokens.length) throw new Error('the formula had something left over');
    return tree;
  }

  /* ------------------------------------------------------------- reference */
  /* Splits "Sheet.A1" or "Sheet.A1:A9" into its parts. A range's cells are
     walked column-major from top-left to bottom-right, as a spreadsheet does. */
  function parseRef(text) {
    const raw = String(text).trim();
    /* A sheet whose name has a space in it has to be quoted: 'My sheet'!A2,
       which is also how Excel writes it. The bang form also reaches here from
       the tokeniser, which keeps the name but drops the quotes. */
    const bang = raw.indexOf('!');
    if (bang >= 0) {
      let sheet = raw.slice(0, bang).trim();
      const cells = raw.slice(bang + 1).trim().toUpperCase();
      if (sheet.length >= 2 && sheet.charAt(0) === "'" && sheet.charAt(sheet.length - 1) === "'") {
        sheet = sheet.slice(1, -1).replace(/''/g, "'").trim();
      }
      const range = cells.indexOf(':');
      if (range < 0) {
        if (!CELL.test(cells)) throw new Error(`"${cells}" is not a cell`);
        return { sheet, cells: [cells] };
      }
      const from = cells.slice(0, range);
      const to = cells.slice(range + 1);
      if (!CELL.test(from) || !CELL.test(to)) throw new Error(`"${cells}" is not a range`);
      return { sheet, cells: expandRange(from, to) };
    }
    const parts = raw.split('.');
    let sheet = null;
    let cells = parts[0];
    if (parts.length >= 2) { sheet = parts.slice(0, -1).join('.'); cells = parts[parts.length - 1]; }
    sheet = sheet ? sheet.trim() : null;
    const range = cells.indexOf(':');
    if (range < 0) {
      if (!CELL.test(cells)) throw new Error(`"${cells}" is not a cell`);
      return { sheet, cells: [cells.toUpperCase()] };
    }
    const from = cells.slice(0, range).toUpperCase();
    const to = cells.slice(range + 1).toUpperCase();
    if (!CELL.test(from) || !CELL.test(to)) throw new Error(`"${cells}" is not a range`);
    return { sheet, cells: expandRange(from, to) };
  }

  /* A2:A9 becomes the list A2, A3 … A9, walked column-major so a two-column
     range reads top-left to bottom-right, as a spreadsheet does. */
  function expandRange(from, to) {
    const a = from.match(/^([A-Z]+)([0-9]+)$/);
    const b = to.match(/^([A-Z]+)([0-9]+)$/);
    const col = (letters) => {
      let n = 0;
      for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
      return n;
    };
    const out = [];
    const c1 = col(a[1]), c2 = col(b[1]);
    const r1 = Number(a[2]), r2 = Number(b[2]);
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
      let letters = '';
      let n = c;
      while (n > 0) { const rem = (n - 1) % 26; letters = String.fromCharCode(65 + rem) + letters; n = Math.floor((n - 1) / 26); }
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) out.push(letters + r);
    }
    return out;
  }

  /* ------------------------------------------------------------- evaluate */
  /* A workbook in, a number out. `sheets` is { name: { rows: [[v]] } } where
     each row is the sheet's data without its header. */
  function valueOf(node, ctx) {
    switch (node.kind) {
      case 'num': return node.value;
      case 'neg': { const v = valueOf(node.arg, ctx); return v == null ? null : -v; }
      case '+': return arith(valueOf(node.left, ctx), valueOf(node.right, ctx), (a, b) => a + b);
      case '-': return arith(valueOf(node.left, ctx), valueOf(node.right, ctx), (a, b) => a - b);
      case '*': return arith(valueOf(node.left, ctx), valueOf(node.right, ctx), (a, b) => a * b);
      case '/': return arith(valueOf(node.left, ctx), valueOf(node.right, ctx), (a, b) => a / b);
      case 'ref': return cells(node.text, ctx);
      case 'cmp': return compare(node, ctx);
      case 'fn': return call(node.name, node.args, ctx);
      default: return null;
    }
  }

  function arith(a, b, op) {
    if (a == null || b == null) return null;
    if (!isFinite(a) || !isFinite(b)) return null;
    return op(a, b);
  }

  /* A comparison answers 1 or 0, which is what IF reads as true or false. */
  function compare(node, ctx) {
    const a = valueOf(node.left, ctx);
    const b = valueOf(node.right, ctx);
    if (a == null || b == null) return null;
    switch (node.op) {
      case '>': return a > b ? 1 : 0;
      case '<': return a < b ? 1 : 0;
      case '>=': return a >= b ? 1 : 0;
      case '<=': return a <= b ? 1 : 0;
      case '=': return a === b ? 1 : 0;
      case '<>': return a !== b ? 1 : 0;
      default: return null;
    }
  }

  /* Sheet names are the user's, so a formula may say Invoices or invoices. */
  function findSheet(sheets, name) {
    if (!sheets) return null;
    const key = String(name || '').toLowerCase();
    if (sheets[key]) return sheets[key];
    const hit = Object.keys(sheets).filter((k) => k.toLowerCase() === key)[0];
    return hit ? sheets[hit] : null;
  }

  function cells(text, ctx) {
    const ref = parseRef(text);
    const wanted = ref.sheet || ctx.sheet;
    const sheet = findSheet(ctx.sheets, wanted);
    if (!sheet) return null;
    const out = [];
    ref.cells.forEach((label) => {
      const v = cell(sheet, label, ctx);
      if (v != null) out.push(v);
    });
    if (!out.length) return null;
    /* A single cell is a number; a range is the list, which functions sum. */
    return ref.cells.length === 1 ? out[0] : out;
  }

  function cell(sheet, label, ctx) {
    const m = /^([A-Z]+)([0-9]+)$/.exec(label);
    const col = (letters) => { let n = 0; for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n; };
    /* The grid draws a header row, so A1 is that header and the first data
       row is 2 — the same numbering Excel uses. */
    const r = Number(m[2]) - 2;
    if (r < 0) return null;
    const c = col(m[1]) - 1;
    const row = (sheet.rows || [])[r];
    if (!row) return null;
    const raw = row[c];
    /* A cell that is itself a formula is computed first, so a running balance
       can be built on the row above. A circle resolves to null, never a loop. */
    if (isFormula(raw)) {
      const key = String(sheet.name || '') + '!' + m[1] + m[2];
      const stack = ctx.__stack || (ctx.__stack = []);
      if (stack.indexOf(key) >= 0) return null;
      stack.push(key);
      /* A stored formula resolves its unqualified cells against the sheet it
         lives in, not against whoever is reading it. */
      const inner = Object.assign({}, ctx, { sheet: String(sheet.name || '').toLowerCase() });
      const v = run(raw, inner);
      stack.pop();
      return v != null && isFinite(v) ? v : null;
    }
    const n = Number(raw);
    return raw !== '' && raw != null && isFinite(n) ? n : null;
  }

  function call(name, args, ctx) {
    const flat = (list) => {
      const out = [];
      list.forEach((a) => {
        const v = valueOf(a, ctx);
        if (Array.isArray(v)) v.forEach((x) => { if (x != null && isFinite(x)) out.push(x); });
        else if (v != null && isFinite(v)) out.push(v);
      });
      return out;
    };
    const one = (a) => { const v = valueOf(a, ctx); return v == null ? null : (Array.isArray(v) ? v[0] : v); };

    switch (name) {
      case 'SUM': { const v = flat(args); return v.length ? v.reduce((x, y) => x + y, 0) : null; }
      case 'AVERAGE': { const v = flat(args); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; }
      case 'COUNT': return flat(args).length;
      case 'MIN': { const v = flat(args); return v.length ? Math.min.apply(null, v) : null; }
      case 'MAX': { const v = flat(args); return v.length ? Math.max.apply(null, v) : null; }
      case 'ROUND': {
        const v = one(args[0]);
        const d = args[1] ? Number(one(args[1])) : 0;
        if (v == null) return null;
        const p = Math.pow(10, isFinite(d) ? d : 0);
        return Math.round(v * p) / p;
      }
      case 'ABS': { const v = one(args[0]); return v == null ? null : Math.abs(v); }
      case 'IF': { const t = one(args[0]); if (t == null) return null; return t ? one(args[1]) : one(args[2]); }
      case 'TODAY': return new Date().getTime() / 86400000;
      default: return null;
    }
  }

  /* ------------------------------------------------------------- the surface */
  /* Compiles a formula once, so a grid of cells does not re-parse every draw. */
  const compiled = new Map();

  function compile(expr) {
    const key = String(expr);
    if (compiled.has(key)) return compiled.get(key);
    let tree = null;
    try { tree = parse(tokenise(key.replace(/^=+/, ''))); } catch (e) { tree = null; }
    if (compiled.size > 400) compiled.clear();
    compiled.set(key, tree);
    return tree;
  }

  /* Is this text a formula at all? */
  function isFormula(text) {
    return typeof text === 'string' && /^\s*=/.test(text);
  }

  /* Evaluates a formula, or returns null when it cannot be understood. */
  function run(expr, ctx) {
    const tree = compile(expr);
    if (!tree || !ctx) return null;
    try { return valueOf(tree, ctx); } catch (e) { return null; }
  }

  /* Every sheet this formula reads, so a change to one can re-draw the others. */
  function sources(expr) {
    const tree = compile(expr);
    if (!tree) return [];
    const found = [];
    const walk = (node) => {
      if (!node) return;
      if (node.kind === 'ref') {
        const ref = parseRef(node.text);
        found.push((ref.sheet || 'self').toLowerCase());
      }
      ['left', 'right', 'arg'].forEach((k) => walk(node[k]));
      (node.args || []).forEach(walk);
    };
    walk(tree);
    return found;
  }

  M.Formula = { tokenise, parse, parseRef, isFormula, run, sources, compile, FUNCTIONS };
})(window.M);