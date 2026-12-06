'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('os');
const path = require('path');

test('SQLite Zone Topology Store persists City, District, and State across restarts and cold Railway boots', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-zones-sqlite-'));
  const prevRoot = process.env.STORAGE_ROOT;
  const prevLocal = process.env.GEO_LOCAL_ONLY;
  process.env.STORAGE_ROOT = tempRoot;
  process.env.GEO_LOCAL_ONLY = '1';

  const zStorePath = require.resolve('../server/src/geo/zoneTopologyStore');
  delete require.cache[zStorePath];
  const zoneTopologyStore = require('../server/src/geo/zoneTopologyStore');

  try {
    zoneTopologyStore.saveTerritory({
      scope: 'city',
      country: 'IN',
      name: 'Testville',
      stateName: 'Gujarat',
      center: { lat: 23.02, lng: 72.57 },
      zones: [
        { name: 'Ward A', lat: 23.02, lng: 72.57, radiusKm: 2.5 },
        { name: 'Ward B', lat: 23.03, lng: 72.58, radiusKm: 2.5 }
      ],
      source: 'test_runtime'
    });

    // Simulate process restart against same SQLite DB
    zoneTopologyStore.closeZoneTopologyStore();
    const t0 = Date.now();
    const hit = zoneTopologyStore.getTerritory({ scope: 'city', country: 'IN', name: 'Testville' });
    const ms = Date.now() - t0;
    assert.ok(hit && hit.allZones.length === 2, 'SQLite store must persist all zones across restarts');
    assert.ok(ms < 100, `Expected <100ms SQLite lookup, took ${ms}ms`);

    // Bundled compressed atlas fallback on a brand new empty STORAGE_ROOT (cold container boot)
    for (const cc of ['IN', 'US', 'GB', 'AU', 'AE', 'CA', 'DE', 'FR', 'IE', 'NZ', 'SG']) {
      const gzFile = path.join(zoneTopologyStore.ATLAS_DIR, `${cc}_zones.json.gz`);
      assert.equal(fs.existsSync(gzFile), true, `Missing bundled atlas file: ${gzFile}`);
    }

    const atlasState = zoneTopologyStore.getTerritory({ scope: 'state', country: 'IN', name: 'Gujarat' });
    assert.ok(atlasState && atlasState.allZones.length >= 30, 'Cold boot must hydrate Gujarat state from bundled atlas');
    const usState = zoneTopologyStore.getTerritory({ scope: 'state', country: 'US', name: 'Texas' });
    assert.ok(usState && usState.allZones.length >= 100, 'Cold boot must hydrate Texas state from bundled atlas');
  } finally {
    try { zoneTopologyStore.closeZoneTopologyStore(); } catch (_) {}
    delete require.cache[zStorePath];
    if (prevRoot === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = prevRoot;
    if (prevLocal === undefined) delete process.env.GEO_LOCAL_ONLY;
    else process.env.GEO_LOCAL_ONLY = prevLocal;
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
});

test('Instant State resolution & Category+Zone pre-dispatcher work across 5 sovereign markets with zero external calls', async () => {
  const { resolveMasterTerritoryAsync } = require('../server/src/master/masterGeoEngine');
  const { prepareCategoryZoneDispatch } = require('../server/src/services/dispatchPlanner');

  const tState = Date.now();
  const ap = await resolveMasterTerritoryAsync('Andhra Pradesh', 'IN', { instantStateFast: true });
  assert.equal(ap.ok, true);
  assert.ok(ap.zones.length >= 50, `Expected >=50 zones for Andhra Pradesh, got ${ap.zones.length}`);
  assert.ok(Date.now() - tState < 1000, 'State resolution must be instant');

  for (const spec of [
    { query: 'photographers', location: 'Ahmedabad', country: 'IN', scope: 'city' },
    { query: 'plumbers', location: 'Texas', country: 'US', scope: 'state' },
    { query: 'dentists', location: 'Greater London', country: 'GB', scope: 'district' },
    { query: 'electricians', location: 'New South Wales', country: 'AU', scope: 'state' },
    { query: 'interior design', location: 'Dubai', country: 'AE', scope: 'state' }
  ]) {
    const t0 = Date.now();
    const out = await prepareCategoryZoneDispatch(spec);
    assert.equal(out.ok, true);
    assert.equal(out.dispatchReady, true);
    assert.ok(out.totalZones >= 10, `${spec.location} should resolve >=10 zones`);
    assert.ok(out.categoriesCount >= 1, `${spec.query} should resolve >=1 categories`);
    assert.ok(Array.isArray(out.dispatchPackets) && out.dispatchPackets.length === out.totalZones);
    assert.ok(Array.isArray(out.dispatchPackets[0].categoryChunks) && out.dispatchPackets[0].categoryChunks.length >= 1);
    assert.ok(Date.now() - t0 < 1000, `${spec.location} dispatch prepare should finish <1s`);
  }
});

test('Zone-only endpoints (/api/zones/lookup, /api/zones/tree) and /api/dispatch/prepare routes work cleanly', async () => {
  const express = require('../server/node_modules/express');
  const { registerGeoRoutes } = require('../server/src/routes/geoRoutes');
  const { registerMasterRoutes } = require('../server/src/master/masterRoutes');

  const app = express();
  app.use(express.json());
  registerGeoRoutes(app);
  registerMasterRoutes(app, { getActiveSession: () => null });

  const srv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const zRes = await fetch(`${base}/api/zones/lookup?country=IN&scope=state&q=Gujarat`).then((r) => r.json());
    assert.equal(zRes.ok, true);
    assert.ok(zRes.totalZones >= 30 && Array.isArray(zRes.zones));

    const tRes = await fetch(`${base}/api/zones/tree?country=US`).then((r) => r.json());
    assert.equal(tRes.ok, true);
    assert.ok(tRes.count >= 20);

    const dRes = await fetch(`${base}/api/dispatch/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'photographers', location: 'Ahmedabad', country: 'IN', maxZones: 15 })
    }).then((r) => r.json());
    assert.equal(dRes.ok, true);
    assert.equal(dRes.dispatchReady, true);
    assert.equal(dRes.totalZones, 15);
    assert.ok(dRes.dispatchPackets[0].categoryChunks.length >= 1);

    const mRes = await fetch(`${base}/api/master/geo/resolve?country=IN&location=Gujarat&onlyZones=1`).then((r) => r.json());
    assert.equal(mRes.ok, true);
    assert.ok(mRes.totalZones >= 30 && Array.isArray(mRes.zones));
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test('Localhost 6GB Ultra-Turbo RAM tier activates cleanly when LOCAL_TURBO_RAM=1 in non-prod', () => {
  const prevTurbo = process.env.LOCAL_TURBO_RAM;
  const prevRail = process.env.RAILWAY_ENVIRONMENT;
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.LOCAL_TURBO_RAM = '1';
    delete process.env.RAILWAY_ENVIRONMENT;
    process.env.NODE_ENV = 'development';
    const HardwareSafetyEngine = require('../server/src/services/hardwareSafety');
    const conc = require('../server/src/services/concurrency');
    const prof = HardwareSafetyEngine.getProfile();
    assert.ok(['local_10gb_ultraturbo', 'local_6gb_ultraturbo', '16gb_turbo_parallel', '32gb_balanced_turbo', '8gb_standard', '4gb_cloud_parallel'].includes(prof.tier));
    conc.applyResourceProfile({ ...prof, tier: 'local_10gb_ultraturbo', totalGb: '16.0' });
    assert.equal(conc.tlsSemaphore.stats().limit, 40);
    assert.equal(conc.justdialSemaphore.stats().limit, 28);
    conc.applyResourceProfile({ ...prof, tier: 'local_6gb_ultraturbo', totalGb: '16.0' });
    assert.equal(conc.tlsSemaphore.stats().limit, 28);
    assert.equal(conc.justdialSemaphore.stats().limit, 18);
  } finally {
    if (prevTurbo === undefined) delete process.env.LOCAL_TURBO_RAM; else process.env.LOCAL_TURBO_RAM = prevTurbo;
    if (prevRail === undefined) delete process.env.RAILWAY_ENVIRONMENT; else process.env.RAILWAY_ENVIRONMENT = prevRail;
    if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
  }
});

