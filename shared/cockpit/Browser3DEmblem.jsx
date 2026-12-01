import React from 'react';

function renderEdgeLogo(uid) {
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-e1`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0f766e" />
          <stop offset="55%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#0ea5e9" />
        </linearGradient>
        <linearGradient id={`${uid}-e2`} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="55%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="26" fill={`url(#${uid}-e1)`} />
      <path
        d="M55 24c-2.5-9.8-11.5-17-22.4-17C19.6 7 9 17.6 9 30.6c0 9.6 5.8 18 14.2 21.5-4.3-4.6-4.1-12.5 1.8-16.8 5.2-3.8 12.7-2.6 15.8 1.5-3.2.2-6.1 2.4-6.3 5.5-.2 3.4 2.7 6.2 6.5 6.2 7.5 0 13.7-5.8 14.3-13.2.2-3.9-.1-7.8-.3-11.3z"
        fill={`url(#${uid}-e2)`}
      />
      <circle cx="33" cy="34" r="10.5" fill="#0f172a" fillOpacity="0.32" />
      <circle cx="33" cy="33" r="8.2" fill="#f8fafc" />
    </g>
  );
}

function renderChromeLogo(uid) {
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-cr`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#dc2626" />
        </linearGradient>
        <linearGradient id={`${uid}-cy`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#eab308" />
        </linearGradient>
        <linearGradient id={`${uid}-cg`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      <path d="M32 6A26 26 0 0 1 54.5 19H32L20.8 38.5 9.6 19A26 26 0 0 1 32 6z" fill={`url(#${uid}-cr)`} />
      <path d="M54.5 19A26 26 0 0 1 32 58L43.2 38.5 32 19h22.5z" fill={`url(#${uid}-cy)`} />
      <path d="M9.6 19l11.2 19.5L32 58A26 26 0 0 1 9.6 19z" fill={`url(#${uid}-cg)`} />
      <circle cx="32" cy="32" r="12.5" fill="#ffffff" />
      <circle cx="32" cy="32" r="9.5" fill="#0284c7" />
    </g>
  );
}

function renderFirefoxLogo(uid) {
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-fc`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id={`${uid}-ff`} x1="10%" y1="0%" x2="90%" y2="100%">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="50%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#e11d48" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="34" r="18" fill={`url(#${uid}-fc)`} />
      <path
        d="M53.5 22c1.4 4 2 8.2 1.2 12.6C52.6 47.4 41.2 57 27.6 56.8 14.8 56.6 5.2 45.7 6.3 32.8 7 23.2 12.9 15 21 10.9c-2.8 3.9-2.8 9.2-.3 12.9 2.6-2.4 6.6-3.1 10.1-1.9-4 3.4-4.7 9.6-1.5 14 3.4 4.5 9.8 5.2 14.3 1.7 3.7-2.9 5.5-7.4 4.9-11.9 1.7 1.4 3.7.2 5-3.7z"
        fill={`url(#${uid}-ff)`}
      />
    </g>
  );
}

function renderBraveLogo(uid) {
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-br`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fb923c" />
          <stop offset="55%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#dc2626" />
        </linearGradient>
      </defs>
      <path d="M32 7l20 7-4 26-16 17-16-17-4-26 20-7z" fill={`url(#${uid}-br)`} />
      <path d="M32 16l10 5-3 17-7 8-7-8-3-17 10-5z" fill="#ffffff" fillOpacity="0.92" />
      <path d="M32 24l5 4-5 10-5-10 5-4z" fill="#ea580c" />
    </g>
  );
}

function renderOperaLogo(uid) {
  return (
    <g>
      <defs>
        <linearGradient id={`${uid}-op`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f43f5e" />
          <stop offset="100%" stopColor="#be123c" />
        </linearGradient>
      </defs>
      <ellipse cx="32" cy="32" rx="23" ry="25" fill={`url(#${uid}-op)`} />
      <ellipse cx="33" cy="32" rx="10" ry="15" fill="#0f172a" />
    </g>
  );
}

export default function Browser3DEmblem({
  browserSlug = 'edge',
  browserName = 'Microsoft Edge',
  statusTone = 'live',
  size = 54
}) {
  const slug = String(browserSlug || 'edge').toLowerCase();
  const uid = `b3d-${slug}`;
  const ringColor = statusTone === 'paused'
    ? 'rgba(244, 63, 94, 0.55)'
    : statusTone === 'live'
      ? 'rgba(16, 185, 129, 0.58)'
      : 'rgba(245, 158, 11, 0.5)';

  return (
    <div
      className="lp-3d-browser-stage"
      title={`${browserName} Engine`}
      style={{ width: size, height: size, flexShrink: 0 }}
    >
      <div
        className="lp-3d-browser-halo"
        style={{ boxShadow: `0 0 22px -2px ${ringColor}, inset 0 0 12px ${ringColor}` }}
      />
      <div className="lp-3d-browser-orb">
        <svg viewBox="0 0 64 64" width={size} height={size} aria-label={browserName}>
          {slug.includes('edge') ? renderEdgeLogo(uid)
            : slug.includes('firefox') ? renderFirefoxLogo(uid)
              : slug.includes('brave') ? renderBraveLogo(uid)
                : slug.includes('opera') ? renderOperaLogo(uid)
                  : renderChromeLogo(uid)}
          <ellipse cx="26" cy="18" rx="13" ry="6" fill="#ffffff" fillOpacity="0.28" transform="rotate(-18 26 18)" />
        </svg>
      </div>
    </div>
  );
}
