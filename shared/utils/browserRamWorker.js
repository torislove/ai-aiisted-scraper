/**
 * shared/utils/browserRamWorker.js
 * Zero-extension Web Worker RAM compute pool for Chrome, Edge, Firefox,
 * and Android Chrome/PWA browsers. Keeps main thread responsive under heavy loads.
 */

const WORKER_SCRIPT = `
function cleanCsvCell(v) {
  var s = String(v == null ? '' : v);
  if (/^[=+\\-@\\t\\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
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
  } else if (msg.type === 'FILTER_SORT' && Array.isArray(msg.leads)) {
    var q = String(msg.query || '').toLowerCase().trim();
    var res = [];
    for (var j = 0; j < msg.leads.length; j++) {
      var item = msg.leads[j];
      if (!item) continue;
      if (q && !(String(item.name || '').toLowerCase().indexOf(q) !== -1 || String(item.city || '').toLowerCase().indexOf(q) !== -1 || String(item.locality || '').toLowerCase().indexOf(q) !== -1 || String(item.phone || '').toLowerCase().indexOf(q) !== -1)) {
        continue;
      }
      res.push(item);
    }
    self.postMessage({ type: 'FILTERED', jobId: msg.jobId, count: res.length, leads: res });
  } else if (msg.type === 'BUILD_CSV' && Array.isArray(msg.leads)) {
    var cols = msg.columns || ['Business Name', 'Category', 'Mobile', 'Phone', 'Email', 'Website', 'Instagram', 'Facebook', 'City'];
    var rows = [cols.map(cleanCsvCell).join(',')];
    for (var r = 0; r < msg.leads.length; r++) {
      var x = msg.leads[r] || {};
      rows.push([x.name, x.matchedSubcategory || x.category, x.mobilePhone, x.phone, x.email, x.website, x.instagram, x.facebook, x.city].map(cleanCsvCell).join(','));
    }
    self.postMessage({ type: 'CSV_BUILT', jobId: msg.jobId, csv: rows.join('\\r\\n') });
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
  let heapLimitMb = 0;
  try {
    if (performance?.memory?.usedJSHeapSize) {
      heapUsedMb = Math.round(performance.memory.usedJSHeapSize / (1024 * 1024));
      heapLimitMb = Math.round((performance.memory.jsHeapSizeLimit || 0) / (1024 * 1024));
    }
  } catch (_) {}
  const crashGuardActive = heapLimitMb > 0 && (heapUsedMb / heapLimitMb) > 0.74;
  const workerThreads = crashGuardActive
    ? 1
    : (isMobile
      ? (ramGb <= 3 ? 1 : (ramGb >= 6 ? Math.min(4, Math.max(2, Math.floor(cores / 2))) : 2))
      : (ramGb >= 8 ? Math.min(8, Math.max(4, Math.floor(cores / 2))) : Math.min(4, Math.max(2, Math.floor(cores / 2)))));
  return { ramGb, cores, isAndroid, isMobile, heapUsedMb, heapLimitMb, crashGuardActive, workerThreads };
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

  const workers = [];
  let blobUrl = '';
  let reqSeq = 0;
  let rrCursor = 0;
  const pending = new Map();

  try {
    const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
    blobUrl = URL.createObjectURL(blob);
    const poolSize = Math.max(1, Math.min(8, stats.workerThreads || 2));
    for (let i = 0; i < poolSize; i += 1) {
      const w = new Worker(blobUrl);
      w.onmessage = (ev) => {
        const d = ev.data || {};
        if ((d.type === 'NORMALIZED' || d.type === 'FILTERED' || d.type === 'CSV_BUILT') && pending.has(d.jobId)) {
          const resolve = pending.get(d.jobId);
          pending.delete(d.jobId);
          resolve(d.type === 'CSV_BUILT' ? (d.csv || '') : (d.leads || []));
        }
      };
      workers.push(w);
    }
  } catch (_) {
    for (const w of workers) { try { w.terminate(); } catch (__) {} }
    workers.length = 0;
    if (blobUrl) try { URL.revokeObjectURL(blobUrl); } catch (__) {}
  }

  function dispatchJob(type, payload, fallbackVal, timeoutMs = 1500) {
    if (workers.length === 0) return Promise.resolve(fallbackVal);
    const jobId = ++reqSeq;
    const worker = workers[rrCursor % workers.length];
    rrCursor += 1;
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        pending.delete(jobId);
        resolve(fallbackVal);
      }, timeoutMs);
      pending.set(jobId, (res) => {
        clearTimeout(t);
        resolve(res);
      });
      try {
        worker.postMessage({ type, jobId, ...payload });
      } catch (_) {
        clearTimeout(t);
        pending.delete(jobId);
        resolve(fallbackVal);
      }
    });
  }

  return {
    active: workers.length > 0,
    stats: { ...stats, activeWorkers: workers.length },
    dedupeBatch(leads = []) {
      if (workers.length === 0 || !Array.isArray(leads) || leads.length === 0) return Promise.resolve(leads);
      return dispatchJob('NORMALIZE_BATCH', { leads }, leads, 1200);
    },
    filterSort(leads = [], query = '') {
      if (workers.length === 0 || !Array.isArray(leads) || leads.length === 0) return Promise.resolve(leads);
      return dispatchJob('FILTER_SORT', { leads, query }, leads, 1500);
    },
    buildCsv(leads = [], columns = null) {
      if (workers.length === 0 || !Array.isArray(leads) || leads.length === 0) return Promise.resolve(null);
      return dispatchJob('BUILD_CSV', { leads, columns }, null, 3000);
    },
    destroy() {
      pending.clear();
      while (workers.length > 0) {
        const w = workers.pop();
        try { w?.terminate(); } catch (_) {}
      }
      if (blobUrl) {
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
        blobUrl = '';
      }
    }
  };
}
