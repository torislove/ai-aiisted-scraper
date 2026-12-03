'use strict';

const assert = require('assert');
const { validateMasterLocationAsync, resolveMasterTerritoryAsync } = require('../server/src/master/masterGeoEngine');
const { resolveDynamicCity } = require('../server/src/geo/dynamicZones');

async function main() {
  // 1. Strict separation: Master MUST reject standalone cities, towns, and mandals across all 5 countries
  const rejectedInputs = [
    { cc: 'IN', q: 'Guntur' },
    { cc: 'IN', q: 'Tenali, Andhra Pradesh' },
    { cc: 'IN', q: 'Tadikonda' },
    { cc: 'US', q: 'Houston, Texas' },
    { cc: 'US', q: 'Pasadena, Texas' },
    { cc: 'GB', q: 'Manchester' },
    { cc: 'GB', q: 'Salford, England' },
    { cc: 'AU', q: 'Parramatta' },
    { cc: 'AE', q: 'Al Ain' }
  ];
  for (const { cc, q } of rejectedInputs) {
    const v = await validateMasterLocationAsync(q, cc);
    assert.strictEqual(v.ok, false, `Master should reject standalone city/town/mandal "${q}" (${cc})`);
    assert.strictEqual(v.code, 'CITY_NOT_ALLOWED_IN_MASTER', `Expected CITY_NOT_ALLOWED_IN_MASTER for "${q}" (${cc}), got ${v.code}`);
  }

  // 2. Client MUST still resolve cities, towns, and mandals normally
  for (const { cc, q } of [{ cc: 'IN', q: 'Tenali, Andhra Pradesh' }, { cc: 'IN', q: 'Tadikonda, Andhra Pradesh' }, { cc: 'US', q: 'Houston, Texas' }]) {
    const cPlan = await resolveDynamicCity(q, cc, { zoneMode: 'smart' });
    assert.ok(cPlan && Array.isArray(cPlan.zones) && cPlan.zones.length > 0, `Client should resolve "${q}" (${cc})`);
  }

  // 3. Full 4-stage resolution & zone counts across all 5 primary countries
  const targets = [
    { cc: 'IN', q: 'Guntur District', minMandals: 8, minVillages: 100 },
    { cc: 'IN', q: 'Palnadu District', minMandals: 15, minVillages: 100 },
    { cc: 'US', q: 'Harris County', minMandals: 4, minVillages: 50 },
    { cc: 'GB', q: 'Greater Manchester', minMandals: 2, minVillages: 50 },
    { cc: 'AU', q: 'Greater Sydney', minMandals: 1, minVillages: 20 },
    { cc: 'AE', q: 'Abu Dhabi Region', minMandals: 1, minVillages: 3 }
  ];

  const report = [];
  for (const t of targets) {
    const res = await resolveMasterTerritoryAsync(t.q, t.cc);
    assert.strictEqual(res.ok, true, `Master failed to resolve ${t.q} (${t.cc}): ${res.error}`);
    assert.ok(res.counts.hqWards > 0, `${t.q} (${t.cc}): expected hqWards > 0`);
    assert.ok(res.counts.towns > 0, `${t.q} (${t.cc}): expected towns > 0, got ${res.counts.towns}`);
    assert.ok(res.counts.mandals >= t.minMandals, `${t.q} (${t.cc}): expected mandals >= ${t.minMandals}, got ${res.counts.mandals}`);
    assert.ok(res.counts.villages >= t.minVillages, `${t.q} (${t.cc}): expected villages >= ${t.minVillages}, got ${res.counts.villages}`);

    // Verify at least one big city/town inside IN/US/GB expanded into multiple urban wards (parentTown)
    if (t.cc === 'IN' || t.cc === 'US' || t.cc === 'GB') {
      const multiWardTownZones = res.zones.filter((z) => z.stage === 'towns' && z.parentTown);
      assert.ok(multiWardTownZones.length > 1, `${t.q} (${t.cc}): expected major cities/towns to expand into multi-ward grids`);
    }

    report.push({
      country: t.cc,
      target: t.q,
      hqWards: res.counts.hqWards,
      towns: res.counts.towns,
      mandals: res.counts.mandals,
      villages: res.counts.villages,
      total: res.counts.total
    });
  }

  console.table(report);
  console.log('[master_5countries_full_matrix.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
