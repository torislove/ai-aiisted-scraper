import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Upload, Download, Search, ExternalLink } from 'lucide-react';
import SingleScreenShell from '../ui/SingleScreenShell';
import {
  BRAND_NAME,
  BRAND_URL,
  parseCsvMatrix,
  ensureBrandedMatrix,
  matrixToCsv,
  downloadPortableHtmlSheet,
  launchCsvInGoogleSheets,
  loadLastCsvExport
} from '../utils/googleSheetsLauncher';

export default function CsvQuickViewerPage() {
  const [title, setTitle] = useState('Open CSV in Google Sheets');
  const [matrix, setMatrix] = useState([]);
  const [rawCsv, setRawCsv] = useState('');
  const [filter, setFilter] = useState('');

  const loadCsvContent = (text, name = 'leads.csv', autoLaunch = false) => {
    const cleanName = String(name || 'leads.csv').replace(/\.csv$/i, '');
    const parsed = ensureBrandedMatrix(parseCsvMatrix(text));
    const brandedCsv = matrixToCsv(parsed);
    setTitle(cleanName);
    setMatrix(parsed);
    setRawCsv(brandedCsv);
    if (autoLaunch && parsed.length > 1) {
      void launchCsvInGoogleSheets({ csvText: brandedCsv, title: cleanName });
    }
  };

  useEffect(() => {
    const cached = loadLastCsvExport();
    if (cached?.csvText && !matrix.length) {
      loadCsvContent(cached.csvText, cached.title || 'leads.csv', false);
    }
    if (typeof window === 'undefined' || !('launchQueue' in window)) return;
    try {
      window.launchQueue.setConsumer(async (launchParams) => {
        const files = launchParams?.files;
        if (!Array.isArray(files) || !files.length) return;
        const fileHandle = files[0];
        const file = await fileHandle.getFile();
        const text = await file.text();
        loadCsvContent(text, file.name, true);
      });
    } catch (_) { /* launchQueue optional */ }
  }, []);

  const handleFilePick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    loadCsvContent(text, file.name, false);
  };

  const headers = matrix[0] || [];
  const rows = matrix.slice(1).filter((r) => {
    const q = filter.trim().toLowerCase();
    return !q || r.join(' ').toLowerCase().includes(q);
  });

  return (
    <SingleScreenShell
      title={title}
      subtitle={`Open any CSV directly inside Google Sheets on Mobile & Desktop · ${BRAND_NAME}`}
      badge={matrix.length > 1 ? `${matrix.length - 1} rows ready` : 'PWA CSV Opener'}
      headerRight={rawCsv && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void launchCsvInGoogleSheets({ csvText: rawCsv, title })}
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 9,
              border: 'none',
              background: '#047857',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <FileSpreadsheet size={14} /> Open in Google Sheets
          </button>
          <button
            type="button"
            onClick={() => downloadPortableHtmlSheet(rawCsv, title, { title })}
            style={{ height: 36, padding: '0 12px', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0b1220', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
          >
            <ExternalLink size={13} /> Sheet HTML
          </button>
        </div>
      )}
    >
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {!matrix.length ? (
          <label
            htmlFor="csv-quick-upload"
            style={{
              flex: 1,
              minHeight: 260,
              borderRadius: 16,
              border: '2px dashed #cbd5e1',
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              cursor: 'pointer',
              padding: 24,
              textAlign: 'center'
            }}
          >
            <div style={{ width: 48, height: 48, borderRadius: 14, background: '#ecfdf5', color: '#047857', display: 'grid', placeItems: 'center' }}>
              <Upload size={22} />
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#0b1220' }}>Drop any `.csv` file here or tap to select</div>
            <div style={{ fontSize: 12.5, color: '#64748b', maxWidth: 460 }}>
              Automatically adds clean <strong>{BRAND_NAME}</strong> headers and opens all leads in Google Sheets on Android, iPhone, Windows, or Mac.
            </div>
            <input id="csv-quick-upload" type="file" accept=".csv,text/csv" onChange={handleFilePick} style={{ display: 'none' }} />
          </label>
        ) : (
          <div style={{ flex: 1, minHeight: 0, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 240px', maxWidth: 420, border: '1px solid #cbd5e1', borderRadius: 8, padding: '0 10px', height: 34 }}>
                <Search size={13} color="#64748b" />
                <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter rows…" style={{ border: 'none', outline: 'none', fontSize: 12.5, flex: 1 }} />
              </div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#0369a1', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Download size={12} /> Load Another CSV
                <input type="file" accept=".csv,text/csv" onChange={handleFilePick} style={{ display: 'none' }} />
              </label>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 5 }}>
                  <tr>{headers.map((h, i) => <th key={i} style={{ textAlign: 'left', padding: '9px 12px', fontSize: 11, whiteSpace: 'nowrap' }}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.slice(0, 300).map((r, ri) => (
                    <tr key={ri} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      {headers.map((_, ci) => <td key={ci} style={{ padding: '8px 12px', fontSize: 12, whiteSpace: 'nowrap' }}>{r[ci] || ''}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ padding: '8px 14px', borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#64748b' }}>
              <span>{rows.length} rows · <strong style={{ color: '#0b1220' }}>{BRAND_NAME}</strong></span>
              <a href={BRAND_URL} target="_blank" rel="noreferrer" style={{ color: '#b45309', fontWeight: 750, textDecoration: 'none' }}>{BRAND_URL}</a>
            </div>
          </div>
        )}
      </div>
    </SingleScreenShell>
  );
}
