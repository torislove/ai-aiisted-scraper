import React, { useEffect, useRef, useState } from 'react';

const TONES = {
  gold: { bg: '#fffbeb', color: '#b45309', ring: '#f3d9a4' },
  emerald: { bg: '#ecfdf5', color: '#047857', ring: '#a7f3d0' },
  sapphire: { bg: '#f0f9ff', color: '#0369a1', ring: '#bae6fd' },
  rose: { bg: '#fff1f2', color: '#be123c', ring: '#fecdd3' }
};

function useAnimatedNumber(target) {
  const isNumeric = typeof target === 'number' && Number.isFinite(target);
  const [display, setDisplay] = useState(isNumeric ? target : 0);
  const prevRef = useRef(isNumeric ? target : 0);

  useEffect(() => {
    if (!isNumeric) return undefined;
    const start = prevRef.current;
    const end = target;
    if (start === end) {
      setDisplay(end);
      return undefined;
    }
    const startTime = performance.now();
    const duration = 260;
    let rafId;
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(start + (end - start) * eased);
      setDisplay(start >= 0 && end >= 0 ? Math.max(0, next) : next);
      if (t < 1) rafId = requestAnimationFrame(step);
      else prevRef.current = end;
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, isNumeric]);

  return isNumeric ? display.toLocaleString() : String(target ?? '');
}

export default function StatTile({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'gold',
  pulse = false,
  onClick
}) {
  const t = TONES[tone] || TONES.gold;
  const formatted = useAnimatedNumber(value);
  const Comp = onClick ? 'button' : 'div';

  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className="lp-stat-tile"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '12px 14px',
        borderRadius: 12,
        background: '#ffffff',
        border: '1px solid #e6eaf0',
        boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04)',
        textAlign: 'left',
        cursor: onClick ? 'pointer' : 'default',
        transition: 'border-color 120ms ease, box-shadow 120ms ease',
        minWidth: 0
      }}
    >
      {Icon && (
        <span
          aria-hidden="true"
          style={{
            position: 'relative',
            width: 36,
            height: 36,
            borderRadius: 10,
            background: t.bg,
            color: t.color,
            border: `1px solid ${t.ring}`,
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0
          }}
        >
          <Icon size={17} />
          {pulse && (
            <span
              style={{
                position: 'absolute',
                top: -2,
                right: -2,
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: '#059669',
                boxShadow: '0 0 0 3px rgba(5, 150, 105, 0.16)'
              }}
            />
          )}
        </span>
      )}

      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          className="lp-stat-tile-label"
          style={{
            fontSize: 10.5,
            fontWeight: 650,
            color: '#64748b',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            lineHeight: 1.25,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden'
          }}
        >
          {label}
        </div>
        <div className="lp-tabular lp-stat-tile-val" style={{ fontSize: 22, fontWeight: 700, color: '#0b1220', lineHeight: 1.25, letterSpacing: '-0.02em' }}>
          {formatted}
        </div>
        {sub && (
          <div className="lp-stat-tile-sub" style={{ fontSize: 11, fontWeight: 450, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {sub}
          </div>
        )}
      </div>
    </Comp>
  );
}
