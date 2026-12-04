/**
 * shared/utils/googleSheetsLauncher.js
 * Universal Google Sheets auto-open engine (Mobile & Desktop) + Populated Sheet Viewer
 * + CSV/TSV/HTML formatters with consistent Scraper.co.in (https://scraper.co.in) branding.
 */

import { API_URL } from './apiConfig';
import {
  BRAND_NAME,
  BRAND_URL,
  SHEETS_CREATE_URL,
  parseCsvMatrix,
  normalizeCellText,
  ensureBrandedMatrix,
  matrixToCsv,
  matrixToTsv,
  csvToBrandedTsv,
  buildSheetsImportFormula,
  escapeHtml,
  buildPortableSheetHtml
} from './sheetHtmlBuilder';

export {
  BRAND_NAME,
  BRAND_URL,
  SHEETS_CREATE_URL,
  parseCsvMatrix,
  normalizeCellText,
  ensureBrandedMatrix,
  matrixToCsv,
  matrixToTsv,
  csvToBrandedTsv,
  buildSheetsImportFormula,
  escapeHtml,
  buildPortableSheetHtml
};

export const AUTO_SHEETS_STORAGE_KEY = 'scraper.autoOpenGoogleSheets.v1';
export const LAST_CSV_STORAGE_KEY = 'scraper.lastCsvExport.v1';

export function getAutoOpenGoogleSheets() {
  try {
    const raw = localStorage.getItem(AUTO_SHEETS_STORAGE_KEY);
    if (raw === null) return false;
    return raw === '1' || raw === 'true';
  } catch (_) {
    return false;
  }
}

export function setAutoOpenGoogleSheets(enabled) {
  try {
    localStorage.setItem(AUTO_SHEETS_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('scraper:sheets-pref-changed', { detail: { enabled: Boolean(enabled) } }));
  } catch (_) { /* storage unavailable */ }
  return Boolean(enabled);
}

export function saveLastCsvExport(csvText = '', title = 'leads_sheet') {
  try {
    if (!csvText || csvText.length > 1_500_000) return;
    localStorage.setItem(LAST_CSV_STORAGE_KEY, JSON.stringify({ title: String(title || 'leads_sheet'), csvText, updatedAt: Date.now() }));
  } catch (_) { /* storage quota optional */ }
}

export function loadLastCsvExport() {
  try {
    const raw = localStorage.getItem(LAST_CSV_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function downloadPortableHtmlSheet(csvText, filename = 'leads_sheet', { title = 'Verified Business Contacts', shareUrl = '', publicCsvUrl = '' } = {}) {
  const html = buildPortableSheetHtml(csvText, { title, shareUrl, publicCsvUrl });
  if (!html) return false;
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

export async function launchCsvInGoogleSheets({
  csvText = '',
  title = 'Scraper.co.in Leads',
  shareUrl = '',
  publicCsvUrl = '',
  authToken = '',
  targetWindow = null
} = {}) {
  const { tsv, rowCount, matrix } = csvToBrandedTsv(csvText, { shareUrl });
  if (rowCount < 1) {
    if (targetWindow && !targetWindow.closed) { try { targetWindow.close(); } catch (_) {} }
    return { ok: false, error: 'No rows available to export', rowCount: 0 };
  }
  saveLastCsvExport(matrixToCsv(matrix), title);

  let copied = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && tsv && (!targetWindow || document.hasFocus())) {
      await navigator.clipboard.writeText(tsv);
      copied = true;
    }
  } catch (_) { /* clipboard fallback handled cleanly inside sheet viewer */ }

  let createdUrl = '';
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch(`${API_URL}/api/google-sheets/create`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ title, csv: matrixToCsv(matrix), shareUrl })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.spreadsheetUrl) {
      createdUrl = data.spreadsheetUrl;
    }
  } catch (_) { /* fallback to populated sheet viewer */ }

  const importFormula = buildSheetsImportFormula(publicCsvUrl);
  let destination = createdUrl;
  let viewerBlobUrl = '';

  if (!destination) {
    // Never open a blank empty Google Sheet when no bridge URL exists; open our Populated Interactive Sheet Viewer
    const html = buildPortableSheetHtml(csvText, { title, shareUrl, publicCsvUrl });
    if (html && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      viewerBlobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8;' }));
      destination = viewerBlobUrl;
    }
  }

  const win = targetWindow || (destination && typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null);
  if (win && !win.closed && destination) {
    try { win.location.href = destination; } catch (_) { window.open(destination, '_blank'); }
  } else if (destination && typeof window !== 'undefined') {
    window.open(destination, '_blank');
  }

  const result = {
    ok: true,
    mode: createdUrl ? 'native_sheet_created' : 'populated_sheet_viewer',
    spreadsheetUrl: createdUrl || SHEETS_CREATE_URL,
    viewerUrl: viewerBlobUrl,
    copiedTsv: copied,
    rowCount,
    importFormula
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('scraper:sheets-launched', { detail: result }));
  }
  return result;
}
