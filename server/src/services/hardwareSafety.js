'use strict';

/**
 * RAM-aware resource profiles. Prefer the container's effective memory allowance
 * over host RAM so a small Docker/Kubernetes limit cannot inherit host-scale work.
 */
const fs = require('fs');
const os = require('os');
const v8 = require('v8');

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

function readCgroupMemory() {
  const candidates = [
    { limit: '/sys/fs/cgroup/memory.max', usage: '/sys/fs/cgroup/memory.current' },
    { limit: '/sys/fs/cgroup/memory/memory.limit_in_bytes', usage: '/sys/fs/cgroup/memory/memory.usage_in_bytes' }
  ];
  for (const item of candidates) {
    try {
      const limitRaw = fs.readFileSync(item.limit, 'utf8').trim();
      const usageRaw = fs.readFileSync(item.usage, 'utf8').trim();
      if (limitRaw === 'max') continue;
      const limitBytes = Number(limitRaw);
      const usageBytes = Number(usageRaw);
      if (Number.isFinite(limitBytes) && limitBytes > 0 && Number.isFinite(usageBytes) && usageBytes >= 0 && limitBytes < 1e15) {
        return { limitBytes, usageBytes };
      }
    } catch (_) {}
  }
  return null;
}

function calculateProfile({ totalBytes, freeBytes, rssBytes, cpuCores, memoryLimitBytes = 0 }) {
  const hostTotal = Math.max(1, Number(totalBytes) || 1);
  const hostFree = Math.max(0, Math.min(hostTotal, Number(freeBytes) || 0));
  const rss = Math.max(0, Number(rssBytes) || 0);
  const containerLimit = Number(memoryLimitBytes) > 0 ? Number(memoryLimitBytes) : hostTotal;
  const effectiveBytes = Math.max(1, Math.min(hostTotal, containerLimit));
  const effectiveFreeBytes = Math.max(0, Math.min(hostFree, effectiveBytes - rss));
  const effectiveGb = effectiveBytes / GIB;
  const freeGb = effectiveFreeBytes / GIB;
  const freeRatio = effectiveFreeBytes / effectiveBytes;
  const rssMb = Math.round(rss / MIB);
  const cores = Math.max(1, Number(cpuCores) || 4);

  // True OOM guard calibrated for both 512 MB Railway Starter containers and 2 GB+ Pro/host machines.
  const compact512 = effectiveGb <= 0.8;
  const minEmergencyFreeGb = compact512 ? 0.095 : 0.16;
  const maxEmergencyRssRatio = compact512 ? 0.72 : 0.82;
  if (freeGb < minEmergencyFreeGb || freeRatio < 0.08 || rss > effectiveBytes * maxEmergencyRssRatio) {
    return {
      tier: 'emergency_throttle', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: 1, gosomConcurrency: 1, gmapDirectConcurrency: 1,
      directoryConcurrency: 1, webEnrichWorkers: 1, huntWorkers: 1, totalSlots: 1,
      isThrottled: true, message: `Emergency RAM guard (${rssMb} MB RSS, ${freeGb.toFixed(2)} GB available)`
    };
  }
  if (compact512) {
    // Keep 512MB cloud cgroups strictly single-zone + single-gosom so Node + Python + Go never exceed 512MB.
    const healthy512 = freeGb >= 0.14 && rss <= effectiveBytes * 0.62;
    if (healthy512) {
      return {
        tier: 'cloud_512mb_turbo', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
        zoneConcurrency: 1, gosomConcurrency: 1, gmapDirectConcurrency: 2,
        directoryConcurrency: 1, webEnrichWorkers: 2, huntWorkers: 1, totalSlots: 1,
        isThrottled: false, message: `Compact 512MB Safe (${rssMb} MB RSS, ${freeGb.toFixed(2)} GB free): serialized zone`
      };
    }
    return {
      tier: 'cloud_compact_guarded', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: 1, gosomConcurrency: 1, gmapDirectConcurrency: 1,
      directoryConcurrency: 1, webEnrichWorkers: 1, huntWorkers: 1, totalSlots: 1,
      isThrottled: true, message: `Compact 512MB Guarded (${rssMb} MB RSS, ${freeGb.toFixed(2)} GB free): throttled`
    };
  }
  if (effectiveGb <= 2.5) {
    const healthyCompact = freeGb >= 0.35 && rss <= effectiveBytes * 0.65;
    if (healthyCompact) {
      return {
        tier: 'cloud_compact_parallel', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
        zoneConcurrency: 4, gosomConcurrency: 3, gmapDirectConcurrency: 3,
        directoryConcurrency: 2, webEnrichWorkers: 4, huntWorkers: 2, totalSlots: 4,
        isThrottled: false, message: `Compact Cloud Parallel (${rssMb} MB RSS, ${freeGb.toFixed(2)} GB free): 4 zones`
      };
    }
    return {
      tier: 'cloud_compact_guarded', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: 2, gosomConcurrency: 2, gmapDirectConcurrency: 2,
      directoryConcurrency: 1, webEnrichWorkers: 2, huntWorkers: 1, totalSlots: 2,
      isThrottled: false, message: `Compact Cloud Guarded (${rssMb} MB RSS, ${freeGb.toFixed(2)} GB free): 2 zones`
    };
  }
  if (effectiveGb <= 7.5) {
    if (freeGb < 0.55 || rss > effectiveBytes * 0.72) {
      return {
        tier: 'rss_compacting_guard', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
        zoneConcurrency: 2, gosomConcurrency: 2, gmapDirectConcurrency: 2,
        directoryConcurrency: 1, webEnrichWorkers: 3, huntWorkers: 2, totalSlots: 2,
        isThrottled: true, message: `Conservative RAM guard (${rssMb} MB RSS)`
      };
    }
    return {
      tier: '4gb_cloud_parallel', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: 4, gosomConcurrency: 3, gmapDirectConcurrency: 3,
      directoryConcurrency: 3, webEnrichWorkers: 6, huntWorkers: 3, totalSlots: 4,
      isThrottled: false, message: `Cloud Parallel (${effectiveGb.toFixed(1)} GB): 4 concurrent zones`
    };
  }
  if (effectiveGb >= 7.5 && process.env.LOCAL_TURBO_RAM === '1' && !process.env.RAILWAY_ENVIRONMENT && process.env.NODE_ENV !== 'production' && freeGb >= 1.2 && rss < 9.2 * GIB) {
    const heapMb = Number(process.env.LOCAL_TURBO_HEAP_MB || 6144);
    const highCap = heapMb >= 8192 && effectiveGb >= 12 && freeGb >= 4.0;
    const zones = highCap ? Math.min(28, Math.max(16, cores * 2)) : Math.min(16, Math.max(10, cores));
    const workers = highCap ? Math.min(14, Math.max(10, cores)) : Math.min(10, Math.max(6, Math.floor(cores * 0.75)));
    return {
      tier: highCap ? 'local_10gb_ultraturbo' : 'local_6gb_ultraturbo',
      totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: zones, gosomConcurrency: workers, gmapDirectConcurrency: highCap ? 12 : 8,
      directoryConcurrency: highCap ? 12 : 8, webEnrichWorkers: highCap ? 32 : 20, huntWorkers: highCap ? 12 : 8, totalSlots: zones,
      isThrottled: false, message: `Local ${(heapMb / 1024).toFixed(0)}GB Ultra-Turbo (${effectiveGb.toFixed(0)} GB OS): ${zones} concurrent zones`
    };
  }
  if (effectiveGb >= 14 && freeGb >= 3.5) {
    const is32Plus = effectiveGb >= 28;
    const workers = is32Plus ? Math.min(10, Math.max(6, cores)) : Math.min(8, Math.max(4, Math.floor(cores * 0.5)));
    const zones = is32Plus ? 12 : 8;
    return {
      tier: is32Plus ? '32gb_balanced_turbo' : '16gb_turbo_parallel',
      totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: zones, gosomConcurrency: workers, gmapDirectConcurrency: is32Plus ? 8 : 6,
      directoryConcurrency: is32Plus ? 6 : 4, webEnrichWorkers: is32Plus ? 16 : 12, huntWorkers: is32Plus ? 8 : 6, totalSlots: zones,
      isThrottled: false, message: `Balanced Turbo (${effectiveGb.toFixed(0)} GB): ${zones} RAM-budgeted zones`
    };
  }
  if (effectiveGb >= 7.5 && freeGb >= 1.5) {
    return {
      tier: '8gb_standard', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
      zoneConcurrency: 6, gosomConcurrency: Math.min(6, Math.max(4, Math.floor(cores * 0.5))),
      gmapDirectConcurrency: 5, directoryConcurrency: 4,
      webEnrichWorkers: 10, huntWorkers: 4, totalSlots: 6,
      isThrottled: false, message: 'Standard RAM mode: 6 bounded concurrent zones'
    };
  }
  return {
    tier: 'eco_low_ram', totalGb: effectiveGb.toFixed(1), freeGb: freeGb.toFixed(1),
    zoneConcurrency: 2, gosomConcurrency: 2, gmapDirectConcurrency: 2,
    directoryConcurrency: 1, webEnrichWorkers: 2, huntWorkers: 1, totalSlots: 2,
    isThrottled: false, message: 'Eco mode: 2 bounded zones'
  };
}

class HardwareSafetyEngine {
  static getProfile() {
    const hostTotal = os.totalmem();
    const hostFree = os.freemem();
    const cgroup = readCgroupMemory();
    const configuredLimit = Number(process.env.MEMORY_LIMIT_MB || 0) * MIB;
    const limit = Math.min(
      hostTotal,
      configuredLimit > 0 ? configuredLimit : hostTotal,
      cgroup?.limitBytes || hostTotal
    );
    const containerFree = cgroup ? Math.max(0, cgroup.limitBytes - cgroup.usageBytes) : hostFree;
    const effectiveFree = Math.min(hostFree, containerFree);
    return calculateProfile({
      totalBytes: hostTotal,
      freeBytes: effectiveFree,
      rssBytes: process.memoryUsage().rss,
      cpuCores: os.cpus()?.length || 4,
      memoryLimitBytes: limit
    });
  }

  static async enforceSafetyPause() {
    const profile = HardwareSafetyEngine.getProfile();
    const totalGb = Number(profile.totalGb) || 1;
    const isLocalTurbo = profile.tier === 'local_6gb_ultraturbo' || profile.tier === 'local_10gb_ultraturbo';
    const is10Gb = profile.tier === 'local_10gb_ultraturbo';
    const rssMb = Math.round(process.memoryUsage().rss / MIB);
    const gcTriggerMb = totalGb <= 0.8 ? 195 : (is10Gb ? 7200 : (isLocalTurbo ? 4200 : 420));
    const pauseMinFreeGb = totalGb <= 0.8 ? 0.095 : 0.20;
    if (global.gc && rssMb > gcTriggerMb) {
      try { global.gc(); } catch (_) {}
    }
    if (profile.tier === 'emergency_throttle' || Number(profile.freeGb) < pauseMinFreeGb) {
      await new Promise((resolve) => setTimeout(resolve, rssMb > (is10Gb ? 8800 : (isLocalTurbo ? 5100 : 650)) ? 250 : 150));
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
    const totalGb = Number(profile.totalGb) || 1;
    const isLocalTurbo = profile.tier === 'local_6gb_ultraturbo' || profile.tier === 'local_10gb_ultraturbo';
    const is10Gb = profile.tier === 'local_10gb_ultraturbo';
    const compactThresholdMb = totalGb <= 0.8 ? 310 : (totalGb <= 2.5 ? 560 : (is10Gb ? 7200 : (isLocalTurbo ? 4200 : 700)));
    const ramStatus = profile.isThrottled ? 'Warning' : (mem.rss > compactThresholdMb * MIB ? 'Compacting' : 'Stable');
    const heapLimitMb = Number(process.env.LOCAL_TURBO_HEAP_MB || Math.round(v8.getHeapStatistics().heap_size_limit / MIB));
    const ramCapGb = Number((heapLimitMb / 1024).toFixed(1));
    return {
      timestamp: Date.now(),
      serverRamMb: Math.round(mem.rss / MIB),
      heapUsedMb: Math.round(mem.heapUsed / MIB),
      heapTotalMb: Math.round(mem.heapTotal / MIB),
      heapLimitMb,
      ramCapGb,
      ramStatus,
      osTotalGb: Number((totalBytes / GIB).toFixed(1)),
      osFreeGb: Number((freeBytes / GIB).toFixed(1)),
      effectiveMemoryGb: Number(profile.totalGb),
      effectiveFreeGb: Number(profile.freeGb),
      osUsedPct: Math.round((usedBytes / totalBytes) * 100),
      cpuCores: os.cpus()?.length || 4,
      tier: profile.tier,
      zoneConcurrency: profile.zoneConcurrency,
      ...extra
    };
  }
}

module.exports = HardwareSafetyEngine;
module.exports.calculateProfile = calculateProfile;
module.exports.readCgroupMemory = readCgroupMemory;
