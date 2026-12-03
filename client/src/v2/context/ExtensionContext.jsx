import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { API_URL } from '../../apiConfig';
import { getUserId } from '../../utils/sessionManager';
import { getToken } from '../auth';
import { detectDeviceHardware, startBrowserRamAssist } from '../utils/deviceRamEngine';
import { detectExtension, pairExtension, startRelayAgent } from '../utils/relayAgent';
import { detectUserBrowser } from '../utils/browserDetect';
import ExtensionGatewayModal from '../components/modals/ExtensionGatewayModal';
import { DEFAULT_POLICY, ExtensionContext } from './extensionState';

const VERIFIED_KEY = 'scraper_ext_verified_v1';
const SKIP_EXTENSION_KEY = 'scraper_skip_extension';
const EASY_SCRAPE_MODE = import.meta.env.VITE_EASY_SCRAPE !== '0';

function buildHeaders() {
  const headers = { 'x-scraper-edition': 'client' };
  try {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export function ExtensionProvider({ children }) {
  const location = useLocation();
  const pathLower = String(location?.pathname || '/').toLowerCase();
  const isCockpitRoute =
    pathLower.startsWith('/command') ||
    pathLower.startsWith('/folders') ||
    pathLower.startsWith('/app') ||
    pathLower.startsWith('/clients');

  const baseHardware = useMemo(() => detectDeviceHardware(), []);
  const userBrowser = useMemo(() => detectUserBrowser(), []);
  const initialDomInstalled = isCockpitRoute && typeof document !== 'undefined' && Boolean(
    document.documentElement?.getAttribute('data-scraper-ext-installed') === 'true' ||
    document.documentElement?.dataset?.scraperExtension
  );

  const [ext, setExt] = useState({
    installed: initialDomInstalled,
    connected: false,
    paired: initialDomInstalled && document.documentElement?.dataset?.scraperExtensionPaired === '1',
    version: initialDomInstalled ? String(document.documentElement.dataset.scraperExtension) : '',
    capabilities: [],
    relayed: 0,
    extensionOnly: false,
    storeUrl: userBrowser?.storeUrl || '',
    policy: DEFAULT_POLICY,
    liveHw: null,
    metrics: { reqPerSec: 0, avgLatencyMs: 0, activeRequests: 0, totalBytesRelayed: 0 },
    lastError: ''
  });
  const [checking, setChecking] = useState(isCockpitRoute && !initialDomInstalled);
  const [gatewayOpen, setGatewayOpen] = useState(false);
  const [gatewayMode, setGatewayMode] = useState('setup');
  const [targetMeta, setTargetMeta] = useState({});

  const relayRef = useRef(null);
  const pendingActionRef = useRef(null);
  const [skippedExtension, setSkippedExtension] = useState(() => {
    try { return localStorage.getItem(SKIP_EXTENSION_KEY) === '1'; } catch (_) { return false; }
  });
  const ready = Boolean(ext.installed || ext.connected || skippedExtension);
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const fetchServerStatus = useCallback(async () => {
    if (!isCockpitRoute) return null;
    try {
      const userId = getUserId();
      const headers = buildHeaders();
      if (userId) headers['x-user-id'] = userId;
      const res = await fetch(`${API_URL}/scrape/extension-status?edition=client`, { headers });
      if (!res.ok) return null;
      const data = await res.json();
      setExt((prev) => ({
        ...prev,
        connected: Boolean(data?.connected),
        extensionOnly: Boolean(data?.extensionOnly),
        storeUrl: data?.storeUrls?.[userBrowser?.slug] || data?.storeUrl || prev.storeUrl,
        capabilities: data?.capabilities?.length ? data.capabilities : prev.capabilities,
        relayed: data?.relayedTotal ?? prev.relayed,
        version: data?.version || prev.version,
        policy: data?.policy || prev.policy
      }));
      return data;
    } catch (_) {
      return null;
    }
  }, [isCockpitRoute, userBrowser?.slug]);

  useEffect(() => {
    if (!isCockpitRoute) {
      relayRef.current?.stop?.();
      relayRef.current = null;
      setChecking(false);
      return undefined;
    }

    const userId = getUserId();
    const headers = buildHeaders();

    relayRef.current = startRelayAgent({
      apiBase: API_URL,
      userId,
      edition: 'client',
      headers,
      onStatus: (status) => {
        setChecking(false);
        setExt((prev) => ({
          ...prev,
          installed: Boolean(status.installed || prev.installed),
          version: status.version || prev.version,
          connected: Boolean(status.connected),
          paired: Boolean(status.paired),
          relayed: status.relayed ?? prev.relayed,
          capabilities: status.capabilities?.length ? status.capabilities : prev.capabilities,
          policy: status.policy || prev.policy,
          liveHw: status.hardware || prev.liveHw,
          metrics: status.hardware?.metrics || prev.metrics,
          lastError: status.lastError || ''
        }));
      }
    });

    fetchServerStatus();

    const onWindowMsg = (ev) => {
      if (ev.source !== window || !ev.data) return;
      if (ev.data.source === 'SCRAPER_RAM_EXTENSION' && (ev.data.type === 'SCRAPER_EXT_PONG' || ev.data.type === 'SCRAPER_EXT_STATE')) {
        const s = ev.data.state || ev.data;
        setChecking(false);
        setExt((prev) => ({
          ...prev,
          installed: true,
          version: String(s?.version || prev.version || '3.3.1'),
          paired: Boolean(s?.paired ?? prev.paired),
          relayed: s?.relayedCount !== undefined ? Number(s.relayedCount) : prev.relayed,
          capabilities: Array.isArray(s?.capabilities) && s.capabilities.length ? s.capabilities : prev.capabilities,
          policy: s?.policy || prev.policy,
          liveHw: (s?.ramGb || s?.cpuCores) ? { ...prev.liveHw, ...s } : prev.liveHw,
          metrics: s?.metrics || prev.metrics
        }));
      }
    };

    const onFocus = () => {
      fetchServerStatus();
      relayRef.current?.poke?.();
    };

    window.addEventListener('message', onWindowMsg);
    window.addEventListener('focus', onFocus);

    const onCustomReady = (e) => {
      const ver = e?.detail?.version || '3.3.1';
      setChecking(false);
      setExt((prev) => ({ ...prev, installed: true, version: ver, connected: true }));
    };
    window.addEventListener('scraper-extension-ready', onCustomReady);
    const stopWorkerAssist = startBrowserRamAssist((wStats) => {
      setExt((prev) => ({
        ...prev,
        liveHw: { ...(prev.liveHw || {}), heapUsedMb: wStats.heapUsedMb, workerThreads: wStats.workerThreads }
      }));
    });
    const stopTimer = setTimeout(() => setChecking(false), 1200);

    return () => {
      clearTimeout(stopTimer);
      stopWorkerAssist();
      window.removeEventListener('scraper-extension-ready', onCustomReady);
      window.removeEventListener('message', onWindowMsg);
      window.removeEventListener('focus', onFocus);
      relayRef.current?.stop?.();
      relayRef.current = null;
    };
  }, [isCockpitRoute, fetchServerStatus]);

  useEffect(() => {
    if (ready && isCockpitRoute) {
      try { localStorage.setItem(VERIFIED_KEY, '1'); } catch (_) {}
    }
  }, [ready, isCockpitRoute]);

  useEffect(() => {
    if (!gatewayOpen || gatewayMode !== 'setup' || !ready) return undefined;
    const t = setTimeout(() => {
      const fn = pendingActionRef.current;
      pendingActionRef.current = null;
      setGatewayOpen(false);
      if (typeof fn === 'function') fn();
    }, 450);
    return () => clearTimeout(t);
  }, [gatewayOpen, gatewayMode, ready]);

  const completeProceed = useCallback(() => {
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    setGatewayOpen(false);
    if (typeof fn === 'function') fn();
  }, []);

  const openTelemetry = useCallback(() => {
    setGatewayMode('telemetry');
    setGatewayOpen(true);
  }, []);

  const openSetup = useCallback((meta = {}, pendingFn = null) => {
    pendingActionRef.current = typeof pendingFn === 'function' ? pendingFn : null;
    setTargetMeta(meta || {});
    setGatewayMode('setup');
    setGatewayOpen(true);
  }, []);

  const closeGateway = useCallback(() => {
    pendingActionRef.current = null;
    setGatewayOpen(false);
  }, []);

  const skipAndRunLocal = useCallback(() => {
    try { localStorage.setItem(SKIP_EXTENSION_KEY, '1'); } catch (_) {}
    readyRef.current = true;
    setSkippedExtension(true);
    setGatewayOpen(false);
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    if (typeof fn === 'function') fn();
  }, []);

  const resetLocalMode = useCallback(() => {
    try { localStorage.removeItem(SKIP_EXTENSION_KEY); } catch (_) {}
    setSkippedExtension(false);
  }, []);

  const ensureConnected = useCallback(async (onReady, meta = {}) => {
    if (!isCockpitRoute && EASY_SCRAPE_MODE) {
      if (typeof onReady === 'function') await onReady();
      return true;
    }

    if (readyRef.current || Boolean(document.documentElement?.dataset?.scraperExtension)) {
      try { localStorage.setItem(VERIFIED_KEY, '1'); } catch (_) {}
      relayRef.current?.poke?.();
      if (typeof onReady === 'function') await onReady();
      return true;
    }

    const [detected, srv] = await Promise.all([detectExtension(450), fetchServerStatus()]);
    if (detected?.installed || srv?.connected || Boolean(document.documentElement?.dataset?.scraperExtension)) {
      try { localStorage.setItem(VERIFIED_KEY, '1'); } catch (_) {}
      readyRef.current = true;
      setExt((prev) => ({
        ...prev,
        installed: Boolean(detected?.installed || prev.installed),
        connected: Boolean(srv?.connected || prev.connected),
        version: detected?.version || srv?.version || prev.version,
        policy: srv?.policy || prev.policy
      }));
      if (detected?.installed && !detected?.paired) {
        pairExtension({ serverBase: window.location.origin, apiBase: API_URL, userId: getUserId(), edition: 'client' }).catch(() => {});
      }
      relayRef.current?.poke?.();
      if (typeof onReady === 'function') await onReady();
      return true;
    }

    if (EASY_SCRAPE_MODE && !srv?.extensionOnly) {
      readyRef.current = true;
      setSkippedExtension(true);
      if (typeof onReady === 'function') await onReady();
      return true;
    }

    openSetup(meta, onReady);
    return false;
  }, [isCockpitRoute, fetchServerStatus, openSetup]);

  const mergedHardware = useMemo(() => {
    const hw = ext.liveHw || {};
    const maxAllowed = Number(ext.policy?.maxLanes);
    const rawLanes = hw.lanes !== undefined ? Number(hw.lanes) : baseHardware.parallelZones;
    const boundedLanes = ext.policy?.enabled === false
      ? 0
      : (Number.isFinite(maxAllowed) ? Math.min(rawLanes, maxAllowed) : rawLanes);
    const effectiveFree = Number(hw.effectiveFreeRamGb) > 0
      ? Number(hw.effectiveFreeRamGb)
      : (hw.freeRamEstimated ? Number(baseHardware.freeRamGb) : Number(hw.freeRamGb) || 0);

    return {
      ...baseHardware,
      ramGb: Number(hw.ramGb) || baseHardware.ramGb,
      freeRamGb: effectiveFree,
      freeRamEstimated: hw.freeRamEstimated !== undefined ? Boolean(hw.freeRamEstimated) : true,
      ramSource: hw.ramSource || 'declared',
      cpuCores: Number(hw.cpuCores) || baseHardware.cpuCores,
      cpuModel: hw.cpuModel || baseHardware.cpuModel,
      cpuLoadPct: Number(hw.cpuLoadPct) || baseHardware.cpuLoadPct || 0,
      osLabel: hw.osLabel || baseHardware.osLabel,
      browserName: hw.browserName || baseHardware.browserName,
      activityState: hw.activityState || 'active',
      speedMode: hw.speedMode || 'auto',
      parallelZones: Math.max(0, boundedLanes)
    };
  }, [baseHardware, ext.liveHw, ext.policy]);

  const value = useMemo(() => ({
    ...ext,
    userBrowser,
    ready,
    checking,
    isCockpitRoute,
    hardware: mergedHardware,
    metrics: ext.metrics,
    policy: ext.policy || DEFAULT_POLICY,
    isMaster: false,
    gatewayOpen,
    gatewayMode,
    targetMeta,
    skippedExtension,
    skipAndRunLocal,
    resetLocalMode,
    ensureConnected,
    openTelemetry,
    openSetup,
    closeGateway,
    completeProceed,
    refreshStatus: fetchServerStatus
  }), [
    ext, userBrowser, ready, checking, isCockpitRoute, mergedHardware, gatewayOpen, gatewayMode,
    targetMeta, skippedExtension, skipAndRunLocal, resetLocalMode, ensureConnected,
    openTelemetry, openSetup, closeGateway, completeProceed, fetchServerStatus
  ]);

  return (
    <ExtensionContext.Provider value={value}>
      {children}
      {isCockpitRoute && <ExtensionGatewayModal />}
    </ExtensionContext.Provider>
  );
}
