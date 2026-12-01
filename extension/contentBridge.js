/**
 * contentBridge.js — Cockpit-Scoped Page ⇄ Extension Bridge for Scraper.co.in
 * ============================================================================
 * Connects strictly inside Client & Master Command Center / Cockpit routes
 * (/command, /folders, /app, /clients). Remains completely dormant on SEO,
 * landing, or public informational pages so zero extra UX or overhead leaks.
 * ============================================================================
 */

(function initScraperBridge() {
  function isCockpitRoute() {
    try {
      const p = String(window.location?.pathname || '/').toLowerCase();
      return (
        p.startsWith('/command') ||
        p.startsWith('/folders') ||
        p.startsWith('/app') ||
        p.startsWith('/clients')
      );
    } catch (_) {
      return false;
    }
  }

  if (typeof window.__SCRAPER_BRIDGE_ANNOUNCE__ === 'function') {
    window.__SCRAPER_BRIDGE_ANNOUNCE__();
    return;
  }

  const SOURCE = 'SCRAPER_RAM_EXTENSION';
  let lastState = null;

  function post(payload) {
    try {
      window.postMessage({ source: SOURCE, ...payload }, window.location.origin);
    } catch (_) {}
  }

  function resolvedApiBase(origin, apiBase) {
    const raw = String(apiBase || '').trim().replace(/\/+$/, '');
    return raw || `${String(origin || '').replace(/\/+$/, '')}/api`;
  }

  function isAllowedEditionOrigin(raw) {
    try {
      const parsed = new URL(String(raw || ''));
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') return true;
      return host === 'scraper.co.in' || host.endsWith('.scraper.co.in') ||
        host === 'scraper-37c72.web.app' || host === 'scraper-37c72-master.web.app';
    } catch (_) {
      return false;
    }
  }

  function stampDom(version, paired) {
    try {
      if (document.documentElement) {
        document.documentElement.setAttribute('data-scraper-ext-installed', 'true');
        document.documentElement.dataset.scraperExtension = version;
        document.documentElement.dataset.scraperExtensionPaired = paired ? '1' : '0';
        window.dispatchEvent(new CustomEvent('scraper-extension-ready', { detail: { version, paired } }));
      }
    } catch (_) {}
  }

  function announce(state) {
    const version = state?.version || lastState?.version || '3.3.1';
    const paired = Boolean(state?.paired ?? lastState?.paired);
    stampDom(version, paired);
    post({
      type: 'SCRAPER_EXT_PONG',
      version,
      status: state?.policy?.enabled === false ? 'PAUSED' : 'READY',
      capabilities: state?.capabilities || ['fetch'],
      paired,
      relayedCount: Number(state?.relayedCount) || 0,
      policy: state?.policy || null,
      hardware: state ? {
        ramGb: state.ramGb,
        freeRamGb: state.freeRamGb,
        freeRamEstimated: state.freeRamEstimated,
        effectiveFreeRamGb: state.effectiveFreeRamGb,
        ramSource: state.ramSource,
        ramOverrideGb: state.ramOverrideGb,
        cpuCores: state.cpuCores,
        cpuModel: state.cpuModel,
        cpuLoadPct: state.cpuLoadPct,
        activityState: state.activityState,
        batteryLevel: state.batteryLevel,
        charging: state.charging,
        speedMode: state.speedMode,
        osLabel: state.osLabel,
        browserName: state.browserName,
        lanes: state.lanes,
        plan: state.plan,
        metrics: state.metrics
      } : null
    });
    if (state) post({ type: 'SCRAPER_EXT_STATE', state });
  }

  function askBackground(type, payload) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type, ...payload }, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: 'empty_response' });
        });
      } catch (error) {
        resolve({ ok: false, error: String(error?.message || 'send_failed') });
      }
    });
  }

  async function refreshState() {
    if (!isCockpitRoute()) return { ok: false, error: 'outside_cockpit' };
    const state = await askBackground('SCRAPER_EXT_STATE');
    if (state?.ok) {
      lastState = state;
      announce(state);
    }
    return state;
  }

  async function autoPair(serverBase, userId, apiBase, edition) {
    const origin = serverBase || window.location.origin;
    if (!origin) return { ok: false, error: 'no_server_base' };
    if (!isAllowedEditionOrigin(origin) || !isAllowedEditionOrigin(resolvedApiBase(origin, apiBase))) {
      return { ok: false, error: 'origin_not_allowed' };
    }
    const resolvedApi = resolvedApiBase(origin, apiBase);
    const uid = String(userId || '');
    const ed = edition || (/master/i.test(origin) ? 'master' : 'client');

    const current = await askBackground('SCRAPER_EXT_STATE');
    const alreadyInPairings = Array.isArray(current?.pairings)
      ? current.pairings.some((p) => p.apiBase === resolvedApi && String(p.userId || '') === uid && (p.edition || 'client') === ed)
      : (current?.paired && current?.serverBase === origin);

    if (current?.ok && alreadyInPairings) {
      return { ok: true, alreadyPaired: true };
    }

    const result = await askBackground('SCRAPER_EXT_PAIR', {
      payload: { serverBase: origin, apiBase: resolvedApi, userId: uid, edition: ed }
    });
    if (result?.ok) await refreshState();
    return result;
  }

  window.__SCRAPER_BRIDGE_ANNOUNCE__ = () => {
    announce(lastState);
    refreshState();
  };

  // Boot lightweight presence on all scraper.co.in routes; full telemetry inside Cockpit
  announce(null);
  if (isCockpitRoute()) refreshState();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => announce(lastState), { once: true });
  }

  window.addEventListener('pageshow', () => announce(lastState));
  window.addEventListener('popstate', () => {
    announce(lastState);
    if (isCockpitRoute()) refreshState();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isCockpitRoute()) announce(lastState);
  });

  // Watch SPA route changes & push periodic hardware state inside active Cockpit tabs
  let lastPath = String(window.location?.pathname || '/');
  setInterval(() => {
    const nowPath = String(window.location?.pathname || '/');
    if (nowPath !== lastPath) {
      lastPath = nowPath;
      announce(lastState);
      if (isCockpitRoute()) refreshState();
      return;
    }
    if (!isCockpitRoute() || document.hidden) return;
    refreshState();
  }, 2500);

  // Page -> Extension message bus (PING works on every route; Cockpit ops stay cockpit-scoped)
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;
    const msg = event.data;
    if (msg.source === SOURCE) return;

    if (msg.type === 'SCRAPER_EXT_PING') {
      announce(lastState);
      if (isCockpitRoute() && !lastState) refreshState();
      return;
    }

    if (!isCockpitRoute()) return;

    switch (msg.type) {
      case 'SCRAPER_EXT_GET_STATE':
        refreshState();
        break;

      case 'SCRAPER_EXT_SET_SPEED_MODE':
        askBackground('SCRAPER_EXT_SET_SPEED_MODE', { mode: msg.mode }).then((result) => {
          post({ type: 'SCRAPER_EXT_SPEED_RESULT', result });
          refreshState();
        });
        break;

      case 'SCRAPER_EXT_SET_RAM_OVERRIDE':
        askBackground('SCRAPER_EXT_SET_RAM_OVERRIDE', { ramGb: msg.ramGb }).then((result) => {
          post({ type: 'SCRAPER_EXT_RAM_RESULT', result });
          refreshState();
        });
        break;

      case 'SCRAPER_EXT_PAIR':
        autoPair(msg.serverBase, msg.userId, msg.apiBase, msg.edition).then((result) => {
          post({ type: 'SCRAPER_EXT_PAIR_RESULT', result });
        });
        break;

      case 'SCRAPER_EXT_EXECUTE_TICKET':
        if (!msg.ticket) break;
        askBackground('SCRAPER_EXT_EXECUTE_TICKET', {
          ticket: msg.ticket,
          fromPage: true
        }).then((result) => {
          post({
            type: 'SCRAPER_EXT_TICKET_RESULT',
            ticketId: msg.ticket.ticketId,
            result
          });
        });
        break;

      default:
        break;
    }
  });
})();
