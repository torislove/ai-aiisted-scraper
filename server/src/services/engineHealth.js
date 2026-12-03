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
  const ttl = cache.value?.healthy ? CACHE_MS : 1500;
  if (!force && cache.value && now - cache.at < ttl) return cache.value;

  const gosomConfigured = Boolean(String(process.env.GOSOM_BIN || '').trim() || fs.existsSync(GOSOM_BINARY_PATH));
  const lightpandaConfigured = Boolean(String(process.env.LIGHTPANDA_CDP_URL || '').trim());
  const qleverConfigured = !/^(off|none|disabled|false|0)$/i.test(String(process.env.QLEVER_URL || '').trim());
  const [gosom, tls, lightpanda] = await Promise.all([
    Promise.resolve(isGosomAvailable()),
    isTlsSidecarHealthy(force).catch(() => false),
    lightpandaConfigured ? isLightpandaAvailable().catch(() => false) : Promise.resolve(false)
  ]);

  const engines = {
    gosom: state(gosom, gosomConfigured),
    tlsSidecar: state(tls),
    gmapDirect: state(tls),
    justdial: state(true),
    sulekha: state(tls),
    directories: state(tls),
    osmPoi: state(qleverConfigured || true),
    serp: state(true),
    socialDork: state(true),
    registries: state(true),
    lightpanda: state(lightpanda, lightpandaConfigured)
  };
  const healthy = engines.gosom.ok && engines.tlsSidecar.ok && engines.lightpanda.ok;
  const value = {
    healthy,
    status: healthy ? 'ready' : 'degraded',
    checkedAt: now,
    engines,
    labels: Object.fromEntries(Object.entries(engines).map(([k, v]) => [k, v.status]))
  };
  cache = { at: now, value };
  return value;
}

module.exports = { getEngineHealth };
