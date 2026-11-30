import { useEffect, useState } from 'react';
import { SSE_STREAM_BASE } from '../apiConfig';

/**
 * Subscribes to the existing global SSE feed for a genuinely live "connected"
 * indicator and hardware telemetry. Lead rows still come from the authenticated
 * admin telemetry endpoint, because vendor events are session-scoped by design.
 */
export default function useAdminStream(enabled = true) {
  const [stream, setStream] = useState({ connected: false, lastEvent: 0, hardware: null, error: false });

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof window.EventSource !== 'function') {
      return undefined;
    }
    let source = null;
    let disposed = false;

    const markConnected = (data) => {
      if (disposed) return;
      setStream((prev) => ({
        connected: true,
        error: false,
        lastEvent: Date.now(),
        hardware: data && typeof data === 'object' ? { ...(prev.hardware || {}), ...data } : prev.hardware
      }));
    };

    try {
      source = new EventSource(String(SSE_STREAM_BASE || '/api').replace(/\/+$/, '') + '/live/stream', {
        withCredentials: true
      });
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
      source.addEventListener('vendor', () => {
        if (disposed) return;
        setStream((prev) => ({ ...prev, lastEvent: Date.now() }));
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
