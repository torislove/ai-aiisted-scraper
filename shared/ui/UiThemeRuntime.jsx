import { useEffect } from 'react';
import { applyUiTheme, getUiTheme } from './uiTheme';
import '@shared/design/auroraGlass.css';

/**
 * Keeps html[data-ui-theme] and <meta name="theme-color"> synchronised across
 * Client, Master, routes, tabs, and OS/PWA window chrome.
 */
export default function UiThemeRuntime() {
  useEffect(() => {
    const syncMeta = (activeTheme) => {
      const path = String(window.location?.pathname || '/');
      const isShellLight = activeTheme === 'classic' && (
        path.startsWith('/command') ||
        path.startsWith('/folders') ||
        path.startsWith('/login') ||
        path.startsWith('/signup')
      );
      const color = isShellLight ? '#ffffff' : '#05070c';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', color);
    };

    const syncAll = () => {
      const theme = getUiTheme();
      applyUiTheme(theme);
      syncMeta(theme);
    };
    syncAll();

    const onCustom = (e) => {
      const next = e?.detail || getUiTheme();
      syncMeta(next);
    };
    const onStorage = (e) => {
      if (!e.key || e.key === 'lp_ui_theme') syncAll();
    };
    window.addEventListener('lp:ui-theme', onCustom);
    window.addEventListener('storage', onStorage);
    window.addEventListener('popstate', syncAll);
    return () => {
      window.removeEventListener('lp:ui-theme', onCustom);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('popstate', syncAll);
    };
  }, []);

  return null;
}
