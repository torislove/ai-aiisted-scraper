'use strict';

/**
 * server/src/services/concurrency.js
 * Shared Zero-Contention Concurrency Semaphores & HTTP Keep-Alive Agents.
 * Prevents Go binary CPU thrashing, Python :5003 thread storms, and socket exhaustion.
 */

const http = require('http');
const https = require('https');

function createSemaphore(maxConcurrent = 4) {
  let limit = Math.max(1, Number(maxConcurrent) || 1);
  let active = 0;
  const queue = [];

  const next = () => {
    while (active < limit && queue.length > 0) {
      const { fn, resolve, reject } = queue.shift();
      active += 1;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          active = Math.max(0, active - 1);
          next();
        });
    }
  };

  return {
    setLimit(value) {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 1) {
        limit = Math.max(1, Math.floor(parsed));
        next();
      }
    },
    run(fn) {
      return new Promise((resolve, reject) => {
        queue.push({ fn, resolve, reject });
        next();
      });
    },
    stats() {
      return { active, queued: queue.length, limit };
    }
  };
}

const gosomSemaphore = createSemaphore(1);
const gmapRpcSemaphore = createSemaphore(3);
const rescueRpcSemaphore = createSemaphore(2);
const justdialSemaphore = createSemaphore(6);
const serpSemaphore = createSemaphore(6);
const tlsSemaphore = createSemaphore(8);
const osmSemaphore = createSemaphore(3);

function applyResourceProfile(profile = {}) {
  const effectiveGb = Number(profile.totalGb) || 1;
  const isCompact = effectiveGb <= 1.2 || Boolean(profile.isThrottled);
  const gmapCap = Math.max(2, Number(profile.gmapDirectConcurrency) || 2);
  gosomSemaphore.setLimit(Math.max(2, Number(profile.gosomConcurrency) || 2));
  gmapRpcSemaphore.setLimit(gmapCap);
  rescueRpcSemaphore.setLimit(Math.max(1, Number(profile.huntWorkers) || 1));
  const isLocal10Gb = profile.tier === 'local_10gb_ultraturbo';
  const isLocalTurbo = isLocal10Gb || profile.tier === 'local_6gb_ultraturbo';
  justdialSemaphore.setLimit(isCompact ? 4 : (isLocal10Gb ? 28 : (isLocalTurbo ? 18 : Math.max(8, Math.min(16, (Number(profile.directoryConcurrency) || 4) * 3)))));
  serpSemaphore.setLimit(isCompact ? 4 : (isLocal10Gb ? 28 : (isLocalTurbo ? 18 : Math.max(8, Math.min(16, (Number(profile.directoryConcurrency) || 4) * 3)))));
  tlsSemaphore.setLimit(isCompact ? 4 : (isLocal10Gb ? 40 : (isLocalTurbo ? 28 : Math.max(10, Math.min(24, (Number(profile.directoryConcurrency) || 4) * 4)))));
  osmSemaphore.setLimit(isCompact ? 2 : (isLocal10Gb ? 16 : (isLocalTurbo ? 10 : Math.max(4, Math.min(8, Number(profile.directoryConcurrency) || 4)))));
}

const localHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 96, maxFreeSockets: 48 });
const sharedHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 96, maxFreeSockets: 48 });

module.exports = {
  createSemaphore,
  applyResourceProfile,
  gosomSemaphore,
  gmapRpcSemaphore,
  rescueRpcSemaphore,
  justdialSemaphore,
  serpSemaphore,
  tlsSemaphore,
  osmSemaphore,
  localHttpAgent,
  sharedHttpsAgent
};
