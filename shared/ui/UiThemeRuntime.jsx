import { useEffect } from 'react';
import { applyUiTheme } from './uiTheme';

/**
 * Locks html[data-ui-theme="classic"] and <meta name="theme-color"> (#ffffff)
 * across Client, Master, Admin, routes, and PWA window chrome.
 */
export default function UiThemeRuntime() {
  useEffect(() => {
    applyUiTheme('classic');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#ffffff');
  }, []);

  return null;
}
