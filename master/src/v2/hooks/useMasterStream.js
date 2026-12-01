/**
 * master/src/v2/hooks/useMasterStream.js
 * Isolated SSE + Master Sweep Execution hook for Master Fleet UI.
 * Calls /api/master/scrape/start and propagates sessionId cleanly.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { createLiveStream } from '../liveStream';
import { streamUrl, fallbackStreamUrl, getHealth, setActiveStreamSessionId, getActiveStreamSessionId } from '../api';
import { startMasterSweepApi, stopMasterSweepApi } from '../apiMaster';

export function useMasterStream({ onVendorReceived, onActivePoint, onSweepFinished } = {}) {
  const [sseStatus, setSseStatus] = useState('connecting');
  const [reconnectAttempts, setReconnectAttempts] = useState(0);
  const [health, setHealth] = useState(null);
  const [telemetry, setTelemetry] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [currentRun, setCurrentRun] = useState(null);
  const [activePoint, setActivePoint] = useState(null);
  const [sweepProgress, setSweepProgress] = useState({ current: 0, total: 0, speed: '0/min' });

  const mountedRef = useRef(true);
  const streamRef = useRef(null);
  const activeSessionIdRef = useRef(getActiveStreamSessionId());
  const startRequestRef = useRef(null);
  const startPendingRef = useRef(false);
  const stoppingRef = useRef(false);
  const lastDoneKeyRef = useRef('');
  const callbacksRef = useRef({ onVendorReceived, onActivePoint, onSweepFinished });
  callbacksRef.current = { onVendorReceived, onActivePoint, onSweepFinished };

  const finalizeIfTerminal = useCallback((payload) => {
    const st = String(payload?.status || '').toLowerCase();
    if (st !== 'stopped' && st !== 'complete' && st !== 'completed' && st !== 'error') return;
    setScanning(false);
    const doneKey = `${payload?.sessionId || 'active'}:${st}`;
    if (lastDoneKeyRef.current === doneKey) return;
    lastDoneKeyRef.current = doneKey;
    callbacksRef.current.onSweepFinished?.(payload);
  }, []);

  const checkServerHealth = useCallback(async () => {
    try {
      const data = await getHealth();
      if (mountedRef.current && data) {
        setHealth((prev) => (prev?.status === data?.status ? prev : data));
      }
    } catch {
      if (mountedRef.current) setHealth(null);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    checkServerHealth();

    const bindSource = (es) => {
      es.addEventListener('vendor', (e) => {
        try {
          const v = JSON.parse(e.data);
          const actual = v.vendor || v.place || v;
          callbacksRef.current.onVendorReceived?.(actual, v.sessionId);
        } catch {}
      });
      es.addEventListener('activePoint', (e) => {
        try {
          const pt = JSON.parse(e.data);
          if (mountedRef.current) {
            setActivePoint(pt);
            callbacksRef.current.onActivePoint?.(pt);
          }
        } catch {}
      });
      es.addEventListener('telemetry', (e) => {
        try {
          const t = JSON.parse(e.data);
          if (mountedRef.current && t) setTelemetry(t);
        } catch {}
      });
      const acceptSessionEvent = (payload) => {
        const incomingId = String(payload?.sessionId || '').trim();
        if (!incomingId) return false;
        const activeId = activeSessionIdRef.current;
        if (activeId && activeId !== incomingId) return false;
        if (!activeId && !startPendingRef.current) return false;
        activeSessionIdRef.current = incomingId;
        setActiveStreamSessionId(incomingId);
        return true;
      };
      es.addEventListener('progress', (e) => {
        try {
          const prog = JSON.parse(e.data);
          if (!mountedRef.current || !acceptSessionEvent(prog)) return;
          setSweepProgress((prev) => ({ ...prev, ...prog }));
          if (prog.status === 'running' || prog.status === 'enriching') setScanning(true);
          else finalizeIfTerminal(prog);
        } catch {}
      });
      es.addEventListener('status', (e) => {
        try {
          const st = JSON.parse(e.data);
          if (!mountedRef.current || !acceptSessionEvent(st)) return;
          if (st.status === 'running' || st.status === 'enriching') {
            lastDoneKeyRef.current = '';
            setScanning(true);
          } else {
            finalizeIfTerminal(st);
          }
        } catch {}
      });
    };

    const stream = createLiveStream({
      url: streamUrl,
      fallbackUrl: fallbackStreamUrl,
      onSource: bindSource,
      onStatus: (st) => {
        if (!mountedRef.current) return;
        setSseStatus(st);
        if (st === 'open') checkServerHealth();
      },
      onAttempt: (count) => { if (mountedRef.current) setReconnectAttempts(count); }
    });

    streamRef.current = stream;
    stream.start();
    const healthTimer = setInterval(checkServerHealth, 20000);
    return () => {
      mountedRef.current = false;
      clearInterval(healthTimer);
      stream.stop();
    };
  }, [checkServerHealth, finalizeIfTerminal]);

  const startSweep = useCallback(async ({ query, location, country = 'IN', selectedZones, subcategories, startZoneIndex = 0, maxStateDistricts = 12, locationMeta, sessionId, resumeSessionId, resumeFolderId }) => {
    try {
      lastDoneKeyRef.current = '';
      startPendingRef.current = true;
      setScanning(true);
      const requestedSessionId = sessionId || resumeSessionId;
      if (requestedSessionId) {
        activeSessionIdRef.current = String(requestedSessionId);
        setActiveStreamSessionId(requestedSessionId);
      } else {
        activeSessionIdRef.current = '';
        setActiveStreamSessionId('');
      }
      try { streamRef.current?.reconnect(); } catch (_) {}
      const startRequest = startMasterSweepApi({
        query,
        location,
        country,
        selectedZones: Array.isArray(selectedZones) && selectedZones.length > 0 ? selectedZones : undefined,
        subcategories: Array.isArray(subcategories) && subcategories.length > 0 ? subcategories : undefined,
        startZoneIndex: Number(startZoneIndex || 0),
        maxStateDistricts,
        locationMeta,
        sessionId,
        resumeSessionId,
        resumeFolderId
      });
      startRequestRef.current = startRequest;
      const res = await startRequest;
      if (res?.runId || res?.sessionId) {
        setCurrentRun(res);
        const sid = res.sessionId || res.runId;
        activeSessionIdRef.current = String(sid);
        setActiveStreamSessionId(sid);
        if (sid !== sessionId) {
          try { streamRef.current?.reconnect(); } catch (_) {}
        }
      }
      return res;
    } catch (err) {
      setScanning(false);
      throw err;
    } finally {
      startPendingRef.current = false;
      startRequestRef.current = null;
    }
  }, []);

  const stopSweep = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    try {
      const pendingStart = startRequestRef.current;
      if (pendingStart) {
        const started = await pendingStart;
        const startedId = started?.sessionId || started?.runId;
        if (startedId) {
          activeSessionIdRef.current = String(startedId);
          setActiveStreamSessionId(startedId);
        }
      }
      const sessionId = activeSessionIdRef.current || currentRun?.sessionId || currentRun?.runId || currentRun?.id;
      if (sessionId) {
        activeSessionIdRef.current = String(sessionId);
        setActiveStreamSessionId(sessionId);
      }
      const result = await stopMasterSweepApi(sessionId || '');
      if (result?.ok === false) throw new Error(result.error || 'The server could not stop this Master sweep.');
      setScanning(false);
      return result;
    } finally {
      stoppingRef.current = false;
      setStopping(false);
    }
  }, [currentRun]);

  return {
    sseStatus, reconnectAttempts, health, telemetry, scanning, stopping, currentRun,
    activePoint, sweepProgress, startSweep, stopSweep, refreshHealth: checkServerHealth
  };
}
