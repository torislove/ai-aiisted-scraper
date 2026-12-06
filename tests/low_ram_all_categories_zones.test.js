'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('os');
const path = require('path');

test('Zero-cache storage default and streaming batch push under MEMORY_LIMIT_MB=512', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-lowram-push-'));
  const prevRoot = process.env.STORAGE_ROOT;
  const prevMem = process.env.MEMORY_LIMIT_MB;
  const prevCap = process.env.STORE_MAX_HOT_LEADS;
  const prevAuto = process.env.ADMIN_VAULT_AUTO_SYNC;

  process.env.STORAGE_ROOT = tempRoot;
  process.env.MEMORY_LIMIT_MB = '512';
  delete process.env.STORE_MAX_HOT_LEADS;
  delete process.env.ADMIN_VAULT_AUTO_SYNC;

  const storePath = require.resolve('../server/src/store');
  const coldPath = require.resolve('../server/src/coldStore');
  delete require.cache[storePath];
  delete require.cache[coldPath];

  const store = require('../server/src/store');
  const { pushBatchesDirect } = require('../server/src/services/adminVaultSync');

  try {
    for (let i = 0; i < 480; i++) {
      store.saveVendor({
        id: `lr_${i}`,
        name: `Studio Alpha ${i} Photography`,
        city: 'Delhi',
        country: 'IN',
        category: 'Photo Studios',
        phone: `+91 98100${String(10000 + i).slice(-5)}`,
        lat: 28.50 + (i % 40) * 0.01,
        lng: 77.05 + Math.floor(i / 40) * 0.01
      }, 'sess_lowram_test');
    }

    const stats = store.getStoreStats();
    const expectedUnique = store.getVendorsBySession('sess_lowram_test').length;
    assert.ok(expectedUnique >= 450, `Expected >= 450 unique saved leads, got ${expectedUnique}`);
    assert.ok(stats.hotLeads <= 460, `Expected <= 460 hot leads under 512MB, got ${stats.hotLeads}`);
    assert.ok(stats.coldLeads >= 50, `Expected SQLite overflow >= 50, got ${stats.coldLeads}`);

    const outboxPath = path.join(tempRoot, 'default', 'db', 'admin_vault_outbox.jsonl');
    assert.equal(fs.existsSync(outboxPath), false, 'Normal store must not duplicate leads into admin_vault_outbox.jsonl');

    const batches = Array.from(store.iterateAllVendorsBatched(50));
    const streamedTotal = batches.reduce((s, b) => s + b.length, 0);
    assert.equal(streamedTotal, expectedUnique, `Expected ${expectedUnique} streamed leads across hot + cold tiers, got ${streamedTotal}`);
    assert.ok(batches.length >= 9);

    let remoteAccepted = 0;
    const pushRes = await pushBatchesDirect({
      batchesIterable: store.iterateAllVendorsBatched(50),
      syncUrl: 'https://api.example.test',
      masterKey: 'test_master_key',
      paceMs: 0,
      fetchImpl: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        remoteAccepted += body.leads.length;
        return new Response(JSON.stringify({ ok: true, ingested: body.leads.length }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    });
    assert.equal(pushRes.ok, true);
    assert.equal(remoteAccepted, expectedUnique);
  } finally {
    try { store.closeStore(); } catch (_) {}
    delete require.cache[storePath];
    delete require.cache[coldPath];
    if (prevRoot === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = prevRoot;
    if (prevMem === undefined) delete process.env.MEMORY_LIMIT_MB;
    else process.env.MEMORY_LIMIT_MB = prevMem;
    if (prevCap === undefined) delete process.env.STORE_MAX_HOT_LEADS;
    else process.env.STORE_MAX_HOT_LEADS = prevCap;
    if (prevAuto === undefined) delete process.env.ADMIN_VAULT_AUTO_SYNC;
    else process.env.ADMIN_VAULT_AUTO_SYNC = prevAuto;
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
});

test('buildZoneExecutionPlan streams all categories per zone and matches Master + Client depth', () => {
  const orch = require('../server/src/orchestrator');
  const subcats = Array.from({ length: 10 }, (_, i) => `Subcategory ${i + 1}`);

  const compactDense = orch.buildZoneExecutionPlan({
    zonesCount: 300,
    zoneIndex: 40,
    zoneMode: 'all',
    allQueries: subcats,
    effectiveGb: 0.5,
    isMaster: false
  });
  assert.equal(compactDense.categoryChunks.flat().length, 9);
  assert.ok(compactDense.categoryChunks.every((c) => c.length <= 2));

  const masterMandalDesktop = orch.buildZoneExecutionPlan({
    zonesCount: 220,
    zoneIndex: 10,
    zoneStage: 'mandals',
    zoneMode: 'master_district',
    allQueries: subcats,
    effectiveGb: 16,
    isMaster: true
  });
  const clientDesktop = orch.buildZoneExecutionPlan({
    zonesCount: 220,
    zoneIndex: 10,
    zoneStage: '',
    zoneMode: 'all',
    allQueries: subcats,
    effectiveGb: 16,
    isMaster: false
  });
  assert.equal(masterMandalDesktop.gmapPages, clientDesktop.gmapPages);
  assert.equal(masterMandalDesktop.gmapSecondaryPages, clientDesktop.gmapSecondaryPages);
  assert.equal(masterMandalDesktop.categoryChunks.flat().length, 10);
});

test('Orchestrator O(1) counters, dynamic semaphores, Master SSE parity, and multi-action Web Worker', () => {
  const orchSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'orchestrator.js'), 'utf8');
  assert.ok(orchSrc.includes('session.stats.mobilesFound'), 'orchestrator must maintain O(1) incremental counters');

  const conc = require('../server/src/services/concurrency');
  conc.applyResourceProfile({ totalGb: '16.0', gmapDirectConcurrency: 8, directoryConcurrency: 6, huntWorkers: 6, gosomConcurrency: 8 });
  assert.ok(conc.tlsSemaphore.stats().limit >= 12);
  assert.ok(conc.osmSemaphore.stats().limit >= 4);

  const workerSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'utils', 'browserRamWorker.js'), 'utf8');
  assert.ok(workerSrc.includes('FILTER_SORT') && workerSrc.includes('BUILD_CSV'));

  const masterStreamSrc = fs.readFileSync(path.join(__dirname, '..', 'master', 'src', 'v2', 'hooks', 'useMasterStream.js'), 'utf8');
  assert.ok(masterStreamSrc.includes('session_expired'));

  const safety = require('../server/src/taxonomy/safetyFilter');
  assert.equal(safety.sanitizeSocialUrl('https://facebook.com/settings', 'facebook'), '');
  assert.equal(safety.sanitizeSocialUrl('https://facebook.com/rsrc.php/v3/foo', 'facebook'), '');
  assert.equal(safety.sanitizeSocialUrl('https://instagram.com/popular', 'instagram'), '');
  assert.equal(safety.sanitizeSocialUrl('https://wixstatic.com/media/123', 'instagram'), '');

  const leadSourceSrc = fs.readFileSync(path.join(__dirname, '..', 'client', 'src', 'v2', 'utils', 'leadSource.js'), 'utf8');
  assert.ok(leadSourceSrc.includes('linkedin:') && leadSourceSrc.includes('youtube:') && leadSourceSrc.includes('nppes:'));
  assert.ok(leadSourceSrc.includes('getLeadDisplayTaxonomy(lead, query, country || lead.country)'), 'lead labels should use the shared country-aware display taxonomy');
});

test('Premature completion guard and false-complete Ahmedabad folder self-heal on Resume', () => {
  const orch = require('../server/src/orchestrator');
  const folderStore = require('../server/src/folderStore');

  const zones = Array.from({ length: 10 }, (_, i) => ({
    name: `Zone-${i}`,
    lat: 23.0 + i * 0.05,
    lng: 72.5,
    radiusKm: 2
  }));

  // 1. Folder partially done -> pendingZoneIndices contains only uncompleted zones
  const partial = orch.computePendingResumePlan({
    zones,
    existingFolder: { completedZoneIndices: [0, 1, 2], status: 'stopped' },
    priorLeads: [],
    isResuming: true
  });
  assert.deepEqual(partial.pendingZoneIndices, [3, 4, 5, 6, 7, 8, 9]);
  assert.equal(partial.reopenedSparseZones, false);

  // 2. Folder falsely saved as "complete" (all 10 indices) but only Zone-0 & Zone-1 have leads
  const sparseLeads = [
    { name: 'Studio A', zone: 'Zone-0', lat: 23.0, lng: 72.5 },
    { name: 'Studio B', zone: 'Zone-0', lat: 23.0, lng: 72.5 },
    { name: 'Studio C', zone: 'Zone-1', lat: 23.05, lng: 72.5 },
    { name: 'Studio D', zone: 'Zone-1', lat: 23.05, lng: 72.5 }
  ];
  const healed = orch.computePendingResumePlan({
    zones,
    existingFolder: { completedZoneIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], status: 'complete' },
    priorLeads: sparseLeads,
    isResuming: true
  });
  assert.equal(healed.reopenedSparseZones, true);
  assert.deepEqual(healed.pendingZoneIndices, [2, 3, 4, 5, 6, 7, 8, 9]);

  // 3. firstUncompletedZoneIndex picks exact gap
  assert.equal(folderStore.firstUncompletedZoneIndex({ totalZones: 10, completedZoneIndices: [0, 1, 2, 4] }), 3);

  // 4. Orchestrator never forces completedSteps = zones.length unless allZonesActuallyDone
  const orchSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'orchestrator.js'), 'utf8');
  assert.ok(orchSrc.includes('allZonesActuallyDone'));
  assert.ok(orchSrc.includes('partial_interrupted'));
  assert.ok(orchSrc.includes('catch (zoneErr)'));
});

test('Zero browser popups, safe hardware-scaled RAM caps, and animated RamGuidanceStrip', () => {
  const popupHostSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'popups', 'AdminSitePopupHost.jsx'), 'utf8');
  assert.ok(popupHostSrc.includes('return null'), 'AdminSitePopupHost must stay suppressed');

  const sheetsSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'utils', 'googleSheetsLauncher.js'), 'utf8');
  assert.ok(!sheetsSrc.includes("saved === null) return true"), 'Google Sheets auto-open must default to false');

  const modalSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'folders', 'ScrapedFoldersModal.jsx'), 'utf8');
  const vaultSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'pages', 'FoldersVaultPage.jsx'), 'utf8');
  assert.ok(!modalSrc.includes('window.confirm('), 'ScrapedFoldersModal must not use blocking window.confirm popups');
  assert.ok(!vaultSrc.includes('window.confirm('), 'FoldersVaultPage must not use blocking window.confirm popups');

  const hudSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'cockpit', 'ZoneActivityHud.jsx'), 'utf8');
  assert.ok(hudSrc.includes('RamGuidanceStrip'), 'ZoneActivityHud must render inline animated RamGuidanceStrip');

  const deviceDetectSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'utils', 'deviceDetect.js'), 'utf8');
  assert.ok(deviceDetectSrc.includes('crashGuardActive') && deviceDetectSrc.includes('12000'));

  const workerSrc = fs.readFileSync(path.join(__dirname, '..', 'shared', 'utils', 'browserRamWorker.js'), 'utf8');
  assert.ok(workerSrc.includes('heapLimitMb') && workerSrc.includes('crashGuardActive') && workerSrc.includes('Math.min(8,'));

  const relaySrc = fs.readFileSync(path.join(__dirname, '..', 'client', 'src', 'v2', 'utils', 'relayAgent.js'), 'utf8');
  assert.ok(relaySrc.includes('crashGuard') && relaySrc.includes('Math.min(20,'));
});
