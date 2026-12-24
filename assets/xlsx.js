/* Moneta — spreadsheet reader with no dependencies.
   Reads .xlsx by unzipping it in the browser (zip central directory +
   DecompressionStream) and parses the sheet XML, and reads .csv with a real
   RFC-4180 parser. Exposes just what the import wizard needs. */
window.M = window.M || {};
(function (M) {
  'use strict';

  const decoder = new TextDecoder('utf-8');

  /* ------------------------------------------------------------------ zip */
  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot open .xlsx files. Please save the sheet as CSV and import that instead.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }

  async function readZip(ab) {
    const bytes = new Uint8Array(ab);
    const view = new DataView(ab);
    /* Locate the end-of-central-directory record, walking back if there is a comment. */
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 65558; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('That file is not a valid .xlsx workbook.');
    const count = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < count; i++) {
      const sig = view.getUint32(offset, true);
      if (sig !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
      offset += 46 + nameLength + extraLength + commentLength;
      if (name.endsWith('/')) continue;
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const raw = bytes.subarray(dataStart, dataStart + compressedSize);
      try {
        files[name] = method === 0 ? raw : await inflate(raw);
      } catch (e) {
        files[name] = new Uint8Array(0);
      }
    }
    return files;
  }

  /* ------------------------------------------------------------------ xml */
  function textOf(node, tag) {
    const found = node.getElementsByTagName(tag);
    return found.length ? found[0].textContent : null;
  }

  function parseSharedStrings(bytes) {
    const doc = new DOMParser().parseFromString(decoder.decode(bytes), 'application/xml');
    const out = [];
    const strings = doc.getElementsByTagName('si');
    for (let i = 0; i < strings.length; i++) {
      out.push(strings[i].textContent.replace(/\s+/g, ' ').trim());
    }
    return out;
  }

  /* Sheet references such as "A1" or "BC12" to zero-based indexes. */
  function cellRef(ref) {
    const match = /^([A-Z]+)(\d+)$/.exec(ref || '');
    if (!match) return null;
    let column = 0;
    for (const ch of match[1]) column = (column * 26) + (ch.charCodeAt(0) - 64);
    return { column: column - 1, row: Number(match[2]) - 1 };
  }

  function serialToISO(serial) {
    const days = Number(serial);
    if (!isFinite(days) || days <= 0) return null;
    const date = new Date(Math.round((days - 25569) * 86400000));
    if (isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10);
  }

  /* Reads one worksheet into a grid of strings, empty cells included. */
  function parseSheet(bytes, shared) {
    const doc = new DOMParser().parseFromString(decoder.decode(bytes), 'application/xml');
    const rows = [];
    const rowNodes = doc.getElementsByTagName('row');
    for (let r = 0; r < rowNodes.length; r++) {
      const row = rowNodes[r];
      const values = [];
      const cells = row.getElementsByTagName('c');
      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        const ref = cellRef(cell.getAttribute('r'));
        const index = ref ? ref.column : c;
        let value = '';
        const type = cell.getAttribute('t');
        const hasValue = cell.getElementsByTagName('v').length > 0;
        const isInline = cell.getElementsByTagName('is').length > 0;
        if (type === 's' && hasValue) {
          value = shared[Number(cell.getElementsByTagName('v')[0].textContent)] || '';
        } else if (type === 'inlineStr' && isInline) {
          value = cell.getElementsByTagName('is')[0].textContent || '';
        } else if (hasValue) {
          const raw = cell.getElementsByTagName('v')[0].textContent;
          const style = cell.getAttribute('s');
          /* A numeric cell in a date-styled column is an Excel serial date. */
          if (type == null && style && DATE_STYLES.has(style)) value = serialToISO(raw) || raw;
          else value = raw;
        }
        while (values.length < index) values.push('');
        values[index] = String(value).trim();
      }
      /* Rows can carry their own reference ("A5", "C12"); use it so blank rows
         above do not shift the data, and fall back to the position in the list. */
      const rowRef = cellRef(row.getAttribute('r'));
      const rowIndex = rowRef ? rowRef.row : r;
      while (rows.length < rowIndex) rows.push([]);
      rows[rowIndex] = values;
    }
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    return rows.map((row) => {
      const padded = row.slice();
      while (padded.length < width) padded.push('');
      return padded;
    });
  }

  /* Date number formats load from styles.xml so serial dates can be detected. */
  function dateStylesFromStyles(styleBytes) {
    const styles = new Set();
    try {
      const doc = new DOMParser().parseFromString(decoder.decode(styleBytes), 'application/xml');
      const formats = {};
      const numFmts = doc.getElementsByTagName('numFmt');
      for (let i = 0; i < numFmts.length; i++) {
        const code = numFmts[i].getAttribute('formatCode') || '';
        const id = numFmts[i].getAttribute('numFmtId');
        if (/[dmyhs]/i.test(code) && /d|y|m/i.test(code)) formats[id] = true;
      }
      const xfs = doc.getElementsByTagName('cellXfs')[0];
      if (!xfs) return styles;
      const children = xfs.getElementsByTagName('xf');
      for (let i = 0; i < children.length; i++) {
        const id = children[i].getAttribute('numFmtId');
        const builtin = BUILTIN_DATE_IDS.has(id);
        if (builtin || formats[id]) styles.add(String(i));
      }
    } catch (e) { console.warn('Could not read cell styles', e); }
    return styles;
  }

  let DATE_STYLES = new Set();
  const BUILTIN_DATE_IDS = new Set(['14', '15', '16', '17', '18', '19', '20', '21', '22', '27', '30', '36', '45', '46', '47', '50', '57']);

  /* ------------------------------------------------------------------ csv */
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const input = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quoted) {
        if (ch === '"') {
          if (input[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
        } else cell += ch;
        continue;
      }
      if (ch === '"') { quoted = true; continue; }
      if (ch === ',') { row.push(cell); cell = ''; continue; }
      if (ch === '\r') { continue; }
      if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
    return rows.map((r) => {
      const padded = r.slice();
      while (padded.length < width) padded.push('');
      return padded.map((v) => v.trim());
    });
  }

  /* ------------------------------------------------------------------ api */
  async function fromXLSX(ab) {
    const files = await readZip(ab);
    const sharedFile = files['xl/sharedStrings.xml'];
    const shared = sharedFile ? parseSharedStrings(sharedFile) : [];
    const styleFile = files['xl/styles.xml'];
    DATE_STYLES = styleFile ? dateStylesFromStyles(styleFile) : new Set();

    const workbook = files['xl/workbook.xml'];
    let sheetNames = [];
    if (workbook) {
      const doc = new DOMParser().parseFromString(decoder.decode(workbook), 'application/xml');
      const sheets = doc.getElementsByTagName('sheet');
      for (let i = 0; i < sheets.length; i++) sheetNames.push(sheets[i].getAttribute('name'));
    }
    if (!sheetNames.length) sheetNames = ['Sheet1'];

    const sheetFiles = Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

    const sheets = sheetFiles.map((name, i) => ({
      name: sheetNames[i] || `Sheet ${i + 1}`,
      rows: parseSheet(files[name], shared),
    }));
    if (!sheets.length) throw new Error('That workbook has no readable sheets.');
    return sheets;
  }

  function fromCSV(text) {
    return [{ name: 'CSV', rows: parseCSV(text) }];
  }

  /* Turns messy header text into a matchable key. */
  function normalizeHeader(value) {
    return String(value || '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .trim();
  }

  /* Guesses which column feeds which field, so a normal sheet maps itself. */
  function guessMapping(headers, target) {
    const dictionary = {
      date: ['date', 'transactiondate', 'day', 'valuedate', 'entrydate', 'when'],
      dueDate: ['duedate', 'repayby', 'deadline'],
      dateRepaid: ['daterepaid', 'repaymentdate'],
      amount: ['amount', 'value', 'total', 'sum', 'price', 'kes', 'cash', 'money', 'transactionamount'],
      cost: ['cost', 'price', 'purchaseprice', 'boughtfor', 'paid'],
      value: ['value', 'valuenow', 'currentvalue', 'currentvalue', 'worth', 'estimatedvalue'],
      source: ['source', 'incomesource', 'from', 'payer', 'receivedfrom'],
      category: ['category', 'categories', 'type', 'expensetype', 'spendingcategory'],
      group: ['group', 'categorygroup'],
      paidTo: ['paidto', 'vendor', 'shop', 'merchant', 'recipient', 'beneficiary', 'payee', 'description', 'item', 'particulars', 'details'],
      person: ['person', 'name', 'who', 'borrower', 'lender', 'customer', 'client'],
      account: ['account', 'wallet', 'bank', 'paidfrom', 'receivedinto', 'method', 'paymentmethod', 'mode'],
      notes: ['notes', 'note', 'remarks', 'comment', 'comments', 'memo', 'narration', 'description'],
      assetFlag: ['asset', 'assetflag', 'isasset', 'countsasasset'],
      item: ['item', 'asset', 'assetname', 'what', 'itemname'],
      status: ['status', 'state', 'assetstatus'],
      repaid: ['repaid', 'repayments', 'paidsofar', 'amountrepaid'],
      fee: ['fee', 'interest', 'interestrate', 'charge'],
    };

    const fields = target === 'income'
      ? ['date', 'amount', 'source', 'account', 'notes']
      : target === 'spending'
        ? ['date', 'amount', 'category', 'paidTo', 'account', 'notes', 'assetFlag']
        : target === 'loans'
          ? ['date', 'amount', 'person', 'type', 'dueDate', 'repaid', 'fee', 'notes']
          : ['date', 'item', 'category', 'cost', 'value', 'status', 'notes'];

    const taken = new Set();
    const mapping = {};
    headers.forEach((header, column) => {
      const key = normalizeHeader(header);
      if (!key) return;
      for (const field of fields) {
        if (mapping[field] !== undefined || taken.has(field)) continue;
        const candidates = dictionary[field] || [];
        if (candidates.some((candidate) => key === candidate || key.includes(candidate) || candidate.includes(key))) {
          mapping[field] = column;
          taken.add(field);
          return;
        }
      }
    });
    return mapping;
  }

  M.Sheets = { fromXLSX, fromCSV, parseCSV, guessMapping, normalizeHeader };
})(window.M);