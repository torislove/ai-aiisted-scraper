'use strict';

const fs = require('fs');
const path = require('path');

function createAdminVaultSync({
  outboxFile,
  syncUrl = '',
  masterKey = '',
  originId = 'default',
  autoSync = true,
  fetchImpl = globalThis.fetch,
  retryBaseMs = 1000,
  batchSize = 50
} = {}) {
  const endpoint = String(syncUrl || '').trim().replace(/\/+$/, '');
  const apiKey = String(masterKey || '').trim();
  const origin = String(originId || 'default');
  const pending = new Map();
  const delivered = new Set();
  let timer = null;
  let activeFlush = null;
  let retryCount = 0;
  let lastError = '';
  let lastSuccessAt = 0;
  let sequence = 0;
  if (autoSync && endpoint && !apiKey) lastError = 'MASTER_KEY is required for central Admin vault replication.';

  function keyFor(lead) {
    return `${origin}:${String(lead?.id || '')}`;
  }

  function appendRecords(records) {
    if (!outboxFile || !records.length) return;
    fs.mkdirSync(path.dirname(outboxFile), { recursive: true });
    fs.appendFileSync(outboxFile, `${records.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  }

  function compactIfLarge() {
    if (!outboxFile) return;
    try {
      if (!fs.existsSync(outboxFile) || fs.statSync(outboxFile).size < 20 * 1024 * 1024) return;
      const rows = [
        ...Array.from(pending.entries(), ([key, item]) => ({ op: 'put', key, lead: item.lead, version: item.version })),
        ...Array.from(delivered, (key) => ({ op: 'ack', key }))
      ];
      const tmp = `${outboxFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, rows.length ? `${rows.map((r) => JSON.stringify(r)).join('\n')}\n` : '', 'utf8');
      fs.renameSync(tmp, outboxFile);
    } catch (err) {
      lastError = `Outbox compaction failed: ${err.message}`;
      console.error('[AdminVaultSync] outbox compaction failed', { origin, error: err.message });
    }
  }

  function loadOutbox() {
    if (!outboxFile || !fs.existsSync(outboxFile)) return;
    try {
      const raw = fs.readFileSync(outboxFile, 'utf8');
      const lastNewline = raw.lastIndexOf('\n');
      const complete = lastNewline >= 0 ? raw.slice(0, lastNewline + 1) : '';
      if (complete.length !== raw.length) fs.writeFileSync(outboxFile, complete, 'utf8');
      for (const line of complete.split(/\r?\n/)) {
        if (!line) continue;
        try {
          const row = JSON.parse(line);
          if (row.op === 'put' && row.key && row.lead?.id) {
            delivered.delete(row.key);
            pending.set(row.key, { key: row.key, lead: row.lead, version: row.version || ++sequence });
          } else if (row.op === 'ack' && row.key) {
            pending.delete(row.key);
            delivered.add(row.key);
          }
        } catch (_) { /* Ignore a truncated final record; pending puts remain recoverable. */ }
      }
    } catch (err) {
      lastError = `Outbox read failed: ${err.message}`;
      console.error('[AdminVaultSync] outbox read failed', { origin, error: err.message });
    }
  }

  function schedule(delay = 250) {
    if (!endpoint || !apiKey || typeof fetchImpl !== 'function' || pending.size === 0 || timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delay);
    timer.unref?.();
  }

  function enqueue(lead) {
    if (!autoSync || !endpoint || !lead?.id || (!lead.name && !lead.title)) return false;
    const key = keyFor(lead);
    const payload = { ...lead, sandboxOriginId: lead.sandboxOriginId || origin };
    const item = { key, lead: payload, version: ++sequence };
    pending.set(key, item);
    delivered.delete(key);
    try {
      appendRecords([{ op: 'put', key, lead: payload, version: item.version }]);
    } catch (err) {
      lastError = `Outbox write failed: ${err.message}`;
      console.error('[AdminVaultSync] outbox write failed', { origin, error: err.message });
    }
    schedule();
    return true;
  }

  function enqueueExisting(leads = []) {
    if (!endpoint || !Array.isArray(leads)) return 0;
    const additions = [];
    for (const lead of leads) {
      if (!lead?.id || (!lead.name && !lead.title)) continue;
      const key = keyFor(lead);
      if (delivered.has(key) || pending.has(key)) continue;
      const payload = { ...lead, sandboxOriginId: lead.sandboxOriginId || origin };
      const item = { key, lead: payload, version: ++sequence };
      pending.set(key, item);
      additions.push({ op: 'put', key, lead: payload, version: item.version });
    }
    try {
      appendRecords(additions);
    } catch (err) {
      lastError = `Outbox write failed: ${err.message}`;
      console.error('[AdminVaultSync] outbox write failed', { origin, error: err.message });
    }
    if (additions.length) schedule(0);
    return additions.length;
  }

  async function flush() {
    if (!endpoint || !apiKey || typeof fetchImpl !== 'function' || pending.size === 0) return status();
    if (activeFlush) return activeFlush;
    activeFlush = (async () => {
      try {
        while (pending.size) {
          const batch = Array.from(pending.values()).slice(0, Math.max(1, batchSize));
          const headers = { 'Content-Type': 'application/json' };
          headers['x-master-key'] = apiKey;
          const response = await fetchImpl(`${endpoint}/api/admin/vault/ingest`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ leads: batch.map((item) => item.lead) }),
            signal: AbortSignal.timeout(15000)
          });
          let result = {};
          try { result = await response.json(); } catch (_) { /* handled by validation */ }
          if (!response.ok || result.ok !== true || Number(result.ingested) < batch.length) {
            throw new Error(result.message || result.error || `Admin vault returned HTTP ${response.status}`);
          }
          const accepted = batch.filter((item) => pending.get(item.key)?.version === item.version);
          appendRecords(accepted.map((item) => ({ op: 'ack', key: item.key })));
          for (const item of accepted) {
            pending.delete(item.key);
            delivered.add(item.key);
          }
          lastSuccessAt = Date.now();
          lastError = '';
          retryCount = 0;
          compactIfLarge();
        }
      } catch (err) {
        retryCount += 1;
        const message = err.message || String(err);
        if (message !== lastError) {
          console.warn('[AdminVaultSync] delivery failed; retaining outbox for retry', {
            origin, pending: pending.size, error: message
          });
        }
        lastError = message;
      } finally {
        activeFlush = null;
        if (pending.size) {
          const delay = Math.min(60000, retryBaseMs * (2 ** Math.min(Math.max(0, retryCount - 1), 6)));
          schedule(delay);
        }
      }
      return status();
    })();
    return activeFlush;
  }

  function status() {
    return {
      configured: Boolean(endpoint && apiKey && typeof fetchImpl === 'function'),
      autoSync: Boolean(autoSync),
      pending: pending.size,
      lastError,
      lastSuccessAt,
      syncing: Boolean(activeFlush)
    };
  }

  function close() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  if (autoSync) {
    loadOutbox();
    schedule(0);
  }

  return { enqueue, enqueueExisting, flush, status, close };
}

async function pushBatchesDirect({
  batchesIterable,
  syncUrl = '',
  masterKey = '',
  bearerToken = '',
  originId = 'default',
  fetchImpl = globalThis.fetch,
  paceMs = 25,
  onBatch = null
} = {}) {
  const endpoint = String(syncUrl || '').trim().replace(/\/+$/, '');
  const apiKey = String(masterKey || '').trim();
  const token = String(bearerToken || '').trim();
  if (!endpoint || (!apiKey && !token) || typeof fetchImpl !== 'function') {
    throw new Error('syncUrl and either masterKey or bearerToken are required.');
  }
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['x-master-key'] = apiKey;
  if (token) headers.Authorization = `Bearer ${token}`;

  let batchesSent = 0;
  let totalSent = 0;
  let totalAccepted = 0;
  for (const rawBatch of batchesIterable || []) {
    const batch = Array.isArray(rawBatch)
      ? rawBatch.filter((l) => l && (l.name || l.title)).map((l) => ({ ...l, sandboxOriginId: l.sandboxOriginId || originId }))
      : [];
    if (batch.length === 0) continue;
    const response = await fetchImpl(`${endpoint}/api/admin/vault/ingest`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ leads: batch }),
      signal: AbortSignal.timeout(20000)
    });
    let result = {};
    try { result = await response.json(); } catch (_) {}
    if (!response.ok || result.ok !== true) {
      throw new Error(result.message || result.error || `Remote vault ingest returned HTTP ${response.status}`);
    }
    batchesSent += 1;
    totalSent += batch.length;
    totalAccepted += Number(result.ingested ?? batch.length);
    if (typeof onBatch === 'function') onBatch({ batchesSent, totalSent, totalAccepted });
    if (paceMs > 0) await new Promise((r) => setTimeout(r, paceMs));
  }
  return { ok: true, batchesSent, totalSent, totalAccepted };
}

module.exports = { createAdminVaultSync, pushBatchesDirect };
