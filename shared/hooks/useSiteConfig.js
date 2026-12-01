import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL, SSE_STREAM_BASE } from '../utils/apiConfig';

const FALLBACK_SITE_CONFIG = {
  popups: [],
  pricing: {
    offerBanner: { enabled: false, headline: '', discountPct: 0, couponCode: '', expiresAt: '', ctaLabel: 'View Pricing', ctaUrl: '/pricing' },
    plans: []
  },
  extensions: {
    latestVersion: '3.3.1',
    liveEdgeVersion: '1.3.0',
    reviewEdgeVersion: '3.0.1',
    edgeUrl: 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm',
    edgeProductId: 'dfab289c-6f96-484c-814f-6c4be2d2ab93',
    edgeStoreId: '0RDCKFNCZHD2',
    edgeCrxId: 'gcmknikiliglejekhghkdplkjgkjjkdm',
    firefoxUrl: '',
    chromeUrl: '',
    releaseNotes: 'Cockpit hardware telemetry, zero-recon transport, and live server policy sync.'
  },
  apiProgram: { enabled: true, publicDocsEnabled: true }
};

export function useSiteConfig({ onImmediatePopup } = {}) {
  const [config, setConfig] = useState(FALLBACK_SITE_CONFIG);
  const [loading, setLoading] = useState(true);
  const cbRef = useRef(onImmediatePopup);
  cbRef.current = onImmediatePopup;

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/public/site-config`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.ok) {
        setConfig((prev) => ({
          popups: Array.isArray(data.popups) ? data.popups : prev.popups,
          pricing: data.pricing || prev.pricing,
          extensions: { ...prev.extensions, ...(data.extensions || {}) },
          apiProgram: data.apiProgram || prev.apiProgram,
          updatedAt: data.updatedAt || ''
        }));
      }
    } catch (_) {
      // Keep fallback cleanly when offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return undefined;

    let es = null;
    try {
      es = new EventSource(`${SSE_STREAM_BASE}/public/live-events`);
      es.addEventListener('site_config_updated', () => { refresh(); });
      es.addEventListener('immediate_popup', (ev) => {
        try {
          const payload = JSON.parse(ev.data || '{}');
          if (payload?.title && typeof cbRef.current === 'function') {
            cbRef.current(payload);
          }
        } catch (_) {}
      });
    } catch (_) {}

    return () => {
      try { es?.close(); } catch (_) {}
    };
  }, [refresh]);

  return { config, loading, refresh };
}
