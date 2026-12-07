'use strict';

/**
 * server/src/routes/extensionRoutes.js
 * Coordinates Chrome/Edge/Firefox v3.3.1 heartbeats, governed lane plans,
 * offline lead outbox syncing, and signed relay results.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const store = require('../store');
const sse = require('../sse');
const geo = require('../geo');
const { assertCountryEnabled } = require('../countryRegistry');
const { normalizeScrapeIntent } = require('../services/queryNormalizer');
const { classifyQuery, passesUniversalPurityGate } = require('../taxonomy/classifier');
const { getSubvectorsForQuery } = require('../taxonomy');
const { normalizeLead } = require('../engines/contract');
const { sanitizeSafeUrl } = require('../middleware/security');

const { getExtensionPolicy, isEditionAllowedByPolicy, clampLanesWithPolicy, computeGovernedLanes } = require('../services/extensionPolicy');

const OFFICIAL_EDGE_STORE_URL = 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm';
const STORE_URLS = {
  edge: String(process.env.VITE_EXTENSION_STORE_URL_EDGE || OFFICIAL_EDGE_STORE_URL).trim(),
  chrome: String(process.env.VITE_EXTENSION_STORE_URL_CHROME || process.env.VITE_EXTENSION_STORE_URL || '').trim(),
  firefox: String(process.env.VITE_EXTENSION_STORE_URL_FIREFOX || '').trim()
};

const EXTENSION_DIR = path.resolve(__dirname, '../../../extension');
const connectedWorkers = new Map(); // workerKey -> { id, version, ramGb, freeRamGb, cpuCores, cpuModel, cpuLoadPct, osLabel, gpuLabel, browserName, browserVersion, lanes, policy, capabilities, metrics, lastSeen }
const queuedTickets = new Map();    // workerKey -> Array<ticket>
const pendingTickets = new Map();   // ticketId -> { resolve, timer, createdAt }
const TICKET_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(24).toString('hex');

function signTicket(ticketId, targetUrl, expiresAt) {
  return crypto
    .createHmac('sha256', TICKET_SECRET)
    .update(`${ticketId}|${targetUrl}|${expiresAt}`)
    .digest('hex')
    .slice(0, 32);
}

function resolveEdition(req, body = {}) {
  const raw = String(body.edition || req?.headers?.['x-scraper-edition'] || req?.query?.edition || 'client').toLowerCase();
  return raw === 'master' ? 'master' : 'client';
}

function resolveSource(req, body = {}) {
  const raw = String(body.source || req?.headers?.['x-scraper-source'] || (body.version ? 'extension' : 'page')).toLowerCase();
  return raw === 'page' ? 'page' : 'extension';
}

function resolveWorkerKey(req, edition = resolveEdition(req), source = resolveSource(req)) {
  const uid = req?.user?.id || req?.user?.uid || req?.headers?.['x-user-id'] || '';
  const identity = String(uid || req?.ip || 'local_edge').trim() || 'local_edge';
  return `${edition}:${source}:${identity}`;
}

function collectExtensionFiles(dir, prefix = '', browser = 'chrome') {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name === 'manifest.firefox.json' || name === 'STORE-LISTING.md' || name === 'HOW-TO-INSTALL.txt') continue;
    if (name.endsWith('.bak') || name.endsWith('.tmp')) continue;
    if (name === 'manifest.json') {
      const targetManifest = browser === 'firefox'
        ? path.join(dir, 'manifest.firefox.json')
        : path.join(dir, 'manifest.json');
      const parsed = JSON.parse(fs.readFileSync(targetManifest, 'utf8'));
      if (browser !== 'firefox' && parsed.browser_specific_settings) {
        delete parsed.browser_specific_settings;
      }
      out.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify(parsed, null, 2), 'utf8') });
      continue;
    }
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const st = fs.statSync(full);
    if (st.isDirectory()) out.push(...collectExtensionFiles(full, rel, browser));
    else out.push({ name: rel.replace(/\\/g, '/'), data: fs.readFileSync(full) });
  }
  return out;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }
  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function getActiveWorkers(userId = '', edition = 'client') {
  const now = Date.now();
  const active = [];
  for (const [k, w] of connectedWorkers.entries()) {
    if (now - w.lastSeen > 95_000) {
      connectedWorkers.delete(k);
      queuedTickets.delete(k);
    } else if (w.edition === edition && (!userId || String(w.identity) === String(userId))) {
      active.push(w);
    }
  }
  return active.sort((a, b) => (b.source === 'extension' ? 1 : 0) - (a.source === 'extension' ? 1 : 0));
}

function dispatchBlindTicket({ targetUrl, mode = 'fetch', userId = '', businessName = '', timeoutMs = 18000, edition = 'client' } = {}) {
  const cleanUrl = sanitizeSafeUrl(targetUrl);
  if (!cleanUrl) return Promise.resolve({ ok: false, error: 'invalid_url' });
  if (!userId) return Promise.resolve({ ok: false, error: 'no_worker_identity' });
  const workerEdition = edition === 'master' ? 'master' : 'client';
  const pool = getActiveWorkers(userId, workerEdition);
  const targetWorker = pool[0];
  if (!targetWorker) return Promise.resolve({ ok: false, error: 'no_extension_worker' });
  const activePolicy = targetWorker.policy || getExtensionPolicy({ edition: workerEdition, userId: targetWorker.id, hardware: targetWorker });
  if (!isEditionAllowedByPolicy(activePolicy, workerEdition) || Number(activePolicy.maxLanes) <= 0) {
    return Promise.resolve({ ok: false, error: activePolicy.pausedReason || 'policy_paused' });
  }

  const ticketId = `tkt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const expiresAt = Date.now() + 30_000;
  const normalizedMode = mode === 'render' ? 'render' : (mode === 'extract_contacts' ? 'extract_contacts' : 'fetch');
  const ticket = {
    ticketId,
    targetUrl: cleanUrl,
    mode: normalizedMode,
    businessName: String(businessName || '').slice(0, 80),
    expiresAt,
    timeoutMs: Math.min(25_000, Math.max(4000, Number(timeoutMs) || 16_000)),
    signature: signTicket(ticketId, cleanUrl, expiresAt)
  };

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingTickets.delete(ticketId);
      resolve({ ok: false, ticketId, error: 'extension_ticket_timeout' });
    }, ticket.timeoutMs + 2000);

    pendingTickets.set(ticketId, {
      resolve,
      timer,
      createdAt: Date.now(),
      expectedSig: ticket.signature,
      ownerIdentity: String(userId),
      edition: workerEdition,
      targetUrl: cleanUrl
    });
    const q = queuedTickets.get(targetWorker.id) || [];
    if (q.length >= 40) {
      clearTimeout(timer);
      pendingTickets.delete(ticketId);
      resolve({ ok: false, ticketId, error: 'queue_full' });
      return;
    }
    q.push(ticket);
    queuedTickets.set(targetWorker.id, q);
  });
}

const siteConfigStore = require('../services/siteConfigStore');

function getLiveStoreUrls() {
  const extCfg = siteConfigStore.getPublicSiteConfig()?.extensions || {};
  return {
    edge: extCfg.edgeUrl || STORE_URLS.edge,
    chrome: extCfg.chromeUrl || STORE_URLS.chrome,
    firefox: extCfg.firefoxUrl || STORE_URLS.firefox
  };
}

function registerExtensionRoutes(app) {
  app.get(['/api/scrape/extension-status', '/api/extension/status'], (req, res) => {
    const edition = resolveEdition(req);
    const identity = String(req?.user?.id || req?.user?.uid || req.headers['x-user-id'] || '').trim();
    const active = getActiveWorkers(identity, edition);
    const top = active[0] || null;
    const policy = getExtensionPolicy({ req, edition, userId: identity || resolveWorkerKey(req, edition), hardware: top || {} });
    const lanes = top ? clampLanesWithPolicy(top.lanes || 0, policy, edition) : 0;
    const liveStoreUrls = getLiveStoreUrls();
    res.json({
      success: true,
      connected: active.length > 0,
      active: active.length > 0,
      workers: active.length,
      edition,
      version: top?.version || '3.3.1',
      lanes,
      recommendedLanes: lanes,
      ramGb: top?.ramGb || 0,
      freeRamGb: top?.freeRamGb || 0,
      freeRamEstimated: top?.freeRamEstimated !== false,
      effectiveFreeRamGb: top?.plan?.freeRamGb || 0,
      ramSource: top?.ramSource || 'unknown',
      ramOverrideGb: top?.ramOverrideGb || 0,
      cpuCores: top?.cpuCores || 0,
      cpuModel: top?.cpuModel || '',
      cpuLoadPct: top?.cpuLoadPct || 0,
      activityState: top?.activityState || 'unknown',
      batteryLevel: top?.batteryLevel ?? null,
      charging: top?.charging ?? null,
      speedMode: top?.speedMode || 'auto',
      osLabel: top?.osLabel || '',
      gpuLabel: top?.gpuLabel || '',
      browserName: top?.browserName || '',
      browserVersion: top?.browserVersion || '',
      capabilities: top?.capabilities || ['fetch'],
      plan: top?.plan || null,
      storeUrl: liveStoreUrls.edge,
      storeUrls: liveStoreUrls,
      policy,
      offlineSupported: true
    });
  });

  app.post('/api/scrape/extension-heartbeat', (req, res) => {
    const b = req.body || {};
    const edition = resolveEdition(req, b);
    const source = resolveSource(req, b);
    const identity = String(req?.user?.id || req?.user?.uid || req.headers['x-user-id'] || req.ip || 'local_edge').trim() || 'local_edge';
    const workerKey = resolveWorkerKey(req, edition, source);
    const policy = getExtensionPolicy({ req, edition, userId: identity, hardware: b });
    const governed = computeGovernedLanes({
      ramGb: b.ramGb,
      freeRamGb: b.freeRamGb,
      freeRamEstimated: b.freeRamEstimated === true,
      ramSource: b.ramSource,
      cpuLoadPct: b.cpuLoadPct,
      activityState: b.activityState,
      batteryLevel: b.batteryLevel,
      charging: b.charging,
      speedMode: b.speedMode
    }, policy.maxLanes);
    const effectiveLanes = isEditionAllowedByPolicy(policy, edition)
      ? Math.max(0, Math.min(governed.lanes, Number(policy.maxLanes) || 0))
      : 0;
    const plan = { ...governed, lanes: effectiveLanes, serverCap: Number(policy.maxLanes) || 0 };

    connectedWorkers.set(workerKey, {
      id: workerKey,
      identity,
      source,
      edition,
      version: String(b.version || req.headers['x-scraper-extension'] || '3.3.1'),
      ramGb: Number(b.ramGb || 8),
      freeRamGb: Number(b.freeRamGb || 0),
      freeRamEstimated: b.freeRamEstimated !== false,
      ramSource: String(b.ramSource || 'declared').slice(0, 24),
      ramOverrideGb: Number(b.ramOverrideGb || 0),
      cpuCores: Number(b.cpuCores || 4),
      cpuModel: String(b.cpuModel || '').slice(0, 80),
      cpuLoadPct: Math.min(100, Math.max(0, Number(b.cpuLoadPct || 0))),
      activityState: String(b.activityState || 'active').slice(0, 16),
      batteryLevel: Number.isFinite(Number(b.batteryLevel)) ? Number(b.batteryLevel) : null,
      charging: typeof b.charging === 'boolean' ? b.charging : null,
      speedMode: String(b.speedMode || 'auto').slice(0, 16),
      osLabel: String(b.osLabel || '').slice(0, 48),
      gpuLabel: String(b.gpuLabel || '').slice(0, 64),
      browserName: String(b.browserName || '').slice(0, 32),
      browserVersion: String(b.browserVersion || '').slice(0, 24),
      lanes: effectiveLanes,
      plan,
      policy,
      capabilities: Array.isArray(b.capabilities) ? b.capabilities : ['fetch'],
      metrics: b.metrics || {},
      lastSeen: Date.now()
    });

    const allowed = isEditionAllowedByPolicy(policy, edition) && effectiveLanes > 0;
    const q = queuedTickets.get(workerKey) || [];
    const maxBatch = allowed
      ? Math.max(1, Math.min(24, Number(policy.maxConcurrentTickets) || effectiveLanes * 2, effectiveLanes * 2))
      : 0;
    const batch = maxBatch > 0 ? q.splice(0, maxBatch) : [];
    queuedTickets.set(workerKey, q);
    res.json({
      ok: true,
      connected: true,
      extensionOnly: String(process.env.SCRAPER_EXTENSION_ONLY || '').toLowerCase() === 'true',
      effectiveLanes,
      recommendedLanes: effectiveLanes,
      batchSize: maxBatch,
      plan,
      policy,
      tickets: batch
    });
  });

  app.post('/api/scrape/relay-result', (req, res) => {
    const { ticketId, signature } = req.body || {};
    if (!ticketId || !pendingTickets.has(ticketId)) {
      return res.status(404).json({ ok: false, error: 'Unknown or expired ticket' });
    }
    const entry = pendingTickets.get(ticketId);
    const suppliedSig = Buffer.from(String(signature || ''), 'utf8');
    const expectedSig = Buffer.from(String(entry.expectedSig || ''), 'utf8');
    const sigValid = suppliedSig.length === expectedSig.length
      && suppliedSig.length > 0
      && crypto.timingSafeEqual(suppliedSig, expectedSig);
    if (!sigValid) {
      return res.status(403).json({ ok: false, error: 'Invalid ticket signature' });
    }
    const maxRawBytes = Number(process.env.MEMORY_LIMIT_MB || 0) > 0 && Number(process.env.MEMORY_LIMIT_MB) <= 820 ? 650_000 : 1_500_000;
    if (String(req.body?.rawBody || '').length > maxRawBytes) {
      return res.status(413).json({ ok: false, error: 'Relay payload too large' });
    }
    const identity = String(req?.user?.id || req?.user?.uid || req.headers['x-user-id'] || '').trim();
    if (entry.ownerIdentity && identity && entry.ownerIdentity !== identity) {
      return res.status(403).json({ ok: false, error: 'Ticket belongs to another worker' });
    }
    pendingTickets.delete(ticketId);
    clearTimeout(entry.timer);
    entry.resolve(req.body);
    return res.json({ ok: true, received: true });
  });

  // User-RAM Zone Plan: gives paired browser workers server-policy-bounded zone telemetry
  app.get('/api/scrape/zone-plan', async (req, res) => {
    try {
      const edition = String(req.query.edition || req.headers['x-scraper-edition'] || 'client').toLowerCase() === 'master'
        ? 'master'
        : 'client';
      const policy = getExtensionPolicy({ req, edition, userId: resolveWorkerKey(req) });
      if (!isEditionAllowedByPolicy(policy, edition)) {
        return res.status(403).json({ ok: false, error: policy.pausedReason || 'Paused by server policy', policy });
      }
      const rawCat = String(req.query.category || req.query.q || 'Businesses').trim();
      const rawLoc = String(req.query.location || req.query.city || '').trim();
      const reqCc = assertCountryEnabled(req.query.country || 'IN');
      const norm = normalizeScrapeIntent({ query: rawCat, location: rawLoc, country: reqCc });
      const cleanQuery = norm.query || rawCat;
      const cleanLoc = norm.location || rawLoc;
      const cc = assertCountryEnabled(norm.country || reqCc);
      const zoneMode = String(req.query.zoneMode || 'all').toLowerCase() === 'smart' ? 'smart' : 'all';
      const geoData = cleanLoc ? await geo.resolveZonesAsync(cleanLoc, cc, { zoneMode }) : { cityName: cc, country: cc, zones: [] };
      const specificity = classifyQuery(cleanQuery, cc);
      res.json({
        ok: true,
        query: cleanQuery,
        cityName: geoData.cityName || cleanLoc,
        country: cc,
        zoneMode,
        totalZones: Array.isArray(geoData.zones) ? geoData.zones.length : 0,
        specificity: { intentType: specificity.intentType, label: specificity.label, businessModelLabel: specificity.businessModelLabel },
        policy,
        zones: (geoData.zones || []).slice(0, 2500)
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  // User-RAM Client Ingest: deduplicates & saves browser/extension extracted leads live
  app.post('/api/scrape/client-ingest', (req, res) => {
    try {
      const items = Array.isArray(req.body?.leads) ? req.body.leads.slice(0, 400) : [];
      const query = String(req.body?.query || 'Businesses').trim();
      const city = String(req.body?.city || '').trim();
      const cc = assertCountryEnabled(req.body?.country || 'IN');
      const sid = String(req.body?.sessionId || `ram_${Date.now().toString(36)}`).trim();
      const ownerUserId = String(req.user?.id || req.user?.uid || '').trim();
      const allowDev = Boolean(req.user?.isLocalDev && process.env.ENFORCE_LOCAL_QUOTA === '0');
      if ((!ownerUserId || ownerUserId === 'default' || req.user?.isLocalDev) && !allowDev) {
        return res.status(401).json({ ok: false, error: 'Authentication required for lead ingest.' });
      }
      const specificity = classifyQuery(query, cc);
      let ingested = 0;
      for (const raw of items) {
        if (!raw || (!raw.name && !raw.title)) continue;
        const norm = normalizeLead({ ...raw, country: raw.country || cc, city: raw.city || city, query }, raw.source || 'user_ram_worker');
        if (!passesUniversalPurityGate(norm, specificity)) continue;
        norm.ownerUserId = ownerUserId;
        norm.businessModel = specificity.businessModelLabel || norm.businessModel || 'Service';
        norm.intentType = specificity.intentType || 'service';
        const saved = store.saveVendor(norm, sid);
        if (saved?.lead && (saved.isNewForSession || saved.enriched)) {
          sse.broadcastVendor(saved.lead, sid, { ownerUserId });
          ingested += 1;
        }
      }
      res.json({ ok: true, ingested, sessionId: sid });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/scrape/extension-sync-offline', (req, res) => {
    const ownerUserId = String(req.user?.id || req.user?.uid || '').trim();
    const allowDev = Boolean(req.user?.isLocalDev && process.env.ENFORCE_LOCAL_QUOTA === '0');
    if ((!ownerUserId || ownerUserId === 'default' || req.user?.isLocalDev) && !allowDev) {
      return res.status(401).json({ ok: false, error: 'Authentication required for extension sync.' });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 200) : [];
    let imported = 0;
    for (const raw of items) {
      const leadName = String(raw?.name || raw?.title || '').trim();
      if (!leadName) continue;
      const norm = normalizeLead({
        name: leadName,
        phone: raw.phones?.[0] || '',
        phones: raw.phones || [],
        email: raw.emails?.[0] || '',
        emails: raw.emails || [],
        whatsappLink: sanitizeSafeUrl(raw.whatsapp, { whatsappOnly: true }),
        website: sanitizeSafeUrl(raw.website || raw.url),
        country: raw.country || req.body?.country || 'IN',
        city: raw.city || 'Extension Capture',
        source: raw.source || 'extension_offline_tab'
      }, 'extension_offline_tab');
      norm.ownerUserId = ownerUserId;
      store.saveVendor(norm, raw.sessionId || `ext_offline_${ownerUserId}`);
      imported += 1;
    }
    res.json({ ok: true, imported, synced: imported });
  });

  // Public source packaging removed: distribute signed store builds only.
}

module.exports = { registerExtensionRoutes, dispatchBlindTicket, getActiveWorkers };
