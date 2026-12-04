'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('os');
const path = require('path');

test('Isolated local-engine allocates 6-10 GB heap & stays separate from Railway cloud server', () => {
  const { computeLocalHeapMb, getLocalSystemRamProfile } = require('../local-engine/hardwareProfile');
  const GIB = 1024 * 1024 * 1024;
  assert.equal(computeLocalHeapMb(16 * GIB, 9 * GIB), 10240);
  assert.equal(computeLocalHeapMb(12 * GIB, 6 * GIB), 8192);
  assert.equal(computeLocalHeapMb(8 * GIB, 4 * GIB), 6144);

  const prof = getLocalSystemRamProfile();
  assert.equal(prof.mode, 'local_system_ram');
  assert.ok(prof.zoneConcurrency >= 8);

  // Railway / production hardwareSafety must NEVER load or depend on local-engine
  const prevRail = process.env.RAILWAY_ENVIRONMENT;
  const prevMem = process.env.MEMORY_LIMIT_MB;
  try {
    process.env.RAILWAY_ENVIRONMENT = 'production';
    process.env.MEMORY_LIMIT_MB = '512';
    const HardwareSafetyEngine = require('../server/src/services/hardwareSafety');
    const cloudProf = HardwareSafetyEngine.getProfile();
    assert.ok(['cloud_512mb_turbo', 'cloud_compact_guarded', 'emergency_throttle'].includes(cloudProf.tier));
    assert.ok(!fs.readFileSync(path.join(__dirname, '../server/src/services/hardwareSafety.js'), 'utf8').includes('local-engine'));
  } finally {
    if (prevRail === undefined) delete process.env.RAILWAY_ENVIRONMENT; else process.env.RAILWAY_ENVIRONMENT = prevRail;
    if (prevMem === undefined) delete process.env.MEMORY_LIMIT_MB; else process.env.MEMORY_LIMIT_MB = prevMem;
  }
});

test('Lead-only streaming uplink pushes clean deduplicated leads to server and empties local RAM', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-uplink-'));
  const prevRoot = process.env.STORAGE_ROOT;
  const prevMk = process.env.MASTER_KEY;
  process.env.STORAGE_ROOT = tempRoot;
  process.env.MASTER_KEY = 'uplink_test_secret_key';

  const express = require('../server/node_modules/express');
  const storePath = require.resolve('../server/src/store');
  const coldPath = require.resolve('../server/src/coldStore');
  const folderPath = require.resolve('../server/src/folderStore');
  delete require.cache[storePath];
  delete require.cache[coldPath];
  delete require.cache[folderPath];

  const store = require('../server/src/store');
  const { registerLocalUplinkRoutes } = require('../server/src/routes/localUplinkRoutes');
  const { createLeadUplink } = require('../local-engine/leadUplink');

  const app = express();
  app.use(express.json());
  registerLocalUplinkRoutes(app);

  const srv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${srv.address().port}`;

  try {
    const uplink = createLeadUplink({
      serverUrl: base,
      masterKey: 'uplink_test_secret_key',
      batchSize: 25
    });

    const init = await uplink.initRemoteSession({
      sessionId: 'local_sess_1',
      query: 'photographers',
      city: 'Ahmedabad',
      country: 'IN',
      totalZones: 10
    });
    assert.equal(init.ok, true);
    assert.ok(init.folderId);

    const brands = ['Horizon', 'Amber', 'Prism', 'Cobalt', 'Zenith', 'Banyan'];
    for (let i = 0; i < 60; i++) {
      uplink.enqueueLead({
        id: `up_${i}`,
        placeId: `ChIJ_uplink_${i}`,
        name: `${brands[i % brands.length]} FrameWorks Unit ${String.fromCharCode(65 + (i % 26))}${i} Studio`,
        city: 'Ahmedabad',
        country: 'IN',
        lat: 23.0 + (i % 15) * 0.01,
        lng: 72.5 + Math.floor(i / 15) * 0.01,
        address: `${100 + i} CG Road, Navrangpura, Ahmedabad`,
        category: 'Photographers',
        phone: `+91 98${String(310 + i * 3).slice(-3)}${String(41029 + i * 19).slice(-5)}`,
        sessionId: 'local_sess_1'
      });
    }
    const flushRes = await uplink.flush({
      progress: { sessionId: 'local_sess_1', completedZones: 10, totalZones: 10, status: 'complete' }
    });
    assert.equal(flushRes.ok, true);
    assert.equal(uplink.getStats().queued, 0, 'Uploaded leads must be cleared from local RAM buffer');
    assert.ok(uplink.getStats().uploaded >= 50);

    const saved = store.getVendorsBySession('local_sess_1');
    assert.equal(saved.length, 60, 'All 60 clean leads must persist directly on server without heavy crawl');
  } finally {
    await new Promise((r) => srv.close(r));
    try { store.closeStore(); } catch (_) {}
    delete require.cache[storePath];
    delete require.cache[coldPath];
    delete require.cache[folderPath];
    if (prevRoot === undefined) delete process.env.STORAGE_ROOT; else process.env.STORAGE_ROOT = prevRoot;
    if (prevMk === undefined) delete process.env.MASTER_KEY; else process.env.MASTER_KEY = prevMk;
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
});

test('Localhost server restart detection auto-identifies interrupted scrapes for resume', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-autoresume-'));
  const prevRoot = process.env.STORAGE_ROOT;
  process.env.STORAGE_ROOT = tempRoot;

  const storePath = require.resolve('../server/src/store');
  const coldPath = require.resolve('../server/src/coldStore');
  const folderPath = require.resolve('../server/src/folderStore');
  delete require.cache[storePath];
  delete require.cache[coldPath];
  delete require.cache[folderPath];

  try {
    const folderStore = require('../server/src/folderStore');
    const started = folderStore.startFolder({
      sessionId: 'sess_restart_1',
      query: 'photographers',
      city: 'Ahmedabad',
      country: 'IN',
      totalZones: 90,
      completedZones: 0,
      ownerUserId: 'default'
    });
    folderStore.updateFolderProgress('sess_restart_1', {
      completedZones: 18,
      completedZoneIndices: Array.from({ length: 18 }, (_, i) => i),
      status: 'stopped',
      stopReason: 'server_restarted',
      totalZones: 90
    });

    const candidates = folderStore.listRestartInterruptedFolders();
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].id, started.id);
    assert.equal(folderStore.firstUncompletedZoneIndex(candidates[0]), 18);

    const matched = folderStore.findInterruptedMatchingFolder({
      query: 'photographers',
      city: 'Ahmedabad',
      country: 'IN',
      ownerUserId: 'default',
      isMaster: false
    });
    assert.ok(matched && matched.id === started.id, 'Matching new request after restart must reuse interrupted folder');
  } finally {
    try { require('../server/src/store').closeStore(); } catch (_) {}
    delete require.cache[storePath];
    delete require.cache[coldPath];
    delete require.cache[folderPath];
    if (prevRoot === undefined) delete process.env.STORAGE_ROOT; else process.env.STORAGE_ROOT = prevRoot;
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
});
