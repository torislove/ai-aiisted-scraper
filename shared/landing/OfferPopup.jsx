import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';

const DISMISS_KEY = 'scraper.offer-popup.dismissed.v1';

export default function OfferPopup() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => {
      try {
        if (sessionStorage.getItem(DISMISS_KEY) === '1') return;
      } catch (_) {}
      setOpen(true);
    };
    const onAuthChanged = (event) => {
      if (event?.detail?.token) show();
    };
    window.addEventListener('scraper:auth-changed', onAuthChanged);
    return () => window.removeEventListener('scraper:auth-changed', onAuthChanged);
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
      aria-labelledby="offer-popup-title"
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', background: 'rgba(15, 23, 42, 0.45)', padding: 20 }}
    >
      <div style={{ width: 'min(460px, 100%)', background: '#ffffff', borderRadius: 20, padding: 24, boxShadow: '0 24px 60px -20px rgba(15,23,42,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h2 id="offer-popup-title" style={{ margin: 0, fontSize: 22 }}>15 days free + 5 Client scrapes</h2>
            <p style={{ margin: '8px 0 0', color: '#475569', lineHeight: 1.5 }}>
              Your Starter trial includes 5 Client searches and 2 bounded Master samples. Upgrade plans stay unchanged.
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close offer" style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>
        <ul style={{ margin: '16px 0', paddingLeft: 18, color: '#334155', lineHeight: 1.6 }}>
          <li>15-day free Starter trial</li>
          <li>5 Client searches total</li>
          <li>2 bounded Master sample searches</li>
          <li>Hourly, Pro and Enterprise remain available on request</li>
        </ul>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => { close(); navigate('/pricing'); }}
            style={{ minHeight: 42, padding: '0 16px', borderRadius: 10, border: 'none', background: '#d97706', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}
          >
            View plans
          </button>
          <button
            type="button"
            onClick={close}
            style={{ minHeight: 42, padding: '0 16px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 700, cursor: 'pointer' }}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
