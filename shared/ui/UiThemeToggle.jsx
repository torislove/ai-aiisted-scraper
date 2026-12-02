import React from 'react';
import { MoonStar, Sparkles } from 'lucide-react';
import { useUiTheme } from './uiTheme';

/**
 * Clean theme switcher between Classic and Aurora Glass.
 * Supports `docked` placement inside headers/drawers so it never floats over
 * hero cards or mobile action buttons.
 */
export default function UiThemeToggle({ compact = false, docked = false, surface = 'dark' }) {
  const { isAurora, toggle } = useUiTheme();

  return (
    <button
      type="button"
      className={[
        'lp-theme-toggle',
        isAurora ? 'is-aurora' : 'is-classic',
        compact ? 'is-compact' : '',
        docked ? 'is-docked' : '',
        docked ? `is-docked-${surface}` : ''
      ].filter(Boolean).join(' ')}
      onClick={toggle}
      aria-pressed={isAurora}
      title={isAurora ? 'Switch to Classic UI' : 'Switch to Aurora Glass UI'}
    >
      <span className="lp-theme-toggle__orb" aria-hidden="true">
        {isAurora ? <Sparkles size={13} /> : <MoonStar size={13} />}
      </span>
      <span className="lp-theme-toggle__text">
        <b>{isAurora ? 'Aurora' : 'Classic'}</b>
        {!docked && <i>{isAurora ? 'liquid glass' : 'switch to new'}</i>}
      </span>
      {!docked && <span className="lp-theme-toggle__track" aria-hidden="true"><span /></span>}
    </button>
  );
}
