// Scraper.co.in Cockpit Web Accelerator — server-governed edge worker.

import { computeLanePlan, normalizeSpeedMode } from './resourceGovernor.js';

const EXTENSION_VERSION = '3.3.1';
const HEARTBEAT_ALARM = 'scraper-heartbeat';
const METRICS_ALARM = 'scraper-metrics-tick';
const GOVERNOR_ALARM = 'scraper-governor-tick';
const HEARTBEAT_MINUTES = 0.5; // 30 s — server TTL is 90 s
const MAX_BODY_BYTES = 750_000;
const MAX_PAIRINGS = 6;
const MAX_RENDER_LANES = 2;
const SCRAPER_TAB_PATTERNS = [
  'https://scraper.co.in/*',
  'https://*.scraper.co.in/*',
  'https://master.scraper.co.in/*',
  'https://scraper-37c72.web.app/*',
  'https://scraper-37c72-master.web.app/*',
  'http://localhost/*',
  'http://127.0.0.1/*'
];

// Modern Desktop User-Agents (Chrome 131+ / Edge 131+ / Firefox 132+)
const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:132.0) Gecko/20100101 Firefox/132.0'
];

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

/* ---------------------------------------------------------------------------
 * Hardware Detection & Dynamic Lane Calculation
 * ------------------------------------------------------------------------- */

let HARDWARE = {
  ramGb: 8,
  freeRamGb: 0,
  freeRamEstimated: true,
  ramSource: 'declared',
  cpuCores: 8,
  cpuModel: '',
  cpuLoadPct: 0,
  osLabel: '',
  browserName: '',
  source: 'declared',
  activityState: 'active',
  batteryLevel: null,
  charging: null
};

let prevCpuSamples = null;
let ACTIVITY_STATE = 'active';
let BATTERY = { level: null, charging: null };
let SPEED_MODE = 'auto';
let USER_PAUSED = false;
let RAM_OVERRIDE_GB = 0;
let PLAN = computeLanePlan({ totalRamGb: 8, ramSource: 'declared', activityState: 'active' });
let SERVER_RECOMMENDED_LANES = null;

function detectWorkerBrowser() {
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  if (ua.includes('Edg/')) return 'Microsoft Edge';
  if (ua.includes('Firefox/')) return 'Mozilla Firefox';
  if (ua.includes('OPR/') || ua.includes('Opera/')) return 'Opera';
  if (ua.includes('Brave')) return 'Brave';
  return 'Google Chrome';
}

function detectWorkerOs() {
  if (typeof navigator === 'undefined') return 'Desktop OS';
  const plat = String(navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  const ua = String(navigator.userAgent || '').toLowerCase();
  if (plat.includes('win') || ua.includes('windows')) return 'Windows x64';
  if (plat.includes('mac') || ua.includes('macintosh')) return 'macOS';
  if (plat.includes('linux') || ua.includes('linux')) return 'Linux';
  return 'Desktop OS';
}

function navHardware() {
  const declared = Number(RAM_OVERRIDE_GB) > 0 ? Number(RAM_OVERRIDE_GB) : 0;
  return {
    ramGb: declared || (Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : 8),
    cpuCores: Number(navigator.hardwareConcurrency) > 0 ? Number(navigator.hardwareConcurrency) : 8,
    osLabel: detectWorkerOs(),
    browserName: detectWorkerBrowser()
  };
}

function computeCpuLoadFromProcessors(processors) {
  if (!Array.isArray(processors) || !processors.length) return HARDWARE.cpuLoadPct || 0;
  let activeDelta = 0;
  let totalDelta = 0;
  const nextSamples = processors.map((proc, i) => {
    const u = proc?.usage || {};
    const kernel = Number(u.kernel) || 0;
    const user = Number(u.user) || 0;
    const idle = Number(u.idle) || 0;
    const total = Number(u.total) || (kernel + user + idle);
    const active = kernel + user;
    const prev = prevCpuSamples?.[i];
    if (prev && total > prev.total) {
      totalDelta += (total - prev.total);
      activeDelta += Math.max(0, active - prev.active);
    }
    return { active, total };
  });
  prevCpuSamples = nextSamples;
  if (totalDelta <= 0) return HARDWARE.cpuLoadPct || 0;
  return Math.max(1, Math.min(100, Math.round((activeDelta / totalDelta) * 100)));
}

async function hydrateHardware() {
  const settings = await getSettings().catch(() => ({}));
  RAM_OVERRIDE_GB = Math.max(0, Math.min(512, Number(settings.ramOverrideGb) || 0));
  SPEED_MODE = normalizeSpeedMode(settings.speedMode);
  USER_PAUSED = Boolean(settings.paused);

  const nav = navHardware();
  let ramGb = nav.ramGb;
  let freeRamGb = 0;
  let cpuCores = nav.cpuCores;
  let cpuModel = HARDWARE.cpuModel || '';
  let cpuLoadPct = HARDWARE.cpuLoadPct || 0;
  let source = 'declared';

  try {
    const sysApi = globalThis.chrome?.['system'];
    if (sysApi?.memory?.getInfo) {
      const info = await sysApi.memory.getInfo();
      const gb = (bytes) => Number(((Number(bytes) || 0) / (1024 * 1024 * 1024)).toFixed(1));
      ramGb = Math.round(gb(info?.capacity)) || ramGb;
      freeRamGb = gb(info?.availableCapacity);
      source = 'system';
    }
    if (sysApi?.cpu?.getInfo) {
      const info = await sysApi.cpu.getInfo();
      cpuCores = Number(info?.numOfProcessors) || cpuCores;
      cpuModel = String(info?.modelName || cpuModel || '').trim();
      cpuLoadPct = computeCpuLoadFromProcessors(info?.processors);
      source = 'system';
    }
  } catch (e) {}

  if (source !== 'system') {
    ramGb = RAM_OVERRIDE_GB > 0 ? RAM_OVERRIDE_GB : (Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : 8);
  }

  HARDWARE = {
    ramGb: ramGb > 0 ? ramGb : 8,
    freeRamGb: source === 'system' ? freeRamGb : 0,
    freeRamEstimated: source !== 'system',
    ramSource: source === 'system' ? 'measured' : 'declared',
    cpuCores: cpuCores > 0 ? cpuCores : 8,
    cpuModel,
    cpuLoadPct,
    osLabel: nav.osLabel,
    browserName: nav.browserName,
    source,
    activityState: ACTIVITY_STATE,
    batteryLevel: BATTERY.level,
    charging: BATTERY.charging
  };
  return HARDWARE;
}

async function refreshActivityState() {
  try {
    if (chrome.idle?.queryState) {
      const state = await chrome.idle.queryState(60);
      ACTIVITY_STATE = state === 'idle' || state === 'locked' ? state : 'active';
    }
  } catch (_) {}
}

async function refreshBattery() {
  try {
    if (navigator.getBattery) {
      const battery = await navigator.getBattery();
      BATTERY = { level: Number(battery.level), charging: Boolean(battery.charging) };
    }
  } catch (_) {}
}

function hardware() {
  const nav = navHardware();
  return {
    ramGb: HARDWARE.ramGb || nav.ramGb || 8,
    freeRamGb: HARDWARE.freeRamGb || 0,
    freeRamEstimated: HARDWARE.freeRamEstimated !== false,
    ramSource: HARDWARE.ramSource || 'declared',
    cpuCores: HARDWARE.cpuCores || nav.cpuCores || 8,
    cpuModel: HARDWARE.cpuModel || '',
    cpuLoadPct: HARDWARE.cpuLoadPct || 0,
    osLabel: HARDWARE.osLabel || nav.osLabel,
    browserName: HARDWARE.browserName || nav.browserName,
    source: HARDWARE.source || 'declared',
    activityState: ACTIVITY_STATE,
    batteryLevel: BATTERY.level,
    charging: BATTERY.charging
  };
}

let ACTIVE_POLICY = {
  enabled: true,
  allowClient: true,
  allowMaster: true,
  maxLanes: 16,
  maxConcurrentTickets: 8,
  heartbeatIntervalMs: 2500,
  pausedReason: null,
  policyVersion: '2026.11-live'
};

function applyServerPolicy(nextPolicy) {
  if (!nextPolicy || typeof nextPolicy !== 'object') return ACTIVE_POLICY;
  ACTIVE_POLICY = {
    enabled: nextPolicy.enabled !== undefined ? Boolean(nextPolicy.enabled) : ACTIVE_POLICY.enabled,
    allowClient: nextPolicy.allowClient !== undefined ? Boolean(nextPolicy.allowClient) : ACTIVE_POLICY.allowClient,
    allowMaster: nextPolicy.allowMaster !== undefined ? Boolean(nextPolicy.allowMaster) : ACTIVE_POLICY.allowMaster,
    maxLanes: Number.isFinite(Number(nextPolicy.maxLanes)) ? Math.max(0, Math.min(32, Number(nextPolicy.maxLanes))) : ACTIVE_POLICY.maxLanes,
    maxConcurrentTickets: Number.isFinite(Number(nextPolicy.maxConcurrentTickets)) ? Math.max(0, Math.min(24, Number(nextPolicy.maxConcurrentTickets))) : ACTIVE_POLICY.maxConcurrentTickets,
    heartbeatIntervalMs: Number.isFinite(Number(nextPolicy.heartbeatIntervalMs)) ? Math.max(1500, Math.min(30000, Number(nextPolicy.heartbeatIntervalMs))) : ACTIVE_POLICY.heartbeatIntervalMs,
    pausedReason: nextPolicy.pausedReason ? String(nextPolicy.pausedReason) : null,
    policyVersion: String(nextPolicy.policyVersion || ACTIVE_POLICY.policyVersion)
  };
  return ACTIVE_POLICY;
}

/**
 * Real RAM-aware lane plan. Total RAM sets the tier; free RAM, CPU load,
 * user activity, battery and server policy then scale it up or down.
 */
function calculateOptimalLanes() {
  const hw = hardware();
  const policyMax = Math.min(
    Number(ACTIVE_POLICY.maxLanes ?? 16),
    SERVER_RECOMMENDED_LANES === null ? 32 : Number(SERVER_RECOMMENDED_LANES)
  );
  PLAN = computeLanePlan({
    totalRamGb: hw.ramGb,
    freeRamGb: hw.freeRamEstimated ? 0 : hw.freeRamGb,
    freeRamEstimated: hw.freeRamEstimated,
    ramSource: hw.ramSource,
    cpuLoadPct: hw.cpuLoadPct,
    activityState: ACTIVITY_STATE,
    batteryLevel: BATTERY.level,
    charging: BATTERY.charging,
    mode: SPEED_MODE,
    policyMaxLanes: Math.max(0, policyMax),
    paused: USER_PAUSED || !ACTIVE_POLICY.enabled
  });
  return PLAN.lanes;
}

function capabilities() {
  const lanes = calculateOptimalLanes();
  const caps = ['fetch', 'compact', 'ram_governor'];
  const offscreenApi = globalThis.chrome?.['offscreen'];
  if (offscreenApi) caps.push('offscreen_dom');
  return { caps, lanes, plan: PLAN };
}

/* ---------------------------------------------------------------------------
 * Real-Time Telemetry & Performance Metrics
 * ------------------------------------------------------------------------- */

let METRICS = {
  activeRequests: 0,
  completedLastInterval: 0,
  reqPerSec: 0,
  latencyAccumulatorMs: 0,
  latencySamples: 0,
  avgLatencyMs: 0,
  verifiedLeadsRouted: 0,
  totalBytesRelayed: 0,
  lastUpdated: Date.now()
};

function recordLatency(ms, bytes = 0) {
  METRICS.completedLastInterval += 1;
  METRICS.latencyAccumulatorMs += ms;
  METRICS.latencySamples += 1;
  if (bytes > 0) METRICS.totalBytesRelayed += bytes;
}

function refreshMetrics() {
  const now = Date.now();
  const elapsedSec = Math.max(1, (now - METRICS.lastUpdated) / 1000);
  METRICS.reqPerSec = parseFloat((METRICS.completedLastInterval / elapsedSec).toFixed(1));
  METRICS.avgLatencyMs = METRICS.latencySamples > 0
    ? Math.round(METRICS.latencyAccumulatorMs / METRICS.latencySamples)
    : 0;

  // Reset rolling window
  METRICS.completedLastInterval = 0;
  METRICS.latencyAccumulatorMs = 0;
  METRICS.latencySamples = 0;
  METRICS.lastUpdated = now;
}

/* ---------------------------------------------------------------------------
 * Settings Management & Multi-Workspace Pairing
 * ------------------------------------------------------------------------- */

const DEFAULTS = {
  serverBase: '',
  apiBase: '',
  userId: '',
  pairToken: '',
  pairings: [],
  relayedCount: 0,
  lastRelayAt: '',
  lastError: '',
  enabledOrigins: [],
  offlineQueue: [],
  lastOnlineAt: '',
  paused: false,
  ramOverrideGb: 0,
  speedMode: 'auto'
};

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const merged = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    if (stored[key] !== undefined) merged[key] = stored[key];
  }
  if (!Array.isArray(merged.pairings)) merged.pairings = [];
  return merged;
}

async function patchSettings(patch) {
  await chrome.storage.local.set(patch);
  return getSettings();
}

function normaliseBase(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  return raw;
}

function resolvePairings(settings) {
  const list = Array.isArray(settings.pairings)
    ? settings.pairings.filter((p) => p && normaliseBase(p.serverBase || p.apiBase))
    : [];
  if (list.length) return list;
  const legacyBase = normaliseBase(settings.serverBase);
  if (legacyBase) {
    return [{
      serverBase: legacyBase,
      apiBase: normaliseBase(settings.apiBase) || `${legacyBase}/api`,
      userId: String(settings.userId || ''),
      edition: /master/i.test(legacyBase) ? 'master' : 'client',
      lastPairedAt: ''
    }];
  }
  return [];
}

/* ---------------------------------------------------------------------------
 * Chrome Offscreen Document Lifecycle Management
 * ------------------------------------------------------------------------- */

let creatingOffscreenDoc = null;

async function ensureOffscreenDocument() {
  const offscreenApi = globalThis.chrome?.['offscreen'];
  if (!offscreenApi?.hasDocument) return false;

  try {
    const hasDoc = await offscreenApi.hasDocument();
    if (hasDoc) return true;

    if (creatingOffscreenDoc) {
      await creatingOffscreenDoc;
      return true;
    }

    creatingOffscreenDoc = offscreenApi.createDocument({
      url: 'offscreen.html',
      reasons: ['DOM_PARSER'],
      justification: 'Render JS-heavy directories without opening user tabs'
    });

    await creatingOffscreenDoc;
    creatingOffscreenDoc = null;
    return true;
  } catch (err) {
    creatingOffscreenDoc = null;
    return false;
  }
}

/* ---------------------------------------------------------------------------
 * Ticket Execution: Fetch Mode with Rate-Limit Resilience
 * ------------------------------------------------------------------------- */

function isPrivateTarget(raw) {
  try {
    const parsed = new URL(String(raw || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '0.0.0.0') return true;
    if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) return true;
    return false;
  } catch (_) {
    return true;
  }
}

async function compactHtml(html) {
  const raw = String(html || '');
  if (raw.length < 4000) return raw;
  if (!globalThis.chrome?.['offscreen']) return raw;
  try {
    await ensureOffscreenDocument();
    const compacted = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 2500);
      chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_COMPACT_HTML', html: raw }, (res) => {
        clearTimeout(timer);
        resolve(chrome.runtime.lastError ? null : res);
      });
    });
    return compacted?.ok && compacted.html ? String(compacted.html) : raw;
  } catch (_) {
    return raw;
  }
}

async function fetchTicket(ticket) {
  const url = String(ticket.targetUrl || '');
  if (!/^https?:\/\//i.test(url) || isPrivateTarget(url)) {
    return { ok: false, ticketId: ticket.ticketId, error: 'invalid_target' };
  }

  const timeoutMs = Math.min(25_000, Math.max(2000, Number(ticket.timeoutMs) || 12_000));
  const startTime = Date.now();
  METRICS.activeRequests += 1;

  let retriesLeft = 2;
  let lastError = null;

  while (retriesLeft >= 0) {
    const controller = new AbortController();
    activeControllers.add(controller);
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const method = String(ticket.method || 'GET').toUpperCase();
      const headers = {
        'User-Agent': getRandomUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        ...(ticket.headers && typeof ticket.headers === 'object' ? ticket.headers : {})
      };

      const fetchInit = {
        method,
        headers,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'follow',
        signal: controller.signal
      };

      if (method === 'POST' && typeof ticket.body === 'string') {
        fetchInit.body = ticket.body;
      }

      const res = await fetch(url, fetchInit);
      if (isPrivateTarget(res.url)) {
        clearTimeout(timer);
        activeControllers.delete(controller);
        METRICS.activeRequests = Math.max(0, METRICS.activeRequests - 1);
        return { ok: false, ticketId: ticket.ticketId, error: 'private_redirect_blocked' };
      }

      // Handle 429 Rate Limit or 503 Service Unavailable with exponential jitter backoff
      if ((res.status === 429 || res.status === 503) && retriesLeft > 0) {
        retriesLeft -= 1;
        clearTimeout(timer);
        const backoff = 350 * Math.pow(2, 2 - retriesLeft) + Math.random() * 300;
        await new Promise((r) => setTimeout(r, backoff));
        continue;
      }

      const text = await res.text();
      const isContactExtract = String(ticket.mode || '') === 'extract_contacts';
      const capped = text.length > MAX_BODY_BYTES ? text.slice(0, MAX_BODY_BYTES) : text;
      let parsedContacts = null;
      if (isContactExtract) {
        const emailSet = new Set((capped.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g) || []).map((e) => e.toLowerCase()).slice(0, 8));
        const tels = [];
        const telRe = /href=["']tel:([^"'>]+)["']/gi;
        let tm;
        while ((tm = telRe.exec(capped)) !== null && tels.length < 6) {
          tels.push(tm[1]);
        }
        const waM = capped.match(/https?:\/\/(?:api\.whatsapp\.com\/send\?phone=|wa\.me\/)([0-9+]+)/i);
        const igM = capped.match(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9_.-]{3,40})/i);
        const fbM = capped.match(/https?:\/\/(?:www\.|m\.)?(?:facebook|fb)\.com\/([a-zA-Z0-9_.-]{3,40})/i);
        const liM = capped.match(/https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/([a-zA-Z0-9_.-]{2,60})/i);
        parsedContacts = {
          emails: Array.from(emailSet),
          phones: tels,
          whatsappLink: waM ? `https://wa.me/${waM[1].replace(/\+/g, '')}` : '',
          instagram: igM ? `https://instagram.com/${igM[1]}` : '',
          facebook: fbM ? `https://facebook.com/${fbM[1]}` : '',
          linkedin: liM ? liM[0] : ''
        };
      }
      const compacted = isContactExtract ? '' : await compactHtml(capped);
      const latency = Date.now() - startTime;
      recordLatency(latency, compacted.length);
      METRICS.activeRequests = Math.max(0, METRICS.activeRequests - 1);
      activeControllers.delete(controller);
      clearTimeout(timer);

      return {
        ok: true,
        ticketId: ticket.ticketId,
        status: res.status,
        contentType: res.headers.get('content-type') || '',
        rawBody: compacted,
        ...(parsedContacts ? { parsedContacts } : {}),
        originalBytes: text.length
      };
    } catch (error) {
      clearTimeout(timer);
      activeControllers.delete(controller);
      lastError = error;
      if (error?.name !== 'AbortError' && retriesLeft > 0) {
        retriesLeft -= 1;
        await new Promise((r) => setTimeout(r, 400 + Math.random() * 200));
        continue;
      }
      break;
    }
  }

  METRICS.activeRequests = Math.max(0, METRICS.activeRequests - 1);
  return {
    ok: false,
    ticketId: ticket.ticketId,
    error: lastError?.name === 'AbortError' ? 'fetch_timeout' : String(lastError?.message || 'fetch_failed')
  };
}

/* ---------------------------------------------------------------------------
 * Dynamic Concurrency Queue for Rendering
 * ------------------------------------------------------------------------- */

let renderLanesInUse = 0;
const renderQueue = [];

function withRenderLane(task) {
  const maxLanes = Math.min(MAX_RENDER_LANES, calculateOptimalLanes());
  if (maxLanes <= 0) {
    return Promise.resolve({ ok: false, error: ACTIVE_POLICY.pausedReason || 'policy_paused' });
  }
  return new Promise((resolve) => {
    renderQueue.push(async () => {
      renderLanesInUse += 1;
      try {
        resolve(await task());
      } finally {
        renderLanesInUse -= 1;
        const dynamicMax = Math.min(MAX_RENDER_LANES, calculateOptimalLanes());
        if (renderQueue.length && renderLanesInUse < dynamicMax) {
          const next = renderQueue.shift();
          if (next) next();
        }
      }
    });

    if (renderLanesInUse < maxLanes) {
      const next = renderQueue.shift();
      if (next) next();
    }
  });
}

/* ---------------------------------------------------------------------------
 * Ticket Execution: Render Mode (Offscreen First, Background Tab Fallback)
 * ------------------------------------------------------------------------- */

async function renderTicket(ticket) {
  const url = String(ticket.targetUrl || '');
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, ticketId: ticket.ticketId, error: 'invalid_target' };
  }

  const startTime = Date.now();
  METRICS.activeRequests += 1;

  return withRenderLane(async () => {
    try {
      // 1. Try silent offscreen document rendering first
      const hasOffscreen = await ensureOffscreenDocument();
      if (hasOffscreen) {
        try {
          const offscreenResult = await new Promise((resolve) => {
            chrome.runtime.sendMessage({
              target: 'offscreen',
              type: 'OFFSCREEN_RENDER_URL',
              ticket
            }, (res) => {
              if (chrome.runtime.lastError || !res) {
                resolve(null);
              } else {
                resolve(res);
              }
            });
          });

          if (offscreenResult && offscreenResult.ok) {
            const latency = Date.now() - startTime;
            recordLatency(latency, offscreenResult.rawBody?.length || 0);
            return offscreenResult;
          }
        } catch (e) {
          // Fall through to tab fallback
        }
      }

      // 2. No hidden tabs: fall back to a governed direct fetch.
      return await fetchTicket(ticket);
    } catch (err) {
      return { ok: false, ticketId: ticket.ticketId, error: String(err?.message || 'render_failed') };
    } finally {
      METRICS.activeRequests = Math.max(0, METRICS.activeRequests - 1);
    }
  });
}

/* ---------------------------------------------------------------------------
 * Server Conversation & Heartbeat
 * ------------------------------------------------------------------------- */

function apiUrl(base, path) {
  return `${normaliseBase(base)}${path}`;
}

function heartbeatUrl(pairing) {
  const apiBase = normaliseBase(pairing?.apiBase);
  if (apiBase) {
    return apiBase.endsWith('/api') ? `${apiBase}/scrape/extension-heartbeat` : `${apiBase}/scrape/extension-heartbeat`;
  }
  return apiUrl(pairing?.serverBase, '/api/scrape/extension-heartbeat');
}

async function heartbeatPairing(pairing, meta) {
  const url = heartbeatUrl(pairing);
  if (!/^https?:\/\//i.test(url)) return { ok: false, reason: 'invalid_base' };

  const pairingEdition = pairing.edition
    || (/master|:5174/i.test(String(pairing.serverBase || '')) ? 'master' : 'client');

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-scraper-extension': EXTENSION_VERSION,
      'x-scraper-edition': pairingEdition,
      'x-scraper-source': 'extension',
      ...(pairing.userId ? { 'x-user-id': pairing.userId } : {})
    },
    credentials: 'omit',
    cache: 'no-store',
    body: JSON.stringify({
      installed: true,
      source: 'extension',
      version: EXTENSION_VERSION,
      edition: pairingEdition,
      ramGb: meta.ramGb,
      freeRamGb: meta.freeRamGb,
      freeRamEstimated: meta.freeRamEstimated,
      ramSource: meta.ramSource,
      ramOverrideGb: RAM_OVERRIDE_GB,
      cpuCores: meta.cpuCores,
      cpuModel: meta.cpuModel,
      cpuLoadPct: meta.cpuLoadPct,
      activityState: meta.activityState,
      batteryLevel: meta.batteryLevel,
      charging: meta.charging,
      speedMode: meta.speedMode,
      osLabel: meta.osLabel,
      browserName: meta.browserName,
      capabilities: meta.caps,
      lanes: meta.lanes,
      metrics: {
        reqPerSec: METRICS.reqPerSec,
        avgLatencyMs: METRICS.avgLatencyMs,
        activeRequests: METRICS.activeRequests
      },
      standalone: true
    })
  });

  if (!res.ok) {
    return { ok: false, reason: `http_${res.status}`, status: res.status };
  }

  const data = await res.json().catch(() => ({}));
  const policy = applyServerPolicy(data?.policy);
  SERVER_RECOMMENDED_LANES = Number.isFinite(Number(data?.recommendedLanes))
    ? Math.max(0, Math.min(32, Number(data.recommendedLanes)))
    : null;
  const localLanes = calculateOptimalLanes();
  const editionAllowed = policy.enabled && (pairingEdition === 'master' ? policy.allowMaster : policy.allowClient);
  const tickets = editionAllowed && localLanes > 0 && Array.isArray(data?.tickets)
    ? data.tickets.slice(0, Math.max(1, Number(data?.batchSize) || localLanes * 2))
    : [];
  if (tickets.length) {
    const relayBase = normaliseBase(pairing.apiBase) || `${normaliseBase(pairing.serverBase)}/api`;
    void runTickets(tickets, { apiBase: relayBase, serverBase: pairing.serverBase, userId: pairing.userId || '', edition: pairingEdition, pairToken: pairing.pairToken || '' });
  }

  return {
    ok: true,
    connected: Boolean(data?.connected),
    extensionOnly: Boolean(data?.extensionOnly),
    policy
  };
}

async function heartbeat({ force = false } = {}) {
  const settings = await getSettings();
  const pairings = resolvePairings(settings);
  if (!pairings.length) return { ok: false, reason: 'not_paired' };
  if (settings.paused && !force) return { ok: false, reason: 'paused' };

  await hydrateHardware();
  const hw = hardware();
  const { caps, lanes } = capabilities();

  let anyOk = false;
  let anyConnected = false;
  let extensionOnly = false;
  let lastFail = '';

  for (const pairing of pairings) {
    try {
      const outcome = await heartbeatPairing(pairing, { ...hw, caps, lanes });
      if (outcome.ok) {
        anyOk = true;
        if (outcome.connected) anyConnected = true;
        if (outcome.extensionOnly) extensionOnly = true;
      } else {
        lastFail = outcome.reason || 'heartbeat_failed';
      }
    } catch (error) {
      lastFail = String(error?.message || 'heartbeat_failed').slice(0, 160);
    }
  }

  if (anyOk) {
    if (Array.isArray(settings.offlineQueue) && settings.offlineQueue.length > 0 && pairings[0]) {
      const base = normaliseBase(pairings[0].apiBase) || `${normaliseBase(pairings[0].serverBase)}/api`;
      if (base) {
        try {
          const syncRes = await fetch(`${base}/scrape/extension-sync-offline`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-scraper-extension': EXTENSION_VERSION, ...(pairings[0].userId ? { 'x-user-id': pairings[0].userId } : {}) },
            body: JSON.stringify({ items: settings.offlineQueue })
          });
          if (syncRes.ok) await patchSettings({ offlineQueue: [] });
        } catch (_) {}
      }
    }
    await patchSettings({ lastError: '', lastOnlineAt: new Date().toISOString() });
    return { ok: true, connected: anyConnected, extensionOnly, offline: false };
  }
  const offlineMode = typeof navigator !== 'undefined' && navigator.onLine === false;
  await patchSettings({ lastError: offlineMode ? '' : (lastFail || 'standby_offline') });
  return { ok: false, offline: true, reason: lastFail || 'standby_offline' };
}

async function postResult(pairing, ticket, result) {
  const base = normaliseBase(pairing?.apiBase) || (normaliseBase(pairing?.serverBase) ? `${normaliseBase(pairing.serverBase)}/api` : '');
  if (!base) return;
  try {
    await fetch(`${base}/scrape/relay-result`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-scraper-extension': EXTENSION_VERSION,
        'x-scraper-edition': pairing.edition || 'client',
        ...(pairing.userId ? { 'x-user-id': pairing.userId } : {}),
        ...(pairing.pairToken ? { Authorization: `Bearer ${pairing.pairToken}` } : {})
      },
      credentials: 'omit',
      cache: 'no-store',
      body: JSON.stringify({
        ticketId: ticket.ticketId,
        signature: ticket.signature,
        ok: Boolean(result.ok),
        status: Number(result.status) || 0,
        contentType: String(result.contentType || ''),
        rawBody: String(result.rawBody || ''),
        ...(result.parsedContacts ? { parsedContacts: result.parsedContacts } : {}),
        error: String(result.error || '')
      })
    });
  } catch (error) {
    if (result?.ok) {
      try {
        const s = await getSettings();
        const q = Array.isArray(s.offlineQueue) ? s.offlineQueue : [];
        await patchSettings({
          offlineQueue: [...q, { name: ticket.businessName || ticket.targetUrl || 'Relay Capture', url: ticket.targetUrl || '', ticketId: ticket.ticketId, capturedAt: new Date().toISOString(), source: 'extension_offline_relay' }].slice(-250)
        });
      } catch (_) {}
    }
  }
}

/* ---------------------------------------------------------------------------
 * Ticket Dispatch
 * ------------------------------------------------------------------------- */

const executing = new Set();

async function recordRelayOutcome(result) {
  if (result?.ok) {
    const fresh = await getSettings();
    await patchSettings({
      relayedCount: (Number(fresh.relayedCount) || 0) + 1,
      lastRelayAt: new Date().toISOString()
    });
    METRICS.verifiedLeadsRouted += 1;
  } else {
    await patchSettings({ lastError: String(result?.error || 'relay_failed').slice(0, 160) });
  }
}

const ticketQueue = [];
let activeTickets = 0;
const activeControllers = new Set();

function abortActiveFetches() {
  for (const controller of activeControllers) {
    try { controller.abort(); } catch (_) {}
  }
  activeControllers.clear();
}

function pumpTicketQueue() {
  const max = Math.max(0, Math.min(16, Number(PLAN?.lanes) || 0));
  while (activeTickets < max && ticketQueue.length) {
    const job = ticketQueue.shift();
    const ticket = job?.ticket;
    if (!ticket?.ticketId || executing.has(ticket.ticketId)) continue;
    executing.add(ticket.ticketId);
    activeTickets += 1;

    (async () => {
      let result;
      try {
        result = ticket.mode === 'render'
          ? await renderTicket(ticket)
          : await fetchTicket(ticket);
      } catch (error) {
        result = { ok: false, ticketId: ticket.ticketId, error: String(error?.message || 'relay_failed') };
      } finally {
        executing.delete(ticket.ticketId);
        activeTickets = Math.max(0, activeTickets - 1);
      }

      await postResult(job.pairing, ticket, result);
      await recordRelayOutcome(result);
      pumpTicketQueue();
    })();
  }
}

async function runTickets(tickets, pairing) {
  const maxQueue = Math.max(2, (Number(PLAN?.lanes) || 1) * 2);
  for (const ticket of tickets) {
    if (!ticket?.ticketId || executing.has(ticket.ticketId)) continue;
    if (ticketQueue.length >= maxQueue) break;
    ticketQueue.push({ ticket, pairing });
  }
  pumpTicketQueue();
}

/* ---------------------------------------------------------------------------
 * Multi-Workspace Pairing
 * ------------------------------------------------------------------------- */

async function pair({ serverBase, apiBase, userId, pairToken, edition }) {
  const base = normaliseBase(serverBase);
  const resolvedApi = normaliseBase(apiBase) || (base ? `${base}/api` : '');
  if (!base && !resolvedApi) return { ok: false, error: 'invalid_server_base' };

  const effectiveServer = base || resolvedApi.replace(/\/api$/, '');
  const uid = String(userId || '');
  const cleanEdition = String(edition || (/master/i.test(effectiveServer) ? 'master' : 'client')).toLowerCase() === 'master'
    ? 'master'
    : 'client';
  const settings = await getSettings();
  const existing = resolvePairings(settings);
  const entry = {
    serverBase: effectiveServer,
    apiBase: resolvedApi,
    userId: uid,
    edition: cleanEdition,
    pairToken: String(pairToken || ''),
    lastPairedAt: new Date().toISOString()
  };

  const filtered = existing.filter(
    (p) => !(p.apiBase === entry.apiBase && p.userId === entry.userId && (p.edition || 'client') === cleanEdition)
  );
  const nextPairings = [entry, ...filtered].slice(0, MAX_PAIRINGS);

  await patchSettings({
    serverBase: effectiveServer,
    apiBase: resolvedApi,
    userId: uid,
    pairToken: String(pairToken || ''),
    pairings: nextPairings
  });

  const result = await heartbeat({ force: true });
  return { ok: result.ok, serverBase: effectiveServer, apiBase: resolvedApi, edition: cleanEdition, ...result };
}

/* ---------------------------------------------------------------------------
 * Instant Open-Tab Injection
 * ------------------------------------------------------------------------- */

async function injectIntoOpenScraperTabs() {
  if (!chrome.tabs?.query || !chrome.scripting?.executeScript) return 0;
  let injected = 0;
  try {
    const tabs = await chrome.tabs.query({ url: SCRAPER_TAB_PATTERNS });
    for (const tab of tabs || []) {
      if (!tab?.id) continue;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['contentBridge.js']
        });
        injected += 1;
      } catch (err) {}
    }
  } catch (err) {}
  return injected;
}

/* ---------------------------------------------------------------------------
 * Evergreen Runtime Permission Check (Zero Static Domain Disclosure)
 * ------------------------------------------------------------------------- */

async function permissionState() {
  let have = [];
  try {
    const current = await chrome.permissions.getAll();
    have = current.origins || [];
  } catch (error) {
    have = [];
  }

  const wildcard = have.includes('https://*/*');
  return {
    ok: true,
    wildcard,
    grantedCount: have.length
  };
}

async function requestWildcardAccess() {
  try {
    const granted = await chrome.permissions.request({ origins: ['https://*/*'] });
    const state = await permissionState();
    return { granted: Boolean(granted), ...state };
  } catch (error) {
    return { granted: false, error: String(error?.message || 'request_failed') };
  }
}

/* ---------------------------------------------------------------------------
 * Lifecycle & Alarms
 * ------------------------------------------------------------------------- */

async function ensureAlarms() {
  const existing = await chrome.alarms.get(HEARTBEAT_ALARM);
  if (!existing) {
    chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: HEARTBEAT_MINUTES, delayInMinutes: 0.1 });
  }
  const metricsAlarm = await chrome.alarms.get(METRICS_ALARM);
  if (!metricsAlarm) {
    chrome.alarms.create(METRICS_ALARM, { periodInMinutes: 0.1, delayInMinutes: 0.1 });
  }
  const governorAlarm = await chrome.alarms.get(GOVERNOR_ALARM);
  if (!governorAlarm) {
    chrome.alarms.create(GOVERNOR_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.05 });
  }
}

async function governorTick() {
  await refreshActivityState();
  await refreshBattery();
  await hydrateHardware();
  const previous = Number(PLAN?.lanes) || 0;
  const next = calculateOptimalLanes();
  if (next === 0) abortActiveFetches();
  try {
    if (chrome.action?.setBadgeText) {
      await chrome.action.setBadgeText({ text: next > 0 ? String(next) : '0' });
      await chrome.action.setBadgeBackgroundColor({ color: next > 0 ? '#0f766e' : '#9f1239' });
    }
  } catch (_) {}
  return { previous, next, plan: PLAN };
}

void governorTick();
if (typeof setInterval === 'function') {
  setInterval(() => { void governorTick(); }, 5000);
}

chrome.idle?.onStateChanged?.addListener(() => {
  void governorTick();
});

chrome.runtime.onInstalled.addListener(async (details) => {
  await ensureAlarms();
  if (details.reason === 'install') {
    await patchSettings({ relayedCount: 0 });
  }
  await hydrateHardware();
  await injectIntoOpenScraperTabs();
  await heartbeat({ force: true });
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await hydrateHardware();
  await injectIntoOpenScraperTabs();
  await heartbeat({ force: true });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) {
    await ensureAlarms();
    await heartbeat();
  } else if (alarm.name === METRICS_ALARM) {
    refreshMetrics();
    void hydrateHardware();
  } else if (alarm.name === GOVERNOR_ALARM) {
    await governorTick();
  }
});

/* ---------------------------------------------------------------------------
 * Message Bus
 * ------------------------------------------------------------------------- */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  switch (message.type) {
    case 'SCRAPER_EXT_PING':
      sendResponse({
        ok: true,
        version: EXTENSION_VERSION,
        status: ACTIVE_POLICY.enabled ? 'READY' : 'PAUSED',
        lanes: calculateOptimalLanes(),
        plan: PLAN,
        speedMode: SPEED_MODE,
        ramOverrideGb: RAM_OVERRIDE_GB,
        capabilities: capabilities().caps,
        policy: ACTIVE_POLICY
      });
      return false;

    case 'SCRAPER_EXT_EXECUTE_TICKET': {
      const ticket = message.ticket || {};
      if (!ACTIVE_POLICY.enabled || calculateOptimalLanes() <= 0) {
        sendResponse({ ok: false, ticketId: ticket.ticketId, error: ACTIVE_POLICY.pausedReason || 'policy_paused' });
        return false;
      }
      const run = ticket.mode === 'render' ? renderTicket(ticket) : fetchTicket(ticket);
      run.then(async (result) => {
        const settings = await getSettings();
        if (!message.fromPage) {
          const pairings = resolvePairings(settings);
          if (pairings.length) await postResult(pairings[0], ticket, result);
        }
        await recordRelayOutcome(result);
        sendResponse(result);
      });
      return true;
    }

    case 'SCRAPER_EXT_SET_POLICY':
      sendResponse({ ok: false, error: 'server_policy_only', policy: ACTIVE_POLICY });
      return false;

    case 'SCRAPER_EXT_PAIR':
      pair(message.payload || {}).then(sendResponse);
      return true;

    case 'SCRAPER_EXT_UNPAIR':
      patchSettings({ serverBase: '', apiBase: '', userId: '', pairToken: '', pairings: [] })
        .then(() => sendResponse({ ok: true }));
      return true;

    case 'SCRAPER_EXT_STATE':
      (async () => {
        await hydrateHardware();
        const [settings, sites] = await Promise.all([getSettings(), permissionState()]);
        const pairings = resolvePairings(settings);
        const lanes = calculateOptimalLanes();
        sendResponse({
          ok: true,
          version: EXTENSION_VERSION,
          ...hardware(),
          lanes,
          plan: PLAN,
          effectiveFreeRamGb: PLAN.freeRamGb,
          ramOverrideGb: RAM_OVERRIDE_GB,
          speedMode: SPEED_MODE,
          capabilities: capabilities().caps,
          policy: ACTIVE_POLICY,
          relayedCount: Number(settings.relayedCount) || 0,
          offlineQueuedCount: Array.isArray(settings.offlineQueue) ? settings.offlineQueue.length : 0,
          offlineQueue: Array.isArray(settings.offlineQueue) ? settings.offlineQueue : [],
          lastRelayAt: settings.lastRelayAt || '',
          lastOnlineAt: settings.lastOnlineAt || '',
          lastError: settings.lastError || '',
          offlineMode: typeof navigator !== 'undefined' ? navigator.onLine === false : false,
          paired: pairings.length > 0,
          serverBase: settings.serverBase || pairings[0]?.serverBase || '',
          pairings,
          paused: Boolean(settings.paused || !ACTIVE_POLICY.enabled),
          sites,
          metrics: {
            reqPerSec: METRICS.reqPerSec,
            avgLatencyMs: METRICS.avgLatencyMs,
            activeRequests: METRICS.activeRequests,
            verifiedLeadsRouted: METRICS.verifiedLeadsRouted,
            totalBytesRelayed: METRICS.totalBytesRelayed
          }
        });
      })().catch((err) => {
        try {
          sendResponse({ ok: false, error: err?.message || 'state_failed' });
        } catch (e) {}
      });
      return true;

    case 'SCRAPER_EXT_SET_PAUSED':
      (async () => {
        USER_PAUSED = Boolean(message.paused);
        await patchSettings({ paused: USER_PAUSED });
        const lanes = calculateOptimalLanes();
        if (lanes === 0) abortActiveFetches();
        sendResponse({ ok: true, paused: USER_PAUSED, lanes, plan: PLAN });
      })();
      return true;

    case 'SCRAPER_EXT_SET_SPEED_MODE':
      (async () => {
        const nextMode = normalizeSpeedMode(message.mode);
        SPEED_MODE = nextMode;
        await patchSettings({ speedMode: nextMode });
        const lanes = calculateOptimalLanes();
        if (lanes === 0) abortActiveFetches();
        sendResponse({ ok: true, speedMode: nextMode, lanes, plan: PLAN });
      })();
      return true;

    case 'SCRAPER_EXT_SET_RAM_OVERRIDE':
      (async () => {
        const raw = Number(message.ramGb);
        const ramGb = Number.isFinite(raw) && raw >= 0 ? Math.min(512, Math.round(raw)) : 0;
        RAM_OVERRIDE_GB = ramGb >= 2 ? ramGb : 0;
        await patchSettings({ ramOverrideGb: RAM_OVERRIDE_GB });
        await hydrateHardware();
        const lanes = calculateOptimalLanes();
        sendResponse({ ok: true, ramOverrideGb: RAM_OVERRIDE_GB, ramGb: hardware().ramGb, lanes, plan: PLAN });
      })();
      return true;

    case 'SCRAPER_EXT_HEARTBEAT':
      heartbeat({ force: true }).then(sendResponse);
      return true;

    case 'SCRAPER_EXT_SITE_GROUPS':
      permissionState().then(sendResponse);
      return true;

    case 'SCRAPER_EXT_REQUEST_SITES':
      requestWildcardAccess().then(sendResponse);
      return true;

    case 'SCRAPER_EXT_CLEAR_OFFLINE':
      patchSettings({ offlineQueue: [] }).then(() => sendResponse({ ok: true }));
      return true;

    default:
      return false;
  }
});

// Boot initialization
ensureAlarms();
injectIntoOpenScraperTabs();
