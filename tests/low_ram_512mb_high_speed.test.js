'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MIB = 1024 ** 2;

function testHardwareSafety512Mb() {
  const { calculateProfile } = require('../server/src/services/hardwareSafety');

  const healthy512 = calculateProfile({
    totalBytes: 512 * MIB,
    freeBytes: 220 * MIB,
    rssBytes: 180 * MIB,
    cpuCores: 2,
    memoryLimitBytes: 512 * MIB
  });
  assert.strictEqual(healthy512.tier, 'cloud_512mb_turbo');
  assert.strictEqual(healthy512.isThrottled, false);
  assert.strictEqual(healthy512.zoneConcurrency, 3);
  assert.strictEqual(healthy512.gosomConcurrency, 1);
  assert.strictEqual(healthy512.gmapDirectConcurrency, 3);

  const guarded512 = calculateProfile({
    totalBytes: 512 * MIB,
    freeBytes: 110 * MIB,
    rssBytes: 380 * MIB,
    cpuCores: 2,
    memoryLimitBytes: 512 * MIB
  });
  assert.strictEqual(guarded512.tier, 'cloud_compact_guarded');
  assert.strictEqual(guarded512.isThrottled, false);
  assert.strictEqual(guarded512.zoneConcurrency, 2);

  const emergency512 = calculateProfile({
    totalBytes: 512 * MIB,
    freeBytes: 60 * MIB,
    rssBytes: 440 * MIB,
    cpuCores: 2,
    memoryLimitBytes: 512 * MIB
  });
  assert.strictEqual(emergency512.tier, 'emergency_throttle');
  assert.strictEqual(emergency512.isThrottled, true);
  assert.strictEqual(emergency512.zoneConcurrency, 1);
}

function testBoundedHotCacheAndSqliteColdStore() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-cold-store-'));
  const prevRoot = process.env.STORAGE_ROOT;
  const prevCap = process.env.STORE_MAX_HOT_LEADS;
  process.env.STORAGE_ROOT = tempRoot;
  process.env.STORE_MAX_HOT_LEADS = '20';

  const storePath = require.resolve('../server/src/store');
  const coldPath = require.resolve('../server/src/coldStore');
  delete require.cache[storePath];
  delete require.cache[coldPath];

  const store = require('../server/src/store');
  try {
    store.markSessionActive('sess_active', true);

    const WORDS_A = ['Saffron', 'Banyan', 'Lotus', 'Cedar', 'Maple', 'Coral', 'Amber', 'Ivory', 'Pearl', 'Basil', 'Thyme', 'Cumin', 'Clove', 'Mango', 'Olive', 'Sage'];
    const WORDS_B = ['Kitchen', 'Bistro', 'Grill', 'Tandoor', 'Dhaba', 'Palace', 'Garden', 'Terrace'];

    for (let i = 0; i < 40; i++) {
      const wA = WORDS_A[i % WORDS_A.length];
      const wB = WORDS_B[Math.floor(i / WORDS_A.length) % WORDS_B.length];
      store.saveVendor({
        id: `old_${i}`,
        placeId: `pid_old_${i}`,
        name: `${wA} ${wB} ${String.fromCharCode(65 + (i % 26))}${i}`,
        city: 'Delhi',
        country: 'IN',
        category: 'Restaurant',
        phone: `+91 98110${String(10000 + i).slice(-5)}`,
        lat: 28.40 + i * 0.02,
        lng: 77.05 + i * 0.02
      }, 'sess_old');
    }

    for (let i = 0; i < 15; i++) {
      const wA = WORDS_A[(i + 7) % WORDS_A.length];
      store.saveVendor({
        id: `act_${i}`,
        placeId: `pid_act_${i}`,
        name: `Metro ${wA} Cantina X${i}`,
        city: 'Delhi',
        country: 'IN',
        category: 'Restaurant',
        phone: `+91 98220${String(10000 + i).slice(-5)}`,
        lat: 28.50 + i * 0.02,
        lng: 77.35 + i * 0.02
      }, 'sess_active');
    }

    const stats = store.getStoreStats();
    assert.strictEqual(stats.sqliteEnabled, true, 'better-sqlite3 cold store should be enabled');
    assert.ok(stats.hotLeads <= 25, `Hot cache should stay bounded near 20, got ${stats.hotLeads}`);
    assert.ok(stats.coldLeads >= 30, `Cold SQLite store should hold evicted leads, got ${stats.coldLeads}`);

    const oldLeads = store.getVendorsBySession('sess_old');
    assert.strictEqual(oldLeads.length, 40, 'Should transparently rehydrate all cold session leads from SQLite');

    const combined = store.getVendorsBySessionIds(['sess_old', 'sess_active']);
    assert.strictEqual(combined.length, 55, 'Should return all 55 unique leads across hot + cold tiers');

    // Duplicate merge check against cold-evicted placeId
    const dupMerge = store.saveVendor({
      placeId: 'pid_old_0',
      name: 'Saffron Kitchen A0',
      city: 'Delhi',
      country: 'IN',
      email: 'contact@saffron0.in'
    }, 'sess_old');
    assert.strictEqual(dupMerge.isNew, false, 'Should deduplicate against cold-evicted SQLite record');
    assert.strictEqual(dupMerge.lead.email, 'contact@saffron0.in');
  } finally {
    try { store.closeStore(); } catch (_) {}
    delete require.cache[storePath];
    delete require.cache[coldPath];
    if (prevRoot === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = prevRoot;
    if (prevCap === undefined) delete process.env.STORE_MAX_HOT_LEADS;
    else process.env.STORE_MAX_HOT_LEADS = prevCap;
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
}

function testEnricherQueueCapsAndSseKeepalive() {
  const { getQueueLimits } = require('../server/src/services/leadEnricher');
  const compactLimits = getQueueLimits({ totalGb: '0.5', isThrottled: false });
  assert.ok(compactLimits.maxWeb <= 400, `Expected compact maxWeb <= 400, got ${compactLimits.maxWeb}`);
  assert.ok(compactLimits.maxSocial <= 150, `Expected compact maxSocial <= 150, got ${compactLimits.maxSocial}`);

  const desktopLimits = getQueueLimits({ totalGb: '8.0', isThrottled: false });
  assert.ok(desktopLimits.maxWeb >= 2000, `Expected desktop maxWeb >= 2000, got ${desktopLimits.maxWeb}`);

  const sse = require('../server/src/sse');
  const chunks = [];
  const fakeReq = {
    query: { sessionId: 'sess_keepalive_test' },
    headers: {},
    socket: { remoteAddress: '127.0.0.1' },
    user: { id: 'usr_test', role: 'user' },
    on() {}
  };
  const fakeRes = {
    writableEnded: false,
    destroyed: false,
    writableLength: 0,
    writeHead() {},
    flushHeaders() {},
    setTimeout() {},
    write(chunk) { chunks.push(String(chunk)); },
    on() {},
    end() { this.writableEnded = true; }
  };

  sse.addClient(fakeReq, fakeRes);
  const sentCount = sse.sendKeepalives(Date.now());
  assert.ok(sentCount >= 1, 'Expected keepalive to be sent to connected SSE client');
  assert.ok(chunks.some((c) => c === ':keepalive\n\n'), 'Expected raw :keepalive SSE comment frame');
  fakeRes.end();
  sse.sendKeepalives(Date.now()); // prunes ended client cleanly
}

function testDenseUrbanZonePlan() {
  const orchestrator = require('../server/src/orchestrator');
  assert.strictEqual(typeof orchestrator.buildZoneExecutionPlan, 'function');

  const queries = ['restaurants', 'cafe', 'bistro', 'bakery', 'fast food'];
  const wave0 = orchestrator.buildZoneExecutionPlan({
    zonesCount: 911,
    zoneIndex: 0,
    zoneStage: '',
    zoneMode: 'all',
    allQueries: queries,
    effectiveGb: 0.5,
    isMaster: false
  });
  assert.strictEqual(wave0.isDenseUrbanGrid, true);
  assert.strictEqual(wave0.tier1Queries.length, 2);
  assert.strictEqual(wave0.enableGosomPrimary, true);
  assert.strictEqual(wave0.zoneDeadlineMs, 13000);

  const secondaryDelhiZone = orchestrator.buildZoneExecutionPlan({
    zonesCount: 911,
    zoneIndex: 50,
    zoneStage: '',
    zoneMode: 'all',
    allQueries: queries,
    effectiveGb: 0.5,
    isMaster: false
  });
  assert.strictEqual(secondaryDelhiZone.isDenseUrbanGrid, true);
  assert.strictEqual(secondaryDelhiZone.tier1Queries.length, 2);
  assert.strictEqual(secondaryDelhiZone.enableGosomPrimary, false);

  const sparseTown = orchestrator.buildZoneExecutionPlan({
    zonesCount: 18,
    zoneIndex: 10,
    zoneStage: '',
    zoneMode: 'all',
    allQueries: queries,
    effectiveGb: 0.5,
    isMaster: false
  });
  assert.strictEqual(sparseTown.isDenseUrbanGrid, false);
  assert.strictEqual(sparseTown.enableGosomPrimary, true);
}

testHardwareSafety512Mb();
testBoundedHotCacheAndSqliteColdStore();
testEnricherQueueCapsAndSseKeepalive();
testDenseUrbanZonePlan();
console.log('[low_ram_512mb_high_speed.test.js] ALL ASSERTIONS PASSED');
