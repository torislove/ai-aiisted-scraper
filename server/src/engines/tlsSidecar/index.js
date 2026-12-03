'use strict';

/**
 * engines/tlsSidecar/index.js
 * Node.js client for Python TLS Impersonation Sidecar (curl_cffi + primp).
 * Bypasses Cloudflare on Justdial, YellowPages, PagesJaunes, and Yell with ~15MB RAM.
 */

const { createSemaphore } = require('../../services/concurrency');

const TLS_URL = process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003';
const tlsSemaphore = createSemaphore(6);

function combinedSignal(timeoutMs, signal) {
  const timer = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timer]) : timer;
}

let _tlsHealthCache = { healthy: null, checkedAt: 0 };
async function isTlsSidecarHealthy(force = false) {
  const now = Date.now();
  const ttl = _tlsHealthCache.healthy ? 15000 : 1500;
  if (!force && _tlsHealthCache.healthy !== null && now - _tlsHealthCache.checkedAt < ttl) {
    return _tlsHealthCache.healthy;
  }
  _tlsHealthCache.checkedAt = now;
  try {
    const res = await fetch(`${TLS_URL}/health`, { signal: AbortSignal.timeout(800) });
    if (res.ok) {
      const data = await res.json();
      _tlsHealthCache.healthy = data.status === 'ok';
      return _tlsHealthCache.healthy;
    }
  } catch (_) {}
  _tlsHealthCache.healthy = false;
  return false;
}

async function scrapeJustdialTls({ category, city, onLead, log = console.log }) {
  if (!(await isTlsSidecarHealthy())) return { success: false, leads: [] };
  try {
    const res = await fetch(`${TLS_URL}/scrape/justdial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, city }),
      signal: AbortSignal.timeout(15000)
    });

    if (!res.ok) return { success: false, leads: [] };
    const data = await res.json();
    const leads = data.leads || [];

    if (typeof onLead === 'function') {
      for (const lead of leads) {
        onLead(lead);
      }
    }
    return { success: true, count: leads.length, leads };
  } catch (err) {
    log(`[TLS Sidecar Justdial] Notice: ${err.message}`);
    return { success: false, error: err.message, leads: [] };
  }
}

async function scrapeYellowpagesTls({ category, city, state, country = 'US', maxPages = 3, signal, onLead, log = console.log }) {
  if (signal?.aborted || !(await isTlsSidecarHealthy())) return { success: false, leads: [] };
  return tlsSemaphore.run(async () => {
    if (signal?.aborted) return { success: false, leads: [] };
    try {
      const res = await fetch(`${TLS_URL}/scrape/yellowpages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, city, state, country, maxPages }),
        signal: combinedSignal(18000, signal)
      });

      if (!res.ok) return { success: false, leads: [] };
      const data = await res.json();
      const leads = data.leads || [];

      if (typeof onLead === 'function') {
        for (const lead of leads) {
          onLead(lead);
        }
      }
      return { success: true, count: leads.length, leads };
    } catch (err) {
      if (err?.name !== 'AbortError') log(`[TLS Sidecar YellowPages] Notice: ${err.message}`);
      return { success: false, error: err.message, leads: [] };
    }
  });
}

async function crawlWebsiteContactsTls(url, timeoutSec = 8, signal) {
  if (signal?.aborted || !(await isTlsSidecarHealthy())) return null;
  return tlsSemaphore.run(async () => {
    try {
      const res = await fetch(`${TLS_URL}/crawl/website`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, timeout: timeoutSec }),
        signal: combinedSignal((timeoutSec + 3) * 1000, signal)
      });

      if (!res.ok) return null;
      const data = await res.json();
      return data.contacts || null;
    } catch (_) {
      return null;
    }
  });
}

async function scrapeDirectoryTls({ category, city, country = 'GB', engine = '', maxPages = 2, signal, onLead, log = () => {} }) {
  if (signal?.aborted || !(await isTlsSidecarHealthy())) return { success: false, leads: [] };
  return tlsSemaphore.run(async () => {
    if (signal?.aborted) return { success: false, leads: [] };
    try {
      const res = await fetch(`${TLS_URL}/scrape/directory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, city, country, engine, maxPages }),
        signal: combinedSignal(16000, signal)
      });
      if (!res.ok) return { success: false, leads: [] };
      const data = await res.json();
      const leads = data.leads || [];
      if (typeof onLead === 'function') {
        for (const lead of leads) onLead(lead);
      }
      return { success: true, count: leads.length, leads };
    } catch (err) {
      if (err?.name !== 'AbortError') log(`[TLS Directory ${country}] Notice: ${err.message}`);
      return { success: false, error: err.message, leads: [] };
    }
  });
}

module.exports = {
  isTlsSidecarHealthy,
  scrapeJustdialTls,
  scrapeYellowpagesTls,
  scrapeDirectoryTls,
  crawlWebsiteContactsTls
};
