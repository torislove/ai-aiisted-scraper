#!/usr/bin/env node
'use strict';

/**
 * scripts/audit-master-geo.mjs
 * Live territorial-integrity audit for the five sovereign markets.
 * Fails on wrong-country pins, missing coordinates, duplicate zones or empty plans.
 * Usage: node scripts/audit-master-geo.mjs
 */

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { resolveMasterTerritoryAsync } = require('../server/src/master/masterGeoEngine');

const CASES = [
  { cc: 'IN', location: 'Hyderabad District', bounds: { minLat: 6, maxLat: 36, minLng: 68, maxLng: 98 } },
  { cc: 'US', location: 'Travis County', bounds: { minLat: 24, maxLat: 50, minLng: -125, maxLng: -66 } },
  { cc: 'GB', location: 'Greater London', bounds: { minLat: 49, maxLat: 61, minLng: -9, maxLng: 2 } },
  { cc: 'AU', location: 'New South Wales', bounds: { minLat: -44, maxLat: -10, minLng: 112, maxLng: 154 } },
  { cc: 'AE', location: 'Dubai', bounds: { minLat: 22, maxLat: 27, minLng: 51, maxLng: 57 } }
];

const inside = (b, lat, lng) => lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
let failed = 0;

for (const test of CASES) {
  const t = await resolveMasterTerritoryAsync(test.location, test.cc, { maxStateDistricts: 20 });
  const zones = Array.isArray(t.zones) ? t.zones : [];
  const bad = zones.filter((z) => !Number.isFinite(z.lat) || !Number.isFinite(z.lng) || !inside(test.bounds, z.lat, z.lng));
  const seen = new Set();
  let dupes = 0;
  for (const z of zones) {
    const key = `${String(z.name).toLowerCase()}|${Number(z.lat).toFixed(4)}|${Number(z.lng).toFixed(4)}`;
    if (seen.has(key)) dupes += 1;
    seen.add(key);
  }
  const ok = t.ok && zones.length > 0 && bad.length === 0 && dupes === 0;
  if (!ok) failed += 1;
  console.log(JSON.stringify({
    ok,
    country: test.cc,
    location: test.location,
    scope: t.scope,
    districts: t.counts?.districts,
    zones: zones.length,
    wrongCountryPins: bad.length,
    duplicateZones: dupes,
    unresolvedTowns: t.counts?.unresolvedTowns,
    unresolvedMandals: t.counts?.unresolvedMandals,
    samples: bad.slice(0, 3).map((z) => ({ name: z.name, lat: z.lat, lng: z.lng }))
  }));
}

console.log(failed === 0 ? 'PASS: all 5 markets resolved inside their own country.' : `FAIL: ${failed} market(s) need repair.`);
process.exit(failed === 0 ? 0 : 1);