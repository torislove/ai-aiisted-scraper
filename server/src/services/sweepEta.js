'use strict';

/**
 * sweepEta.js
 * Server-authoritative ETA for city (Client) and territory (Master) sweeps.
 *
 * The old ETA was `remainingBatches * lastZoneDuration`, which over-counted
 * zones already in flight and jumped only once per completed zone. This tracker
 * models each active zone, the queued zones behind it, and a calibrated EMA of
 * observed zone durations so the browser can count down smoothly between events.
 */

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function createSweepEtaTracker({
  totalZones = 0,
  zoneConcurrency = 1,
  completedZones = 0,
  startedAt = Date.now(),
  initialZoneSec = 12
} = {}) {
  const total = Math.max(0, Math.round(Number(totalZones) || 0));
  const concurrency = Math.max(1, Math.round(Number(zoneConcurrency) || 1));
  const startMs = Number(startedAt) || Date.now();
  let completed = Math.max(0, Math.min(total, Math.round(Number(completedZones) || 0)));
  let emaSec = clampNumber(initialZoneSec, 3, 60, 12);
  let samples = 0;
  let lastZoneSec = 0;
  const active = new Map();

  function begin(zoneId = 'zone') {
    active.set(String(zoneId), Date.now());
  }

  function finish(zoneId, durationSec) {
    active.delete(String(zoneId));
    const observed = clampNumber(durationSec, 1, 120, emaSec);
    lastZoneSec = Math.round(observed);
    if (samples === 0) emaSec = Math.min(35, observed);
    else emaSec = (emaSec * 0.72) + (Math.min(45, observed) * 0.28);
    samples += 1;
    completed = Math.min(total, completed + 1);
  }

  function setCompleted(value) {
    completed = Math.max(0, Math.min(total, Math.round(Number(value) || 0)));
  }

  function snapshot() {
    const now = Date.now();
    const elapsedSec = Math.max(0, (now - startMs) / 1000);
    const activeZones = active.size;
    const queued = Math.max(0, total - completed - activeZones);
    const avg = Math.max(2, emaSec);
    let activeTailSec = 0;
    for (const beganAt of active.values()) {
      const spent = Math.max(0, (now - beganAt) / 1000);
      activeTailSec = Math.max(activeTailSec, Math.max(0, avg - spent));
    }
    const queuedSec = (queued / concurrency) * avg;
    const etaSec = Math.max(0, Math.round(activeTailSec + queuedSec));
    const confidence = completed >= 5 || samples >= 4
      ? 'high'
      : completed >= 2 || samples >= 2
        ? 'medium'
        : 'low';
    const spread = confidence === 'high' ? 0.16 : confidence === 'medium' ? 0.28 : 0.5;
    return {
      etaSec,
      etaLowSec: Math.max(0, Math.round(etaSec * (1 - spread))),
      etaHighSec: Math.max(1, Math.round(etaSec * (1 + spread))),
      etaConfidence: confidence,
      etaBasis: samples > 0 ? 'observed_zones' : 'calibrating',
      zoneAvgSec: Math.round(avg),
      lastZoneDurationSec: lastZoneSec,
      completedZones: completed,
      activeZones,
      totalZones: total,
      elapsedSec: Math.round(elapsedSec),
      etaUpdatedAt: now
    };
  }

  return { begin, finish, setCompleted, snapshot };
}

module.exports = { createSweepEtaTracker };
