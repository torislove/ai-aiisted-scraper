'use strict';

/**
 * server/src/services/extensionPolicy.js
 * Server-authoritative policy & future-pricing rail for all browser extensions.
 *
 * Pricing tiers are intentionally NOT hardcoded here — whenever pricing/quota
 * rules are attached on req.user / req.pricingPolicy / global hook or env later,
 * every already-installed Edge/Chrome/Firefox extension monitors and adopts the
 * updated envelope on its very next heartbeat with zero extension updates.
 */

const DEFAULT_POLICY_VERSION = '2026.11-live';

function parseBoolEnv(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const s = String(val).trim().toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(s)) return false;
  if (['1', 'true', 'on', 'yes'].includes(s)) return true;
  return fallback;
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function computeHardwareMaxLanes(hardware = {}) {
  const ramGb = Number(hardware.ramGb) > 0 ? Number(hardware.ramGb) : 8;
  const cpuCores = Number(hardware.cpuCores) > 0 ? Number(hardware.cpuCores) : 4;
  let lanes = 4;
  if (ramGb >= 32) lanes = 16;
  else if (ramGb >= 16) lanes = 12;
  else if (ramGb >= 8) lanes = 8;
  else if (ramGb >= 4) lanes = 4;
  else lanes = 2;
  if (cpuCores >= 8 && lanes < 8) lanes = 8;
  return lanes;
}

function computeGovernedLanes(hardware = {}, policyMaxLanes = 16) {
  const totalRamGb = Math.max(1, Math.min(512, Number(hardware.ramGb) || 8));
  const reportedFree = Math.max(0, Math.min(totalRamGb, Number(hardware.freeRamGb) || 0));
  const freeEstimated = hardware.freeRamEstimated === true || String(hardware.ramSource || '').toLowerCase() === 'declared';
  const freeRamGb = freeEstimated ? totalRamGb * 0.4 : reportedFree;
  const reserveGb = Math.max(1.5, totalRamGb * 0.15);
  const budgetMb = Math.max(0, Math.min(1536, Math.max(0, freeRamGb - reserveGb) * 512));
  const baseLanes = totalRamGb < 4 ? 2 : totalRamGb < 8 ? 4 : totalRamGb < 16 ? 8 : totalRamGb < 32 ? 12 : 16;
  const ramCap = Math.max(0, Math.floor((budgetMb - 128) / 12));
  const policyMax = Math.max(0, Math.min(32, Number(policyMaxLanes) || 0));
  const cpuLoadPct = Math.max(0, Math.min(100, Number(hardware.cpuLoadPct) || 0));
  const cpuFactor = cpuLoadPct > 90 ? 0.15 : cpuLoadPct > 75 ? 0.5 : cpuLoadPct > 60 ? 0.75 : 1;
  const activityState = String(hardware.activityState || 'active').toLowerCase();
  const activityFactor = activityState === 'active' ? 0.35 : 1;
  const mode = ['eco', 'turbo', 'auto'].includes(String(hardware.speedMode || '').toLowerCase())
    ? String(hardware.speedMode).toLowerCase()
    : 'auto';
  const modeFactor = mode === 'eco' ? 0.5 : mode === 'turbo' ? 1.25 : 1;
  const batteryLevel = Number(hardware.batteryLevel);
  const batteryLow = Number.isFinite(batteryLevel) && batteryLevel >= 0 && batteryLevel <= 0.1 && hardware.charging === false;

  const ramLanes = Math.min(baseLanes, ramCap, policyMax);
  let lanes = Math.floor(ramLanes * cpuFactor * activityFactor * modeFactor);
  let reason = 'balanced';
  if (batteryLow) { lanes = 0; reason = 'battery_low'; }
  if (freeRamGb < 1) { lanes = 0; reason = 'low_memory_pause'; }
  else if (freeRamGb < 1.8) { lanes = Math.min(lanes, 1); reason = 'low_memory'; }
  else if (freeRamGb < 3) { lanes = Math.min(lanes, 2); reason = 'memory_guard'; }
  if (cpuLoadPct > 90 && lanes > 0) reason = 'cpu_guard';
  if (activityState === 'active' && lanes > 0) reason = 'user_active';
  lanes = Math.max(0, Math.min(16, lanes));

  return {
    lanes,
    baseLanes,
    ramCap,
    ramLanes,
    budgetMb: Math.round(budgetMb),
    reserveGb: Number(reserveGb.toFixed(1)),
    freeRamGb: Number(freeRamGb.toFixed(1)),
    freeEstimated,
    cpuFactor,
    activityFactor,
    modeFactor,
    mode,
    activityState,
    reason,
    paused: lanes === 0
  };
}

const siteConfigStore = require('./siteConfigStore');

function resolveDynamicPricingOverride(ctx = {}) {
  const hook = globalThis.__SCRAPER_EXTENSION_POLICY_RESOLVER;
  if (typeof hook === 'function') {
    try {
      const custom = hook(ctx);
      if (custom && typeof custom === 'object') return custom;
    } catch (_) {
      // Never break heartbeat resolution if a custom hook throws
    }
  }
  const req = ctx.req || {};
  const userPolicy = req.user?.extensionPolicy || req.pricingPolicy || null;
  if (userPolicy && typeof userPolicy === 'object') return userPolicy;
  const planPolicy = req.user?.plan ? siteConfigStore.getPlanExtensionPolicy(req.user.plan) : null;
  return planPolicy || {};
}

function getExtensionPolicy({ req = null, edition = 'client', userId = '', hardware = {} } = {}) {
  const cleanEdition = String(edition || req?.headers?.['x-scraper-edition'] || 'client').toLowerCase() === 'master'
    ? 'master'
    : 'client';

  const override = resolveDynamicPricingOverride({ req, edition: cleanEdition, userId, hardware });
  const hwMax = computeHardwareMaxLanes(hardware);

  const enabled = override.enabled !== undefined
    ? Boolean(override.enabled)
    : parseBoolEnv(process.env.SCRAPER_EXT_ENABLED, true);

  const allowClient = override.allowClient !== undefined
    ? Boolean(override.allowClient)
    : parseBoolEnv(process.env.SCRAPER_EXT_ALLOW_CLIENT, true);

  const allowMaster = override.allowMaster !== undefined
    ? Boolean(override.allowMaster)
    : parseBoolEnv(process.env.SCRAPER_EXT_ALLOW_MASTER, true);

  const envCap = process.env.SCRAPER_EXT_MAX_LANES ? clampInt(process.env.SCRAPER_EXT_MAX_LANES, 0, 32, 16) : 16;
  const rawMaxLanes = override.maxLanes !== undefined
    ? clampInt(override.maxLanes, 0, 32, hwMax)
    : Math.min(hwMax, envCap);

  const editionAllowed = cleanEdition === 'master' ? allowMaster : allowClient;
  const effectiveMaxLanes = enabled && editionAllowed ? Math.max(0, Math.min(rawMaxLanes, 32)) : 0;

  const maxConcurrentTickets = override.maxConcurrentTickets !== undefined
    ? clampInt(override.maxConcurrentTickets, 0, 24, effectiveMaxLanes)
    : Math.min(24, Math.max(1, effectiveMaxLanes * 2));

  const heartbeatIntervalMs = override.heartbeatIntervalMs !== undefined
    ? clampInt(override.heartbeatIntervalMs, 1500, 30000, 2500)
    : 2500;

  let pausedReason = override.pausedReason ? String(override.pausedReason).slice(0, 140) : null;
  if (!enabled && !pausedReason) {
    pausedReason = 'Paused by server policy';
  } else if (!editionAllowed && !pausedReason) {
    pausedReason = `${cleanEdition === 'master' ? 'Master' : 'Client'} workspace paused by server policy`;
  }

  const isPremiumServer = Boolean(
    override.bypassExtensionGate ||
    String(req?.user?.plan || '').toLowerCase() === 'premium_server'
  );

  return {
    enabled,
    allowClient,
    allowMaster,
    edition: cleanEdition,
    maxLanes: effectiveMaxLanes,
    maxConcurrentTickets,
    heartbeatIntervalMs,
    pausedReason,
    bypassExtensionGate: isPremiumServer,
    priorityServerRam: isPremiumServer,
    policyVersion: String(override.policyVersion || process.env.SCRAPER_EXT_POLICY_VERSION || DEFAULT_POLICY_VERSION),
    mode: isPremiumServer ? 'dedicated_server_ram' : String(override.mode || 'server_monitored')
  };
}

function isEditionAllowedByPolicy(policy, edition = 'client') {
  if (!policy || !policy.enabled) return false;
  const isMaster = String(edition || '').toLowerCase() === 'master';
  return isMaster ? Boolean(policy.allowMaster) : Boolean(policy.allowClient);
}

function clampLanesWithPolicy(hardwareLanes, policy, edition = 'client') {
  const hw = clampInt(hardwareLanes, 0, 32, 0);
  if (!isEditionAllowedByPolicy(policy, edition)) return 0;
  const cap = Number(policy?.maxLanes);
  if (!Number.isFinite(cap)) return hw;
  return Math.max(0, Math.min(hw, cap));
}

module.exports = {
  getExtensionPolicy,
  isEditionAllowedByPolicy,
  clampLanesWithPolicy,
  computeHardwareMaxLanes,
  computeGovernedLanes
};
