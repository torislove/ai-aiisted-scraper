/**
 * shared/utils/browserRamWorker.js
 * Zero-extension Web Worker RAM compute pool for Chrome, Edge, Firefox,
 * and Android Chrome/PWA browsers. Keeps main thread responsive under heavy loads.
 */

const WORKER_SCRIPT = `
self.onmessage = function(e) {
  var msg = e.data || {};
  if (msg.type === 'NORMALIZE_BATCH' && Array.isArray(msg.leads)) {
    var seen = new Set();
    var out = [];
    for (var i = 0; i < msg.leads.length; i++) {
      var l = msg.leads[i];
      if (!l || !l.name) continue;
      var k = String(l.id || (l.name + '|' + (l.mobilePhone || l.phone || '')).toLowerCase());
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(l);
    }
    self.postMessage({ type: 'NORMALIZED', jobId: msg.jobId, count: out.length, leads: out });
  } else if (msg.type === 'PING') {
    self.postMessage({ type: 'PONG', ts: Date.now() });
  }
};
`;

export function readBrowserMemoryTelemetry() {
  if (typeof navigator === 'undefined') {
    return { ramGb: 8, cores: 4, isAndroid: false, isMobile: false, heapUsedMb: 0, workerThreads: 2 };
  }
  const ua = String(navigator.userAgent || '');
  const isAndroid = /Android/i.test(ua);
  const isMobile = isAndroid || /iPhone|iPad|iPod|Mobile/i.test(ua);
  const ramGb = Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : (isMobile ? 4 : 8);
  const cores = Number(navigator.hardwareConcurrency) > 0 ? Number(navigator.hardwareConcurrency) : 4;
  let heapUsedMb = 0;
  try {
    if (performance?.memory?.usedJSHeapSize) {
      heapUsedMb = Math.round(performance.memory.usedJSHeapSize / (1024 * 1024));
    }
  } catch (_) {}
  const workerThreads = isMobile
    ? (ramGb <= 3 ? 1 : 2)
    : (ramGb >= 16 ? Math.min(4, Math.max(2, Math.floor(cores / 4))) : 2);
  return { ramGb, cores, isAndroid, isMobile, heapUsedMb, workerThreads };
}

export function createBrowserRamPool() {
  const stats = readBrowserMemoryTelemetry();
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return {
      active: false,
      stats,
      dedupeBatch: (leads) => Promise.resolve(leads),
      destroy: () => {}
    };
  }

  let worker = null;
  let blobUrl = '';
  let reqSeq = 0;
  const pending = new Map();

  try {
    const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    blobUrl = URL.createObjectURL(blob);
    worker = new Worker(blobUrl);
    worker.onmessage = (ev) => {
      const d = ev.data || {};
      if (d.type === 'NORMALIZED' && pending.has(d.jobId)) {
        const resolve = pending.get(d.jobId);
        pending.delete(d.jobId);
        resolve(d.leads || []);
      }
    };
  } catch (_) {
    if (blobUrl) try { URL.revokeObjectURL(blobUrl); } catch (__) {}
    worker = null;
  }

  return {
    active: Boolean(worker),
    stats,
    dedupeBatch(leads = []) {
      if (!worker || !Array.isArray(leads) || leads.length < 30) return Promise.resolve(leads);
      const jobId = ++reqSeq;
      return new Promise((resolve) => {
        const t = setTimeout(() => {
          pending.delete(jobId);
          resolve(leads);
        }, 1200);
        pending.set(jobId, (res) => {
          clearTimeout(t);
          resolve(res);
        });
        try {
          worker.postMessage({ type: 'NORMALIZE_BATCH', jobId, leads });
        } catch (_) {
          clearTimeout(t);
          pending.delete(jobId);
          resolve(leads);
        }
      });
    },
    destroy() {
      pending.clear();
      if (worker) {
        try { worker.terminate(); } catch (_) {}
        worker = null;
      }
      if (blobUrl) {
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
        blobUrl = '';
      }
    }
  };
}
