import React, { useEffect } from 'react';
import '@shared/design/auroraGlass.css';
import '@shared/ui/browserLogos.css';
import UiThemeToggle from './UiThemeToggle';
import { applyUiTheme, getUiTheme } from './uiTheme';

// Apply before React paints so an Aurora user never sees a white flash.
if (typeof document !== 'undefined') {
  applyUiTheme(getUiTheme());
}

/**
 * Mount once per app (client, master, admin). It owns the html attribute that
 * scopes the Aurora CSS and renders the permanent theme switch.
 */
export default function UiThemeRuntime({ showToggle = true }) {
  useEffect(() => {
    const theme = applyUiTheme(getUiTheme());
    document.documentElement.dataset.uiTheme = theme;
  }, []);

  return showToggle ? <UiThemeToggle /> : null;
}
