/**
 * shared/utils/deviceDetect.js
 * Strict separation between Desktop (Extension-First) and Mobile (Mobile-Only PWA + Bounded RAM).
 */

export function isMobileDevice() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  const isTouchMac = navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1;
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || isTouchMac;
  if (isMobileUa) return true;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(pointer: coarse) and (max-width: 900px)').matches;
  }
  return false;
}

export function getMobileRamProfile(hardware = {}) {
  if (!isMobileDevice()) {
    const cores = Number(hardware.cpuCores || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) || 4);
    const ramGb = Number(hardware.ramGb || (typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 ? navigator.deviceMemory : 8));
    return {
      isMobile: false,
      ramGb,
      cpuCores: cores,
      tier: 'desktop_extension',
      tierLabel: `Desktop Turbo RAM (${ramGb} GB · IndexedDB Spill Guard)`,
      inMemoryCap: ramGb >= 16 ? 2500 : 1500,
      workerConcurrency: hardware.parallelZones || Math.min(8, Math.max(4, Math.floor(cores / 2))),
      scrollWindow: 150
    };
  }

  const hasMem = typeof navigator !== 'undefined' && 'deviceMemory' in navigator && Number(navigator.deviceMemory) > 0;
  const ramGb = Number(hardware.ramGb || (hasMem ? navigator.deviceMemory : 4));
  const cores = Number(hardware.cpuCores || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) || 4);
  const saveData = Boolean(typeof navigator !== 'undefined' && navigator.connection?.saveData);

  if (saveData || ramGb <= 2 || cores <= 2) {
    return {
      isMobile: true,
      ramGb,
      cpuCores: cores,
      tier: 'mobile_lite',
      tierLabel: 'Mobile Lite RAM (200 In-RAM + IDB Vault)',
      inMemoryCap: 200,
      workerConcurrency: 2,
      scrollWindow: 35
    };
  }

  if (ramGb <= 4) {
    return {
      isMobile: true,
      ramGb,
      cpuCores: cores,
      tier: 'mobile_mid',
      tierLabel: 'Mobile Balanced RAM (300 In-RAM + IDB Vault)',
      inMemoryCap: 300,
      workerConcurrency: 2,
      scrollWindow: 50
    };
  }

  return {
    isMobile: true,
    ramGb,
    cpuCores: cores,
    tier: 'mobile_turbo',
    tierLabel: 'Mobile Turbo RAM (600 In-RAM + IDB Vault)',
    inMemoryCap: 600,
    workerConcurrency: 3,
    scrollWindow: 75
  };
}
