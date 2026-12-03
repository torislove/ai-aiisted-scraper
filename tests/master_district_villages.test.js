'use strict';

const assert = require('assert');
const { getDistrictSettlementsFromIndiaExtras } = require('../server/src/geo/indiaExtrasIndex');
const { getCountryAdminLabels } = require('../server/src/master/adminRegistry');
const { resolveMasterTerritoryAsync } = require('../server/src/master/masterGeoEngine');

async function main() {
  // 1. Offline India district settlements lookup
  const palnaduExtras = await getDistrictSettlementsFromIndiaExtras('Palnadu District', 'Andhra Pradesh', {
    minLat: 15.8,
    maxLat: 16.7,
    minLng: 79.3,
    maxLng: 80.3
  });
  assert.ok(palnaduExtras.villages.length > 50, `Expected >50 offline villages for Palnadu, got ${palnaduExtras.villages.length}`);

  // 2. Localized Stage 4 labels for all 5 primary countries
  for (const cc of ['IN', 'US', 'GB', 'AU', 'AE']) {
    const lbl = getCountryAdminLabels(cc);
    assert.ok(lbl.level4 && lbl.level4.length > 3, `Missing level4 for ${cc}`);
    assert.ok(lbl.stageNames?.hqWards, `Missing stageNames.hqWards for ${cc}`);
    assert.ok(lbl.stageNames?.towns, `Missing stageNames.towns for ${cc}`);
    assert.ok(lbl.stageNames?.mandals, `Missing stageNames.mandals for ${cc}`);
    assert.ok(lbl.stageNames?.villages, `Missing stageNames.villages for ${cc}`);
  }

  // 3. Full 4-stage resolution for Palnadu District & Guntur District (IN)
  for (const dist of ['Palnadu District', 'Guntur District']) {
    const res = await resolveMasterTerritoryAsync(dist, 'IN');
    assert.strictEqual(res.ok, true, `Failed to resolve ${dist}`);
    assert.ok(res.counts.hqWards > 0, `${dist}: expected hqWards > 0`);
    assert.ok(res.counts.towns > 0, `${dist}: expected towns > 0`);
    assert.ok(res.counts.mandals > 0, `${dist}: expected mandals > 0`);
    assert.ok(res.counts.villages > 20, `${dist}: expected villages > 20, got ${res.counts.villages}`);
    const villageZones = res.zones.filter((z) => z.stage === 'villages');
    assert.strictEqual(villageZones.length, res.counts.villages, `${dist}: counts.villages mismatch`);
    assert.ok(villageZones.every((z) => z.parentMandal && z.parentMandal.length > 0), `${dist}: every village needs parentMandal`);
  }

  // 4. Other 4 primary countries resolve cleanly with localized stageNames
  const otherMarkets = [
    { cc: 'US', q: 'Harris County' },
    { cc: 'GB', q: 'Greater Manchester' },
    { cc: 'AU', q: 'Greater Sydney' },
    { cc: 'AE', q: 'Abu Dhabi Region' }
  ];
  for (const { cc, q } of otherMarkets) {
    const res = await resolveMasterTerritoryAsync(q, cc);
    assert.strictEqual(res.ok, true, `Failed to resolve ${q} (${cc})`);
    assert.ok(res.zones.length > 0, `Expected zones > 0 for ${q} (${cc})`);
    assert.ok(res.labels?.stageNames?.villages, `Expected localized stageNames.villages for ${cc}`);
  }

  console.log('[master_district_villages.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
