'use strict';

const assert = require('assert');
process.env.QLEVER_URL = 'off'; // Simulate strict cloud/offline fallback where external QLever is off

const { resolveDynamicCity } = require('../server/src/geo/dynamicZones');
const { calculateProfile } = require('../server/src/services/hardwareSafety');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const { resolveUmbrella } = require('../server/src/taxonomy/umbrellas');

async function main() {
  // 1. Hyderabad full-zone resolution (even with QLever off)
  const hydAll = await resolveDynamicCity('Hyderabad', 'IN', { zoneMode: 'all' });
  const hydSmart = await resolveDynamicCity('Hyderabad', 'IN', { zoneMode: 'smart' });
  assert.ok(hydAll.zones.length >= 250, `Expected Hyderabad allZones >= 250, got ${hydAll.zones.length}`);
  assert.ok(hydSmart.zones.length >= 120, `Expected Hyderabad smartZones >= 120, got ${hydSmart.zones.length}`);

  // 2. All 5 primary countries resolve rich zone grids under cloud/offline fallback
  const cities = [
    { cc: 'IN', q: 'Mumbai', min: 150 },
    { cc: 'US', q: 'Houston', min: 50 },
    { cc: 'GB', q: 'London', min: 80 },
    { cc: 'AU', q: 'Sydney', min: 50 },
    { cc: 'AE', q: 'Dubai', min: 20 }
  ];
  const zoneTable = [{ country: 'IN', city: 'Hyderabad', smart: hydSmart.zones.length, all: hydAll.zones.length }];
  for (const c of cities) {
    const res = await resolveDynamicCity(c.q, c.cc, { zoneMode: 'all' });
    assert.ok(res.zones.length >= c.min, `Expected ${c.q} (${c.cc}) >= ${c.min} zones, got ${res.zones.length}`);
    zoneTable.push({ country: c.cc, city: c.q, smart: res.smartCount, all: res.zones.length });
  }
  console.table(zoneTable);

  // 3. Adaptive RAM scaling (Mobile-safe vs Desktop Turbo)
  const GIB = 1024 ** 3;
  const mobileProf = calculateProfile({ totalBytes: 2 * GIB, freeBytes: 0.9 * GIB, rssBytes: 180 * 1024 ** 2, cpuCores: 4 });
  const std8Prof = calculateProfile({ totalBytes: 8 * GIB, freeBytes: 4 * GIB, rssBytes: 200 * 1024 ** 2, cpuCores: 8 });
  const turbo16Prof = calculateProfile({ totalBytes: 16 * GIB, freeBytes: 8 * GIB, rssBytes: 220 * 1024 ** 2, cpuCores: 8 });
  const turbo32Prof = calculateProfile({ totalBytes: 32 * GIB, freeBytes: 16 * GIB, rssBytes: 250 * 1024 ** 2, cpuCores: 12 });
  assert.ok(mobileProf.zoneConcurrency <= 4, `Mobile/compact should stay <= 4 zones, got ${mobileProf.zoneConcurrency}`);
  assert.strictEqual(std8Prof.zoneConcurrency, 6);
  assert.strictEqual(turbo16Prof.zoneConcurrency, 8);
  assert.strictEqual(turbo32Prof.zoneConcurrency, 12);

  // 4. Query normalization & category expansion across verticals & countries
  const norm = normalizeScrapeIntent({ query: 'paint shops in hyderabad', country: 'IN' });
  assert.strictEqual(norm.query, 'paint shops');
  assert.strictEqual(norm.location, 'Hyderabad');
  for (const q of ['hotels', 'hospitals', 'restaurants', 'pharmacies', 'manufacturing']) {
    const exp = resolveUmbrella(q, 'IN');
    assert.ok(exp && Array.isArray(exp.subvectors) && exp.subvectors.length >= 1, `Expected expansion for "${q}"`);
  }

  console.log('[client_full_zones_and_categories.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
