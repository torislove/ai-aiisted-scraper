'use strict';

/**
 * hardwareSafety.js
 * OS-Aware Hardware Telemetry & Dynamic Concurrency Scaler.
 * Scales zone, Gosom, Direct-RPC, and enrichment pools dynamically from 8 GB to 64 GB+
 * while reserving 3.5 - 6 GB for Windows OS stability.
 */

const os = require('os');

class HardwareSafetyEngine {
  static getProfile() {
    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const totalGb = totalBytes / (1024 ** 3);
    const freeGb = freeBytes / (1024 ** 3);
    const freeRatio = freeBytes / totalBytes;
    const cpuCores = os.cpus()?.length || 4;
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const memLimitMb = Number(process.env.MEMORY_LIMIT_MB || 0);
    const containerBoundGb = memLimitMb > 0 ? Math.min(totalGb, memLimitMb / 1024) : totalGb;
    const effectiveGb = Math.min(totalGb, containerBoundGb);

    if (freeRatio < 0.12 || freeGb < 1.2 || rssMb > 620) {
      return {
        tier: 'emergency_throttle',
        totalGb: effectiveGb.toFixed(1),
        freeGb: freeGb.toFixed(1),
        zoneConcurrency: 1,
        gosomConcurrency: 2,
        gmapDirectConcurrency: 2,
        directoryConcurrency: 1,
        webEnrichWorkers: 6,
        huntWorkers: 4,
        totalSlots: 3,
        isThrottled: true,
        message: `RSS guard (${rssMb} MB): throttled to 1 zone to keep heap lean`
      };
    }

    if (rssMb > 420) {
      return {
        tier: 'rss_compacting_guard',
        totalGb: effectiveGb.toFixed(1),
        freeGb: freeGb.toFixed(1),
        zoneConcurrency: 2,
        gosomConcurrency: 4,
        gmapDirectConcurrency: 3,
        directoryConcurrency: 2,
        webEnrichWorkers: 10,
        huntWorkers: 6,
        totalSlots: 5,
        isThrottled: true,
        message: `Low-RAM steady guard (${rssMb} MB): 2 zones active`
      };
    }

    if (effectiveGb >= 14 && freeGb >= 3.5) {
      const workers = Math.min(6, Math.max(4, Math.floor(cpuCores * 0.45)));
      return {
        tier: effectiveGb >= 28 ? '32gb_balanced_turbo' : '16gb_turbo_parallel',
        totalGb: effectiveGb.toFixed(1),
        freeGb: freeGb.toFixed(1),
        zoneConcurrency: 5,
        gosomConcurrency: workers,
        gmapDirectConcurrency: 4,
        directoryConcurrency: 4,
        webEnrichWorkers: 18,
        huntWorkers: 10,
        totalSlots: workers + 5,
        isThrottled: false,
        message: `Balanced Turbo (${effectiveGb.toFixed(0)}GB): 5 parallel zones x ${workers} workers`
      };
    }

    if (effectiveGb >= 7.5 && freeGb >= 2.0) {
      return {
        tier: '8gb_standard',
        totalGb: effectiveGb.toFixed(1),
        freeGb: freeGb.toFixed(1),
        zoneConcurrency: 3,
        gosomConcurrency: 5,
        gmapDirectConcurrency: 3,
        directoryConcurrency: 3,
        webEnrichWorkers: 14,
        huntWorkers: 8,
        totalSlots: 8,
        isThrottled: false,
        message: 'Standard 8GB mode: 3 parallel zones x 5 workers active'
      };
    }

    return {
      tier: 'eco_low_ram',
      totalGb: totalGb.toFixed(1),
      freeGb: freeGb.toFixed(1),
      zoneConcurrency: 1,
      gosomConcurrency: 4,
      gmapDirectConcurrency: 2,
      directoryConcurrency: 1,
      webEnrichWorkers: 12,
      huntWorkers: 6,
      totalSlots: 5,
      isThrottled: false,
      message: 'Eco mode: 1 zone x 4 workers active'
    };
  }

  static async enforceSafetyPause() {
    const freeBytes = os.freemem();
    const totalBytes = os.totalmem();
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    if (global.gc && rssMb > 420) {
      try { global.gc(); } catch (_) {}
    }
    if ((freeBytes / totalBytes) < 0.12 || (freeBytes / (1024 ** 3)) < 1.2 || rssMb > 650) {
      await new Promise(resolve => setTimeout(resolve, rssMb > 650 ? 600 : 1000));
      return true;
    }
    return false;
  }

  static getLiveTelemetry(extra = {}) {
    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const mem = process.memoryUsage();
    const profile = HardwareSafetyEngine.getProfile();
    const serverRamMb = Math.round(mem.rss / (1024 * 1024));
    const heapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));
    const heapTotalMb = Math.round(mem.heapTotal / (1024 * 1024));
    const ramStatus = serverRamMb > 1100 ? 'Warning' : (serverRamMb > 700 ? 'Compacting' : 'Stable');

    return {
      timestamp: Date.now(),
      serverRamMb,
      heapUsedMb,
      heapTotalMb,
      ramStatus,
      osTotalGb: Number((totalBytes / (1024 ** 3)).toFixed(1)),
      osFreeGb: Number((freeBytes / (1024 ** 3)).toFixed(1)),
      osUsedPct: Math.round((usedBytes / totalBytes) * 100),
      cpuCores: os.cpus()?.length || 4,
      tier: profile.tier,
      zoneConcurrency: profile.zoneConcurrency,
      ...extra
    };
  }
}

module.exports = HardwareSafetyEngine;
