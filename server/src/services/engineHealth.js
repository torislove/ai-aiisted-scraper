'use strict';

/**
 * engineHealth.js
 * Real, cached probes for optional native engines. The health endpoint must
 * never claim an engine is ready just because the process is alive.
 */

const fs = require('fs');
const { isGosomAvailable, GOSOM_BINARY_PATH } = require('../engines/gosom');
const { isTlsSidecarHealthy } = require('../engines/tlsSidecar');
const { isLightpandaAvailable } = require('../engines/lightpanda');

const CACHE_MS = 10000;
let cache = { at: 0, value: null };

function state(ok, configured = true) {
  if (!configured) return { status: 'optional', ok: true, configured: false };
  return { status: ok ? 'ready' : 'unavailable', ok: Boolean(ok), configured: true };
}

async function getEngineHealth(force = false) {
  const now = Date.now();
  if (!force && cache.value && now - cache.at < CACHE_MS) return cache.value;

  const gosomConfigured = Boolean(String(process.env.GOSOM_BIN || '').trim() || fs.existsSync(GOSOM_BINARY_PATH));
  const lightpandaConfigured = Boolean(String(process.env.LIGHTPANDA_CDP_URL || '').trim());
  const [gosom, tls, lightpanda] = await Promise.all([
    Promise.resolve(isGosomAvailable()),
    isTlsSidecarHealthy(force).catch(() => false),
    lightpandaConfigured ? isLightpandaAvailable().catch(() => false) : Promise.resolve(false)
  ]);

  const engines = {
    gosom: state(gosom, gosomConfigured),
    tlsSidecar: state(tls),
    lightpanda: state(lightpanda, lightpandaConfigured)
  };
  const healthy = engines.gosom.ok && engines.tlsSidecar.ok && engines.lightpanda.ok;
  const value = {
    healthy,
    status: healthy ? 'ready' : 'degraded',
    checkedAt: now,
    engines,
    labels: {
      gosom: engines.gosom.status,
      tlsSidecar: engines.tlsSidecar.status,
      lightpanda: engines.lightpanda.status
    }
  };
  cache = { at: now, value };
  return value;
}

module.exports = { getEngineHealth };
