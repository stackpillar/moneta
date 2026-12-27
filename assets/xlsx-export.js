/* Moneta — write a real .xls workbook (SpreadsheetML) with no dependencies.
   This produces a file Excel, Numbers and Google Sheets all open as a
   spreadsheet, with numbers stored as numbers and dates kept as text. */
window.M = window.M || {};
(function (M) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>')
      .replace(/"/g, '"');
  }

  function isNumeric(value) {
    return value !== '' && value != null && isFinite(Number(value)) && String(value).trim() !== '';
  }

  function isDate(value) {
    return /^\d{4}-\d{2}-\d{2}/.test(String(value || ''));
  }

  /* rows: an array of arrays. First row can be a header if headers are given. */
  function buildSheet(rows) {
    const body = (rows || []).map((row) => `<Row>${row.map((cell) => {
      if (isNumeric(cell)) return `<Cell><Data ss:Type="Number">${esc(cell)}</Data></Cell>`;
      if (isDate(cell)) return `<Cell ss:StyleID="DateCell"><Data ss:Type="String">${esc(cell)}</Data></Cell>`;
      return `<Cell><Data ss:Type="String">${esc(cell)}</Data></Cell>`;
    }).join('')}</Row>`).join('');
    return `<Worksheet ss:Name="Sheet1"><Table>${body}</Table></Worksheet>`;
  }

  function exportXLS(filename, rows) {
    const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Calibri" ss:Size="11"/></Style>
    <Style ss:ID="DateCell"><NumberFormat ss:Format="Short Date"/></Style>
  </Styles>
  ${buildSheet(rows)}
</Workbook>`;
    if (M.UI && M.UI.downloadFile) return M.UI.downloadFile(filename, xml, 'application/vnd.ms-excel');
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return Promise.resolve(true);
  }

  M.Excel = { exportXLS };
})(window.M);