import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const DISMISS_KEY = 'scraper.offer-popup.dismissed.v1';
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

export default function OfferPopup() {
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

  const buttonVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 },
  };

  const cardVariants = {
    hidden: { opacity: 0, scale: 0.95 },
    visible: { opacity: 1, scale: 1 },
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offer-popup-title"
      initial="hidden"
      animate="visible"
      variants={cardVariants}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'grid',
        placeItems: 'center',
        background: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(6px)',
      }}
    >
      <motion.div
        style={{
          width: 'min(480px, 100%)',
          background: '#ffffff',
          borderRadius: 26,
          padding: 32,
          boxShadow: '0 32px 80px -20px rgba(15, 23, 42, 0.38)',
          color: '#0f172a',
        }}
        variants={cardVariants}
        transition={{ type: 'spring', stiffness: 250, damping: 20 }}
      >
        <motion.div
          variants={buttonVariants}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, marginBottom: 28 }}
        >
          <div>
            <h2 id="offer-popup-title" style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>
              15 days free + 5 Client scrapes
            </h2>
            <p style={{ margin: '8px 0 0', color: '#64748b', lineHeight: 1.5 }}>
              Your Starter trial includes 5 Client searches and 2 bounded Master samples. Upgrade plans stay unchanged.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            style={{
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: '#64748b',
              fontSize: 18,
            }}
          >
            <X size={24} />
          </button>
        </motion.div>

        <ul style={{ margin: '0 0 24px', paddingLeft: 20, color: '#334155', lineHeight: 1.7 }}>
          <li>15‑day free Starter trial</li>
          <li>5 Client searches total</li>
          <li>2 bounded Master sample searches</li>
          <li>Hourly, Pro and Enterprise remain available on request</li>
        </ul>

        <motion.div
          variants={buttonVariants}
          style={{
            display: 'flex',
            gap: 14,
            justifyContent: 'center',
          }}
        >
          <motion.button
            type="button"
            onClick={() => { close(); navigate('/pricing'); }}
            style={{
              minHeight: 46,
              padding: '0 20px',
              borderRadius: 12,
              border: 'none',
              background: '#d97706',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: 15,
              cursor: 'pointer',
            }}
          >
            View plans
          </motion.button>
          <motion.button
            type="button"
            onClick={close}
            style={{
              minHeight: 46,
              padding: '0 20px',
              borderRadius: 12,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#0f172a',
              fontWeight: 700,
              fontSize: 15,
              cursor: 'pointer',
            }}
          >
            Continue
          </motion.button>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
