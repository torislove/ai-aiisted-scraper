'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  getExtensionPolicy,
  isEditionAllowedByPolicy,
  clampLanesWithPolicy
} = require('../server/src/services/extensionPolicy');
const { registerExtensionRoutes, dispatchBlindTicket } = require('../server/src/routes/extensionRoutes');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}: ${err.message}`);
  }
}

function makeMockApp() {
  const routes = {};
  return {
    routes,
    get(paths, handler) {
      for (const p of (Array.isArray(paths) ? paths : [paths])) routes[`GET ${p}`] = handler;
    },
    post(paths, handler) {
      for (const p of (Array.isArray(paths) ? paths : [paths])) routes[`POST ${p}`] = handler;
    }
  };
}

function makeMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    json(data) { this.body = data; return this; },
    send(data) { this.body = data; return this; }
  };
  return res;
}

(async () => {
  console.log('\n[extension_policy_stealth.test.js]');

  await test('default policy permits Client & Master cleanly and bounds lanes', async () => {
    const pClient = getExtensionPolicy({ edition: 'client', hardware: { ramGb: 16, cpuCores: 8 } });
    const pMaster = getExtensionPolicy({ edition: 'master', hardware: { ramGb: 32, cpuCores: 16 } });
    assert.strictEqual(pClient.enabled, true);
    assert.strictEqual(pClient.allowClient, true);
    assert.strictEqual(pMaster.allowMaster, true);
    assert.strictEqual(isEditionAllowedByPolicy(pClient, 'client'), true);
    assert.strictEqual(clampLanesWithPolicy(12, pClient, 'client'), 12);
    assert.strictEqual(clampLanesWithPolicy(16, pMaster, 'master'), 16);
  });

  await test('server pricing policy hook dynamically throttles lanes and blocks Master without extension changes', async () => {
    globalThis.__SCRAPER_EXTENSION_POLICY_RESOLVER = ({ edition }) => ({
      enabled: true,
      allowClient: true,
      allowMaster: false,
      maxLanes: edition === 'client' ? 3 : 0,
      pausedReason: edition === 'master' ? 'Master plan required' : null,
      policyVersion: 'pricing-v2'
    });
    try {
      const pClient = getExtensionPolicy({ edition: 'client', hardware: { ramGb: 32, cpuCores: 16 } });
      const pMaster = getExtensionPolicy({ edition: 'master', hardware: { ramGb: 32, cpuCores: 16 } });

      assert.strictEqual(pClient.maxLanes, 3);
      assert.strictEqual(clampLanesWithPolicy(16, pClient, 'client'), 3);
      assert.strictEqual(isEditionAllowedByPolicy(pClient, 'client'), true);

      assert.strictEqual(isEditionAllowedByPolicy(pMaster, 'master'), false);
      assert.strictEqual(clampLanesWithPolicy(16, pMaster, 'master'), 0);
      assert.strictEqual(pMaster.pausedReason, 'Master plan required');
    } finally {
      delete globalThis.__SCRAPER_EXTENSION_POLICY_RESOLVER;
    }
  });

  await test('heartbeat, status storeUrls, zone-plan gate, and blind dispatch obey server policy', async () => {
    const app = makeMockApp();
    registerExtensionRoutes(app);

    const statusRes = makeMockRes();
    app.routes['GET /api/scrape/extension-status']({ query: {}, headers: {}, ip: '127.0.0.1' }, statusRes);
    assert.strictEqual(statusRes.statusCode, 200);
    assert.strictEqual(statusRes.body.storeUrls.edge, 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm');
    assert.strictEqual(statusRes.body.policy.enabled, true);

    globalThis.__SCRAPER_EXTENSION_POLICY_RESOLVER = () => ({
      enabled: false,
      allowClient: false,
      allowMaster: false,
      maxLanes: 0,
      pausedReason: 'Plan paused by billing policy'
    });
    try {
      const hbRes = makeMockRes();
      app.routes['POST /api/scrape/extension-heartbeat']({
        body: { version: '3.3.1', edition: 'client', ramGb: 16, cpuCores: 8, lanes: 12, cpuLoadPct: 35, osLabel: 'Windows', browserName: 'Microsoft Edge' },
        headers: { 'x-user-id': 'policy_test_worker' },
        ip: '127.0.0.1'
      }, hbRes);
      assert.strictEqual(hbRes.statusCode, 200);
      assert.strictEqual(hbRes.body.effectiveLanes, 0);
      assert.strictEqual(hbRes.body.policy.enabled, false);
      assert.deepStrictEqual(hbRes.body.tickets, []);

      const zpRes = makeMockRes();
      await app.routes['GET /api/scrape/zone-plan']({ query: { category: 'Dentists', location: 'Hyderabad', edition: 'client' }, headers: {}, ip: '127.0.0.1' }, zpRes);
      assert.strictEqual(zpRes.statusCode, 403);
      assert.strictEqual(zpRes.body.ok, false);

      const tktRes = await dispatchBlindTicket({ targetUrl: 'https://example.com', userId: 'policy_test_worker', edition: 'client' });
      assert.strictEqual(tktRes.ok, false);
      assert.strictEqual(tktRes.error, 'Plan paused by billing policy');
    } finally {
      delete globalThis.__SCRAPER_EXTENSION_POLICY_RESOLVER;
    }
  });

  await test('governor pauses on measured zero free RAM but estimates declared RAM', async () => {
    const { computeGovernedLanes } = require('../server/src/services/extensionPolicy');
    const measuredZero = computeGovernedLanes({
      ramGb: 16, freeRamGb: 0, freeRamEstimated: false, ramSource: 'measured', cpuLoadPct: 10, activityState: 'active'
    }, 12);
    assert.strictEqual(measuredZero.lanes, 0);
    assert.strictEqual(measuredZero.reason, 'low_memory_pause');

    const declared = computeGovernedLanes({
      ramGb: 16, freeRamGb: 0, freeRamEstimated: true, ramSource: 'declared', cpuLoadPct: 10, activityState: 'idle'
    }, 12);
    assert.ok(declared.lanes > 0);
    assert.strictEqual(declared.freeEstimated, true);
  });

  await test('signed blind ticket round-trip rejects forgery and cross-worker capture', async () => {
    const app = makeMockApp();
    registerExtensionRoutes(app);

    const hbRes = makeMockRes();
    app.routes['POST /api/scrape/extension-heartbeat']({
      body: {
        version: '3.3.1', edition: 'client', source: 'extension',
        ramGb: 16, freeRamGb: 10, freeRamEstimated: false, ramSource: 'measured',
        cpuCores: 8, cpuLoadPct: 20, activityState: 'active', speedMode: 'auto'
      },
      headers: { 'x-user-id': 'roundtrip_alice', 'x-scraper-edition': 'client', 'x-scraper-source': 'extension' },
      ip: '127.0.0.1'
    }, hbRes);
    assert.strictEqual(hbRes.body.effectiveLanes > 0, true);

    const pending = dispatchBlindTicket({
      targetUrl: 'https://www.justdial.com/Hyderabad/Dentists/nct-10000000',
      userId: 'roundtrip_alice',
      edition: 'client',
      timeoutMs: 4000
    });
    const ticketRes = makeMockRes();
    app.routes['POST /api/scrape/extension-heartbeat']({
      body: { version: '3.3.1', edition: 'client', source: 'extension', ramGb: 16, freeRamGb: 10, cpuLoadPct: 20 },
      headers: { 'x-user-id': 'roundtrip_alice', 'x-scraper-edition': 'client', 'x-scraper-source': 'extension' },
      ip: '127.0.0.1'
    }, ticketRes);
    const ticket = ticketRes.body.tickets[0];
    assert.ok(ticket?.ticketId, 'heartbeat must deliver the queued ticket');
    assert.ok(ticket.signature, 'ticket must carry a signature');

    const forgedRes = makeMockRes();
    app.routes['POST /api/scrape/relay-result']({
      body: { ticketId: ticket.ticketId, signature: 'forged', ok: true, rawBody: '<html>forged</html>' },
      headers: { 'x-user-id': 'roundtrip_alice' }
    }, forgedRes);
    assert.strictEqual(forgedRes.statusCode, 403);

    const stolenRes = makeMockRes();
    app.routes['POST /api/scrape/relay-result']({
      body: { ticketId: ticket.ticketId, signature: ticket.signature, ok: true, rawBody: '<html>stolen</html>' },
      headers: { 'x-user-id': 'roundtrip_carol' }
    }, stolenRes);
    assert.strictEqual(stolenRes.statusCode, 403);

    const goodRes = makeMockRes();
    app.routes['POST /api/scrape/relay-result']({
      body: { ticketId: ticket.ticketId, signature: ticket.signature, ok: true, status: 200, rawBody: '<html>owner</html>' },
      headers: { 'x-user-id': 'roundtrip_alice' }
    }, goodRes);
    assert.strictEqual(goodRes.statusCode, 200);

    const delivered = await pending;
    assert.strictEqual(delivered.ok, true);
    assert.strictEqual(delivered.rawBody, '<html>owner</html>');
  });

  await test('zero-recon static audit: no leaked directory domains, engine lists, or market strings in extension or Cockpit UI', async () => {
    const root = path.resolve(__dirname, '..');
    const filesToScan = [
      'extension/manifest.json',
      'extension/manifest.firefox.json',
      'extension/background.js',
      'extension/contentBridge.js',
      'extension/popup.html',
      'extension/popup.js',
      'client/src/v2/components/modals/ExtensionGatewayModal.jsx',
      'master/src/v2/components/modals/ExtensionGatewayModal.jsx',
      'shared/cockpit/CockpitSystemSidebar.jsx',
      'shared/cockpit/CockpitTaskManager.jsx',
      'shared/cockpit/Browser3DEmblem.jsx'
    ];
    const forbidden = [
      'justdial',
      'indiamart',
      'sulekha',
      'yellowpages',
      'freeindex',
      'cylex',
      'yell.com',
      '5 sovereign markets',
      '5-market edge',
      '36 sources',
      'all_builtin_engines',
      '20+ engines auto-dispatched',
      'v2.0.0'
    ];

    for (const rel of filesToScan) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8').toLowerCase();
      for (const word of forbidden) {
        assert.ok(!content.includes(word), `Forbidden leak "${word}" found in ${rel}`);
      }
    }

    const mChrome = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
    assert.ok(mChrome.optional_host_permissions.includes('https://*/*'));
    assert.ok(mChrome.host_permissions.every((h) => /scraper|localhost|127\.0\.0\.1|up\.railway\.app/.test(h)), 'Unexpected third-party domain in host_permissions');

    const bridge = fs.readFileSync(path.join(root, 'extension/contentBridge.js'), 'utf8');
    assert.ok(bridge.includes('isCockpitRoute()'), 'contentBridge must enforce Cockpit-only scoping');
  });

  await test('built Chrome, Edge & Firefox ZIP archives contain current versions and zero engine/market leaks', async () => {
    const zlib = require('zlib');
    const root = path.resolve(__dirname, '..');
    const forbidden = ['justdial', 'indiamart', 'sulekha', 'yellowpages', 'freeindex', '5 sovereign markets', 'all_builtin_engines', '36 sources', 'v2.0.0'];
    for (const browser of ['chrome', 'edge', 'firefox']) {
      const version = '3.3.1';
      const zipPath = path.join(root, 'dist', 'extensions', `scraper-ram-turbo-${browser}-v${version}.zip`);
      assert.ok(fs.existsSync(zipPath), `Missing built archive: ${zipPath}`);
      const buf = fs.readFileSync(zipPath);
      let off = 0;
      const entries = [];
      while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
        const nLen = buf.readUInt16LE(off + 26);
        const xLen = buf.readUInt16LE(off + 28);
        const cSize = buf.readUInt32LE(off + 18);
        const comp = buf.readUInt16LE(off + 8);
        const name = buf.slice(off + 30, off + 30 + nLen).toString('utf8');
        const dataStart = off + 30 + nLen + xLen;
        const raw = comp === 8 ? zlib.inflateRawSync(buf.slice(dataStart, dataStart + cSize)) : buf.slice(dataStart, dataStart + cSize);
        entries.push(name);
        if (name === 'manifest.json') {
          const manifest = JSON.parse(raw.toString('utf8'));
          assert.strictEqual(manifest.version, version, `${browser} manifest version must match its archive`);
          if (browser === 'firefox') {
            assert.strictEqual(manifest.browser_specific_settings?.gecko?.id, 'scraper-ram-turbo@scraper.co.in');
            assert.strictEqual(manifest.browser_specific_settings?.gecko?.strict_min_version, '142.0');
            assert.ok(manifest.browser_specific_settings?.gecko?.data_collection_permissions);
            assert.deepStrictEqual(manifest.permissions.includes('offscreen'), false);
            assert.deepStrictEqual(manifest.permissions.includes('system.memory'), false);
            assert.deepStrictEqual(manifest.permissions.includes('system.cpu'), false);
            assert.deepStrictEqual(manifest.background?.scripts, ['background.js']);
            assert.ok(!manifest.background?.service_worker);
          }
        }
        if (/\.(js|json|html|css)$/i.test(name)) {
          const lower = raw.toString('utf8').toLowerCase();
          for (const word of forbidden) {
            assert.ok(!lower.includes(word), `Leak "${word}" inside ${browser}.zip -> ${name}`);
          }
        }
        off = dataStart + cSize;
      }
      assert.ok(entries.includes('manifest.json'), `${browser} zip missing manifest.json`);
      assert.ok(entries.includes('background.js'), `${browser} zip missing background.js`);
      assert.ok(entries.includes('contentBridge.js'), `${browser} zip missing contentBridge.js`);
      assert.ok(entries.includes('popup.html'), `${browser} zip missing popup.html`);
      assert.ok(entries.includes('popup.js'), `${browser} zip missing popup.js`);
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
})();
