import React, { useId } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import useIsMobileViewport from '../hooks/useIsMobileViewport';

/**
 * shared/ui/HeroBrandLockup.jsx
 * Synchronized animated hero lockup using the exact BrandLogo 24K Gold S-Pin artwork
 * and Scraper.co.in gradient wordmark inside a floating 3D liquid glass emblem.
 */
export default function HeroBrandLockup({ onClick }) {
  const reactId = useId().replace(/:/g, '');
  const reduceMotion = useReducedMotion();
  const isMobile = useIsMobileViewport(767);
  const iconSize = isMobile ? 42 : 52;

  const bodyId = `hero-pinbody-${reactId}`;
  const sheenId = `hero-pinsheen-${reactId}`;
  const vignetteId = `hero-pinvig-${reactId}`;
  const shadowId = `hero-pinshadow-${reactId}`;
  const clipId = `hero-pinclip-${reactId}`;

  return (
    <motion.div
      onClick={onClick}
      initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.96 }}
      animate={reduceMotion ? undefined : { opacity: 1, y: 0, scale: 1 }}
      whileHover={reduceMotion ? undefined : { y: -2, scale: 1.02 }}
      whileTap={reduceMotion ? undefined : { scale: 0.98 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="lp-glass-pill-3d"
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        gap: isMobile ? 10 : 14,
        padding: isMobile ? '9px 16px 9px 12px' : '11px 22px 11px 14px',
        borderRadius: 999,
        border: '1.5px solid rgba(217, 119, 6, 0.36)',
        marginBottom: 14,
        cursor: onClick ? 'pointer' : 'default',
        userSelect: 'none',
        overflow: 'hidden'
      }}
      aria-label="Scraper.co.in"
    >
      {/* Floating Pin Orb with synchronized pulse ring */}
      <motion.div
        animate={reduceMotion ? undefined : { y: [0, -2.5, 0], rotate: [0, -1.5, 1.5, 0] }}
        transition={reduceMotion ? undefined : { duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0
        }}
      >
        {!reduceMotion && (
          <motion.span
            aria-hidden="true"
            animate={{ scale: [0.95, 1.22, 0.95], opacity: [0.45, 0.12, 0.45] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            style={{
              position: 'absolute',
              inset: -5,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(245,158,11,0.42) 0%, transparent 70%)',
              pointerEvents: 'none'
            }}
          />
        )}
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ display: 'inline-block', position: 'relative', zIndex: 1 }}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={bodyId} x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor="#FDE68A" />
              <stop offset="25%" stopColor="#F59E0B" />
              <stop offset="65%" stopColor="#D97706" />
              <stop offset="100%" stopColor="#92400E" />
            </linearGradient>
            <linearGradient id={sheenId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <radialGradient id={vignetteId} cx="62%" cy="40%" r="70%">
              <stop offset="58%" stopColor="#78350F" stopOpacity="0" />
              <stop offset="100%" stopColor="#78350F" stopOpacity="0.32" />
            </radialGradient>
            <filter id={shadowId} x="-28%" y="-22%" width="156%" height="156%" filterUnits="userSpaceOnUse">
              <feDropShadow dx="0" dy="2.8" stdDeviation="3.2" floodColor="#78350F" floodOpacity="0.45" />
              <feDropShadow dx="0" dy="1" stdDeviation="1.1" floodColor="#451A03" floodOpacity="0.35" />
            </filter>
            <clipPath id={clipId}>
              <path d="M32 4.4C19.5 4.4 9.3 14.6 9.3 27.1C9.3 39 20.3 49.4 32 60.6C43.7 49.4 54.7 39 54.7 27.1C54.7 14.6 44.5 4.4 32 4.4Z" />
            </clipPath>
          </defs>
          <path
            d="M32 4.4C19.5 4.4 9.3 14.6 9.3 27.1C9.3 39 20.3 49.4 32 60.6C43.7 49.4 54.7 39 54.7 27.1C54.7 14.6 44.5 4.4 32 4.4Z"
            fill={`url(#${bodyId})`}
            stroke="#78350F"
            strokeWidth="1.3"
            filter={`url(#${shadowId})`}
          />
          <g clipPath={`url(#${clipId})`}>
            <ellipse cx="22.5" cy="12.5" rx="14" ry="8" fill={`url(#${sheenId})`} opacity="0.78" />
            <path d="M12.4 27.5C12.6 19.4 17.6 12.8 25.4 10.2" fill="none" stroke="#FEF3C7" strokeWidth="1.7" strokeLinecap="round" opacity="0.68" />
            <rect x="0" y="0" width="64" height="64" fill={`url(#${vignetteId})`} />
          </g>
          <path
            d="M39.8 19.4C38.4 16.8 35.6 15.6 32 15.6C27.1 15.6 23.8 18 23.8 21.4C23.8 25 27 26.4 32 27.4C37 28.4 40.4 29.9 40.4 33.4C40.4 37 36.9 39.4 32 39.4C28.1 39.4 25.1 38 23.6 35.4"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="5.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </motion.div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.08, position: 'relative', zIndex: 1 }}>
        <span
          style={{
            fontFamily: '"Inter Tight", "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif',
            fontWeight: 850,
            fontSize: isMobile ? 22 : 28,
            letterSpacing: '-0.038em',
            color: '#0B1220',
            display: 'inline-flex',
            alignItems: 'baseline',
            whiteSpace: 'nowrap'
          }}
        >
          <span>Scraper</span>
          <span
            style={{
              background: 'linear-gradient(125deg, #92400E 0%, #D97706 42%, #F59E0B 76%, #FBBF24 100%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              fontWeight: 850,
              letterSpacing: '-0.02em',
              marginLeft: 1
            }}
          >
            .co.in
          </span>
        </span>
        <span
          style={{
            fontSize: isMobile ? 9 : 10,
            fontWeight: 800,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: '#64748b',
            marginTop: 3
          }}
        >
          Sovereign Lead Radar
        </span>
      </div>
    </motion.div>
  );
}
