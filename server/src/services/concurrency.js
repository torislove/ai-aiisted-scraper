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
const gmapRpcSemaphore = createSemaphore(2);
const rescueRpcSemaphore = createSemaphore(1);
const justdialSemaphore = createSemaphore(4);
const serpSemaphore = createSemaphore(3);
const osmSemaphore = createSemaphore(1);

function applyResourceProfile(profile = {}) {
  gosomSemaphore.setLimit(Math.max(2, Number(profile.gosomConcurrency) || 2));
  gmapRpcSemaphore.setLimit(Math.max(2, Number(profile.gmapDirectConcurrency) || 2));
  rescueRpcSemaphore.setLimit(Math.max(1, Number(profile.huntWorkers) || 1));
  justdialSemaphore.setLimit(Math.max(3, Math.min(8, (Number(profile.directoryConcurrency) || 2) + 2)));
  serpSemaphore.setLimit(Math.max(3, Math.min(8, (Number(profile.directoryConcurrency) || 2) + 2)));
  osmSemaphore.setLimit(Math.max(1, Math.min(3, Number(profile.directoryConcurrency) || 1)));
}

const localHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 64, maxFreeSockets: 32 });
const sharedHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 64, maxFreeSockets: 32 });

module.exports = {
  createSemaphore,
  applyResourceProfile,
  gosomSemaphore,
  gmapRpcSemaphore,
  rescueRpcSemaphore,
  justdialSemaphore,
  serpSemaphore,
  osmSemaphore,
  localHttpAgent,
  sharedHttpsAgent
};
