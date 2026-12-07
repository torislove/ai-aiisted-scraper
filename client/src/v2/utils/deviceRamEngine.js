/**
 * deviceRamEngine.js
 * Desktop: Cockpit-scoped User-RAM hardware probe, server-policy lane controller & telemetry.
 * Mobile: Bounded Mobile RAM (200 / 300 / 600 lead cap) + IndexedDB cold spill.
 */

import { isMobileDevice, getMobileRamProfile } from '@shared/utils/deviceDetect';
import { spillLeadsToVault } from '@shared/utils/idbLeadVault';
import { createBrowserRamPool, readBrowserMemoryTelemetry } from '@shared/utils/browserRamWorker';
import { detectUserBrowser } from './browserDetect';
import {
  EXTENSION_DOWNLOAD_URL,
  EXTENSION_STORE_URL,
  detectRamExtension,
  executeBlindTicketInExtension
} from '@shared/utils/extensionBridge';

export const HARDWARE_TIERS = [
  { tier: 'lite', badge: 'Lite', ram: '2–4 GB', parallelZones: 2, speed: 'Balanced' },
  { tier: 'eco', badge: 'Eco', ram: '4–6 GB', parallelZones: 3, speed: 'Smooth' },
  { tier: 'turbo', badge: 'Turbo', ram: '8–12 GB', parallelZones: 8, speed: 'High' },
  { tier: 'ultra', badge: 'Ultra', ram: '16–32+ GB', parallelZones: 12, speed: 'Maximum' }
];

export {
  EXTENSION_DOWNLOAD_URL,
  EXTENSION_STORE_URL,
  detectRamExtension,
  executeBlindTicketInExtension
};

let cachedGpuLabel = null;

export function detectPcEnvironment() {
  if (typeof navigator === 'undefined') {
    return { osLabel: 'Server', gpuLabel: 'Headless', browserName: 'Chromium' };
  }
  const plat = String(navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  const ua = String(navigator.userAgent || '').toLowerCase();
  let osLabel = 'Desktop PC';
  if (plat.includes('win') || ua.includes('windows')) osLabel = 'Windows';
  else if (plat.includes('mac') || ua.includes('macintosh')) osLabel = 'macOS';
  else if (ua.includes('android')) osLabel = 'Android';
  else if (/iphone|ipad|ipod/.test(ua)) osLabel = 'iOS';
  else if (plat.includes('linux') || ua.includes('linux')) osLabel = 'Linux';

  if (cachedGpuLabel === null && typeof document !== 'undefined') {
    cachedGpuLabel = 'Integrated GPU';
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const raw = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        if (raw) {
          cachedGpuLabel = String(raw)
            .replace(/ANGLE\s*\([^,]*,\s*/i, '')
            .replace(/Direct3D[^)]*\)/gi, '')
            .replace(/vs_\d+_\d+.*$/i, '')
            .replace(/\)$/, '')
            .trim()
            .slice(0, 40) || 'Hardware GPU';
        }
        gl.getExtension('WEBGL_lose_context')?.loseContext?.();
      }
    } catch (_) {
      cachedGpuLabel = 'Standard Graphics';
    }
  }

  const browser = detectUserBrowser();
  return {
    osLabel,
    gpuLabel: cachedGpuLabel || 'Hardware GPU',
    browserName: browser.name,
    browserSlug: browser.slug
  };
}

export function detectDeviceHardware() {
  const mobileDevice = isMobileDevice();
  const env = detectPcEnvironment();
  if (typeof navigator === 'undefined') {
    return {
      ramGb: 8,
      freeRamGb: 4,
      cpuCores: 6,
      cpuModel: '',
      cpuLoadPct: 0,
      isEstimatedRam: true,
      isMobile: false,
      mobileProfile: getMobileRamProfile({ parallelZones: 5 }),
      tier: 'turbo',
      tierLabel: 'Turbo Resource Profile',
      parallelZones: 5,
      ...env
    };
  }

  const hasDeviceMem = 'deviceMemory' in navigator && Number(navigator.deviceMemory) > 0;
  const ramGb = hasDeviceMem ? Number(navigator.deviceMemory) : (mobileDevice ? 4 : 8);
  const cpuCores = Number(navigator.hardwareConcurrency) > 0 ? Number(navigator.hardwareConcurrency) : (mobileDevice ? 4 : 6);
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);

  let tier = 'eco';
  let parallelZones = 3;
  let tierLabel = 'Eco Resource Profile';

  if (saveData || ramGb <= 2 || cpuCores <= 2) {
    tier = 'lite';
    parallelZones = 2;
    tierLabel = 'Lite Resource Profile';
  } else if (hasDeviceMem && ramGb <= 4) {
    tier = 'eco';
    parallelZones = 3;
    tierLabel = 'Eco Resource Profile';
  } else if (!mobileDevice && (ramGb >= 12 || (cpuCores >= 12 && (!hasDeviceMem || ramGb >= 8)))) {
    tier = 'ultra';
    parallelZones = 12;
    tierLabel = 'Ultra Resource Profile';
  } else if (ramGb >= 6 || cpuCores >= 4) {
    tier = 'turbo';
    parallelZones = mobileDevice ? 3 : 8;
    tierLabel = mobileDevice ? 'Mobile Turbo Profile' : 'Turbo Resource Profile';
  }

  const mobileProfile = getMobileRamProfile({ ramGb, cpuCores, parallelZones });

  const telemetry = readBrowserMemoryTelemetry();
  return {
    ramGb,
    freeRamGb: Number((ramGb * 0.52).toFixed(1)),
    heapUsedMb: telemetry.heapUsedMb,
    workerThreads: telemetry.workerThreads,
    isAndroid: telemetry.isAndroid,
    cpuCores,
    cpuModel: '',
    cpuLoadPct: 0,
    isEstimatedRam: !hasDeviceMem,
    isMobile: mobileDevice,
    mobileProfile,
    tier,
    tierLabel: mobileDevice ? mobileProfile.tierLabel : tierLabel,
    parallelZones: mobileDevice ? mobileProfile.workerConcurrency : parallelZones,
    ...env
  };
}

export async function enforceBoundedLeadMemory(leads = [], folderKey = 'default') {
  if (!Array.isArray(leads)) return { activeLeads: [], spilledCount: 0 };
  const profile = getMobileRamProfile();
  if (!profile.isMobile || !profile.inMemoryCap || leads.length <= profile.inMemoryCap) {
    return { activeLeads: leads, spilledCount: 0 };
  }
  const activeLeads = leads.slice(0, profile.inMemoryCap);
  const overflow = leads.slice(profile.inMemoryCap);
  const saved = await spillLeadsToVault(folderKey, overflow);
  return { activeLeads, spilledCount: saved || overflow.length };
}

export function startBrowserRamAssist(onStats) {
  const pool = createBrowserRamPool();
  onStats?.({ active: pool.active, ...pool.stats });
  return () => pool.destroy();
}

export function startLocalDeviceRamEngine({
  category,
  location,
  country = 'IN',
  edition = 'client',
  sessionId = '',
  apiBase = '',
  headers = {},
  onStats
}) {
  if (typeof window === 'undefined') return () => {};

  let stopped = false;
  const controller = new AbortController();
  const hardware = detectDeviceHardware();
  const base = String(apiBase || '').replace(/\/api\/?$/, '');
  const ramPool = createBrowserRamPool();

  const cleanup = () => {
    stopped = true;
    try { controller.abort(); } catch (_) { /* ignore */ }
    try { ramPool.destroy(); } catch (_) { /* ignore */ }
  };

  (async () => {
    try {
      const params = new URLSearchParams({
        category: category || 'Businesses',
        location: location || 'Hyderabad',
        country: country || 'IN',
        edition
      });
      const planRes = await fetch(`${base}/api/scrape/zone-plan?${params.toString()}`, {
        headers: { ...headers, 'x-scraper-edition': edition },
        signal: controller.signal
      });
      if (!planRes.ok || stopped) return;
      const planData = await planRes.json();
      const zones = Array.isArray(planData?.zones) ? planData.zones : [];
      if (!zones.length || stopped) return;

      let dedupedInRam = 0;
      let completedZones = 0;
      // Execute public Photon POI zone discovery inside browser WebWorker RAM & ingest compact normalized leads.
      if (sessionId && (headers?.Authorization || headers?.authorization)) {
        const sampleZones = zones.slice(0, Math.max(1, Math.min(8, Number(hardware.parallelZones) || 3)));
        for (const z of sampleZones) {
          if (stopped) break;
          try {
            const qText = `${category || 'Businesses'} ${z.name || location || ''}`.trim();
            const pUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(qText)}&limit=12${Number.isFinite(Number(z.lat)) && Number.isFinite(Number(z.lng)) ? `&lat=${z.lat}&lon=${z.lng}` : ''}`;
            const pRes = await fetch(pUrl, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]) });
            if (pRes.ok) {
              const gj = await pRes.json();
              const rawBatch = (gj?.features || []).map((f) => ({
                name: String(f?.properties?.name || '').trim(),
                city: f?.properties?.city || f?.properties?.state || location || '',
                locality: z.name || f?.properties?.district || '',
                country,
                category: f?.properties?.osm_value || category,
                address: [f?.properties?.street, f?.properties?.housenumber, f?.properties?.city, f?.properties?.postcode].filter(Boolean).join(', '),
                lat: f?.geometry?.coordinates?.[1],
                lng: f?.geometry?.coordinates?.[0],
                source: 'user_ram_worker'
              })).filter((item) => item.name);
              const cleaned = await ramPool.dedupeBatch(rawBatch);
              if (cleaned.length > 0 && !stopped) {
                await fetch(`${base}/api/scrape/client-ingest`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'Content-Type': 'application/json', ...headers },
                  signal: controller.signal,
                  body: JSON.stringify({ sessionId, query: category, city: location, country, leads: cleaned.slice(0, 50) })
                }).catch(() => {});
                dedupedInRam += cleaned.length;
              }
            }
          } catch (_) { /* skip zone */ }
          completedZones += 1;
          onStats?.({
            hardware,
            policy: planData?.policy || null,
            completedZones,
            totalZones: zones.length,
            dedupedInRam,
            done: false
          });
        }
      }

      onStats?.({
        hardware,
        policy: planData?.policy || null,
        completedZones,
        totalZones: zones.length,
        dedupedInRam,
        done: true
      });
    } catch (_) {
      cleanup();
    }
  })();

  let relayTimer = null;
  if (!hardware.isMobile) {
    const runRelayPoll = async () => {
      if (stopped) return;
      try {
        const extInfo = await detectRamExtension(250);
        if (!extInfo.installed || stopped) return;
        const hbRes = await fetch(`${base}/api/scrape/extension-heartbeat`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-scraper-extension': extInfo.version || '3.3.1',
            'x-scraper-edition': edition,
            ...headers
          },
          signal: controller.signal,
          body: JSON.stringify({
            installed: true,
            edition,
            version: extInfo.version || '3.3.1',
            ramGb: hardware.ramGb,
            freeRamGb: hardware.freeRamGb,
            cpuCores: hardware.cpuCores,
            osLabel: hardware.osLabel,
            browserName: hardware.browserName
          })
        });
        if (!hbRes.ok || stopped) return;
        const hbData = await hbRes.json();
        const policy = hbData?.policy || { enabled: true, maxLanes: hardware.parallelZones };
        if (policy.enabled === false) return;

        const editionAllowed = edition === 'master' ? policy.allowMaster !== false : policy.allowClient !== false;
        if (!editionAllowed) return;

        const tickets = Array.isArray(hbData?.tickets) ? hbData.tickets : [];
        if (!tickets.length) return;
        const policyCap = Math.max(1, Number(policy.maxLanes) || hardware.parallelZones);
        const laneConcurrency = Math.min(tickets.length, policyCap, Math.max(2, hardware.parallelZones || 4));
        const cursor = { i: 0, completed: 0 };
        const runLane = async () => {
          while (!stopped && cursor.i < tickets.length) {
            const ticket = tickets[cursor.i++];
            const result = await executeBlindTicketInExtension(ticket);
            cursor.completed += 1;
            await fetch(`${base}/api/scrape/relay-result`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...headers },
              signal: controller.signal,
              body: JSON.stringify({
                ticketId: ticket.ticketId,
                signature: ticket.signature,
                ...result
              })
            }).catch(() => {});
          }
        };
        await Promise.all(Array.from({ length: laneConcurrency }, () => runLane()));
        onStats?.({
          hardware,
          policy,
          relayedTickets: cursor.completed,
          done: false
        });
      } catch (_) { /* ignore */ }
    };
    runRelayPoll();
    relayTimer = setInterval(runRelayPoll, 2500);
  }

  return () => {
    if (relayTimer) clearInterval(relayTimer);
    cleanup();
  };
}
