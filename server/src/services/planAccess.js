'use strict';

/**
 * server/src/services/planAccess.js
 * Server-side entitlement and Starter trial helpers.
 */

const STARTER_TRIAL_DAYS = 0;
const STARTER_CLIENT_SEARCHES = 5;
const STARTER_MASTER_SAMPLES = 1;
const STARTER_MASTER_MAX_LEADS = 25;
const STARTER_MASTER_MAX_DISTRICTS = 3;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const MASTER_ENTITLEMENT_PLANS = new Set([
  'hourly',
  'sprint_5h',
  'weekly',
  'pro',
  'enterprise',
  'premium_server'
]);

function normalizePlan(user) {
  return String(user?.plan || 'starter').toLowerCase().trim();
}

function isAdmin(user) {
  return user?.role === 'admin' || user?.role === 'superadmin';
}

function starterTrialFields(now = Date.now()) {
  return {
    trialStartedAt: new Date(now).toISOString(),
    trialExpiresAt: new Date(now + STARTER_TRIAL_DAYS * MS_PER_DAY).toISOString(),
    clientSearchesRemaining: STARTER_CLIENT_SEARCHES,
    masterSampleSearchesRemaining: STARTER_MASTER_SAMPLES
  };
}

function ensureStarterTrialFields(user, now = Date.now()) {
  if (!user || normalizePlan(user) !== 'starter') return false;
  let changed = false;
  if (!user.trialStartedAt) { user.trialStartedAt = new Date(now).toISOString(); changed = true; }
  if (!user.trialExpiresAt) { user.trialExpiresAt = new Date(now + STARTER_TRIAL_DAYS * MS_PER_DAY).toISOString(); changed = true; }
  if (!Number.isFinite(Number(user.clientSearchesRemaining))) {
    user.clientSearchesRemaining = STARTER_CLIENT_SEARCHES; changed = true;
  }
  if (!Number.isFinite(Number(user.masterSampleSearchesRemaining))) {
    user.masterSampleSearchesRemaining = STARTER_MASTER_SAMPLES; changed = true;
  }
  return changed;
}

function isStarterActive(user) {
  return Boolean(user && normalizePlan(user) === 'starter');
}

function clientSearchAllowed(user) {
  if (!user || isAdmin(user)) return { allowed: true, sample: false };
  if (normalizePlan(user) !== 'starter') return { allowed: true, sample: false };
  const remaining = Number(user.clientSearchesRemaining);
  const safeRemaining = Number.isFinite(remaining) ? remaining : STARTER_CLIENT_SEARCHES;
  if (safeRemaining <= 0) return { allowed: false, reason: 'client_searches_exhausted', sample: true };
  return { allowed: true, sample: true, remaining: safeRemaining };
}

function consumeClientSearch(user) {
  if (!user || isAdmin(user) || normalizePlan(user) !== 'starter') return;
  const remaining = Number(user.clientSearchesRemaining);
  const safeRemaining = Number.isFinite(remaining) ? remaining : STARTER_CLIENT_SEARCHES;
  user.clientSearchesRemaining = Math.max(0, safeRemaining - 1);
}

function masterExecutionAllowed(user) {
  if (!user) return { allowed: false, reason: 'unauthenticated', sample: false };
  if (isAdmin(user)) return { allowed: true, sample: false };
  if (MASTER_ENTITLEMENT_PLANS.has(normalizePlan(user))) return { allowed: true, sample: false };
  if (normalizePlan(user) === 'starter') {
    const remaining = Number(user.masterSampleSearchesRemaining);
    const safeRemaining = Number.isFinite(remaining) ? remaining : STARTER_MASTER_SAMPLES;
    if (safeRemaining <= 0) return { allowed: false, reason: 'master_samples_exhausted', sample: true };
    return { allowed: true, sample: true, remaining: safeRemaining };
  }
  return { allowed: false, reason: 'upgrade_required', sample: false };
}

function consumeMasterSample(user) {
  if (!user || isAdmin(user) || normalizePlan(user) !== 'starter') return;
  const remaining = Number(user.masterSampleSearchesRemaining);
  const safeRemaining = Number.isFinite(remaining) ? remaining : STARTER_MASTER_SAMPLES;
  user.masterSampleSearchesRemaining = Math.max(0, safeRemaining - 1);
}

function isMasterAuthorized(user, now = Date.now()) {
  return masterExecutionAllowed(user, now).allowed;
}

function masterAccessError(result) {
  const reason = result?.reason || 'upgrade_required';
  return {
    ok: false,
    success: false,
    error: reason === 'master_samples_exhausted'
      ? 'Your 1 free Master scrape is used. Upgrade or apply a promo code to run more Master sweeps.'
      : 'Master execution requires a paid plan.',
    upgradeRequired: true,
    requiredPlan: 'enterprise',
    reason
  };
}

module.exports = {
  STARTER_TRIAL_DAYS,
  STARTER_CLIENT_SEARCHES,
  STARTER_MASTER_SAMPLES,
  STARTER_MASTER_MAX_LEADS,
  STARTER_MASTER_MAX_DISTRICTS,
  MASTER_ENTITLEMENT_PLANS,
  starterTrialFields,
  ensureStarterTrialFields,
  isStarterActive,
  clientSearchAllowed,
  consumeClientSearch,
  masterExecutionAllowed,
  consumeMasterSample,
  isMasterAuthorized,
  masterAccessError
};
