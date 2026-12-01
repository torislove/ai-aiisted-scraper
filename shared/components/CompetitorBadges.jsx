import React from 'react';

const BRAND_SPECS = {
  scraper: {
    name: 'Scraper.co.in',
    bg: 'linear-gradient(135deg, #059669, #10b981)',
    fg: '#ffffff',
    ring: 'rgba(16,185,129,0.45)',
    glyph: (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2L4 6v6c0 5.5 3.4 9.5 8 10.8 4.6-1.3 8-5.3 8-10.8V6l-8-4z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    )
  },
  apollo: {
    name: 'Apollo.io',
    bg: 'linear-gradient(135deg, #facc15, #eab308)',
    fg: '#0f172a',
    ring: 'rgba(234,179,8,0.35)',
    glyph: (
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 4L4.5 20h3.6l1.5-3.4h4.8L15.9 20h3.6L12 4z" />
        <path d="M10.8 13.2L12 10.3l1.2 2.9" />
      </svg>
    )
  },
  outscraper: {
    name: 'Outscraper',
    bg: 'linear-gradient(135deg, #0284c7, #0ea5e9)',
    fg: '#ffffff',
    ring: 'rgba(14,165,233,0.35)',
    glyph: (
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="11" r="7" />
        <path d="M12 8v6M9 11h6" />
      </svg>
    )
  },
  apify: {
    name: 'Apify',
    bg: 'linear-gradient(135deg, #0d9488, #14b8a6)',
    fg: '#ffffff',
    ring: 'rgba(20,184,166,0.35)',
    glyph: (
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 3 21 8 18 19 6 19 3 8 12 3" />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      </svg>
    )
  },
  phantombuster: {
    name: 'PhantomBuster',
    bg: 'linear-gradient(135deg, #f97316, #ea580c)',
    fg: '#ffffff',
    ring: 'rgba(249,115,22,0.35)',
    glyph: (
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 19v-7a6 6 0 1112 0v7l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 19z" />
        <circle cx="10" cy="11" r="1" fill="currentColor" />
        <circle cx="14" cy="11" r="1" fill="currentColor" />
      </svg>
    )
  },
  instantdata: {
    name: 'Instant Data',
    bg: 'linear-gradient(135deg, #475569, #334155)',
    fg: '#ffffff',
    ring: 'rgba(100,116,139,0.35)',
    glyph: (
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M4 10h16M10 4v16" />
      </svg>
    )
  }
};

export function CompetitorBadge({ brand = 'scraper', size = 34, showLabel = true, compact = false }) {
  const spec = BRAND_SPECS[brand] || BRAND_SPECS.scraper;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: compact ? 7 : 9 }}>
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.3),
          background: spec.bg,
          color: spec.fg,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: `0 6px 18px -6px ${spec.ring}`,
          flexShrink: 0
        }}
      >
        {spec.glyph}
      </span>
      {showLabel && (
        <span style={{ fontWeight: 850, fontSize: compact ? 12.5 : 14, letterSpacing: '-0.01em' }}>
          {spec.name}
        </span>
      )}
    </span>
  );
}

export const COMPETITOR_LIST = ['apollo', 'outscraper', 'apify', 'phantombuster', 'instantdata'];
