/**
 * shared/utils/leadWorkerClient.js
 * Off-main-thread Web Worker utility for mobile/low-memory CSV, vCard, and lead deduplication.
 */

const WORKER_SCRIPT = `
function cleanCell(val) {
  let s = String(val == null ? '' : val);
  if (/^[=+\\-@\\t\\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

self.onmessage = (event) => {
  const { id, action, leads = [] } = event.data || {};
  try {
    if (action === 'DEDUPE') {
      const seen = new Set();
      const out = [];
      for (const l of leads) {
        const p = String(l.phone || '').replace(/\\D/g, '').slice(-10);
        const n = String(l.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const key = (p && p.length >= 6) ? ('p:' + p) : ('n:' + n);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(l);
      }
      self.postMessage({ id, ok: true, result: out });
      return;
    }

    if (action === 'BUILD_CSV') {
      const cols = ['Business Name', 'Category', 'City', 'Country', 'Phone', 'WhatsApp', 'Website', 'Address'];
      const lines = [cols.map(cleanCell).join(',')];
      for (const l of leads) {
        lines.push([
          l.name || '',
          l.category || '',
          l.city || '',
          l.country || '',
          l.phone || '',
          l.whatsappUrl || '',
          l.website || '',
          l.address || ''
        ].map(cleanCell).join(','));
      }
      self.postMessage({ id, ok: true, result: lines.join('\\r\\n') });
      return;
    }

    self.postMessage({ id, ok: false, error: 'Unsupported action' });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
`;

export function runLeadRamWorker(action, leads = []) {
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let url = '';
    let worker = null;
    const finish = (val) => {
      try { worker?.terminate(); } catch (_) {}
      try { if (url) URL.revokeObjectURL(url); } catch (_) {}
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 6000);
    try {
      url = URL.createObjectURL(new Blob([WORKER_SCRIPT], { type: 'application/javascript' }));
      worker = new Worker(url);
      worker.onmessage = (e) => {
        clearTimeout(timer);
        finish(e?.data?.ok ? e.data.result : null);
      };
      worker.onerror = () => {
        clearTimeout(timer);
        finish(null);
      };
      worker.postMessage({ id: 1, action, leads });
    } catch (_) {
      clearTimeout(timer);
      finish(null);
    }
  });
}
