/**
 * relayAgent.js — Cockpit-Scoped Server-Policy & User-RAM Relay Agent
 * ============================================================================
 * Shared verbatim between Client and Master Cockpits:
 *   1. Detects installed browser extension & collects live PC hardware metrics
 *   2. Continuously heartbeats with server pricing/quota policy verification
 *   3. Syncs server policy updates instantly to the extension background worker
 *   4. Executes opaque tickets clamped by Math.min(hardwareLanes, policy.maxLanes)
 * ============================================================================
 */

const SOURCE = 'SCRAPER_RAM_EXTENSION';
const HEARTBEAT_MS = 5000;
const BACKOFF_STEPS = [2000, 4000, 8000, 15_000, 30_000];
const TICKET_TIMEOUT_MS = 25_000;

let singleton = null;

function nowIso() {
  return new Date().toISOString();
}

function resolveAbsoluteApiBase(apiBase) {
  if (typeof window === 'undefined') return String(apiBase || '/api');
  try {
    return new URL(apiBase || '/api', window.location.origin).href.replace(/\/+$/, '');
  } catch (e) {
    return `${window.location.origin}/api`;
  }
}

export function detectExtension(timeoutMs = 500) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve({ installed: false, version: '', paired: false });
  }

  const dataset = document.documentElement?.dataset;
  if (dataset?.scraperExtension) {
    return Promise.resolve({
      installed: true,
      version: String(dataset.scraperExtension),
      paired: dataset.scraperExtensionPaired === '1'
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      clearTimeout(secondPingTimer);
      resolve(value);
    };

    const onMessage = (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.source === SOURCE && event.data.type === 'SCRAPER_EXT_PONG') {
        finish({
          installed: true,
          version: String(event.data.version || '3.3.1'),
          paired: Boolean(event.data.paired),
          capabilities: event.data.capabilities || ['fetch'],
          hardware: event.data.hardware || null,
          policy: event.data.policy || null
        });
      }
    };

    const sendPing = () => {
      try {
        window.postMessage({ type: 'SCRAPER_EXT_PING' }, window.location.origin);
      } catch (error) {
        finish({ installed: false, version: '', paired: false });
      }
    };

    const timer = setTimeout(() => {
      const retry = document.documentElement?.dataset?.scraperExtension;
      finish(retry
        ? { installed: true, version: String(retry), paired: document.documentElement?.dataset?.scraperExtensionPaired === '1' }
        : { installed: false, version: '', paired: false });
    }, timeoutMs);

    const secondPingTimer = timeoutMs > 220 ? setTimeout(sendPing, 180) : null;

    window.addEventListener('message', onMessage);
    sendPing();
  });
}

export function executeTicket(ticket, timeoutMs = TICKET_TIMEOUT_MS) {
  if (typeof window === 'undefined' || !ticket?.ticketId) {
    return Promise.resolve({ ok: false, error: 'Extension bridge unavailable' });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(value);
    };

    const onMessage = (event) => {
      if (event.source !== window || !event.data) return;
      if (
        event.data.source === SOURCE &&
        event.data.type === 'SCRAPER_EXT_TICKET_RESULT' &&
        event.data.ticketId === ticket.ticketId
      ) {
        finish(event.data.result || { ok: false, error: 'Empty extension result' });
      }
    };

    const timer = setTimeout(
      () => finish({ ok: false, ticketId: ticket.ticketId, error: 'extension_timeout' }),
      timeoutMs
    );

    window.addEventListener('message', onMessage);
    try {
      window.postMessage({ type: 'SCRAPER_EXT_EXECUTE_TICKET', ticket }, window.location.origin);
    } catch (error) {
      finish({ ok: false, ticketId: ticket.ticketId, error: String(error?.message || 'post_message_failed') });
    }
  });
}

export function pairExtension({ serverBase, apiBase, userId, edition = 'client' } = {}) {
  if (typeof window === 'undefined') return Promise.resolve({ ok: false });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(value);
    };
    const onMessage = (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.source === SOURCE && event.data.type === 'SCRAPER_EXT_PAIR_RESULT') {
        finish(event.data.result || { ok: false });
      }
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'pair_timeout' }), 6000);
    window.addEventListener('message', onMessage);
    try {
      window.postMessage(
        {
          type: 'SCRAPER_EXT_PAIR',
          serverBase: serverBase || window.location.origin,
          apiBase: resolveAbsoluteApiBase(apiBase),
          userId,
          edition
        },
        window.location.origin
      );
    } catch (error) {
      finish({ ok: false, error: String(error?.message || 'post_message_failed') });
    }
  });
}

export function startRelayAgent(options = {}) {
  const {
    apiBase = '/api',
    headers = {},
    userId = '',
    edition = 'client',
    onStatus = () => {},
    onTicket = () => {},
    intervalMs = HEARTBEAT_MS
  } = options;

  if (typeof window === 'undefined') {
    return { stop() {}, status: () => ({ installed: false }), poke() {} };
  }

  if (singleton) {
    singleton.update({ apiBase, headers, userId, edition, onStatus, onTicket });
    return singleton;
  }

  const state = {
    installed: false,
    connected: false,
    paired: false,
    version: '',
    capabilities: [],
    relayed: 0,
    policy: null,
    hardware: null,
    lastError: '',
    lastHeartbeatAt: null,
    running: true
  };

  let current = { apiBase, headers, userId, edition, onStatus, onTicket, intervalMs };
  let timer = null;
  let backoffIndex = 0;
  let inFlight = false;
  let pokePending = false;

  function emit() {
    try {
      current.onStatus({ ...state });
    } catch (_) {}
  }

  async function heartbeatOnce() {
    if (!state.installed) {
      const detected = await detectExtension(400);
      state.installed = detected.installed;
      state.version = detected.version || state.version;
      state.capabilities = detected.capabilities?.length ? detected.capabilities : state.capabilities;
      state.paired = Boolean(detected.paired);
      if (detected.hardware) state.hardware = detected.hardware;
      if (detected.policy) state.policy = detected.policy;
    }

    if (state.installed) {
      // The extension owns the server heartbeat and executes its own tickets.
      // This page agent only acts as a fallback when no extension is installed.
      state.connected = Boolean(state.paired || state.policy);
      emit();
      return;
    }

    if (!state.paired) {
      const paired = await pairExtension({
        serverBase: window.location.origin,
        apiBase: current.apiBase,
        userId: current.userId,
        edition: current.edition
      });
      state.paired = Boolean(paired?.ok);
    }

    const hwPayload = state.hardware || {
      ramGb: Number(navigator.deviceMemory) || 8,
      cpuCores: Number(navigator.hardwareConcurrency) || 6
    };

    const res = await fetch(`${current.apiBase}/scrape/extension-heartbeat`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-scraper-extension': state.version || '3.3.1',
        'x-scraper-edition': current.edition || 'client',
        'x-scraper-source': 'page',
        ...(current.userId ? { 'x-user-id': current.userId } : {}),
        ...current.headers
      },
      body: JSON.stringify({
        installed: false,
        source: 'page',
        edition: current.edition || 'client',
        version: state.version || '3.3.1',
        capabilities: state.capabilities,
        ramGb: Number(hwPayload.ramGb) || 8,
        freeRamGb: Number(hwPayload.freeRamGb) || 0,
        freeRamEstimated: hwPayload.freeRamEstimated !== false,
        activityState: hwPayload.activityState || 'active',
        speedMode: hwPayload.speedMode || 'auto',
        cpuCores: Number(hwPayload.cpuCores) || 6,
        cpuModel: hwPayload.cpuModel || '',
        cpuLoadPct: Number(hwPayload.cpuLoadPct) || 0,
        osLabel: hwPayload.osLabel || '',
        browserName: hwPayload.browserName || ''
      })
    });

    if (!res.ok) throw new Error(`heartbeat_http_${res.status}`);

    const data = await res.json();
    state.connected = Boolean(data?.connected);
    state.lastHeartbeatAt = nowIso();
    state.lastError = '';
    if (data?.policy) {
      state.policy = data.policy;
      const nextMs = Number(data.policy.heartbeatIntervalMs);
      if (Number.isFinite(nextMs) && nextMs >= 1500 && nextMs <= 30000) {
        current.intervalMs = nextMs;
      }
    }
    emit();

    const policy = data?.policy || { enabled: true, maxLanes: 16 };
    const editionAllowed = current.edition === 'master' ? policy.allowMaster !== false : policy.allowClient !== false;
    if (policy.enabled === false || !editionAllowed || Number(policy.maxLanes) <= 0) {
      return;
    }

    const tickets = Array.isArray(data?.tickets) ? data.tickets : [];
    const devRam = Number(hwPayload.ramGb || navigator.deviceMemory) || 8;
    const devCores = Number(hwPayload.cpuCores || navigator.hardwareConcurrency) || 6;
    const memPerf = typeof performance !== 'undefined' ? performance.memory : null;
    const heapRatio = memPerf?.jsHeapSizeLimit > 0 ? memPerf.usedJSHeapSize / memPerf.jsHeapSizeLimit : 0;
    const crashGuard = heapRatio > 0.74;
    const isMobileUa = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    let hwConcurrency = 6;
    if (crashGuard) {
      hwConcurrency = 2;
    } else if (isMobileUa) {
      hwConcurrency = devRam >= 6 ? 5 : devRam >= 4 ? 3 : 2;
    } else if (devRam >= 12 && devCores >= 8) {
      hwConcurrency = Math.min(20, Math.max(10, devCores));
    } else if (devRam <= 4 || devCores <= 2) {
      hwConcurrency = 3;
    } else {
      hwConcurrency = Math.min(16, Math.max(6, devCores));
    }
    const relayConcurrency = Math.max(1, Math.min(hwConcurrency, Number(policy.maxLanes) || hwConcurrency));

    if (tickets.length > 0) pokePending = true;

    for (let i = 0; i < tickets.length; i += relayConcurrency) {
      if (!state.running) break;
      const chunk = tickets.slice(i, i + relayConcurrency);
      await Promise.allSettled(chunk.map(async (ticket) => {
        if (!state.running) return;
        try { current.onTicket(ticket); } catch (_) {}
        const result = await executeTicket(ticket);
        await fetch(`${current.apiBase}/scrape/relay-result`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(current.userId ? { 'x-user-id': current.userId } : {}),
            ...current.headers
          },
          body: JSON.stringify({
            ticketId: ticket.ticketId,
            signature: ticket.signature,
            ...result
          })
        }).catch(() => {});
        if (result?.ok) state.relayed += 1;
        else state.lastError = String(result?.error || 'relay_failed');
      }));
    }
    emit();
  }

  function schedule(delay) {
    if (timer) clearTimeout(timer);
    if (!state.running) return;
    timer = setTimeout(tick, delay);
  }

  async function tick() {
    if (!state.running) return;
    if (inFlight) {
      pokePending = true;
      return;
    }
    inFlight = true;
    pokePending = false;
    try {
      await heartbeatOnce();
      backoffIndex = 0;
    } catch (error) {
      state.lastError = String(error?.message || 'relay_failed');
      state.connected = false;
      emit();
      const wait = BACKOFF_STEPS[Math.min(backoffIndex, BACKOFF_STEPS.length - 1)];
      backoffIndex += 1;
      schedule(wait);
      return;
    } finally {
      inFlight = false;
    }
    schedule(pokePending ? 150 : current.intervalMs);
  }

  const onWindowMessage = (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source !== SOURCE) return;
    if (event.data.type === 'SCRAPER_EXT_PONG' || event.data.type === 'SCRAPER_EXT_STATE') {
      const s = event.data.state || event.data;
      const wasInstalled = state.installed;
      state.installed = true;
      if (s?.version) state.version = String(s.version);
      if (Array.isArray(s?.capabilities) && s.capabilities.length) state.capabilities = s.capabilities;
      if (s?.paired !== undefined) state.paired = Boolean(s.paired);
      if (s?.connected !== undefined) state.connected = Boolean(s.connected);
      if (s?.relayedCount !== undefined) state.relayed = Number(s.relayedCount) || state.relayed;
      if (s?.policy) state.policy = s.policy;
      if (s?.ramGb || s?.cpuCores || s?.metrics) {
        state.hardware = {
          ramGb: s.ramGb,
          freeRamGb: s.freeRamGb,
          freeRamEstimated: s.freeRamEstimated,
          effectiveFreeRamGb: s.effectiveFreeRamGb,
          ramSource: s.ramSource,
          ramOverrideGb: s.ramOverrideGb,
          cpuCores: s.cpuCores,
          cpuModel: s.cpuModel,
          cpuLoadPct: s.cpuLoadPct,
          activityState: s.activityState,
          batteryLevel: s.batteryLevel,
          charging: s.charging,
          speedMode: s.speedMode,
          osLabel: s.osLabel,
          browserName: s.browserName,
          lanes: s.lanes,
          plan: s.plan,
          metrics: s.metrics
        };
      }
      emit();
      if (!wasInstalled || !state.connected) {
        singleton?.poke();
      }
    }
  };

  const onFocusOrVisible = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      window.postMessage({ type: 'SCRAPER_EXT_PING' }, window.location.origin);
    } catch (_) {}
    singleton?.poke();
  };

  window.addEventListener('message', onWindowMessage);
  window.addEventListener('focus', onFocusOrVisible);
  document.addEventListener('visibilitychange', onFocusOrVisible);

  singleton = {
    update(next = {}) {
      current = { ...current, ...next };
      emit();
    },
    stop() {
      state.running = false;
      if (timer) clearTimeout(timer);
      timer = null;
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      singleton = null;
    },
    status() {
      return { ...state };
    },
    poke() {
      if (timer) clearTimeout(timer);
      schedule(0);
    }
  };

  tick();
  return singleton;
}

export function getRelayAgent() {
  return singleton;
}
