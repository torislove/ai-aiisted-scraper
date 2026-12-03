'use strict';

/**
 * Verifies strict per-scrape & time-pass allowance enforcement inside searchUsage.js
 * when ENFORCE_LOCAL_QUOTA=1 (or production mode).
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'locintel-quota-test-'));
process.env.STORAGE_ROOT = tempRoot;
process.env.SANDBOX_USER_ID = 'quota_test_suite';
process.env.ENFORCE_LOCAL_QUOTA = '1';

const searchUsage = require('../server/src/services/searchUsage');

try {
  // 1. Starter trial stops cleanly after 5 client sweeps
  const starterUser = {
    id: 'usr_starter_1',
    plan: 'starter',
    clientSearchesRemaining: 2,
    trialStartedAt: new Date(Date.now() - 86400_000).toISOString(),
    trialExpiresAt: new Date(Date.now() + 10 * 86400_000).toISOString()
  };

  const r1 = searchUsage.reserve(starterUser, { edition: 'client', idempotencyKey: 'k_s_1' });
  assert.strictEqual(r1.remaining, 1);
  const r2 = searchUsage.reserve(starterUser, { edition: 'client', idempotencyKey: 'k_s_2' });
  assert.strictEqual(r2.remaining, 0);

  let rejectedStarter = false;
  try {
    searchUsage.reserve(starterUser, { edition: 'client', idempotencyKey: 'k_s_3' });
  } catch (err) {
    rejectedStarter = err.statusCode === 403 && err.reason === 'client_searches_exhausted';
  }
  assert.strictEqual(rejectedStarter, true, 'Starter must reject when remaining reaches 0');

  // 2. Paid Pay-Per-Scrape pack deducts cleanly, refunds on release, and blocks at 0
  const packUser = {
    id: 'usr_pack_1',
    plan: 'pack_5_scrapes',
    scrapesRemaining: 1
  };
  const p1 = searchUsage.reserve(packUser, { edition: 'master', idempotencyKey: 'k_p_1' });
  assert.strictEqual(p1.remaining, 0);

  // Release refunds credit
  const released = searchUsage.release(packUser.id, 'k_p_1');
  assert.strictEqual(released, true);

  const p1Retry = searchUsage.reserve(packUser, { edition: 'master', idempotencyKey: 'k_p_2' });
  assert.strictEqual(p1Retry.remaining, 0);

  let rejectedPack = false;
  try {
    searchUsage.reserve(packUser, { edition: 'master', idempotencyKey: 'k_p_3' });
  } catch (err) {
    rejectedPack = err.statusCode === 403 && err.reason === 'plan_scrapes_exhausted';
  }
  assert.strictEqual(rejectedPack, true, 'Exhausted paid pack must block cleanly');

  // 3. Expired Time Pass rejects with plan_expired
  const expiredPassUser = {
    id: 'usr_pass_expired',
    plan: 'hourly',
    scrapesRemaining: 5,
    planExpiresAt: new Date(Date.now() - 60_000).toISOString()
  };
  let rejectedPass = false;
  try {
    searchUsage.reserve(expiredPassUser, { edition: 'client', idempotencyKey: 'k_pass_1' });
  } catch (err) {
    rejectedPass = err.statusCode === 403 && err.reason === 'plan_expired';
  }
  assert.strictEqual(rejectedPass, true, 'Expired Time Pass must reject cleanly');

  console.log('✅ ALL STRICT PRICING & PER-SCRAPE QUOTA TESTS PASSED!');
} finally {
  // Let SQLite close cleanly before removing tempRoot
}
