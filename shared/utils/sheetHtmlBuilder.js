/**
 * shared/utils/sheetHtmlBuilder.js
 * Pure RFC-4180 CSV/TSV matrix parser and Populated Sheet HTML generator
 * (zero DOM/import.meta dependencies so both browsers and Node tests run cleanly).
 */

export const BRAND_NAME = 'Scraper.co.in';
export const BRAND_URL = 'https://scraper.co.in';
export const SHEETS_CREATE_URL = 'https://docs.google.com/spreadsheets/create';

export function parseCsvMatrix(csvText = '') {
  const clean = String(csvText || '').replace(/^\ufeff/, '');
  if (!clean.trim()) return [];
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c || '').trim() !== ''));
}

export function normalizeCellText(value) {
  return String(value ?? '').replace(/\s*\r?\n+\s*/g, ', ').replace(/,\s*,+/g, ',').replace(/\t+/g, ' ').trim();
}

export function sanitizeCsvFormulaCell(value) {
  const text = normalizeCellText(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function ensureBrandedMatrix(matrix = [], { shareUrl = '' } = {}) {
  if (!Array.isArray(matrix) || !matrix.length) return [];
  const [headerRow, ...dataRows] = matrix;
  const headers = (headerRow || []).map(normalizeCellText);
  const hasPlatform = headers.some((h) => /^source platform$/i.test(h));
  const hasPlatformUrl = headers.some((h) => /^platform link$/i.test(h));
  const nextHeaders = [...headers];
  if (!hasPlatform) nextHeaders.push('Source Platform');
  if (!hasPlatformUrl) nextHeaders.push('Platform Link');

  const out = [nextHeaders];
  const linkVal = shareUrl ? `${BRAND_URL} (${shareUrl})` : BRAND_URL;
  for (const r of dataRows) {
    const cleanRow = r.map((c) => normalizeCellText(c));
    while (cleanRow.length < headers.length) cleanRow.push('');
    if (!hasPlatform) cleanRow.push(BRAND_NAME);
    if (!hasPlatformUrl) cleanRow.push(linkVal);
    out.push(cleanRow);
  }
  return out;
}

export function matrixToCsv(matrix = []) {
  return matrix
    .map((row) =>
      row
        .map((cell) => {
          const text = sanitizeCsvFormulaCell(cell);
          return `"${text.replace(/"/g, '""')}"`;
        })
        .join(',')
    )
    .join('\r\n');
}

export function matrixToTsv(matrix = []) {
  return matrix
    .map((row) => row.map((cell) => sanitizeCsvFormulaCell(cell)).join('\t'))
    .join('\n');
}

export function csvToBrandedTsv(csvText = '', options = {}) {
  const matrix = ensureBrandedMatrix(parseCsvMatrix(csvText), options);
  return {
    tsv: matrixToTsv(matrix),
    rowCount: Math.max(0, matrix.length - 1),
    matrix
  };
}

export function buildSheetsImportFormula(publicCsvUrl) {
  if (!publicCsvUrl) return '';
  return `=IMPORTDATA("${String(publicCsvUrl).replace(/"/g, '""')}")`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPortableSheetHtml(csvText, { title = 'Verified Business Contacts', shareUrl = '', publicCsvUrl = '' } = {}) {
  const matrix = ensureBrandedMatrix(parseCsvMatrix(csvText), { shareUrl });
  if (matrix.length < 2) return '';
  const headers = matrix[0];
  const rows = matrix.slice(1);
  const tsvJson = JSON.stringify(matrixToTsv(matrix)).replace(/<\/script>/gi, '<\\/script>');
  const xlsRows = matrix.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('');
  const xlsDoc = `<!doctype html><html><head><meta charset="utf-8" /></head><body><table>${xlsRows}</table></body></html>`;
  const xlsJson = JSON.stringify(xlsDoc).replace(/<\/script>/gi, '<\\/script>');
  const csvJson = JSON.stringify('\ufeff' + matrixToCsv(matrix)).replace(/<\/script>/gi, '<\\/script>');
  const safeFile = escapeHtml(String(title || 'leads_sheet').replace(/[^a-zA-Z0-9_-]+/g, '_'));
  const headerCells = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const bodyRows = rows
    .map((r) => `<tr>${r.map((cell, idx) => {
      const val = String(cell || '');
      if (/^https?:\/\//i.test(val)) {
        const isWa = /wa\.me|whatsapp\.com/i.test(val);
        return `<td><a class="${isWa ? 'pill-wa' : 'pill-url'}" href="${escapeHtml(val)}" target="_blank" rel="noopener">${escapeHtml(isWa ? 'WhatsApp' : headers[idx] || 'Open')}</a></td>`;
      }
      return `<td>${escapeHtml(val)}</td>`;
    }).join('')}</tr>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} — ${BRAND_NAME}</title>
<style>
  body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0b1220}
  .top{position:sticky;top:0;z-index:10;background:#ffffff;border-bottom:1px solid #e2e8f0;padding:12px 18px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
  .brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#0b1220;font-weight:800;font-size:15px}
  .badge{background:#ecfdf5;border:1px solid #a7f3d0;color:#047857;font-size:11px;padding:3px 9px;border-radius:999px;font-weight:700}
  .actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .btn{border:none;border-radius:9px;padding:9px 14px;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}
  .btn-sheets{background:#047857;color:#ffffff}
  .btn-copy{background:#ffffff;color:#0b1220;border:1px solid #cbd5e1}
  .notice{padding:9px 18px;background:#fffbeb;border-bottom:1px solid #fde68a;color:#92400e;font-size:12px;font-weight:600;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
  .bar{padding:12px 18px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#ffffff;border-bottom:1px solid #e2e8f0}
  input{height:38px;padding:0 12px;border:1px solid #cbd5e1;border-radius:9px;min-width:240px;font-size:13px}
  .wrap{padding:14px 18px;overflow:auto}
  table{width:100%;border-collapse:collapse;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;font-size:12.5px}
  th{background:#0b1220;color:#ffffff;text-align:left;padding:10px 12px;white-space:nowrap;font-weight:700}
  td{padding:9px 12px;border-bottom:1px solid #f1f5f9;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  tr:nth-child(even) td{background:#f8fafc}
  .pill-wa{background:#ecfdf5;color:#047857;padding:3px 8px;border-radius:999px;font-weight:700;text-decoration:none;font-size:11px}
  .pill-url{color:#1d4ed8;text-decoration:underline;font-weight:600}
  .foot{padding:14px 18px;text-align:center;font-size:12px;color:#64748b}
  .foot a{color:#b45309;font-weight:700;text-decoration:none}
</style>
</head>
<body>
  <header class="top">
    <a class="brand" href="${BRAND_URL}" target="_blank" rel="noopener">
      <span>${BRAND_NAME}</span>
      <span class="badge">${rows.length} Verified Contacts Loaded</span>
    </a>
    <div class="actions">
      <button class="btn btn-copy" onclick="copyTsv()">Copy All Rows</button>
      <button class="btn btn-copy" onclick="downloadXls()">Download Excel (.xls)</button>
      <button class="btn btn-copy" onclick="downloadCsvFile()">Download CSV</button>
      <button class="btn btn-sheets" onclick="openSheets()">Copy & Open Google Sheets (Ctrl+V)</button>
    </div>
  </header>
  <div class="notice">
    <span><strong>${rows.length} rows ready!</strong> Click "Copy &amp; Open Google Sheets" and press <strong>Ctrl+V</strong> (or Cmd+V) in cell A1.</span>
    <span id="copyState"></span>
  </div>
  <div class="bar">
    <strong>${escapeHtml(title)}</strong>
    <input type="search" placeholder="Filter by business, mobile, email, city..." oninput="filterRows(this.value)" />
  </div>
  <div class="wrap">
    <table><thead><tr>${headerCells}</tr></thead><tbody id="tb">${bodyRows}</tbody></table>
  </div>
  <footer class="foot">Exported with <a href="${BRAND_URL}" target="_blank" rel="noopener">${BRAND_NAME}</a> · <a href="${BRAND_URL}" target="_blank" rel="noopener">${BRAND_URL}</a>${publicCsvUrl ? ` · Google Sheets formula: <code>=IMPORTDATA("${escapeHtml(publicCsvUrl)}")</code>` : ''}</footer>
<script>
  const TSV = ${tsvJson};
  const XLS_DOC = ${xlsJson};
  const CSV_TEXT = ${csvJson};
  function markCopied(){ const el = document.getElementById('copyState'); if (el) el.textContent = 'Copied ${rows.length} rows! Paste into Cell A1.'; }
  function copyTsv(){ if (navigator.clipboard) { navigator.clipboard.writeText(TSV).then(markCopied).catch(function(){}); } }
  function openSheets(){
    if (navigator.clipboard) { navigator.clipboard.writeText(TSV).then(markCopied).catch(function(){}); }
    window.open('${SHEETS_CREATE_URL}', '_blank');
  }
  function saveBlob(text, mime, ext){
    const b = new Blob([text], { type: mime });
    const u = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = u; a.download = '${safeFile}.' + ext;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(u); }, 1500);
  }
  function downloadXls(){ saveBlob(XLS_DOC, 'application/vnd.ms-excel;charset=utf-8;', 'xls'); }
  function downloadCsvFile(){ saveBlob(CSV_TEXT, 'text/csv;charset=utf-8;', 'csv'); }
  function filterRows(q){
    const s = String(q || '').toLowerCase();
    document.querySelectorAll('#tb tr').forEach(function(tr){ tr.style.display = !s || tr.textContent.toLowerCase().includes(s) ? '' : 'none'; });
  }
</script>
</body>
</html>`;
}
