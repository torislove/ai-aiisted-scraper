import { createContext, useContext } from 'react';

export const DEFAULT_POLICY = {
  enabled: true,
  allowClient: true,
  allowMaster: true,
  maxLanes: 16,
  maxConcurrentTickets: 8,
  heartbeatIntervalMs: 2500,
  pausedReason: null,
  policyVersion: '2026.11-live',
  mode: 'server_monitored'
};

export const DEFAULT_EXTENSION_CONTEXT = {
  ext: { installed: false, version: null, ready: false, transport: 'none' },
  userBrowser: {
    name: 'Microsoft Edge',
    slug: 'edge',
    badge: 'Edge',
    storeUrl: 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm'
  },
  ready: false,
  checking: false,
  installed: false,
  connected: false,
  isCockpitRoute: false,
  hardware: { ramGb: 8, freeRamGb: 4, cpuCores: 8, cpuModel: '', cpuLoadPct: 0, osLabel: 'Desktop PC', gpuLabel: 'Hardware GPU', browserName: 'Microsoft Edge', parallelZones: 8, tier: 'turbo', tierLabel: 'Turbo Resource Profile' },
  metrics: { reqPerSec: 0, avgLatencyMs: 0, activeRequests: 0, totalBytesRelayed: 0 },
  policy: DEFAULT_POLICY,
  gatewayOpen: false,
  gatewayMode: 'connect',
  targetMeta: null,
  skippedExtension: false,
  skipAndRunLocal: () => { },
  resetLocalMode: () => { },
  ensureConnected: (onReady) => { if (typeof onReady === 'function') onReady(); },
  openTelemetry: () => { },
  openSetup: () => { },
  closeGateway: () => { },
  completeProceed: () => { },
  fetchServerStatus: () => Promise.resolve({ ok: true }),
  refreshStatus: () => Promise.resolve({ ok: true })
};

export const ExtensionContext = createContext(DEFAULT_EXTENSION_CONTEXT);

export function useExtension() {
  const ctx = useContext(ExtensionContext);
  return ctx || DEFAULT_EXTENSION_CONTEXT;
}
