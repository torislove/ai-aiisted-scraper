/**
 * shared/search/OmniSearchDropdown.jsx
 * Google-style autocomplete dropdown with prefix bolding, clean circle icons,
 * inline status tags, and fill-query (↖) action buttons for Desktop & Mobile.
 */

import React from 'react';
import { Search, MapPin, Clock, ArrowUpLeft, Globe2, Sparkles } from 'lucide-react';
import { FlagSphere } from '../ui/FlagChip';

function renderGoogleHighlightedText(text, typed) {
  const full = String(text || '');
  const q = String(typed || '').trim();
  if (!q || !full.toLowerCase().startsWith(q.toLowerCase())) {
    return <span style={{ fontWeight: 700 }}>{full}</span>;
  }
  const head = full.slice(0, q.length);
  const tail = full.slice(q.length);
  return (
    <>
      <span style={{ fontWeight: 500, color: '#475569' }}>{head}</span>
      <span style={{ fontWeight: 800, color: '#0f172a' }}>{tail}</span>
    </>
  );
}

export default function OmniSearchDropdown({
  items = [],
  typedQuery = '',
  selectedIdx = -1,
  isRecentMode = false,
  inlineSheet = false,
  headerLabel = 'Suggestions',
  country = 'IN',
  onSelect,
  onPopulate,
  onClearRecents
}) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const containerStyle = inlineSheet
    ? { overflow: 'hidden', borderRadius: 16 }
    : {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 'calc(100% + 6px)',
        overflow: 'hidden',
        zIndex: 60,
        boxShadow: 'var(--lp-shadow-3)',
        borderRadius: 18
      };

  return (
    <div className="lp-glass" style={containerStyle}>
      {(isRecentMode || headerLabel) && (
        <div
          style={{
            padding: '7px 14px',
            background: 'rgba(255, 251, 235, 0.72)',
            borderBottom: '1px solid rgba(217, 119, 6, 0.14)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 10.5,
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            color: '#92400e'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {isRecentMode ? <Clock size={12} /> : <Search size={12} />}
            {isRecentMode ? headerLabel : 'Google-Grade Instant Suggestions'}
          </span>
          {isRecentMode && onClearRecents && (
            <button
              type="button"
              onClick={onClearRecents}
              style={{ border: 'none', background: 'transparent', fontSize: 10.5, fontWeight: 700, color: '#64748b', cursor: 'pointer' }}
            >
              Clear
            </button>
          )}
        </div>
      )}

      <div className="no-scrollbar" style={{ maxHeight: inlineSheet ? 'none' : 'min(48vh, 340px)', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {items.map((s, idx) => {
          const active = idx === selectedIdx;
          const itemCountry = (s.country || country || 'IN').toUpperCase();
          const isTyped = s.type === 'typed' || s.isTypedQuery;
          const isCorrection = s.type === 'correction' || s.isCorrection;
          const isLocation = s.type === 'location' || s.type === 'district' || s.type === 'state';
          const isInstant = Boolean(s.cachedLeadCount > 0 || (s.badge && s.badge.includes('⚡')));
          const displayText = s.text || `${s.category} in ${s.city}`;

          return (
            <div
              key={`${displayText}-${s.subtitle || ''}-${idx}`}
              onClick={() => onSelect?.(s)}
              style={{
                padding: '10px 12px',
                minHeight: 48,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
                background: active ? '#fffbeb' : isCorrection ? 'rgba(254, 243, 199, 0.34)' : 'transparent',
                color: '#0f172a',
                borderBottom: idx === items.length - 1 ? 'none' : '1px solid rgba(15, 23, 42, 0.05)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 999,
                    background: isCorrection ? '#fef3c7' : isInstant ? '#ecfdf5' : isLocation ? '#f0f9ff' : '#f8fafc',
                    border: '1px solid rgba(15, 23, 42, 0.07)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  {isCorrection ? (
                    <Sparkles size={14} color="#d97706" />
                  ) : isInstant ? (
                    <Sparkles size={14} color="#059669" />
                  ) : s.type === 'recent' ? (
                    <Clock size={14} color="#64748b" />
                  ) : isLocation ? (
                    <MapPin size={14} color="#0284c7" />
                  ) : (
                    <Search size={14} color={isTyped ? '#0284c7' : '#d97706'} />
                  )}
                </span>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13.5, lineHeight: 1.3, color: active ? '#78350f' : '#0f172a', wordBreak: 'break-word' }}>
                    {isCorrection ? (
                      <>
                        <span style={{ color: '#b45309', fontWeight: 600, fontSize: 12 }}>Did you mean: </span>
                        <span style={{ fontWeight: 800, textDecoration: 'underline' }}>{displayText}</span>
                      </>
                    ) : (
                      renderGoogleHighlightedText(displayText, typedQuery)
                    )}
                  </div>
                  {s.subtitle && (
                    <div style={{ fontSize: 11, fontWeight: 600, color: isInstant ? '#047857' : '#64748b', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.subtitle}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {isInstant && (
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99, background: '#ecfdf5', color: '#047857', border: '1px solid rgba(5,150,105,0.28)' }}>
                    Instant
                  </span>
                )}
                {s.autoSwitchCountry && (
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 99, background: '#f0f9ff', color: '#0369a1', border: '1px solid rgba(2,132,199,0.24)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <Globe2 size={10} /> {itemCountry}
                  </span>
                )}
                <FlagSphere code={itemCountry} size={13} />
                {typeof onPopulate === 'function' && (
                  <button
                    type="button"
                    aria-label="Fill search input"
                    title="Populate search bar"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPopulate(s);
                    }}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 999,
                      border: 'none',
                      background: 'transparent',
                      color: '#64748b',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer'
                    }}
                  >
                    <ArrowUpLeft size={15} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
