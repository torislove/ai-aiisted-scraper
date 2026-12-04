'use strict';

/**
 * local-engine/leadUplink.js
 * Cache-free streaming uploader: forwards ONLY normalized, deduplicated leads
 * and folder metadata in compact batches (<= 50 leads) directly to the live server,
 * clearing uploaded batches from RAM immediately on HTTP 200 ACK.
 */

function createLeadUplink({
  serverUrl = '',
  masterKey = '',
  bearerToken = '',
  fetchImpl = global.fetch,
  batchSize = 50,
  onStats = null
} = {}) {
  const cleanUrl = String(serverUrl || process.env.LIVE_SERVER_URL || process.env.ADMIN_VAULT_SYNC_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const mKey = String(masterKey || process.env.MASTER_KEY || '').trim();
  const token = String(bearerToken || '').trim();
  const enabled = Boolean(cleanUrl && (mKey || token) && typeof fetchImpl === 'function');

  const queue = [];
  const seenKeys = new Set();
  const stats = {
    enabled,
    serverUrl: cleanUrl,
    queued: 0,
    uploaded: 0,
    batchesSent: 0,
    failedBatches: 0,
    lastError: ''
  };
  let flushing = null;

  function buildHeaders() {
    const h = { 'Content-Type': 'application/json' };
    if (mKey) h['x-master-key'] = mKey;
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  }

  function emitStats() {
    stats.queued = queue.length;
    if (typeof onStats === 'function') {
      try { onStats({ ...stats }); } catch (_) {}
    }
  }

  async function initRemoteSession(meta = {}) {
    if (!enabled) return { ok: false, skipped: true };
    try {
      const res = await fetchImpl(`${cleanUrl}/api/local-uplink/session-start`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify(meta),
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        stats.lastError = `session-start HTTP ${res.status}`;
        return { ok: false, status: res.status };
      }
      return await res.json();
    } catch (err) {
      stats.lastError = err?.message || 'session-start failed';
      return { ok: false, error: stats.lastError };
    }
  }

  function leadKey(l) {
    return String(l?.placeId || l?.id || `${String(l?.name || '').toLowerCase()}::${String(l?.mobilePhone || l?.phone || '')}`);
  }

  function enqueueLead(lead) {
    if (!lead || !lead.name) return false;
    const k = leadKey(lead);
    if (seenKeys.has(k)) return false;
    if (seenKeys.size > 40000) seenKeys.clear();
    seenKeys.add(k);
    if (!enabled) return false;
    queue.push(lead);
    emitStats();
    if (queue.length >= batchSize && !flushing) {
      flush({ maxBatches: 1 }).catch(() => {});
    }
    return true;
  }

  async function sendBatch(leads, progress = null) {
    const payload = {
      leads,
      ...(progress && typeof progress === 'object' ? { progress } : {})
    };
    const res = await fetchImpl(`${cleanUrl}/api/local-uplink/leads`, {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Uplink HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }
    return await res.json();
  }

  async function flush({ progress = null, maxBatches = 0 } = {}) {
    if (!enabled) return { ok: true, skipped: true, uploaded: 0 };
    while (flushing) {
      if (maxBatches > 0 && !progress) return flushing;
      await flushing.catch(() => {});
    }
    flushing = (async () => {
      let sentThisCall = 0;
      let batches = 0;
      try {
        while (queue.length > 0 || (progress && batches === 0)) {
          const chunk = queue.splice(0, batchSize);
          if (chunk.length === 0 && !progress) break;
          await sendBatch(chunk, queue.length === 0 ? progress : null);
          stats.uploaded += chunk.length;
          stats.batchesSent += 1;
          sentThisCall += chunk.length;
          batches += 1;
          emitStats();
          if (chunk.length === 0 || (maxBatches > 0 && batches >= maxBatches)) break;
        }
        stats.lastError = '';
        return { ok: true, uploaded: sentThisCall, stats: { ...stats } };
      } catch (err) {
        stats.failedBatches += 1;
        stats.lastError = err?.message || 'uplink error';
        emitStats();
        return { ok: false, error: stats.lastError, stats: { ...stats } };
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  return {
    initRemoteSession,
    enqueueLead,
    flush,
    getStats: () => ({ ...stats, queued: queue.length })
  };
}

module.exports = { createLeadUplink };
