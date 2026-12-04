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
  let heapUsedMb = 0;
  let heapLimitMb = 0;
  let crashGuardActive = false;
  try {
    if (typeof performance !== 'undefined' && performance?.memory?.jsHeapSizeLimit) {
      heapUsedMb = Math.round(performance.memory.usedJSHeapSize / (1024 * 1024));
      heapLimitMb = Math.round(performance.memory.jsHeapSizeLimit / (1024 * 1024));
      crashGuardActive = heapLimitMb > 0 && (heapUsedMb / heapLimitMb) > 0.74;
    }
  } catch (_) {}

  if (!isMobileDevice()) {
    const cores = Number(hardware.cpuCores || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) || 4);
    const ramGb = Number(hardware.ramGb || (typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 ? navigator.deviceMemory : 8));
    const safeCap = crashGuardActive ? 2500 : (ramGb >= 16 ? 20000 : (ramGb >= 8 ? 12000 : 6000));
    const workers = crashGuardActive ? 4 : (ramGb >= 8 ? Math.min(20, Math.max(8, cores)) : 6);
    return {
      isMobile: false,
      ramGb,
      cpuCores: cores,
      heapUsedMb,
      heapLimitMb,
      crashGuardActive,
      tier: 'desktop_extension',
      tierLabel: `Using Your System RAM (~${ramGb} GB · IndexedDB Crash-Guard)`,
      inMemoryCap: safeCap,
      workerConcurrency: hardware.parallelZones || workers,
      scrollWindow: 250
    };
  }

  const hasMem = typeof navigator !== 'undefined' && 'deviceMemory' in navigator && Number(navigator.deviceMemory) > 0;
  const ramGb = Number(hardware.ramGb || (hasMem ? navigator.deviceMemory : 4));
  const cores = Number(hardware.cpuCores || (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) || 4);
  const saveData = Boolean(typeof navigator !== 'undefined' && navigator.connection?.saveData);

  if (saveData || crashGuardActive || ramGb <= 2 || cores <= 2) {
    return {
      isMobile: true,
      ramGb,
      cpuCores: cores,
      heapUsedMb,
      heapLimitMb,
      crashGuardActive,
      tier: 'mobile_lite',
      tierLabel: 'Mobile Lite RAM (250 In-RAM + IDB Vault)',
      inMemoryCap: 250,
      workerConcurrency: 2,
      scrollWindow: 40
    };
  }

  if (ramGb <= 4) {
    return {
      isMobile: true,
      ramGb,
      cpuCores: cores,
      heapUsedMb,
      heapLimitMb,
      crashGuardActive,
      tier: 'mobile_mid',
      tierLabel: `Using Mobile RAM (${ramGb} GB · 600 In-RAM + IDB Guard)`,
      inMemoryCap: 600,
      workerConcurrency: 3,
      scrollWindow: 60
    };
  }

  return {
    isMobile: true,
    ramGb,
    cpuCores: cores,
    heapUsedMb,
    heapLimitMb,
    crashGuardActive,
    tier: 'mobile_turbo',
    tierLabel: `Using Mobile Turbo RAM (${ramGb} GB · 1500 In-RAM + IDB Guard)`,
    inMemoryCap: 1500,
    workerConcurrency: Math.min(5, Math.max(3, Math.floor(cores / 2))),
    scrollWindow: 90
  };
}
