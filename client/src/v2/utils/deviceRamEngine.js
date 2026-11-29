/**
 * deviceRamEngine.js
 * Desktop: Extension-first full local RAM relay & telemetry.
 * Mobile: Bounded Mobile RAM (200 / 300 / 600 lead cap) + IndexedDB cold spill.
 */

import { ALL_BUILTIN_ENGINES, THREE_BUILTIN_ENGINES, DEVICE_REQUIREMENTS } from '@shared/data/builtinEngines';
import { isMobileDevice, getMobileRamProfile } from '@shared/utils/deviceDetect';
import { spillLeadsToVault } from '@shared/utils/idbLeadVault';
import {
  EXTENSION_DOWNLOAD_URL,
  EXTENSION_STORE_URL,
  detectRamExtension,
  executeBlindTicketInExtension
} from '@shared/utils/extensionBridge';

export {
  ALL_BUILTIN_ENGINES,
  THREE_BUILTIN_ENGINES,
  DEVICE_REQUIREMENTS,
  EXTENSION_DOWNLOAD_URL,
  EXTENSION_STORE_URL,
  detectRamExtension,
  executeBlindTicketInExtension
};

export function detectDeviceHardware() {
  const mobileDevice = isMobileDevice();
  if (typeof navigator === 'undefined') {
    return {
      ramGb: 8,
      cpuCores: 6,
      isEstimatedRam: true,
      isMobile: false,
      mobileProfile: getMobileRamProfile({ parallelZones: 5 }),
      tier: 'turbo',
      tierLabel: 'Turbo Hardware Mode (5 Parallel Zones)',
      parallelZones: 5,
      expectedSpeed: '~120–170 leads/min'
    };
  }

  const hasDeviceMem = 'deviceMemory' in navigator && Number(navigator.deviceMemory) > 0;
  const ramGb = hasDeviceMem ? Number(navigator.deviceMemory) : (mobileDevice ? 4 : 8);
  const cpuCores = Number(navigator.hardwareConcurrency) > 0 ? Number(navigator.hardwareConcurrency) : (mobileDevice ? 4 : 6);
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);

  let tier = 'eco';
  let parallelZones = 3;
  let tierLabel = 'Eco Hardware Mode (3 Parallel Zones)';
  let expectedSpeed = '~55–85 leads/min';

  if (saveData || ramGb <= 2 || cpuCores <= 2) {
    tier = 'lite';
    parallelZones = 2;
    tierLabel = 'Lite Mode (2 Parallel Zones)';
    expectedSpeed = '~35–55 leads/min';
  } else if (hasDeviceMem && ramGb <= 4) {
    tier = 'eco';
    parallelZones = 3;
    tierLabel = 'Eco Hardware Mode (3 Parallel Zones)';
    expectedSpeed = '~60–90 leads/min';
  } else if (!mobileDevice && (ramGb >= 12 || (cpuCores >= 12 && (!hasDeviceMem || ramGb >= 8)))) {
    tier = 'ultra';
    parallelZones = 8;
    tierLabel = 'Ultra Hardware Swarm (8 Parallel Zones)';
    expectedSpeed = '~240–320 leads/min';
  } else if (ramGb >= 6 || cpuCores >= 4) {
    tier = 'turbo';
    parallelZones = mobileDevice ? 3 : 5;
    tierLabel = mobileDevice ? 'Mobile Turbo PWA Mode (3 Parallel Lanes)' : 'Turbo Hardware Mode (5 Parallel Zones)';
    expectedSpeed = mobileDevice ? '~65–95 leads/min' : '~120–170 leads/min';
  }

  const mobileProfile = getMobileRamProfile({ ramGb, cpuCores, parallelZones });

  return {
    ramGb,
    cpuCores,
    isEstimatedRam: !hasDeviceMem,
    isMobile: mobileDevice,
    mobileProfile,
    tier,
    tierLabel: mobileDevice ? mobileProfile.tierLabel : tierLabel,
    parallelZones: mobileDevice ? mobileProfile.workerConcurrency : parallelZones,
    expectedSpeed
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

export function startBrowserRamAssist() {
  return () => {};
}

export function startLocalDeviceRamEngine({
  category,
  location,
  country = 'IN',
  apiBase = '',
  headers = {},
  onStats
}) {
  if (typeof window === 'undefined') return () => {};

  let stopped = false;
  const controller = new AbortController();
  const hardware = detectDeviceHardware();
  const base = String(apiBase || '').replace(/\/api\/?$/, '');

  const cleanup = () => {
    stopped = true;
    try { controller.abort(); } catch (_) { /* ignore */ }
  };

  (async () => {
    try {
      const params = new URLSearchParams({
        category: category || 'Businesses',
        location: location || 'Hyderabad',
        country: country || 'IN'
      });
      const planRes = await fetch(`${base}/api/scrape/zone-plan?${params.toString()}`, {
        headers: { ...headers },
        signal: controller.signal
      });
      if (!planRes.ok || stopped) return;
      const planData = await planRes.json();
      const zones = Array.isArray(planData?.zones) ? planData.zones : [];
      if (!zones.length || stopped) return;

      onStats?.({
        hardware,
        completedZones: 0,
        totalZones: zones.length,
        dedupedInRam: 0,
        done: true
      });
    } catch (e) {
      cleanup();
    }
  })();

  // Desktop Extension Blind Ticket Relay Loop (skipped on mobile phones)
  let relayTimer = null;
  if (!hardware.isMobile) {
    const runRelayPoll = async () => {
      if (stopped) return;
      try {
        const extInfo = await detectRamExtension(250);
        if (!extInfo.installed || stopped) return;
        const hbRes = await fetch(`${base}/api/scrape/extension-heartbeat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-scraper-extension': extInfo.version || '1.0.0',
            ...headers
          },
          signal: controller.signal,
          body: JSON.stringify({
            installed: true,
            version: extInfo.version || '1.0.0',
            ramGb: hardware.ramGb,
            cpuCores: hardware.cpuCores
          })
        });
        if (!hbRes.ok || stopped) return;
        const hbData = await hbRes.json();
        const tickets = Array.isArray(hbData?.tickets) ? hbData.tickets : [];
        for (const ticket of tickets) {
          if (stopped) break;
          const result = await executeBlindTicketInExtension(ticket);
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
