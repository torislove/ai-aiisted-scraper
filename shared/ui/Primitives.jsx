import React from 'react';

const TONE_MAP = {
  gold: { bg: '#fffbeb', color: '#92400e', border: '#f3d9a4' },
  sapphire: { bg: '#f0f9ff', color: '#0369a1', border: '#bae6fd' },
  emerald: { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' },
  rose: { bg: '#fff1f2', color: '#be123c', border: '#fecdd3' },
  neutral: { bg: '#f7f9fc', color: '#334155', border: '#e6eaf0' }
};

export function IntentPill({ icon: Icon, children, tone = 'gold', onClick, active = true }) {
  const t = TONE_MAP[tone] || TONE_MAP.gold;
  const Comp = onClick ? 'button' : 'span';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className="lp-intent-pill"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 24,
        padding: '0 8px',
        borderRadius: 6,
        fontSize: 11,
        fontWeight: 600,
        fontFamily: 'var(--lp-font-sans)',
        background: active ? t.bg : '#ffffff',
        color: active ? t.color : '#64748b',
        border: `1px solid ${active ? t.border : '#e6eaf0'}`,
        cursor: onClick ? 'pointer' : 'default',
        opacity: active ? 1 : 0.72,
        whiteSpace: 'nowrap',
        transition: 'background 90ms ease, border-color 90ms ease, opacity 90ms ease'
      }}
    >
      {Icon && <Icon size={11} aria-hidden="true" />}
      <span>{children}</span>
    </Comp>
  );
}

export function LiveBadge({ status = 'live', label }) {
  const isLive = status === 'live' || status === 'open';
  const isConnecting = status === 'connecting';
  const dot = isLive ? '#059669' : isConnecting ? '#d97706' : '#e11d48';
  const bg = isLive ? '#ecfdf5' : isConnecting ? '#fffbeb' : '#fff1f2';
  const fg = isLive ? '#047857' : isConnecting ? '#92400e' : '#be123c';
  const text = label || (isLive ? 'LIVE' : isConnecting ? 'CONNECTING' : 'OFFLINE');

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 9px',
        borderRadius: 999,
        fontSize: 10.5,
        fontWeight: 700,
        letterSpacing: '0.04em',
        background: bg,
        color: fg,
        border: `1px solid ${dot}33`
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: dot,
          boxShadow: isLive ? '0 0 0 3px rgba(5, 150, 105, 0.16)' : 'none'
        }}
      />
      <span>{text}</span>
    </span>
  );
}

export function Skeleton({ width = '100%', height = 18, radius = 8, className = '' }) {
  return (
    <span
      className={`lp-shimmer ${className}`}
      aria-hidden="true"
      style={{ display: 'inline-block', width, height, borderRadius: radius }}
    />
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="lp-empty-state" style={{ padding: '32px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      {Icon && (
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: '#f7f9fc',
            border: '1px solid #e6eaf0',
            color: '#64748b',
            display: 'grid',
            placeItems: 'center'
          }}
        >
          <Icon size={20} />
        </div>
      )}
      <div style={{ fontSize: 14, fontWeight: 650, color: 'var(--lp-ink)' }}>{title}</div>
      {description && (
        <div style={{ fontSize: 12.5, color: 'var(--lp-ink-3)', maxWidth: 380, lineHeight: 1.5 }}>{description}</div>
      )}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  );
}
