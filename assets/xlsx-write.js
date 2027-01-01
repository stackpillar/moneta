/**
 * Moneta — a real .xlsx workbook writer (OOXML inside a ZIP, no dependencies).
 *
 * The PDF report and this workbook are the same story told twice: sheets
 * carry a navy header band, a title and subtitle, zebra rows, currency
 * number formats, a frozen header, a bold totals row — and a Charts sheet
 * with native Excel charts (clustered columns for income vs spending, a
 * line for the savings balance) that stay live: edit a number and Excel
 * redraws them.
 *
 * Everything is written in memory: store-only ZIP entries (no compression)
 * are plenty for a few hundred kilobytes, and every viewer opens them.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  /* ------------------------------------------------------------ ZIP store */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  const TE = new TextEncoder();
  function bytes(s) { return TE.encode(s); }

  function zipStore(files) {
    const now = new Date();
    const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xffff;
    const date = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
    const local = [], central = [];
    let offset = 0;
    files.forEach((f) => {
      const name = bytes(f.name), data = f.data, crc = crc32(data);
      const lh = new Uint8Array(30 + name.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, time, true); lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      lh.set(name, 30);
      local.push(lh, data);
      const ch = new Uint8Array(46 + name.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, time, true); cv.setUint16(14, date, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    const centralSize = central.reduce((n, c) => n + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + centralSize + 22);
    let at = 0;
    [].concat(local, central, [end]).forEach((part) => { out.set(part, at); at += part.length; });
    return out;
  }

  /* --------------------------------------------------------------- helpers */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }
  function colRef(index) {
    let n = index + 1, out = '';
    while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
    return out;
  }

  /* Style indices into <cellXfs>. */
  const S = { TITLE: 1, SUB: 2, HEAD: 3, TEXT: 4, TEXT_Z: 5, MONEY: 6, MONEY_Z: 7, TOTAL: 8, TOTAL_M: 9, NUM: 10, NUM_Z: 11, DATE: 12, DATE_Z: 13, TOTAL_NUM: 14, TOTAL_DATE: 15 };

  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="#,##0.##"/></numFmts>
<fonts count="5">
<font><sz val="11"/><color rgb="FF33475B"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="15"/><color rgb="FF17324D"/><name val="Calibri"/></font>
<font><i/><sz val="10"/><color rgb="FF6B7C90"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF17324D"/><name val="Calibri"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF17324D"/><bgColor rgb="FF17324D"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF3F7FB"/><bgColor rgb="FFF3F7FB"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDCE9F1"/><bgColor rgb="FFDCE9F1"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top style="thin"><color rgb="FFD5DFE8"/></top><bottom style="thin"><color rgb="FFD5DFE8"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyBorder="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="4" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="4" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="165" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  function excelSerial(d) {
    return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000;
  }
  function numText(v) {
    return String(Math.round(Number(v) * 1e6) / 1e6);
  }
  function styleForKind(kind, zebra, total) {
    if (total) {
      if (kind === 'money') return S.TOTAL_M;
      if (kind === 'number') return S.TOTAL_NUM;
      if (kind === 'date') return S.TOTAL_DATE;
      return S.TOTAL;
    }
    if (kind === 'money') return zebra ? S.MONEY_Z : S.MONEY;
    if (kind === 'number') return zebra ? S.NUM_Z : S.NUM;
    if (kind === 'date') return zebra ? S.DATE_Z : S.DATE;
    return zebra ? S.TEXT_Z : S.TEXT;
  }

  /* One row of cells. styleFor(columnIndex, value) -> style index.
     Values may be numbers, strings, booleans, Dates, or a live-formula
     object { f: 'SUM(B5:B9)', v: 123 } (cached v shown until Excel recalc). */
  function rowXml(r, cells, styleFor, ht) {
    const out = [];
    cells.forEach((v, i) => {
      const ref = colRef(i) + r;
      const st = styleFor(i, v);
      if (v == null || v === '') { out.push(`<c r="${ref}" s="${st}"/>`); return; }
      if (v && typeof v === 'object' && typeof v.f === 'string') {
        const cached = typeof v.v === 'number' && isFinite(v.v) ? numText(v.v) : '';
        out.push(`<c r="${ref}" s="${st}"><f>${esc(v.f.replace(/^=/, ''))}</f><v>${cached}</v></c>`);
      } else if (v instanceof Date && isFinite(v.getTime())) {
        out.push(`<c r="${ref}" s="${st}"><v>${numText(excelSerial(v))}</v></c>`);
      } else if (typeof v === 'boolean') {
        out.push(`<c r="${ref}" s="${st}" t="b"><v>${v ? 1 : 0}</v></c>`);
      } else if (typeof v === 'number' && isFinite(v)) {
        out.push(`<c r="${ref}" s="${st}"><v>${numText(v)}</v></c>`);
      } else {
        out.push(`<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
      }
    });
    return `<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${out.join('')}</row>`;
  }

  /* Excel row height for wrapped text: enough lines for the longest cell,
     capped so a novel doesn't make one giant row. */
  function rowHeightFor(row, widths) {
    let lines = 1;
    (row || []).forEach((v, i) => {
      const text = (v && typeof v === 'object' && typeof v.f === 'string') ? (v.v == null ? '' : String(v.v))
        : (typeof v === 'string' || typeof v === 'number') ? String(v) : '';
      if (!text) return;
      const chars = Math.max(6, (widths[i] || 16) - 1);
      const own = text.split('\n').reduce((sum, para) => sum + Math.max(1, Math.ceil(para.length / chars)), 0);
      lines = Math.max(lines, Math.min(14, own));
    });
    return Math.min(210, Math.max(15, lines * 15));
  }

  function sheetXml(tab) {
    const cols = tab.columns || [];
    const rows = tab.rows || [];
    const widths = cols.length ? cols.map((c) => {
      const w = Math.round(Number(c.width) || 0);
      return w >= 6 && w <= 160 ? w : Math.min(38, Math.max(10, Math.round((String(c.label || '').length + 4) * 1.2)));
    }) : [];
    const lastCol = cols.length ? colRef(cols.length - 1) : 'A';
    const dataLastRow = rows.length + 4;
    const totalRow = tab.total ? dataLastRow + 1 : 0;
    const lastRow = Math.max(4, totalRow || dataLastRow);
    const parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    parts.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">');
    /* CT_Worksheet child order is strict in Excel: sheetPr first, then
       dimension/views/format/cols/data, then filter/merges/print setup. */
    if (cols.length) parts.push('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    parts.push(`<dimension ref="A1:${lastCol}${lastRow}"/>`);
    parts.push('<sheetViews><sheetView workbookViewId="0" showGridLines="0">' + (cols.length ? '<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A5" sqref="A5"/>' : '') + '</sheetView></sheetViews>');
    parts.push('<sheetFormatPr defaultRowHeight="15"/>');
    if (cols.length) {
      parts.push('<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>');
    }
    parts.push('<sheetData>');
    if (tab.title) {
      parts.push(`<row r="1" ht="26" customHeight="1"><c r="A1" s="${S.TITLE}" t="inlineStr"><is><t xml:space="preserve">${esc(tab.title)}</t></is></c></row>`);
      if (tab.subtitle) parts.push(`<row r="2" ht="17" customHeight="1"><c r="A2" s="${S.SUB}" t="inlineStr"><is><t xml:space="preserve">${esc(tab.subtitle)}</t></is></c></row>`);
      parts.push('<row r="3" ht="6" customHeight="1"/>');
    }
    if (cols.length) {
      const head = cols.map((c, i) => `<c r="${colRef(i)}4" s="${S.HEAD}" t="inlineStr"><is><t xml:space="preserve">${esc(c.label)}</t></is></c>`).join('');
      parts.push(`<row r="4" ht="24" customHeight="1">${head}</row>`);
      rows.forEach((row, ri) => {
        const zebra = ri % 2 === 1;
        const st = (i) => styleForKind(cols[i] && cols[i].kind, zebra, false);
        parts.push(rowXml(ri + 5, row, st, rowHeightFor(row, widths)));
      });
      if (tab.total) {
        const stT = (i) => styleForKind(cols[i] && cols[i].kind, false, true);
        parts.push(rowXml(totalRow, tab.total, stT, 22));
      }
    }
    parts.push('</sheetData>');
    if (cols.length) {
      /* Filter covers header + data only — never the totals row. */
      parts.push(`<autoFilter ref="A4:${lastCol}${dataLastRow}"/>`);
      const merges = [];
      if (tab.title && cols.length > 1) {
        merges.push('A1:' + lastCol + '1');
        if (tab.subtitle) merges.push('A2:' + lastCol + '2');
      }
      if (merges.length) {
        parts.push(`<mergeCells count="${merges.length}">` + merges.map((m) => `<mergeCell ref="${m}"/>`).join('') + '</mergeCells>');
      }
      parts.push('<pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>');
      parts.push('<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>');
      parts.push('<headerFooter><oddFooter><C>&amp;Page &amp;P of &amp;N</C></oddFooter></headerFooter>');
    }
    if (tab.charts && tab.charts.length) parts.push('<drawing r:id="rId1"/>');
    parts.push('</worksheet>');
    return parts.join('');
  }

  /* --------------------------------------------------------------- charts */
  function chartXml(spec) {
    const isLine = spec.type === 'line';
    const ser = spec.series.map((s, i) => {
      const nameRef = `<c:tx><c:strRef><c:f>${esc(s.nameRef)}</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${esc(s.name)}</c:v></c:pt></c:strCache></c:strRef></c:tx>`;
      const cat = `<c:cat><c:strRef><c:f>${esc(spec.catRef)}</c:f><c:strCache><c:ptCount val="${spec.cats.length}"/>${spec.cats.map((c, ci) => `<c:pt idx="${ci}"><c:v>${esc(c)}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:cat>`;
      const val = `<c:val><c:numRef><c:f>${esc(s.valuesRef)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${s.values.length}"/>${s.values.map((v, vi) => `<c:pt idx="${vi}"><c:v>${Number(v) || 0}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val>`;
      const fill = `<c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill></c:spPr>`;
      if (isLine) {
        return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${nameRef}${fill}<c:marker><c:symbol val="none"/></c:marker>${cat}${val}<c:smooth val="0"/></c:ser>`;
      }
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${nameRef}${fill}${cat}${val}</c:ser>`;
    }).join('');
    const plot = isLine
      ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/><c:axId val="1001"/><c:axId val="1002"/></c:lineChart>`
      : `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="110"/><c:axId val="1001"/><c:axId val="1002"/></c:barChart>`;
    const crossBetween = isLine ? '' : '<c:crossBetween val="between"/>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:chart>
<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="0"><a:solidFill><a:srgbClr val="17324D"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1300" b="1"><a:solidFill><a:srgbClr val="17324D"/></a:solidFill></a:rPr><a:t>${esc(spec.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>
<c:plotArea><c:layout/>${plot}
<c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx>
<c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="1001"/><c:crosses val="autoZero"/>${crossBetween}</c:valAx>
</c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>
</c:chartSpace>`;
  }

  function drawingXml(chartCount) {
    const anchors = [];
    for (let i = 0; i < chartCount; i++) {
      const top = 1 + i * 19;
      anchors.push(`<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${top}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${top + 17}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`);
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors.join('')}</xdr:wsDr>`;
  }

  const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

  /* Excel sheet names: max 31 chars, none of [ ] : * ? / \, never blank,
     never starting/ending with a quote/apostrophe. Duplicates get a suffix. */
  function safeSheetName(tab, i, used) {
    let name = String((tab && (tab.name || tab.title)) || ('Sheet' + (i + 1)))
      .replace(/[\[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31).trim();
    if (!name || /^'+$/.test(name)) name = 'Sheet' + (i + 1);
    let out = name, n = 2;
    while (used.has(out.toLowerCase())) {
      const suffix = ' ' + n++;
      out = name.slice(0, 31 - suffix.length).trim() + suffix;
    }
    used.add(out.toLowerCase());
    return out;
  }
  function quotedSheet(name) {
    return "'" + String(name).replace(/'/g, "''") + "'";
  }

  function build(tabs) {
    const files = [];
    const charts = [];
    const sheetEntries = [];
    const usedNames = new Set();
    (tabs || []).forEach((tab, i) => {
      tab.name = safeSheetName(tab, i, usedNames);
      const sheetNumber = i + 1;
      const tabCharts = tab.charts || [];
      if (tabCharts.length) tabCharts.forEach((c) => charts.push({ sheetNumber, chart: c }));
      sheetEntries.push({ tab, sheetNumber, hasCharts: tabCharts.length > 0 });
    });
    /* content types */
    const sheetOverrides = sheetEntries.map((e) => `<Override PartName="/xl/worksheets/sheet${e.sheetNumber}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
    const chartOverrides = charts.map((c, i) => `<Override PartName="/xl/charts/chart${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join('');
    const drawingOverrides = sheetEntries.filter((e) => e.hasCharts).map((e) => `<Override PartName="/xl/drawings/drawing${e.sheetNumber}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('');
    files.push({ name: '[Content_Types].xml', data: bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheetOverrides}${chartOverrides}${drawingOverrides}
</Types>`) });
    files.push({ name: '_rels/.rels', data: bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`) });

    /* sheets, their rels and drawings */
    let chartCursor = 0;
    sheetEntries.forEach((entry) => {
      files.push({ name: `xl/worksheets/sheet${entry.sheetNumber}.xml`, data: bytes(sheetXml(entry.tab)) });
      if (entry.hasCharts) {
        /* A worksheet points at its drawing; the drawing points at its charts. */
        const sheetRel = `<Relationship Id="rId1" Type="${REL_NS}/drawing" Target="../drawings/drawing${entry.sheetNumber}.xml"/>`;
        files.push({ name: `xl/worksheets/_rels/sheet${entry.sheetNumber}.xml.rels`, data: bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${PKG_REL_NS}">${sheetRel}</Relationships>`) });
        files.push({ name: `xl/drawings/drawing${entry.sheetNumber}.xml`, data: bytes(drawingXml(entry.tab.charts.length)) });
        files.push({ name: `xl/drawings/_rels/drawing${entry.sheetNumber}.xml.rels`, data: bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${PKG_REL_NS}">${entry.tab.charts.map((c, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/chart" Target="../charts/chart${chartCursor + i + 1}.xml"/>`).join('')}</Relationships>`) });
        chartCursor += entry.tab.charts.length;
      }
    });
    charts.forEach((c, i) => {
      files.push({ name: `xl/charts/chart${i + 1}.xml`, data: bytes(chartXml(c.chart)) });
    });

    /* workbook + rels. Print titles live here as a defined name (the
       worksheet itself has no such element). */
    const sheetTags = sheetEntries.map((e) => `<sheet name="${esc(e.tab.name)}" sheetId="${e.sheetNumber}" r:id="rId${e.sheetNumber}"/>`).join('');
    const printTitles = sheetEntries
      .filter((e) => (e.tab.columns || []).length)
      .map((e) => `<definedName name="_xlnm.Print_Titles" localSheetId="${e.sheetNumber - 1}">${esc(quotedSheet(e.tab.name) + '!$4:$4')}</definedName>`)
      .join('');
    const definedNames = printTitles ? `<definedNames>${printTitles}</definedNames>` : '';
    files.push({ name: 'xl/workbook.xml', data: bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL_NS}"><sheets>${sheetTags}</sheets>${definedNames}<calcPr fullCalcOnLoad="1"/></workbook>`) });
    const wbRels = sheetEntries.map((e) => `<Relationship Id="rId${e.sheetNumber}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${e.sheetNumber}.xml"/>`).join('')
      + `<Relationship Id="rId${sheetEntries.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>`;
    files.push({ name: 'xl/_rels/workbook.xml.rels', data: bytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${PKG_REL_NS}">${wbRels}</Relationships>`) });
    files.push({ name: 'xl/styles.xml', data: bytes(STYLES) });

    return zipStore(files);
  }

  function save(filename, tabs) {
    const data = build(tabs);
    /* One save path for every file: native-confirmed on the phone (with
       Open/Share), blob download on web and desktop. */
    if (M.UI && M.UI.downloadFile) {
      return M.UI.downloadFile(filename, data, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
    const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return Promise.resolve(true);
  }

  M.Xlsx = { build, save, colRef };
})(window.M);
