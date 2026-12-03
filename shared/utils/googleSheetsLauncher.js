/**
 * shared/utils/googleSheetsLauncher.js
 * Universal Google Sheets auto-open engine (Mobile & Desktop) + CSV/TSV/HTML
 * formatters with consistent Scraper.co.in (https://scraper.co.in) branding.
 */

import { API_URL } from './apiConfig';

export const BRAND_NAME = 'Scraper.co.in';
export const BRAND_URL = 'https://scraper.co.in';
export const AUTO_SHEETS_STORAGE_KEY = 'scraper.autoOpenGoogleSheets.v1';

const SHEETS_CREATE_URL = 'https://docs.google.com/spreadsheets/create';

export function getAutoOpenGoogleSheets() {
  try {
    const raw = localStorage.getItem(AUTO_SHEETS_STORAGE_KEY);
    if (raw === null) return true;
    return raw === '1' || raw === 'true';
  } catch (_) {
    return true;
  }
}

export function setAutoOpenGoogleSheets(enabled) {
  try {
    localStorage.setItem(AUTO_SHEETS_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('scraper:sheets-pref-changed', { detail: { enabled: Boolean(enabled) } }));
  } catch (_) { /* storage unavailable */ }
  return Boolean(enabled);
}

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
          const text = normalizeCellText(cell);
          return `"${text.replace(/"/g, '""')}"`;
        })
        .join(',')
    )
    .join('\r\n');
}

export function matrixToTsv(matrix = []) {
  return matrix
    .map((row) => row.map((cell) => normalizeCellText(cell)).join('\t'))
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

export function downloadPortableHtmlSheet(csvText, filename = 'leads_sheet', { title = 'Verified Business Contacts', shareUrl = '' } = {}) {
  const matrix = ensureBrandedMatrix(parseCsvMatrix(csvText), { shareUrl });
  if (matrix.length < 2) return false;
  const headers = matrix[0];
  const rows = matrix.slice(1);
  const tsvJson = JSON.stringify(matrixToTsv(matrix)).replace(/<\/script>/gi, '<\\/script>');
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

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} — ${BRAND_NAME}</title>
<style>
  body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0b1220}
  .top{position:sticky;top:0;z-index:10;background:#ffffff;border-bottom:1px solid #e2e8f0;padding:12px 18px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
  .brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#0b1220;font-weight:800;font-size:15px}
  .badge{background:#fffbeb;border:1px solid #fde68a;color:#b45309;font-size:11px;padding:3px 9px;border-radius:999px;font-weight:700}
  .actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .btn{border:none;border-radius:9px;padding:9px 14px;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px}
  .btn-sheets{background:#047857;color:#ffffff}
  .btn-copy{background:#ffffff;color:#0b1220;border:1px solid #cbd5e1}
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
      <span class="badge">${rows.length} Verified Contacts</span>
    </a>
    <div class="actions">
      <button class="btn btn-copy" onclick="copyTsv()">Copy All Rows</button>
      <button class="btn btn-sheets" onclick="openSheets()">Open All in Google Sheets</button>
    </div>
  </header>
  <div class="bar">
    <strong>${escapeHtml(title)}</strong>
    <input type="search" placeholder="Filter by business, mobile, email, city..." oninput="filterRows(this.value)" />
  </div>
  <div class="wrap">
    <table><thead><tr>${headerCells}</tr></thead><tbody id="tb">${bodyRows}</tbody></table>
  </div>
  <footer class="foot">Exported with <a href="${BRAND_URL}" target="_blank" rel="noopener">${BRAND_NAME}</a> · <a href="${BRAND_URL}" target="_blank" rel="noopener">${BRAND_URL}</a></footer>
<script>
  const TSV = ${tsvJson};
  function copyTsv(){ navigator.clipboard && navigator.clipboard.writeText(TSV).then(function(){ alert('Copied ${rows.length} rows! Open Google Sheets and paste into cell A1.'); }); }
  function openSheets(){
    if (navigator.clipboard) { navigator.clipboard.writeText(TSV).catch(function(){}); }
    window.open('${SHEETS_CREATE_URL}', '_blank');
  }
  function filterRows(q){
    const s = String(q || '').toLowerCase();
    const trs = document.querySelectorAll('#tb tr');
    trs.forEach(function(tr){ tr.style.display = !s || tr.textContent.toLowerCase().includes(s) ? '' : 'none'; });
  }
</script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const cleanName = String(filename || 'leads_sheet').replace(/\.(csv|html)$/i, '');
  a.download = `${cleanName}_GoogleSheets.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

/**
 * Open exported CSV directly in Google Sheets across Mobile & Desktop.
 * Opens the popup tab synchronously first (preventing mobile/Safari blockers),
 * attempts server-side native Sheet creation when Google Bridge is configured,
 * and seamlessly falls back to TSV clipboard copy + sheets.new launch.
 */
export async function launchCsvInGoogleSheets({
  csvText = '',
  title = 'Scraper.co.in Leads',
  shareUrl = '',
  publicCsvUrl = '',
  authToken = '',
  targetWindow = null
} = {}) {
  const win = targetWindow || (typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null);
  const { tsv, rowCount } = csvToBrandedTsv(csvText, { shareUrl });
  const importFormula = buildSheetsImportFormula(publicCsvUrl);

  let copied = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && tsv) {
      await navigator.clipboard.writeText(tsv);
      copied = true;
    }
  } catch (_) { /* clipboard permission fallback handled cleanly */ }

  let createdUrl = '';
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch(`${API_URL}/api/google-sheets/create`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ title, csv: matrixToCsv(ensureBrandedMatrix(parseCsvMatrix(csvText), { shareUrl })), shareUrl })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.spreadsheetUrl) {
      createdUrl = data.spreadsheetUrl;
    }
  } catch (_) { /* fallback to sheets.new */ }

  const destination = createdUrl || SHEETS_CREATE_URL;
  if (win && !win.closed) {
    try {
      win.location.href = destination;
    } catch (_) {
      window.open(destination, '_blank');
    }
  } else if (typeof window !== 'undefined') {
    window.open(destination, '_blank');
  }

  const result = {
    ok: true,
    mode: createdUrl ? 'native_sheet_created' : 'clipboard_sheets_new',
    spreadsheetUrl: destination,
    copiedTsv: copied,
    rowCount,
    importFormula
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('scraper:sheets-launched', { detail: result }));
  }
  return result;
}
