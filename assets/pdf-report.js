/**
 * Moneta — PDF reports.
 *
 * A small, dependency-free PDF writer: the app must export offline (desktop
 * and phone builds have no network guarantee), so nothing is fetched from a
 * CDN. The writer lays out A4 pages with a branded header, section tables
 * with wrapped cells and page breaks, totals rows, and page numbers.
 *
 * `M.PdfReport.download(kind)` — kind is 'income', 'spending', 'loans',
 * 'assets' or 'all' (a summary page followed by every section). CSV remains
 * the machine-readable export; this is the human-readable one.
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store;

  /* ---------------------------------------------------------- formatting */
  function num(n) {
    const v = Number(n) || 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function byDate(a, b) { return String(a.date || '').localeCompare(String(b.date || '')); }
  function currencyCode() {
    const s = S.get();
    return String((s.config && s.config.currency) || U.currency() || '').toUpperCase();
  }
  function accountName() {
    const s = S.get();
    return (s.config && s.config.name) || (S.currentUser && S.currentUser()) || '';
  }

  /* ------------------------------------------------------------- sections */
  function incomeSection() {
    const s = S.get();
    const rows = [];
    let total = 0;
    s.income.slice().sort(byDate).forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((sp) => {
          total += Number(sp.amount) || 0;
          rows.push([t.date, sp.source || '', sp.account || '', num(sp.amount),
            [sp.notes || '', '(split)'].filter(Boolean).join(' '), sp.receipt || '']);
        });
      } else {
        total += Number(t.amount) || 0;
        rows.push([t.date, t.source || '', t.account || '', num(t.amount), t.notes || '', t.receipt || '']);
      }
    });
    return {
      heading: 'Money in — income',
      sub: `${rows.length} entries · amounts in ${currencyCode()}`,
      columns: [
        { label: 'Date', w: 58 }, { label: 'Source', w: 100 }, { label: 'Received into', w: 88 },
        { label: 'Amount', w: 82, right: true }, { label: 'Notes', w: 150 }, { label: 'Receipt', w: 45 },
      ],
      rows,
      totalRow: ['Total income', '', '', num(total), '', ''],
    };
  }

  function spendingSection() {
    const s = S.get();
    const rows = [];
    let total = 0;
    s.spending.slice().sort(byDate).forEach((t) => {
      if (t.splits && t.splits.length > 1) {
        t.splits.forEach((sp) => {
          total += Number(sp.amount) || 0;
          rows.push([t.date, sp.category || '', sp.paidTo || '', sp.account || '', num(sp.amount),
            [sp.notes || '', '(split)'].filter(Boolean).join(' ')]);
        });
      } else {
        total += Number(t.amount) || 0;
        rows.push([t.date, t.category || '', t.paidTo || '', t.account || '', num(t.amount), t.notes || '']);
      }
    });
    return {
      heading: 'Money out — spending',
      sub: `${rows.length} entries · amounts in ${currencyCode()}`,
      columns: [
        { label: 'Date', w: 58 }, { label: 'Category', w: 92 }, { label: 'Paid to / for', w: 105 },
        { label: 'Paid from', w: 88 }, { label: 'Amount', w: 80, right: true }, { label: 'Notes', w: 100 },
      ],
      rows,
      totalRow: ['Total spending', '', '', '', num(total), ''],
    };
  }

  function loansSection() {
    const s = S.get();
    const rows = (s.loans || []).slice().sort(byDate).map((raw) => {
      const l = S.loanComputed(raw, s);
      return [l.date || '', l.person || '', l.type || '', num(l.amount), num(l.repaid),
        num(l.balance), l.dueDate || '—', l.status || ''];
    });
    const sum = S.loansSummary(s);
    return {
      heading: 'Loans',
      sub: `${rows.length} loans · owed to me ${num(sum.owedToMe)} · I owe ${num(sum.iOwe)} (${currencyCode()})`,
      columns: [
        { label: 'Date', w: 55 }, { label: 'Person', w: 92 }, { label: 'Type', w: 62 },
        { label: 'Amount', w: 70, right: true }, { label: 'Repaid', w: 64, right: true },
        { label: 'Balance', w: 70, right: true }, { label: 'Due', w: 58 }, { label: 'Status', w: 52 },
      ],
      rows,
      totalRow: ['Net outstanding', '', '', '', '', num(sum.owedToMe - sum.iOwe), '', ''],
    };
  }

  function assetsSection() {
    const a = S.assetsSummary();
    const rows = a.items.slice().sort(byDate).map((i) => [
      i.date || '', i.item || '', i.category || '', num(i.cost), num(i.value), num(i.gain), i.status || '',
    ]);
    return {
      heading: 'Assets',
      sub: `${rows.length} items · value now ${num(a.counted)} (${currencyCode()})`,
      columns: [
        { label: 'Date', w: 56 }, { label: 'Item', w: 132 }, { label: 'Category', w: 88 },
        { label: 'Cost', w: 72, right: true }, { label: 'Value now', w: 74, right: true },
        { label: 'Gain / loss', w: 72, right: true }, { label: 'Status', w: 49 },
      ],
      rows,
      totalRow: ['Total value now', '', '', '', num(a.counted), '', ''],
    };
  }

  function summarySection() {
    const s = S.get();
    const bd = S.netWorthBreakdown();
    const cur = S.monthlyStats(U.currentMonthKey());
    const incTotal = U.sum(s.income, (t) => t.amount);
    const spdTotal = U.sum(s.spending, (t) => t.amount);
    const loans = S.loansSummary(s);
    const assets = S.assetsSummary();
    const rows = [
      ['Total money in (all time)', num(incTotal)],
      ['Total money out (all time)', num(spdTotal)],
      ['Net kept (in − out)', num(incTotal - spdTotal)],
      ['This month in', num(cur.income)],
      ['This month out', num(cur.spending)],
      ['Opening balance', num((s.savings && s.savings.openingBalance) || 0)],
      ['Savings balance now', num(bd.savings)],
      ['Assets value now', num(assets.counted)],
      ['Owed to me (loans)', num(loans.owedToMe)],
      ['I owe (loans)', num(loans.iOwe)],
      ['Net worth', num(bd.total)],
      ['Entries — income / spending / loans / assets',
        `${s.income.length} / ${s.spending.length} / ${(s.loans || []).length} / ${assets.items.length}`],
    ];
    return {
      heading: 'Summary',
      sub: `All amounts in ${currencyCode()} unless stated`,
      columns: [{ label: 'Item', w: 360 }, { label: 'Amount', w: 163, right: true }],
      rows,
    };
  }

  const BUILDERS = { income: incomeSection, spending: spendingSection, loans: loansSection, assets: assetsSection };
  const TITLES = {
    income: 'Income report', spending: 'Spending report', loans: 'Loans report',
    assets: 'Assets report', all: 'Full financial report',
  };

  /* ------------------------------------------------------------ PDF writer */
  const PAGE_W = 595, PAGE_H = 842, MARGIN = 36;
  const USABLE = PAGE_W - MARGIN * 2;
  const NAVY = [0.10, 0.23, 0.36], TEAL = [0.05, 0.62, 0.60];
  const GREY_BG = [0.95, 0.97, 0.98], LINE = [0.82, 0.87, 0.91];

  function sanitize(text) {
    return String(text == null ? '' : text)
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2022/g, '-')
      .replace(/[\u2192]/g, '->').replace(/[^\x09\x20-\x7E\xA0-\xFF]/g, '?');
  }
  function esc(text) {
    return sanitize(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  function charW(ch) {
    if (ch === ' ') return 0.30;
    if ('ilj.,:;|!'.indexOf(ch) >= 0) return 0.30;
    if ('mwMW'.indexOf(ch) >= 0) return 0.85;
    if (ch >= 'A' && ch <= 'Z') return 0.66;
    return 0.52;
  }
  function textW(text, size) {
    let w = 0;
    const str = sanitize(text);
    for (let i = 0; i < str.length; i++) w += charW(str[i]);
    return w * size;
  }
  /* Word-wrap into lines that fit width at size; hard-break very long words. */
  function wrap(text, size, width) {
    const words = sanitize(text).split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const lines = [];
    let line = '';
    words.forEach((word) => {
      let w = word;
      while (textW(w, size) > width && w.length > 1) {
        const fit = Math.max(1, Math.floor(width / (size * 0.55)));
        lines.push(w.slice(0, fit));
        w = w.slice(fit);
      }
      const trial = line ? line + ' ' + w : w;
      if (line && textW(trial, size) > width) { lines.push(line); line = w; }
      else line = trial;
    });
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }
  function f(n) { return Number(n).toFixed(2); }

  function buildPdf(title, sections) {
    const pages = [];           /* each: array of content-stream lines */
    let page = null, y = PAGE_H;
    const TOP = PAGE_H - MARGIN;       /* 806 */
    const BOTTOM = MARGIN + 22;        /* above footer */
    function newPage(first) {
      page = [];
      pages.push(page);
      if (first) {
        /* Brand band: navy bar, teal rule, white title block */
        page.push('0.10 0.23 0.36 rg', `0 ${PAGE_H - 64} ${PAGE_W} 64 re f`,
          '0.05 0.62 0.60 rg', `0 ${PAGE_H - 64} ${PAGE_W} 3 re f`, '1 1 1 rg');
        page.push(`BT /F2 20 Tf ${MARGIN} ${PAGE_H - 40} Td (MONETA) Tj ET`);
        page.push(`BT /F1 11 Tf ${MARGIN} ${PAGE_H - 56} Td (${esc(title)}) Tj ET`);
        const gen = `Generated ${U.fmtDate(U.todayISO(), 'long')}`;
        const gw = textW(gen, 10);
        page.push(`BT /F1 10 Tf ${f(PAGE_W - MARGIN - gw)} ${PAGE_H - 40} Td (${esc(gen)}) Tj ET`);
        const acct = accountName();
        if (acct) {
          const aw = textW(acct, 10);
          page.push(`BT /F1 10 Tf ${f(PAGE_W - MARGIN - aw)} ${PAGE_H - 54} Td (${esc(acct)}) Tj ET`);
        }
        page.push('0 0 0 rg');
        y = PAGE_H - 64 - 26;
      } else {
        page.push('0.45 0.52 0.60 rg', `BT /F1 9 Tf ${MARGIN} ${PAGE_H - 24} Td (${esc('Moneta — ' + title + ' (continued)')}) Tj ET`, '0 0 0 rg');
        y = PAGE_H - 40;
      }
    }
    function ensure(space) { if (y - space < BOTTOM) newPage(false); }
    function headerRow(columns, rowH) {
      const x0 = MARGIN;
      page.push('0.10 0.23 0.36 rg', `${f(x0)} ${f(y - rowH)} ${f(USABLE)} ${f(rowH)} re f`, '1 1 1 rg');
      let x = x0;
      columns.forEach((col) => {
        const label = col.label;
        const tw = textW(label, 7.5);
        const tx = col.right ? x + col.w - 6 - tw : x + 6;
        page.push(`BT /F2 7.5 Tf ${f(tx)} ${f(y - rowH + 4)} Td (${esc(label)}) Tj ET`);
        x += col.w;
      });
      page.push('0 0 0 rg');
      y -= rowH;
    }
    function drawRow(cells, columns, opts) {
      opts = opts || {};
      const size = 8, lineH = 10, padV = 3;
      const wrapped = columns.map((col, i) => wrap(cells[i] == null ? '' : cells[i], opts.bold ? 8 : size, col.w - 12));
      const lines = Math.max(1, ...wrapped.map((w) => w.length));
      const rowH = lines * lineH + padV * 2 + 1;
      if (y - rowH < BOTTOM) {
        newPage(false);
        if (opts.repeat) headerRow(opts.repeat, 15);
      }
      if (opts.shade) page.push(`${f(opts.shade[0])} ${f(opts.shade[1])} ${f(opts.shade[2])} rg`,
        `${f(MARGIN)} ${f(y - rowH)} ${f(USABLE)} ${f(rowH)} re f`, '0 0 0 rg');
      let x = MARGIN;
      columns.forEach((col, i) => {
        wrapped[i].forEach((ln, li) => {
          const tw = textW(ln, size);
          const tx = col.right ? x + col.w - 6 - tw : x + 6;
          const ty = y - padV - 8 - li * lineH + (lines - 1) * 0;
          page.push(`BT ${opts.bold ? '/F2' : '/F1'} ${size} Tf ${f(tx)} ${f(ty)} Td (${esc(ln)}) Tj ET`);
        });
        x += col.w;
      });
      /* cell separators */
      page.push(`${f(LINE[0])} ${f(LINE[1])} ${f(LINE[2])} RG 0.5 w`);
      let vx = MARGIN;
      columns.forEach((col) => {
        page.push(`${f(vx)} ${f(y - rowH)} m ${f(vx)} ${f(y)} l S`);
        vx += col.w;
      });
      page.push(`${f(MARGIN + USABLE)} ${f(y - rowH)} m ${f(MARGIN + USABLE)} ${f(y)} l S`,
        `${f(MARGIN)} ${f(y - rowH)} m ${f(MARGIN + USABLE)} ${f(y - rowH)} l S`, '0 0 0 rg');
      y -= rowH;
    }
    function section(sec, first) {
      ensure(46);
      if (!first) y -= 8;
      page.push(`BT /F2 13 Tf ${MARGIN} ${f(y - 14)} Td (${esc(sec.heading)}) Tj ET`);
      y -= 20;
      if (sec.sub) {
        page.push('0.45 0.52 0.60 rg', `BT /F1 8.5 Tf ${MARGIN} ${f(y - 9)} Td (${esc(sec.sub)}) Tj ET`, '0 0 0 rg');
        page.push('0.05 0.62 0.60 rg', `${f(MARGIN)} ${f(y - 15)} ${f(USABLE)} 1.2 re f`, '0 0 0 rg');
        y -= 21;
      }
      const rowH = 15;
      const needHead = () => { ensure(rowH + 12); headerRow(sec.columns, rowH); };
      needHead();
      if (!sec.rows.length) {
        drawRow(['No entries yet.', ...sec.columns.slice(1).map(() => '')], sec.columns, {});
      }
      sec.rows.forEach((row, i) => {
        drawRow(row, sec.columns, { shade: i % 2 ? GREY_BG : null, repeat: sec.columns });
      });
      if (sec.totalRow) drawRow(sec.totalRow, sec.columns, { bold: true, shade: [0.90, 0.94, 0.96], repeat: sec.columns });
      y -= 14;
    }

    newPage(true);
    sections.forEach((sec, i) => section(sec, i === 0));

    /* Footer on every page, stamped now that the page count is known
       (before stream lengths are computed below). */
    const totalPages = pages.length;
    pages.forEach((lines, idx) => {
      const left = `Moneta - personal finance report - generated ${U.todayISO()}`;
      const right = `Page ${idx + 1} of ${totalPages}`;
      lines.push('0.45 0.52 0.60 rg',
        `${f(MARGIN)} ${f(MARGIN - 4)} m ${f(PAGE_W - MARGIN)} ${f(MARGIN - 4)} l S`,
        `BT /F1 7.5 Tf ${MARGIN} ${f(MARGIN - 14)} Td (${esc(left)}) Tj ET`,
        `BT /F1 7.5 Tf ${f(PAGE_W - MARGIN - textW(right, 7.5))} ${f(MARGIN - 14)} Td (${esc(right)}) Tj ET`,
        '0 0 0 rg');
    });

    /* ------------------------------------------------ assemble objects */
    const objects = [];   /* index+1 = object number; value = body string */
    function addObj(body) { objects.push(body); return objects.length; }
    const fontReg = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const fontBold = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
    const fontOblique = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>');
    const pageObjNums = [];
    const contentObjNums = [];
    pages.forEach((lines) => {
      const stream = lines.join('\n');
      const cNum = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const pNum = addObj(`<< /Type /Page /Parent 0 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontReg} 0 R /F2 ${fontBold} 0 R /F3 ${fontOblique} 0 R >> >> /Contents ${cNum} 0 R >>`);
      contentObjNums.push(cNum); pageObjNums.push(pNum);
    });
    const pagesNum = addObj(`<< /Type /Pages /Kids [${pageObjNums.map((n) => n + ' 0 R').join(' ')}] /Count ${pageObjNums.length} >>`);
    const catalogNum = addObj(`<< /Type /Catalog /Pages ${pagesNum} 0 R >>`);
    /* patch parents now that the Pages object number is known */
    pageObjNums.forEach((n) => { objects[n - 1] = objects[n - 1].replace('/Parent 0 0 R', `/Parent ${pagesNum} 0 R`); });

    /* ------------------------------------------------------------- xref */
    let out = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xrefPos = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }

  function download(kind) {
    const s = S.get();
    if (!s) return;
    const builder = BUILDERS[kind];
    let sections;
    if (kind === 'all') sections = [summarySection(), incomeSection(), spendingSection(), loansSection(), assetsSection()];
    else if (builder) sections = [builder()];
    else return;
    const bytes = buildPdf(TITLES[kind] || 'Moneta report', sections);
    const stamp = U.todayISO();
    const name = kind === 'all' ? `moneta-report-${stamp}.pdf` : `moneta-${kind}-${stamp}.pdf`;
    M.UI.downloadFile(name, bytes, 'application/pdf');
    M.UI.toast('PDF report downloaded');
  }

  M.PdfReport = { download, build: buildPdf, sections: (kind) => (kind === 'all'
    ? [summarySection(), incomeSection(), spendingSection(), loansSection(), assetsSection()]
    : [BUILDERS[kind]()]) };
})(window.M);
