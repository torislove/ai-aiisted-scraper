/**
 * shared/ui/GoogleSheetsToastHost.jsx
 * Non-blocking feedback bar shown when a CSV download auto-launches Google Sheets.
 */

import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, ExternalLink, Copy, X, Check } from 'lucide-react';
import { BRAND_NAME, BRAND_URL } from '../utils/googleSheetsLauncher';

export default function GoogleSheetsToastHost() {
  const [eventData, setEventData] = useState(null);
  const [copiedFormula, setCopiedFormula] = useState(false);

  useEffect(() => {
    let timer = null;
    const onLaunched = (ev) => {
      setEventData(ev?.detail || { ok: true });
      setCopiedFormula(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setEventData(null), 9500);
    };
    window.addEventListener('scraper:sheets-launched', onLaunched);
    return () => {
      window.removeEventListener('scraper:sheets-launched', onLaunched);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!eventData) return null;

  const isNative = eventData.mode === 'native_sheet_created' || eventData.mode === 'apps_script_bridge';
  const targetOpenUrl = eventData.viewerUrl || eventData.spreadsheetUrl;

  const copyFormula = () => {
    if (!eventData.importFormula || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(eventData.importFormula).then(() => setCopiedFormula(true)).catch(() => {});
  };

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 18,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 95,
        width: 'min(580px, calc(100vw - 24px))',
        padding: '11px 14px',
        borderRadius: 14,
        background: '#0b1220',
        color: '#ffffff',
        border: '1px solid #334155',
        boxShadow: '0 18px 40px -12px rgba(11, 18, 32, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        flexWrap: 'wrap'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
        <div style={{ width: 32, height: 32, borderRadius: 9, background: '#047857', color: '#ffffff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <FileSpreadsheet size={16} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 800 }}>
            {isNative
              ? 'Styled Google Sheet Created & Opened!'
              : `Sheet Viewer Opened (${eventData.rowCount || 0} leads loaded)`}
          </div>
          <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 1 }}>
            {isNative
              ? `Branded by ${BRAND_NAME}`
              : 'All rows loaded in Sheet Viewer — click "Copy & Open Google Sheets" there and press Ctrl+V in cell A1.'}
            {' · '}
            <a href={BRAND_URL} target="_blank" rel="noreferrer" style={{ color: '#fbbf24', textDecoration: 'underline', fontWeight: 700 }}>
              {BRAND_NAME}
            </a>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        {eventData.importFormula && (
          <button
            type="button"
            onClick={copyFormula}
            style={{
              height: 30,
              padding: '0 9px',
              borderRadius: 8,
              border: '1px solid #475569',
              background: '#1e293b',
              color: '#f8fafc',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4
            }}
          >
            {copiedFormula ? <Check size={12} /> : <Copy size={12} />}
            {copiedFormula ? 'Copied' : '=IMPORTDATA'}
          </button>
        )}
        {targetOpenUrl && (
          <a
            href={targetOpenUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 8,
              background: '#059669',
              color: '#ffffff',
              fontSize: 11,
              fontWeight: 700,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4
            }}
          >
            <ExternalLink size={12} /> Open
          </a>
        )}
        <button
          type="button"
          onClick={() => setEventData(null)}
          aria-label="Close Google Sheets notification"
          style={{ width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
