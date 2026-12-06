import React, { useId } from 'react';
import './heroBrand.css';

/**
 * shared/ui/HeroBrandLockup.jsx
 * Calm, enterprise hero lockup: brand pin + wordmark on a white hairline pill.
 * No infinite float or pulse loops.
 */
export default function HeroBrandLockup({ onClick, theme = 'light', iconOnly = false, compact = false }) {
  const reactId = useId().replace(/:/g, '');
  const bodyId = `hero-pinbody-${reactId}`;
  const sheenId = `hero-pinsheen-${reactId}`;
  const vignetteId = `hero-pinvig-${reactId}`;
  const shadowId = `hero-pinshadow-${reactId}`;
  const clipId = `hero-pinclip-${reactId}`;

  return (
    <div
      onClick={onClick}
      className={`hero-lockup${theme === 'dark' ? ' hero-lockup--dark' : ''}${onClick ? ' is-clickable' : ''}${iconOnly ? ' hero-lockup--icon-only' : ''}${compact ? ' hero-lockup--compact' : ''}`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label="Scraper"
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') onClick(e); } : undefined}
    >
      <svg
        width="40"
        height="40"
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="hero-lockup__pin"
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
            <stop offset="100%" stopColor="#78350F" stopOpacity="0.3" />
          </radialGradient>
          <filter id={shadowId} x="-28%" y="-22%" width="156%" height="156%" filterUnits="userSpaceOnUse">
            <feDropShadow dx="0" dy="2" stdDeviation="2.4" floodColor="#78350F" floodOpacity="0.28" />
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
          <ellipse className="hero-lockup__glint" cx="22.5" cy="12.5" rx="14" ry="8" fill={`url(#${sheenId})`} opacity="0.78" />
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

      {!iconOnly && <span className="hero-lockup__wordmark">Scraper</span>}
    </div>
  );
}
