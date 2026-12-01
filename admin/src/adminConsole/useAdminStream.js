import { useEffect, useState } from 'react';
import { SSE_STREAM_BASE, getAuthToken } from '../apiConfig';

const MAX_LIVE_LEADS = 40;

function shapeStreamLead(raw) {
  if (!raw || (!raw.name && !raw.title)) return null;
  return {
    id: raw.id || `sse_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: raw.name || raw.title || 'Business',
    category: raw.matchedSubcategory || raw.category || 'General',
    city: raw.city || raw.locality || 'Global',
    country: raw.country || 'IN',
    phone: raw.mobilePhone || raw.phone || raw.landlinePhone || '',
    whatsapp: raw.whatsappLink || raw.whatsappAvailable || false,
    entityType: raw.entityType || 'establishment',
    source: raw.source || 'sweep',
    ownerUserId: raw.ownerUserId || 'default',
    verified: Boolean(raw.verified),
    scrapedAt: raw.scrapedAt || Date.now()
  };
}

/**
 * Low-RAM live Admin stream observer:
 * Keeps only a 40-lead sliding window & per-session live zone/engine telemetry
 * without building client-side vaults or heavy Web Workers in browser RAM.
 */
export default function useAdminStream(enabled = true) {
  const [stream, setStream] = useState({
    connected: false,
    lastEvent: 0,
    hardware: null,
    liveLeads: [],
    livePoints: {},
    error: false
  });

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof window.EventSource !== 'function') {
      return undefined;
    }
    let source = null;
    let disposed = false;

    const markConnected = (data) => {
      if (disposed) return;
      setStream((prev) => ({
        ...prev,
        connected: true,
        error: false,
        lastEvent: Date.now(),
        hardware: data && typeof data === 'object' ? { ...(prev.hardware || {}), ...data } : prev.hardware
      }));
    };

    try {
      const token = typeof getAuthToken === 'function' ? getAuthToken() : '';
      const base = String(SSE_STREAM_BASE || '/api').replace(/\/+$/, '');
      const url = token ? `${base}/admin/stream?token=${encodeURIComponent(token)}` : `${base}/admin/stream`;
      source = new EventSource(url, { withCredentials: true });
      source.addEventListener('connected', (event) => {
        try { markConnected(JSON.parse(event.data || '{}')); } catch (_) { markConnected(null); }
      });
      source.addEventListener('telemetry', (event) => {
        try { markConnected(JSON.parse(event.data || '{}')); } catch (_) { markConnected(null); }
      });
      source.addEventListener('heartbeat', () => {
        if (disposed) return;
        setStream((prev) => ({ ...prev, connected: true, error: false, lastEvent: Date.now() }));
      });
      source.addEventListener('activePoint', (event) => {
        if (disposed) return;
        try {
          const pt = JSON.parse(event.data || '{}');
          if (!pt?.name) return;
          setStream((prev) => ({
            ...prev,
            lastEvent: Date.now(),
            livePoints: {
              ...(prev.livePoints || {}),
              [pt.sessionId || 'active']: {
                zoneName: pt.name,
                completedZones: pt.completedZones,
                totalZones: pt.totalZones,
                cityEtaSec: pt.cityEtaSec,
                stage: pt.stage,
                updatedAt: Date.now()
              }
            }
          }));
        } catch (_) {}
      });
      source.addEventListener('vendor', (event) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(event.data || '{}');
          const lead = shapeStreamLead(payload.vendor || payload);
          if (!lead) return;
          setStream((prev) => {
            const deduped = [lead, ...(prev.liveLeads || []).filter((x) => x.id !== lead.id)].slice(0, MAX_LIVE_LEADS);
            return { ...prev, lastEvent: Date.now(), liveLeads: deduped };
          });
        } catch (_) {}
      });
      source.onerror = () => {
        if (disposed) return;
        setStream((prev) => ({ ...prev, connected: false, error: true }));
      };
    } catch (_) {
      setStream((prev) => ({ ...prev, connected: false, error: true }));
    }

    return () => {
      disposed = true;
      try { source?.close(); } catch (_) {}
    };
  }, [enabled]);

  return stream;
}
