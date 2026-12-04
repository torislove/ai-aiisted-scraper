'use strict';

/**
 * local-engine/hardwareProfile.js
 * Physically separate System-RAM hardware allocator for localhost execution ONLY.
 * Targets 6 GB to 10 GB of device RAM when available and never runs on cloud deploy.
 */

const os = require('os');

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

function computeLocalHeapMb(totalBytes = os.totalmem(), freeBytes = os.freemem()) {
  const totalGb = totalBytes / GIB;
  const freeGb = freeBytes / GIB;
  if (totalGb >= 15 && freeGb >= 7.5) return 10240; // 10 GB heap
  if (totalGb >= 11 && freeGb >= 5.5) return 8192;  // 8 GB heap
  if (totalGb >= 7.5 && freeGb >= 3.5) return 6144; // 6 GB heap
  return Math.max(2048, Math.min(6144, Math.floor((totalGb * 0.5) * 1024)));
}

function getLocalSystemRamProfile() {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const totalGb = totalBytes / GIB;
  const freeGb = freeBytes / GIB;
  const cores = Math.max(2, os.cpus()?.length || 4);
  const rssMb = Math.round(process.memoryUsage().rss / MIB);
  const heapTargetMb = Number(process.env.LOCAL_ENGINE_HEAP_MB || computeLocalHeapMb(totalBytes, freeBytes));

  const is10Gb = heapTargetMb >= 9216 && freeGb >= 3.5;
  const is8Gb = heapTargetMb >= 7680 && freeGb >= 2.5;
  const tier = is10Gb
    ? 'system_ram_10gb_ultra'
    : (is8Gb ? 'system_ram_8gb_ultra' : 'system_ram_6gb_ultra');

  const zoneConcurrency = is10Gb
    ? Math.min(28, Math.max(16, cores * 2))
    : (is8Gb ? Math.min(18, Math.max(12, Math.floor(cores * 1.5))) : Math.min(12, Math.max(8, cores)));

  return {
    mode: 'local_system_ram',
    tier,
    heapTargetMb,
    rssMb,
    osTotalGb: Number(totalGb.toFixed(1)),
    osFreeGb: Number(freeGb.toFixed(1)),
    cpuCores: cores,
    zoneConcurrency,
    gosomConcurrency: is10Gb ? 14 : (is8Gb ? 10 : 8),
    gmapDirectConcurrency: is10Gb ? 12 : (is8Gb ? 10 : 8),
    directoryConcurrency: is10Gb ? 12 : (is8Gb ? 10 : 8),
    tlsLimit: is10Gb ? 40 : 28,
    justdialLimit: is10Gb ? 28 : 18,
    serpLimit: is10Gb ? 28 : 18,
    osmLimit: is10Gb ? 16 : 10,
    hotLeadCap: is10Gb ? 30000 : (is8Gb ? 15000 : 8000)
  };
}

module.exports = {
  computeLocalHeapMb,
  getLocalSystemRamProfile
};
