/**
 * master/src/v2/hooks/useMasterStream.js
 * Isolated SSE + Master Sweep Execution hook for Master Fleet UI.
 * Calls /api/master/scrape/start and propagates sessionId cleanly.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { createLiveStream } from '../liveStream';
import { streamUrl, fallbackStreamUrl, getHealth, getScrapeJobs, getVendors, setActiveStreamSessionId, getActiveStreamSessionId } from '../api';
import { getMasterJobStatus, startMasterSweepApi, stopMasterSweepApi } from '../apiMaster';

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
  const selectedFolderRef = useRef(false);
  const startRequestRef = useRef(null);
  const startPendingRef = useRef(false);
  const stoppingRef = useRef(false);
  const terminalSessionIdRef = useRef('');
  const lastDoneKeyRef = useRef('');
  const wasConnectedRef = useRef(false);
  const callbacksRef = useRef({ onVendorReceived, onActivePoint, onSweepFinished });
  callbacksRef.current = { onVendorReceived, onActivePoint, onSweepFinished };

  const reconcileSessionLeads = useCallback(async (sid) => {
    if (!sid) return;
    try {
      const list = await getVendors({ session: sid });
      if (mountedRef.current && String(sid) === activeSessionIdRef.current && Array.isArray(list)) {
        for (const lead of list) callbacksRef.current.onVendorReceived?.(lead, sid);
      }
    } catch (_) {}
  }, []);

  const finalizeIfTerminal = useCallback((payload) => {
    const st = String(payload?.status || '').toLowerCase();
    if (st !== 'stopped' && st !== 'complete' && st !== 'completed' && st !== 'target_reached' && st !== 'error') return;
    setScanning(false);
    setStopping(false);
    stoppingRef.current = false;
    terminalSessionIdRef.current = String(payload?.sessionId || activeSessionIdRef.current || '');
    setActivePoint((prev) => (prev ? { ...prev, activeWorkers: [] } : null));
    const doneKey = `${payload?.sessionId || 'active'}:${st}`;
    if (lastDoneKeyRef.current === doneKey) return;
    lastDoneKeyRef.current = doneKey;
    const sid = payload?.sessionId || activeSessionIdRef.current;
    if (sid) void reconcileSessionLeads(sid);
    callbacksRef.current.onSweepFinished?.(payload);
  }, [reconcileSessionLeads]);

  const checkServerHealth = useCallback(async () => {
    try {
      const data = await getHealth();
      if (mountedRef.current && data) {
        setHealth((prev) => (prev?.status === data?.status ? prev : data));
      }
      if (mountedRef.current && !selectedFolderRef.current && !startPendingRef.current) {
        try {
          const jobsRes = await getScrapeJobs();
          if (!mountedRef.current || selectedFolderRef.current || startPendingRef.current) return;
          const running = (jobsRes?.jobs || []).filter((job) => ['running', 'enriching'].includes(job.status) && Boolean(job.isMaster));
          const live = activeSessionIdRef.current
            ? running.find((job) => String(job.sessionId) === activeSessionIdRef.current)
            : running[0];
          if (live && mountedRef.current) {
            const attached = activeSessionIdRef.current !== String(live.sessionId);
            activeSessionIdRef.current = String(live.sessionId);
            terminalSessionIdRef.current = '';
            setActiveStreamSessionId(live.sessionId);
            setCurrentRun((prev) => String(prev?.sessionId || prev?.runId || '') === String(live.sessionId) ? prev : live);
            setScanning(true);
            setSweepProgress((prev) => ({ ...prev, ...live }));
            if (attached) streamRef.current?.reconnect();
          } else if (activeSessionIdRef.current && mountedRef.current) {
            const selectedId = activeSessionIdRef.current;
            const saved = await getMasterJobStatus(selectedId);
            if (saved?.ok && selectedId === activeSessionIdRef.current && selectedId !== terminalSessionIdRef.current && !startPendingRef.current && ['complete', 'completed', 'target_reached', 'stopped', 'error'].includes(String(saved.status || '').toLowerCase())) {
              setSweepProgress((prev) => ({ ...prev, ...saved }));
              finalizeIfTerminal(saved);
            }
          }
        } catch (_) {}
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
          const sid = String(v.sessionId || actual?.sessionId || '');
          if (sid && sid === activeSessionIdRef.current) callbacksRef.current.onVendorReceived?.(actual, sid);
        } catch {}
      });
      es.addEventListener('activePoint', (e) => {
        try {
          const pt = JSON.parse(e.data);
          if (mountedRef.current && pt.sessionId && String(pt.sessionId) === activeSessionIdRef.current && terminalSessionIdRef.current !== activeSessionIdRef.current) {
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
      es.addEventListener('session_expired', (e) => {
        try {
          const info = JSON.parse(e.data || '{}');
          if (startPendingRef.current) return;
          if (!info.sessionId || activeSessionIdRef.current === String(info.sessionId)) {
            activeSessionIdRef.current = '';
            setActiveStreamSessionId('');
            checkServerHealth();
          }
        } catch (_) {}
      });
      const acceptSessionEvent = (payload) => {
        const incomingId = String(payload?.sessionId || '').trim();
        if (!incomingId) return false;
        const activeId = activeSessionIdRef.current;
        if (activeId && activeId !== incomingId) return false;
        if (!activeId && !startPendingRef.current) return false;
        const status = String(payload?.status || '').toLowerCase();
        const terminal = ['complete', 'completed', 'target_reached', 'stopped', 'error'].includes(status);
        if (!startPendingRef.current && terminalSessionIdRef.current === incomingId && !terminal) return false;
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
            setSweepProgress((prev) => ({ ...prev, ...st }));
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
        if (st === 'open') {
          checkServerHealth();
          if (wasConnectedRef.current && activeSessionIdRef.current) {
            void reconcileSessionLeads(activeSessionIdRef.current);
          }
          wasConnectedRef.current = true;
        }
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
  }, [checkServerHealth, finalizeIfTerminal, reconcileSessionLeads]);

  useEffect(() => {
    if (!scanning) return undefined;
    let cancelled = false;
    const syncJob = async () => {
      const sid = activeSessionIdRef.current;
      if (!sid || startPendingRef.current) return;
      try {
        const job = await getMasterJobStatus(sid);
        if (cancelled || !mountedRef.current || !job?.ok || sid !== activeSessionIdRef.current || startPendingRef.current) return;
        setSweepProgress((prev) => ({ ...prev, ...job }));
        if (job.currentZone || (Array.isArray(job.activeWorkers) && job.activeWorkers.length > 0)) {
          const w0 = job.activeWorkers?.[0];
          setActivePoint((prev) => ({
            ...(prev || {}),
            name: w0?.name || job.currentZone || prev?.name || '',
            zoneIndex: w0?.zoneIndex || prev?.zoneIndex || 0,
            totalZones: job.totalMandalsAcrossAll || prev?.totalZones || 0,
            completedZones: job.overallCompletedMandals ?? prev?.completedZones ?? 0,
            stage: w0?.stage || prev?.stage || '',
            activeWorkers: job.activeWorkers || [],
            recentZones: job.recentZones || prev?.recentZones || [],
            cityEtaSec: job.cityEtaSec
          }));
        }
        if (['complete', 'completed', 'target_reached', 'stopped', 'error'].includes(String(job.status || '').toLowerCase())) {
          finalizeIfTerminal(job);
        }
        try { window.dispatchEvent(new Event('scraper:folders-refresh')); } catch (_) {}
      } catch (_) { /* ignore transient error */ }
    };
    const timer = setInterval(syncJob, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [scanning, finalizeIfTerminal]);

  const startSweep = useCallback(async ({ query, location, country = 'IN', selectedZones, subcategories, targetLeads = 0, startZoneIndex = 0, maxStateDistricts = 12, locationMeta, sessionId, resumeSessionId, resumeFolderId }) => {
    try {
      lastDoneKeyRef.current = '';
      terminalSessionIdRef.current = '';
      startPendingRef.current = true;
      setScanning(true);
      setStopping(false);
      setActivePoint(null);
      setSweepProgress({
        current: Number(startZoneIndex || 0),
        total: 0,
        overallCompletedMandals: Number(startZoneIndex || 0),
        totalMandalsAcrossAll: 0,
        maxLeads: Number(targetLeads) || 0,
        vendorsFound: 0,
        recentZones: [],
        speed: '0/min'
      });
      const requestedSessionId = sessionId || resumeSessionId;
      if (requestedSessionId) {
        activeSessionIdRef.current = String(requestedSessionId);
        setActiveStreamSessionId(requestedSessionId);
      } else {
        activeSessionIdRef.current = '';
        setActiveStreamSessionId('');
      }
      const startRequest = startMasterSweepApi({
        query,
        location,
        country,
        selectedZones: Array.isArray(selectedZones) && selectedZones.length > 0 ? selectedZones : undefined,
        subcategories: Array.isArray(subcategories) && subcategories.length > 0 ? subcategories : undefined,
        targetLeads: Number(targetLeads) > 0 ? Number(targetLeads) : 0,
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
        const doneCount = Number(res.completedZones ?? startZoneIndex ?? 0);
        activeSessionIdRef.current = String(sid);
        setActiveStreamSessionId(sid);
        setSweepProgress((prev) => ({
          ...prev,
          sessionId: sid,
          folderId: res.folderId || resumeFolderId || prev.folderId || '',
          status: 'running',
          overallCompletedMandals: doneCount,
          totalMandalsAcrossAll: Number(res.totalZones || prev.totalMandalsAcrossAll || 0),
          vendorsFound: Number(res.existingLeadsCount ?? prev.vendorsFound ?? 0),
          currentZone: res.zones?.[Math.min((res.zones?.length || 1) - 1, doneCount)]?.name || prev.currentZone || '',
          zones: Array.isArray(res.zones) ? res.zones : prev.zones,
          maxLeads: Number(targetLeads) || 0
        }));
        try { streamRef.current?.reconnect(); } catch (_) {}
        try { window.dispatchEvent(new Event('scraper:folders-refresh')); } catch (_) {}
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
      if (!sessionId) throw new Error('This search has not registered yet. Try pausing again shortly.');
      const result = await stopMasterSweepApi(sessionId);
      if (result?.ok === false) throw new Error(result.error || 'The server could not stop this Master sweep.');
      finalizeIfTerminal({ sessionId: sessionId || result?.sessionId, status: result?.status || 'stopped', serverConfirmed: true });
      return result;
    } finally {
      stoppingRef.current = false;
      setStopping(false);
    }
  }, [currentRun, finalizeIfTerminal]);

  const syncFolderProgress = useCallback((patch = {}) => {
    selectedFolderRef.current = true;
    const sessionId = String(patch.sessionId || '');
    const isRunning = Boolean(sessionId) && ['running', 'enriching'].includes(patch.status);
    setScanning(isRunning);
    setStopping(false);
    setActivePoint(null);
    setCurrentRun(isRunning ? patch : null);
    activeSessionIdRef.current = sessionId;
    terminalSessionIdRef.current = isRunning ? '' : sessionId;
    lastDoneKeyRef.current = '';
    setActiveStreamSessionId(sessionId);
    setSweepProgress(patch);
    if (isRunning) streamRef.current?.reconnect();
  }, []);

  const syncResumeSession = useCallback((res = {}) => {
    const sid = res?.sessionId || res?.runId || '';
    if (!sid) return;
    lastDoneKeyRef.current = '';
    setCurrentRun(res);
    setStopping(false);
    setScanning(true);
    setActivePoint(null);
    activeSessionIdRef.current = String(sid);
    terminalSessionIdRef.current = '';
    setActiveStreamSessionId(sid);
    const doneCount = Number(res.completedZones ?? 0);
    setSweepProgress((prev) => ({
      ...prev,
      sessionId: sid,
      folderId: res.folderId || prev.folderId || '',
      status: res.status || 'running',
      interrupted: false,
      overallCompletedMandals: doneCount,
      totalMandalsAcrossAll: Number(res.totalZones || prev.totalMandalsAcrossAll || 1),
      vendorsFound: Number(res.existingLeadsCount ?? prev.vendorsFound ?? 0),
      zones: Array.isArray(res.zones) ? res.zones : prev.zones,
      currentZone: res.zones?.[Math.min((res.zones?.length || 1) - 1, doneCount)]?.name || prev.currentZone || ''
    }));
    try { streamRef.current?.reconnect(); } catch (_) {}
    try { window.dispatchEvent(new Event('scraper:folders-refresh')); } catch (_) {}
  }, []);

  return {
    sseStatus, reconnectAttempts, health, telemetry, scanning, stopping, currentRun,
    activePoint, sweepProgress, startSweep, stopSweep, syncFolderProgress, syncResumeSession, refreshHealth: checkServerHealth
  };
}
