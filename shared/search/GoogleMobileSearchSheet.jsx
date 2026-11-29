import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Search, X, Play, Sparkles } from 'lucide-react';
import OmniCountryPicker from './OmniCountryPicker';
import LiquidButton from '../ui/LiquidButton';

const QUICK_STARTERS = [
  { label: 'Photographers in Dallas', cc: 'US', q: 'photographers', c: 'Dallas' },
  { label: 'Business Schools in Hyderabad', cc: 'IN', q: 'business schools', c: 'Hyderabad' },
  { label: 'Solicitors in London', cc: 'GB', q: 'solicitors', c: 'London' },
  { label: 'Dental Implants in Sydney', cc: 'AU', q: 'dental implants', c: 'Sydney' },
  { label: 'Real Estate in Dubai', cc: 'AE', q: 'real estate', c: 'Dubai' }
];

export default function GoogleMobileSearchSheet({
  isOpen,
  onClose,
  country,
  setCountry,
  rawInput,
  onChangeInput,
  onClear,
  onSubmit,
  onQuickPick,
  hasDropdownItems = false,
  placeholder,
  ctaLabel = 'Search',
  scanning = false,
  inputRef,
  children
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = setTimeout(() => inputRef?.current?.focus(), 60);
    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose, inputRef]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mobile Search"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        paddingTop: 'env(safe-area-inset-top)',
        background: 'rgba(250, 249, 246, 0.99)',
        backdropFilter: 'blur(26px) saturate(185%)',
        WebkitBackdropFilter: 'blur(26px) saturate(185%)',
        display: 'flex',
        flexDirection: 'column',
        height: '100dvh'
      }}
    >
      {/* Top Search Bar pinned above keyboard & above sticky headers */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '10px 12px',
          background: '#ffffff',
          borderBottom: '1px solid rgba(217, 119, 6, 0.24)',
          boxShadow: '0 4px 16px -6px rgba(15, 23, 42, 0.08)',
          flexShrink: 0
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Back"
          style={{
            width: 38,
            height: 38,
            borderRadius: 999,
            border: '1px solid rgba(15, 23, 42, 0.1)',
            background: '#f8fafc',
            color: '#334155',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            cursor: 'pointer'
          }}
        >
          <ArrowLeft size={18} />
        </button>

        <OmniCountryPicker country={country} setCountry={setCountry} disabled={scanning} />

        <div style={{ flex: 1, display: 'flex', alignItems: 'center', minWidth: 0, background: '#f8fafc', borderRadius: 999, padding: '6px 12px', border: '1px solid rgba(217, 119, 6, 0.34)' }}>
          <Search size={15} color="#d97706" style={{ flexShrink: 0, marginRight: 7 }} />
          <input
            ref={inputRef}
            type="text"
            value={rawInput}
            onChange={(e) => onChangeInput?.(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSubmit?.();
              }
            }}
            placeholder={placeholder}
            aria-label="Search category and location"
            style={{
              width: '100%',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 16,
              fontWeight: 600,
              color: '#0f172a'
            }}
          />
          {rawInput && (
            <button
              type="button"
              onClick={onClear}
              aria-label="Clear search"
              style={{ border: 'none', background: 'transparent', color: '#64748b', padding: 4, display: 'inline-flex', cursor: 'pointer' }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Live Scrollable Suggestions Body */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '10px 12px 16px' }}>
        {children}

        {!hasDropdownItems && (
          <div className="lp-glass" style={{ padding: 14, borderRadius: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 800, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10 }}>
              <Sparkles size={13} color="#d97706" /> Popular Searches
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {QUICK_STARTERS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onQuickPick?.(item)}
                  style={{
                    minHeight: 44,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 12px',
                    borderRadius: 12,
                    border: '1px solid rgba(15, 23, 42, 0.07)',
                    background: '#ffffff',
                    color: '#0f172a',
                    fontSize: 13.5,
                    fontWeight: 700,
                    textAlign: 'left',
                    cursor: 'pointer'
                  }}
                >
                  <Search size={14} color="#d97706" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom Search Action */}
      <div style={{ padding: '10px 12px 14px', background: 'rgba(255, 255, 255, 0.96)', borderTop: '1px solid rgba(217, 119, 6, 0.18)', flexShrink: 0 }}>
        <LiquidButton
          variant="gold"
          size="md"
          icon={Play}
          onClick={onSubmit}
          style={{ width: '100%', minHeight: 46, justifyContent: 'center' }}
        >
          {ctaLabel}
        </LiquidButton>
      </div>
    </div>,
    document.body
  );
}
