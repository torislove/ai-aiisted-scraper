// Toolbar monitor for local hardware, governor plan, and Cockpit status.

(function initPopup() {
  let latestState = null;
  const isFile = location.protocol === 'file:';
  const manifestVersion = (() => {
    try {
      return chrome?.runtime?.getManifest?.()?.version || '2.1.0';
    } catch (_) {
      return '2.1.0';
    }
  })();

  const els = {
    led: document.getElementById('led'),
    statusPill: document.getElementById('status-pill'),
    status: document.getElementById('ext-status'),
    version: document.getElementById('version'),
    hwCpu: document.getElementById('hw-cpu'),
    hwLanes: document.getElementById('hw-lanes'),
    hwSource: document.getElementById('hw-source'),
    speedPills: document.getElementById('speed-pills'),
    ramOverride: document.getElementById('ram-override'),
    ramUsageText: document.getElementById('ram-usage-text'),
    ramPct: document.getElementById('ram-pct'),
    ramBar: document.getElementById('ram-bar'),
    metricSpeed: document.getElementById('metric-speed'),
    metricLatency: document.getElementById('metric-latency'),
    count: document.getElementById('relay-count'),
    bytesRelayed: document.getElementById('bytes-relayed'),
    siteCount: document.getElementById('site-count'),
    open: document.getElementById('open-cmd'),
    openMaster: document.getElementById('open-master'),
    syncBtn: document.getElementById('sync-btn'),
    offlineCount: document.getElementById('offline-count'),
    pair: document.getElementById('pair-btn'),
    wildcard: document.getElementById('wildcard-btn'),
    error: document.getElementById('last-error')
  };

  if (els.version) els.version.textContent = `v${manifestVersion}`;

  function setTone(tone) {
    if (els.led) els.led.className = `led is-${tone}`;
    if (els.statusPill) els.statusPill.className = `pill is-${tone}`;
  }

  function setError(message) {
    if (!els.error) return;
    if (message) {
      els.error.hidden = false;
      els.error.textContent = message;
    } else {
      els.error.hidden = true;
      els.error.textContent = '';
    }
  }

  async function renderHardwareNow() {
    let ram = Number(navigator.deviceMemory) || 8;
    let cores = Number(navigator.hardwareConcurrency) || 8;
    let free = 0;
    let measured = false;

    try {
      const sysApi = globalThis.chrome?.['system'];
      if (sysApi?.memory?.getInfo) {
        const mem = await sysApi.memory.getInfo();
        const gb = (b) => Number(((Number(b) || 0) / (1024 * 1024 * 1024)).toFixed(1));
        ram = Math.round(gb(mem?.capacity)) || ram;
        free = gb(mem?.availableCapacity) || 0;
        measured = free > 0;
      }
      if (sysApi?.cpu?.getInfo) {
        const cpu = await sysApi.cpu.getInfo();
        cores = Number(cpu?.numOfProcessors) || cores;
        if (cpu?.modelName && els.hwCpu) {
          els.hwCpu.textContent = `${cpu.modelName.slice(0, 18)} (${cores}C)`;
        }
      }
    } catch (_) {}

    if (els.hwCpu && !els.hwCpu.textContent.includes('(')) {
      els.hwCpu.textContent = `${cores} CPU Cores`;
    }

    const measuredFree = (typeof measured !== 'undefined' && measured) || free > 0;
    const freePct = measuredFree && ram > 0 ? Math.min(100, Math.max(1, Math.round((free / ram) * 100))) : 0;
    if (els.hwSource) els.hwSource.textContent = measuredFree ? 'MEASURED' : 'DECLARED';
    if (els.ramUsageText) {
      els.ramUsageText.textContent = measuredFree
        ? `RAM: ${ram} GB total · ${free} GB free`
        : `RAM: ${ram} GB total · free memory not exposed`;
    }
    if (els.ramPct) els.ramPct.textContent = measuredFree ? `${freePct}% Free` : 'Estimated';
    if (els.ramBar) els.ramBar.style.width = `${freePct}%`;
  }

  function send(type, extra = {}) {
    if (isFile || !chrome?.runtime?.sendMessage) {
      return Promise.resolve({ ok: false, error: 'Open via browser toolbar.' });
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => done({ ok: false, error: 'timeout', timedOut: true }), 1600);
      try {
        chrome.runtime.sendMessage({ type, ...extra }, (response) => {
          if (chrome.runtime.lastError) {
            done({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          done(response || { ok: false, error: 'empty_response' });
        });
      } catch (e) {
        done({ ok: false, error: e?.message || 'send_failed' });
      }
    });
  }

  function render(state) {
    latestState = state || null;
    if (!state || state.ok === false) {
      setTone('off');
      if (els.status) els.status.textContent = state?.timedOut ? 'WAKING WORKER...' : 'COCKPIT STANDBY';
      setError(!state?.timedOut && state?.error ? state.error : '');
      return;
    }

    if (els.version) els.version.textContent = `v${state.version || manifestVersion}`;

    const ram = Number(state.ramGb) || 8;
    const plan = state.plan || {};
    const free = Number(state.effectiveFreeRamGb) > 0
      ? Number(state.effectiveFreeRamGb)
      : Number(state.freeRamGb) || 0;
    const measured = state.freeRamEstimated === false && free > 0;
    const cores = Number(state.cpuCores) || 8;
    const cpuLoad = Number(state.cpuLoadPct) || 0;
    const model = state.cpuModel ? state.cpuModel.slice(0, 16) : `${cores}C`;

    if (els.hwCpu) {
      els.hwCpu.textContent = cpuLoad > 0 ? `${model} · ${cpuLoad}%` : `${cores} Cores (${state.osLabel || 'PC'})`;
    }

    const measuredFree = (typeof measured !== 'undefined' && measured) || free > 0;
    const freePct = measuredFree && ram > 0 ? Math.min(100, Math.max(1, Math.round((free / ram) * 100))) : 0;
    if (els.hwSource) els.hwSource.textContent = measuredFree ? 'MEASURED' : 'DECLARED';
    if (els.ramUsageText) {
      els.ramUsageText.textContent = measuredFree
        ? `RAM: ${ram} GB total · ${free} GB free`
        : `RAM: ${ram} GB total · free memory not exposed`;
    }
    if (els.ramPct) els.ramPct.textContent = measuredFree ? `${freePct}% Free` : 'Estimated';
    if (els.ramBar) els.ramBar.style.width = `${freePct}%`;

    const policy = state.policy || {};
    const lanes = Number.isFinite(Number(state.lanes)) ? Number(state.lanes) : 0;
    if (els.hwLanes) {
      els.hwLanes.textContent = lanes > 0
        ? `${lanes} Active Lanes · ${plan.reason || 'governed'}`
        : '0 Lanes · paused for safety';
    }
    Array.from(els.speedPills?.children || []).forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mode === (state.speedMode || 'auto'));
    });
    if (els.ramOverride && document.activeElement !== els.ramOverride) {
      els.ramOverride.value = String(Number(state.ramOverrideGb) || 0);
    }

    const metrics = state.metrics || {};
    if (els.metricSpeed) els.metricSpeed.textContent = (metrics.reqPerSec || 0).toFixed(1);
    if (els.metricLatency) els.metricLatency.textContent = `~${metrics.avgLatencyMs || 0}ms avg response`;
    if (els.count) els.count.textContent = String(state.relayedCount || 0);

    const kb = Math.round((metrics.totalBytesRelayed || 0) / 1024);
    if (els.bytesRelayed) {
      els.bytesRelayed.textContent = kb > 1024 ? `${(kb / 1024).toFixed(1)} MB synced` : `${kb} KB synced`;
    }

    if (els.siteCount) {
      if (policy.enabled === false) {
        els.siteCount.textContent = policy.pausedReason || 'Paused dynamically by server policy.';
      } else {
        els.siteCount.textContent = `Client & Master ready · ${lanes} lane(s) now · server cap ${policy.maxLanes ?? 0} · ${plan.freeEstimated ? 'free RAM estimated' : 'free RAM measured'}`;
      }
    }

    const offCount = Number(state.offlineQueuedCount || 0);
    if (els.offlineCount) els.offlineCount.textContent = String(offCount);

    if (state.paused || policy.enabled === false) {
      setTone('warn');
      if (els.status) els.status.textContent = 'POLICY PAUSED';
    } else if (state.offlineMode || state.lastError === 'standby_offline') {
      setTone('warn');
      if (els.status) els.status.textContent = 'WAITING FOR SERVER';
    } else if (!state.paired) {
      setTone('live');
      if (els.status) els.status.textContent = 'READY FOR COCKPIT';
    } else {
      setTone('live');
      if (els.status) els.status.textContent = 'COCKPIT CONNECTED';
    }

    const sites = state.sites || {};
    if (els.wildcard) els.wildcard.hidden = Boolean(sites.wildcard) || !state.paired;
    setError(state.lastError && state.lastError !== 'standby_offline' ? `Notice: ${state.lastError}` : '');
  }

  async function refresh() {
    const state = await send('SCRAPER_EXT_STATE');
    render(state);
  }

  async function resolveBase() {
    const paired = String(latestState?.serverBase || '').replace(/\/+$/, '');
    try {
      if (chrome?.tabs?.query) {
        const tabs = await chrome.tabs.query({ url: ['http://localhost/*', 'http://127.0.0.1/*'] });
        const urls = (tabs || [])
          .map((t) => String(t.url || ''))
          .filter((u) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u));
        if (urls.length) return new URL(urls[0]).origin.replace(/\/+$/, '');
      }
    } catch (_) {}
    if (paired) return paired;
    return 'https://scraper.co.in';
  }

  async function openWorkspace(edition = 'client') {
    const base = await resolveBase();
    let target = `${base}/command`;
    if (edition === 'master') {
      target = /localhost|127\.0\.0\.1/.test(base)
        ? base.replace(/:\d+$/, ':5174') + '/command'
        : 'https://master.scraper.co.in/command';
    } else if (/:\d+$/.test(base)) {
      target = base.replace(/:\d+$/, ':5173') + '/command';
    }
    const targetOrigin = new URL(target).origin;
    try {
      if (chrome?.tabs?.query) {
        const tabs = await chrome.tabs.query({ url: `${targetOrigin}/*` });
        const match = (tabs || []).find((t) => String(t.url || '').startsWith(targetOrigin));
        if (match?.id) {
          await chrome.tabs.update(match.id, { active: true });
          if (chrome.windows?.update && match.windowId) {
            await chrome.windows.update(match.windowId, { focused: true });
          }
          window.close();
          return;
        }
      }
      if (chrome?.tabs?.create) {
        await chrome.tabs.create({ url: target });
        window.close();
        return;
      }
    } catch (_) {}
    if (!isFile) window.open(target, '_blank', 'noopener');
  }

  els.open?.addEventListener('click', () => openWorkspace('client'));
  els.openMaster?.addEventListener('click', () => openWorkspace('master'));

  els.syncBtn?.addEventListener('click', async () => {
    if (els.syncBtn) els.syncBtn.disabled = true;
    await send('SCRAPER_EXT_HEARTBEAT');
    if (els.syncBtn) els.syncBtn.disabled = false;
    await refresh();
  });

  els.pair?.addEventListener('click', async () => {
    if (els.pair) els.pair.disabled = true;
    await send('SCRAPER_EXT_HEARTBEAT');
    if (els.pair) els.pair.disabled = false;
    await refresh();
  });

  els.wildcard?.addEventListener('click', async () => {
    if (els.wildcard) els.wildcard.disabled = true;
    await send('SCRAPER_EXT_REQUEST_SITES');
    if (els.wildcard) els.wildcard.disabled = false;
    await refresh();
  });

  els.speedPills?.addEventListener('click', async (event) => {
    const button = event.target.closest?.('.speed-pill');
    if (!button) return;
    const mode = button.dataset.mode || 'auto';
    await send('SCRAPER_EXT_SET_SPEED_MODE', { mode });
    await refresh();
  });

  els.ramOverride?.addEventListener('change', async () => {
    const ramGb = Number(els.ramOverride.value) || 0;
    await send('SCRAPER_EXT_SET_RAM_OVERRIDE', { ramGb });
    await refresh();
  });

  renderHardwareNow();

  if (isFile) {
    setTone('warn');
    if (els.status) els.status.textContent = 'TOOLBAR PREVIEW';
    setError('Click the extension icon in your browser toolbar.');
    return;
  }

  refresh();
  setInterval(refresh, 2500);
})();
