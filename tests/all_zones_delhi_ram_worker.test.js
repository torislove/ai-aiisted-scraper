'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-all-zones-delhi-'));
process.env.STORAGE_ROOT = TMP_ROOT;

const express = require('../server/node_modules/express');
const geo = require('../server/src/geo');
const { STARTER_MASTER_MAX_LEADS } = require('../server/src/services/planAccess');
const { registerGeoRoutes } = require('../server/src/routes/geoRoutes');
const { registerExtensionRoutes } = require('../server/src/routes/extensionRoutes');

async function main() {
  let srv;
  try {
    // 1. Starter Master scrape must allow unlimited leads (no 25-lead cutoff)
    assert.strictEqual(STARTER_MASTER_MAX_LEADS, 0, 'STARTER_MASTER_MAX_LEADS must be 0 (unlimited)');

    // 2. Orchestrator must NOT call pumpMatchingVaultLeadsOrganic (no cross-search server lead caching)
    const orchSrc = fs.readFileSync(path.resolve(__dirname, '../server/src/orchestrator.js'), 'utf8');
    assert.strictEqual(/pumpMatchingVaultLeadsOrganic\s*\(/.test(orchSrc), false, 'orchestrator must not pump cached old server leads into new sweeps');
    assert.ok(orchSrc.includes('zoneRetryCounts'), 'orchestrator must support per-zone tail retry on timeouts');

    // 3. SinglePageLanding, server.js, masterGeoEngine must default to zoneMode: all and zero 8-town truncation
    const landingSrc = fs.readFileSync(path.resolve(__dirname, '../shared/landing/SinglePageLanding.jsx'), 'utf8');
    assert.ok(landingSrc.includes("params.set('zoneMode', 'all')"), 'Landing launch must enforce zoneMode=all');

    const masterGeoSrc = fs.readFileSync(path.resolve(__dirname, '../server/src/master/masterGeoEngine.js'), 'utf8');
    assert.strictEqual(/filter\(\(t\) => t\.isMajorCity\)\.slice\(0, 8\)/.test(masterGeoSrc), false, 'Master must expand beyond legacy 8-town cap');
    assert.ok(masterGeoSrc.includes("zoneMode: 'all'"), 'Master town grids must use zoneMode: all');

    // 4. Delhi resolves all zones (> 600) cleanly via both /api/geo/resolve and /api/scrape/zone-plan
    const app = express();
    app.use(express.json());
    registerGeoRoutes(app);
    registerExtensionRoutes(app);
    srv = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const baseUrl = `http://127.0.0.1:${srv.address().port}`;

    const geoRes = await fetch(`${baseUrl}/api/geo/resolve?city=Delhi&country=IN`).then((r) => r.json());
    assert.strictEqual(geoRes.ok, true);
    assert.strictEqual(geoRes.mode, 'all', '/api/geo/resolve must default to all zones');
    assert.ok(geoRes.zones.length >= 600, `Expected >= 600 Delhi zones, got ${geoRes.zones.length}`);

    const planRes = await fetch(`${baseUrl}/api/scrape/zone-plan?q=restaurants&city=Delhi&country=IN`).then((r) => r.json());
    assert.strictEqual(planRes.ok, true);
    assert.strictEqual(planRes.zoneMode, 'all', '/api/scrape/zone-plan must default to all zones');
    assert.ok(planRes.zones.length >= 600, `Expected >= 600 zones in zone-plan (no 160 limit), got ${planRes.zones.length}`);

    // 5. Verify geo cache (places/zones) works cleanly without caching leads
    const directDelhi = await geo.resolveZonesAsync('Delhi', 'IN', { zoneMode: 'all' });
    assert.ok(directDelhi.zones.length >= 600);

    // 6. Verify Web Worker multi-thread pool & IndexedDB cold-spill hooks exist in useLeadsVault + browserRamWorker
    const vaultSrc = fs.readFileSync(path.resolve(__dirname, '../client/src/v2/hooks/useLeadsVault.js'), 'utf8');
    assert.ok(vaultSrc.includes('createBrowserRamPool') && vaultSrc.includes('spillLeadsToVault'), 'useLeadsVault must wire multi-worker pool & IndexedDB spill');
    const ramWorkerSrc = fs.readFileSync(path.resolve(__dirname, '../shared/utils/browserRamWorker.js'), 'utf8');
    assert.ok(ramWorkerSrc.includes('workers.push(w)'), 'browserRamWorker must scale across multiple Web Workers');

    console.log('[PASS] tests/all_zones_delhi_ram_worker.test.js');
  } finally {
    if (srv) await new Promise((resolve) => srv.close(resolve));
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
