import React from 'react';

/**
 * Simplified, brand-recognisable marks. Every gradient id is scoped by the
 * caller's uid so multiple instances of the same browser never collide.
 */

export function ChromeMark({ uid }) {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-cr`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ff5a52" />
          <stop offset="100%" stopColor="#d92b21" />
        </linearGradient>
        <linearGradient id={`${uid}-cy`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffd83d" />
          <stop offset="100%" stopColor="#e0a500" />
        </linearGradient>
        <linearGradient id={`${uid}-cg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4ade80" />
          <stop offset="100%" stopColor="#0f9d58" />
        </linearGradient>
      </defs>
      <path d="M32 5A27 27 0 0 1 55.4 18.5H32L20.4 38.6 9 18.5A27 27 0 0 1 32 5z" fill={`url(#${uid}-cr)`} />
      <path d="M55.4 18.5A27 27 0 0 1 32 59l11.6-20.4L32 18.5h23.4z" fill={`url(#${uid}-cy)`} />
      <path d="M9 18.5l11.4 20.1L32 59A27 27 0 0 1 9 18.5z" fill={`url(#${uid}-cg)`} />
      <circle cx="32" cy="32" r="12.6" fill="#ffffff" />
      <circle cx="32" cy="32" r="9.4" fill="#1a73e8" />
      <circle cx="28.4" cy="28.4" r="3" fill="#ffffff" fillOpacity="0.35" />
    </svg>
  );
}

export function FirefoxMark({ uid }) {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <defs>
        <radialGradient id={`${uid}-fg`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0%" stopColor="#5b5bd6" />
          <stop offset="55%" stopColor="#3b2f9e" />
          <stop offset="100%" stopColor="#1e1b4b" />
        </radialGradient>
        <linearGradient id={`${uid}-ff`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0%" stopColor="#ffe14d" />
          <stop offset="48%" stopColor="#ff8a1e" />
          <stop offset="100%" stopColor="#e11d48" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="33" r="20" fill={`url(#${uid}-fg)`} />
      <path
        d="M55 21c1.6 4.4 2.2 9 1.2 13.7C53.6 47.5 41.4 58 27 57.8 13.4 57.6 3.3 46.2 4.5 32.6 5.3 22.5 11.5 13.9 20 9.6c-3 4.2-3 9.9-.3 13.9 2.8-2.6 7.1-3.3 10.9-2-4.3 3.7-5 10.3-1.6 15 3.6 4.8 10.5 5.6 15.3 1.8 4-3.1 5.9-8 5.2-12.8 1.8 1.5 4 .2 5.5-4.5z"
        fill={`url(#${uid}-ff)`}
      />
      <path d="M38.5 44.5c-4.9 2.3-10.9-.4-12.4-5.6-1.1-3.9.6-7.9 3.9-9.9-1 2.8-.2 5.9 2.1 7.8 2.4 2 5.8 2.3 8.5.9-2.2 2.6-5.4 4.1-8.8 4.1" fill="#ffd9a8" fillOpacity="0.55" />
    </svg>
  );
}

export function EdgeMark({ uid }) {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-e1`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1477e6" />
          <stop offset="55%" stopColor="#0b8ec9" />
          <stop offset="100%" stopColor="#06a5c9" />
        </linearGradient>
        <linearGradient id={`${uid}-e2`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0bbfa4" />
          <stop offset="55%" stopColor="#12b3c9" />
          <stop offset="100%" stopColor="#1e8fe0" />
        </linearGradient>
        <clipPath id={`${uid}-ec`}>
          <circle cx="32" cy="32" r="11.5" />
        </clipPath>
      </defs>
      <circle cx="32" cy="32" r="26" fill={`url(#${uid}-e1)`} />
      <circle cx="32" cy="32" r="11.5" fill="#f7ffff" />
      <g clipPath={`url(#${uid}-ec)`}>
        <path d="M17 34c5 5 10.5 5 15.5 1s10-4 15.5 1v12H17z" fill={`url(#${uid}-e2)`} />
        <path d="M17 34c5 5 10.5 5 15.5 1s10-4 15.5 1" stroke="#eafffb" strokeWidth="1.6" fill="none" strokeOpacity="0.85" />
      </g>
      <path d="M22 27c3-5 7.5-8 13-8.4" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="3.4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function BrowserMark({ browser, uid }) {
  if (browser === 'firefox') return <FirefoxMark uid={uid} />;
  if (browser === 'edge') return <EdgeMark uid={uid} />;
  return <ChromeMark uid={uid} />;
}
