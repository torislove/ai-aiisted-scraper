import { useCallback, useEffect, useState } from 'react';

/**
 * shared/ui/uiTheme.js
 * Additive visual themes. "classic" is the existing White Precision UI and is
 * never modified by the Aurora layer; "aurora" opts into the liquid-glass
 * experience. The choice is per browser and survives reloads.
 */

export const UI_THEMES = ['classic', 'aurora'];
export const DEFAULT_UI_THEME = 'aurora';
const STORAGE_KEY = 'lp_ui_theme';
const EVENT = 'lp:ui-theme';

export function getUiTheme() {
  if (typeof window === 'undefined') return DEFAULT_UI_THEME;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return UI_THEMES.includes(saved) ? saved : DEFAULT_UI_THEME;
  } catch (_) {
    return DEFAULT_UI_THEME;
  }
}

export function applyUiTheme(theme) {
  if (typeof document === 'undefined') return DEFAULT_UI_THEME;
  const next = UI_THEMES.includes(theme) ? theme : DEFAULT_UI_THEME;
  document.documentElement.setAttribute('data-ui-theme', next);
  document.documentElement.style.colorScheme = 'light';
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch (_) { /* private mode */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  return next;
}

export function useUiTheme() {
  const [theme, setThemeState] = useState(getUiTheme);

  useEffect(() => {
    const sync = (event) => {
      const next = event?.detail || getUiTheme();
      setThemeState(UI_THEMES.includes(next) ? next : DEFAULT_UI_THEME);
    };
    const onStorage = (event) => {
      if (event.key === STORAGE_KEY) sync({ detail: event.newValue });
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setTheme = useCallback((next) => {
    applyUiTheme(next);
    setThemeState(UI_THEMES.includes(next) ? next : DEFAULT_UI_THEME);
  }, []);

  const toggle = useCallback(() => {
    setTheme(getUiTheme() === 'aurora' ? 'classic' : 'aurora');
  }, [setTheme]);

  return { theme, setTheme, toggle, isAurora: theme === 'aurora' };
}
