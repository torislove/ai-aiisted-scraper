import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Lock, Sparkles, X } from 'lucide-react';

export function extractSweepErrorInfo(err, fallback = 'Failed to start sweep.') {
  const res = err?.response;
  const status = Number(res?.status || err?.status || 0);
  const data = res?.data && typeof res.data === 'object' ? res.data : {};
  const reason = String(data.reason || err?.upgradeReason || err?.reason || '');
  const upgradeRequired = Boolean(
    err?.upgradeRequired ||
    data.upgradeRequired ||
    status === 403 && (
      reason.includes('exhausted') ||
      reason.includes('expired') ||
      reason === 'upgrade_required' ||
      reason === 'device_trial_exhausted'
    )
  );
  const isSessionExpired = status === 401;
  let message = data.error || data.message || err?.message || fallback;
  if (isSessionExpired) {
    message = data.message || 'Your session expired. Please sign in again to continue.';
  } else if (status === 502 || status === 503 || status === 504) {
    message = 'Backend service is momentarily busy or restarting. Please retry in a few seconds.';
  } else if (!data.error && !data.message && status === 403) {
    message = 'Your free trial quota is exhausted. Upgrade to a plan or apply a promo code to continue.';
  }
  return { status, reason, upgradeRequired, isSessionExpired, message };
}

export default function PlanExhaustedBanner({ message, reason, onDismiss, isMaster = false }) {
  if (!message) return null;
  const isDeviceLocked = reason === 'device_trial_exhausted';
  return (
    <div
      role="alert"
      style={{
        margin: '10px 16px 4px',
        padding: '12px 16px',
        borderRadius: 12,
        background: 'linear-gradient(135deg, #fffbeb 0%, #fff7ed 100%)',
        border: '1px solid rgba(217, 119, 6, 0.35)',
        color: '#9a3412',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        boxShadow: '0 8px 24px -16px rgba(180, 83, 9, 0.35)'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220, flex: '1 1 280px' }}>
        <span style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          background: 'rgba(217, 119, 6, 0.14)',
          color: '#b45309',
          display: 'inline-grid',
          placeItems: 'center',
          flexShrink: 0
        }}>
          {isDeviceLocked ? <Lock size={15} /> : <Sparkles size={15} />}
        </span>
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#78350f' }}>
            {isDeviceLocked
              ? 'Free trial already claimed on this system'
              : `Free trial exhausted · ${isMaster ? 'Master Fleet' : 'Client Scraper'}`}
          </div>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#9a3412', marginTop: 2 }}>
            {message}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Link
          to="/pricing"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            borderRadius: 9,
            background: '#0f172a',
            color: '#ffffff',
            fontSize: 12.5,
            fontWeight: 700,
            textDecoration: 'none',
            whiteSpace: 'nowrap'
          }}
        >
          <span>Go with a Plan</span>
          <ArrowRight size={14} />
        </Link>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss upgrade notice"
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              border: '1px solid rgba(217, 119, 6, 0.25)',
              background: '#ffffff',
              color: '#9a3412',
              display: 'inline-grid',
              placeItems: 'center',
              cursor: 'pointer'
            }}
          >
            <X size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
