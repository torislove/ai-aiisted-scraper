import React from 'react';
import { MoonStar, Sparkles } from 'lucide-react';
import { useUiTheme } from './uiTheme';

/**
 * Small, always-reachable switch between the original Classic UI and the new
 * Aurora Glass experience. It is intentionally fixed so every route (landing,
 * auth, both cockpits, admin) can change theme without header surgery.
 */
export default function UiThemeToggle({ compact = false }) {
  const { isAurora, toggle } = useUiTheme();
  const label = isAurora ? 'Classic UI' : 'Aurora UI';

  return (
    <button
      type="button"
      className={`lp-theme-toggle ${isAurora ? 'is-aurora' : 'is-classic'} ${compact ? 'is-compact' : ''}`}
      onClick={toggle}
      aria-pressed={isAurora}
      title={isAurora ? 'Switch back to the Classic UI' : 'Try the new Aurora Glass UI'}
    >
      <span className="lp-theme-toggle__orb" aria-hidden="true">
        {isAurora ? <Sparkles size={14} /> : <MoonStar size={14} />}
      </span>
      <span className="lp-theme-toggle__text">
        <b>{isAurora ? 'Aurora' : 'Classic'}</b>
        <i>{isAurora ? 'liquid glass' : 'switch to new'}</i>
      </span>
      <span className="lp-theme-toggle__track" aria-hidden="true"><span /></span>
    </button>
  );
}
