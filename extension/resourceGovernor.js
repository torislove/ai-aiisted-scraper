/**
 * resourceGovernor.js — bounded, dynamic RAM/CPU speed governor.
 * Pure ESM module shared by the background worker and popup.
 */

export const GOVERNOR_VERSION = '1.0.0';
export const MAX_LANES = 16;

export function normalizeSpeedMode(value) {
  const mode = String(value || '').toLowerCase();
  return mode === 'eco' || mode === 'turbo' || mode === 'balanced' ? mode : 'auto';
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function computeLanePlan(input = {}) {
  const totalRamGb = clampNumber(input.totalRamGb, 1, 512, 8);
  const ramSource = String(input.ramSource || 'measured').toLowerCase() === 'declared' ? 'declared' : 'measured';
  const reportedFree = clampNumber(input.freeRamGb, 0, totalRamGb, 0);
  const freeEstimated = input.freeRamEstimated === true || ramSource === 'declared';
  const freeRamGb = freeEstimated ? totalRamGb * 0.4 : reportedFree;

  const reserveGb = Math.max(1.5, totalRamGb * 0.15);
  const budgetMb = Math.max(0, Math.min(1536, Math.max(0, freeRamGb - reserveGb) * 512));
  const baseLanes = totalRamGb < 4 ? 2 : totalRamGb < 8 ? 4 : totalRamGb < 16 ? 8 : totalRamGb < 32 ? 12 : 16;
  const ramCap = Math.max(0, Math.floor((budgetMb - 128) / 12));
  const policyMax = clampNumber(input.policyMaxLanes, 0, 32, MAX_LANES);

  const cpuLoadPct = clampNumber(input.cpuLoadPct, 0, 100, 0);
  const cpuFactor = cpuLoadPct > 90 ? 0.15 : cpuLoadPct > 75 ? 0.5 : cpuLoadPct > 60 ? 0.75 : 1;
  const activityState = String(input.activityState || 'active').toLowerCase();
  const activityFactor = activityState === 'active' ? 0.35 : 1;
  const mode = normalizeSpeedMode(input.mode);
  const modeFactor = mode === 'eco' ? 0.5 : mode === 'turbo' ? 1.25 : 1;

  const batteryLevel = Number(input.batteryLevel);
  const batteryLow = Number.isFinite(batteryLevel) && batteryLevel >= 0 && batteryLevel <= 0.1 && input.charging === false;
  const ramLanes = Math.min(baseLanes, ramCap, policyMax);
  let lanes = Math.floor(ramLanes * cpuFactor * activityFactor * modeFactor);

  let reason = 'balanced';
  if (batteryLow) { lanes = 0; reason = 'battery_low'; }
  if (freeRamGb < 1) { lanes = 0; reason = 'low_memory_pause'; }
  else if (freeRamGb < 1.8) { lanes = Math.min(lanes, 1); reason = 'low_memory'; }
  else if (freeRamGb < 3) { lanes = Math.min(lanes, 2); reason = 'memory_guard'; }
  if (cpuLoadPct > 90 && lanes > 0) { reason = 'cpu_guard'; }
  if (activityState === 'active' && lanes > 0) { reason = 'user_active'; }
  if (input.paused) { lanes = 0; reason = 'user_paused'; }

  lanes = Math.max(0, Math.min(MAX_LANES, lanes));
  return {
    lanes,
    baseLanes,
    ramCap,
    ramLanes,
    budgetMb: Math.round(budgetMb),
    reserveGb: Number(reserveGb.toFixed(1)),
    freeRamGb: Number(freeRamGb.toFixed(1)),
    freeEstimated,
    ramSource,
    cpuFactor,
    activityFactor,
    modeFactor,
    mode,
    activityState,
    reason,
    paused: lanes === 0,
    version: GOVERNOR_VERSION
  };
}

export function planCapabilities(plan = {}) {
  return {
    fetch: true,
    compact: true,
    ramGovernor: true,
    lanes: plan.lanes || 0,
    mode: plan.mode || 'auto'
  };
}
