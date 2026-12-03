import { useCallback, useEffect, useState } from 'react';

/**
 * shared/ui/uiTheme.js
 * Classic White Precision UI — single unified theme across Client, Master, Landing, Auth, and Admin.
 */

export const UI_THEMES = ['classic'];
export const DEFAULT_UI_THEME = 'classic';
const STORAGE_KEY = 'lp_ui_theme';
const EVENT = 'lp:ui-theme';

export function getUiTheme() {
  return DEFAULT_UI_THEME;
}

export function applyUiTheme() {
  if (typeof document === 'undefined') return DEFAULT_UI_THEME;
  document.documentElement.setAttribute('data-ui-theme', 'classic');
  document.documentElement.style.colorScheme = 'light';
  try {
    window.localStorage.setItem(STORAGE_KEY, 'classic');
  } catch (_) { /* ignore */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: 'classic' }));
  return DEFAULT_UI_THEME;
}

export function useUiTheme() {
  const [theme] = useState('classic');
  useEffect(() => {
    applyUiTheme('classic');
  }, []);
  const setTheme = useCallback(() => {
    applyUiTheme('classic');
  }, []);
  const toggle = useCallback(() => {
    applyUiTheme('classic');
  }, []);
  return { theme, setTheme, toggle, isAurora: false };
}
