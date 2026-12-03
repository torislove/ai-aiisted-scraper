'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-pricing-promo-test-'));
process.env.STORAGE_ROOT = TMP_ROOT;

const express = require('../server/node_modules/express');
const siteConfigStore = require('../server/src/services/siteConfigStore');
const searchUsage = require('../server/src/services/searchUsage');
const { STARTER_CLIENT_SEARCHES, STARTER_MASTER_SAMPLES, STARTER_TRIAL_DAYS } = require('../server/src/services/planAccess');
const { registerSiteConfigRoutes } = require('../server/src/routes/siteConfigRoutes');

async function main() {
  // 1. Strict 5 Client + 1 Master free limits & NO 15-day trial clock
  assert.strictEqual(STARTER_CLIENT_SEARCHES, 5, 'Client free scrapes must be strictly 5');
  assert.strictEqual(STARTER_MASTER_SAMPLES, 1, 'Master free scrapes must be strictly 1');
  assert.strictEqual(STARTER_TRIAL_DAYS, 0, '15-day trial clock must be removed (0)');

  const starterUid = 'usr_strict_5_1_' + Date.now();
  const starterUser = { id: starterUid, plan: 'starter', role: 'user' };
  for (let i = 1; i <= 5; i++) {
    const res = searchUsage.reserve(starterUser, { edition: 'client', idempotencyKey: `c_${i}` });
    assert.strictEqual(res.remaining, 5 - i);
  }
  assert.throws(
    () => searchUsage.reserve(starterUser, { edition: 'client', idempotencyKey: 'c_6' }),
    (err) => err.statusCode === 403 && err.reason === 'client_searches_exhausted'
  );
  const m1 = searchUsage.reserve(starterUser, { edition: 'master', idempotencyKey: 'm_1' });
  assert.strictEqual(m1.remaining, 0);
  assert.throws(
    () => searchUsage.reserve(starterUser, { edition: 'master', idempotencyKey: 'm_2' }),
    (err) => err.statusCode === 403 && err.reason === 'master_samples_exhausted'
  );

  // 2. Admin full pricing control (increase & decrease across all 5 countries) + 5-country promos
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: starterUid, role: 'admin' }; next(); });
  registerSiteConfigRoutes(app);
  const srv = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;

  try {
    const cfgBefore = siteConfigStore.getSiteConfig();
    const updatedPlans = cfgBefore.pricing.plans.map((p) =>
      p.id === 'pro' ? { ...p, prices: { IN: 5555, US: 88, GB: 66, AU: 120, AE: 299 } } : p
    );
    const updatedPacks = cfgBefore.pricing.payPerScrapePacks.map((pk) =>
      pk.id === 'pack_5_scrapes' ? { ...pk, prices: { IN: 777, US: 19, GB: 15, AU: 29, AE: 69 } } : pk
    );
    const putResp = await fetch(`${baseUrl}/api/admin/pricing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...cfgBefore.pricing, plans: updatedPlans, payPerScrapePacks: updatedPacks })
    });
    const putJson = await putResp.json();
    assert.strictEqual(putResp.status, 200);
    assert.strictEqual(putJson.pricing.plans.find((p) => p.id === 'pro').prices.US, 88);
    assert.strictEqual(putJson.pricing.payPerScrapePacks.find((p) => p.id === 'pack_5_scrapes').prices.IN, 777);

    // Admin creates country-specific promo (+2 Client, +1 Master, 35% off) for US
    const promoResp = await fetch(`${baseUrl}/api/admin/promos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'USA35', headline: '35% Off + Bonus Scrapes in US', country: 'US', discountPct: 35, bonusClientScrapes: 2, bonusMasterScrapes: 1 })
    });
    assert.strictEqual(promoResp.status, 201);

    // Public promo list filters by country
    const usPromos = await (await fetch(`${baseUrl}/api/public/promos?country=US`)).json();
    const inPromos = await (await fetch(`${baseUrl}/api/public/promos?country=IN`)).json();
    assert.ok(usPromos.promos.some((p) => p.code === 'USA35'), 'US promos must include USA35');
    assert.ok(!inPromos.promos.some((p) => p.code === 'USA35'), 'IN promos must NOT include US-only promo USA35');

    // Redeem USA35 in US -> credits +2 Client scrapes & +1 Master scrape cleanly
    const redeemResp = await fetch(`${baseUrl}/api/promo/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'USA35', country: 'US' })
    });
    const redeemJson = await redeemResp.json();
    assert.strictEqual(redeemResp.status, 200);
    assert.strictEqual(redeemJson.bonusClientScrapes, 2);
    assert.strictEqual(redeemJson.bonusMasterScrapes, 1);

    const postPromoClient = searchUsage.reserve(starterUser, { edition: 'client', idempotencyKey: 'c_bonus_1' });
    assert.strictEqual(postPromoClient.remaining, 1);
    const postPromoMaster = searchUsage.reserve(starterUser, { edition: 'master', idempotencyKey: 'm_bonus_1' });
    assert.strictEqual(postPromoMaster.remaining, 0);
  } finally {
    srv.close();
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }

  console.log('[pricing_promos_5countries_admin.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

