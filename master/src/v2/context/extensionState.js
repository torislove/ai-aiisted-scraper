import { createContext, useContext } from 'react';

export const DEFAULT_EXTENSION_CONTEXT = {
  ext: { installed: false, version: null, ready: false, transport: 'none' },
  userBrowser: {
    name: 'Microsoft Edge',
    badge: 'Edge',
    storeUrl: 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm'
  },
  ready: false,
  checking: false,
  hardware: { ramGb: 16, cores: 8, tier: 'T2 Standard' },
  gatewayOpen: false,
  gatewayMode: 'connect',
  targetMeta: null,
  skippedExtension: false,
  skipAndRunLocal: () => {},
  resetLocalMode: () => {},
  ensureConnected: (onReady) => { if (typeof onReady === 'function') onReady(); },
  openTelemetry: () => {},
  openSetup: () => {},
  closeGateway: () => {},
  completeProceed: () => {},
  fetchServerStatus: () => Promise.resolve({ ok: true })
};

export const ExtensionContext = createContext(DEFAULT_EXTENSION_CONTEXT);

export function useExtension() {
  const ctx = useContext(ExtensionContext);
  return ctx || DEFAULT_EXTENSION_CONTEXT;
}
