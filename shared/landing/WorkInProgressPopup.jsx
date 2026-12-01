import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';

const DISMISS_KEY = 'scraper.wip-popup.dismissed.v1';
const SESSION_KEY = 'scraper.session.v1';

function hasSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed?.token);
  } catch (_) {
    return false;
  }
}

export default function WorkInProgressPopup() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (hasSession()) return;
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === '1') return;
    } catch (_) {}
    setOpen(true);
  }, []);

  const close = () => {
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch (_) {}
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wip-popup-title"
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', background: 'rgba(15, 23, 42, 0.5)', padding: 20 }}
    >
      <div style={{ width: 'min(520px, 100%)', background: '#ffffff', borderRadius: 20, padding: 26, boxShadow: '0 24px 60px -20px rgba(15,23,42,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <span style={{ display: 'inline-block', padding: '4px 10px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontSize: 11, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              Work in progress
            </span>
            <h2 id="wip-popup-title" style={{ margin: '12px 0 0', fontSize: 22 }}>We’re improving the platform.</h2>
            <p style={{ margin: '8px 0 0', color: '#475569', lineHeight: 1.55 }}>
              Some features are still being rolled out. You can keep searching and exploring while we finish them.
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close work-in-progress notice" style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        <ul style={{ margin: '16px 0', paddingLeft: 18, color: '#334155', lineHeight: 1.6 }}>
          <li><strong>Browser extension:</strong> install and detection prompts are being improved.</li>
          <li><strong>Scraping:</strong> job startup and progress reporting are being stabilised.</li>
          <li><strong>Pricing and plans:</strong> Starter trial, Hourly, Pro and Enterprise details are being finalised.</li>
          <li><strong>Search and SEO:</strong> more market and category pages are being prepared.</li>
        </ul>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={close}
            style={{ minHeight: 42, padding: '0 16px', borderRadius: 10, border: 'none', background: '#0f172a', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}
          >
            Continue browsing
          </button>
          <button
            type="button"
            onClick={() => { close(); navigate('/login'); }}
            style={{ minHeight: 42, padding: '0 16px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 700, cursor: 'pointer' }}
          >
            Sign in
          </button>
        </div>
      </div>
    </div>
  );
}
