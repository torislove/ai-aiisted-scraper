'use strict';

const assert = require('assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-site-config-'));
process.env.STORAGE_ROOT = tempRoot;
process.on('exit', () => {
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); }
  catch (error) { if (error.code !== 'EPERM') throw error; }
});
const siteConfigStore = require('../server/src/services/siteConfigStore');
const { registerSiteConfigRoutes, liveEventClients } = require('../server/src/routes/siteConfigRoutes');
const { registerDeveloperApiRoutes } = require('../server/src/routes/developerApiRoutes');
const { getExtensionPolicy } = require('../server/src/services/extensionPolicy');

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
  const register = (method, paths, handlers) => {
    for (const p of (Array.isArray(paths) ? paths : [paths])) {
      routes[`${method} ${p}`] = handlers;
    }
  };
  return {
    routes,
    get(p, ...h) { register('GET', p, h); },
    post(p, ...h) { register('POST', p, h); },
    put(p, ...h) { register('PUT', p, h); },
    delete(p, ...h) { register('DELETE', p, h); }
  };
}

function makeMockRes() {
  const writes = [];
  return {
    statusCode: 200,
    headers: {},
    body: null,
    writes,
    status(c) { this.statusCode = c; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    write(chunk) { writes.push(String(chunk)); return true; },
    json(d) { this.body = d; return this; },
    end() {}
  };
}

async function runRoute(handlers, req, res) {
  let idx = 0;
  const next = async () => {
    const fn = handlers[idx++];
    if (fn) await fn(req, res, next);
  };
  await next();
}

(async () => {
  console.log('\n[site_config_popups_api.test.js]');

  const app = makeMockApp();
  const requireAdmin = (req, res, next) => {
    if (req.headers?.['x-admin-ok'] !== '1') return res.status(401).json({ ok: false, error: 'Admin required' });
    return next();
  };
  registerSiteConfigRoutes(app, { requireAdmin });
  registerDeveloperApiRoutes(app, {
    geo: {
      async resolveZonesAsync(city, country) {
        return { cityName: city, country, zones: [{ name: 'Banjara Hills' }, { name: 'Jubilee Hills' }] };
      }
    },
    store: { getSessionVendors: () => [] },
    orchestrator: { activeSessions: new Map(), startSweep: async () => ({ sessionId: 'job_test_1' }) }
  });

  await test('requireAdmin blocks unauthenticated popup/pricing/API-key writes', async () => {
    for (const routeKey of ['POST /api/admin/popups/push-now', 'PUT /api/admin/pricing', 'POST /api/admin/api-interest/:id/approve']) {
      const res = makeMockRes();
      await runRoute(app.routes[routeKey], { headers: {}, body: { title: 'x' } }, res);
      assert.strictEqual(res.statusCode, 401, `${routeKey} must reject unauthenticated requests`);
    }
  });

  await test('Admin creates popup and GET /api/public/site-config + /api/popups serve it live', async () => {
    const createRes = makeMockRes();
    await runRoute(
      app.routes['POST /api/admin/popups/custom'],
      { headers: { 'x-admin-ok': '1' }, body: { title: 'Flash Launch Offer', message: 'Save 30% today', format: 'modal', theme: 'amber' } },
      createRes
    );
    assert.strictEqual(createRes.statusCode, 200);
    const createdId = createRes.body.popup.id;

    const pubRes = makeMockRes();
    await runRoute(app.routes['GET /api/public/site-config'], { headers: {} }, pubRes);
    assert.strictEqual(pubRes.body.ok, true);
    assert.ok(pubRes.body.popups.some((p) => p.id === createdId), 'public site-config must include active popup');

    const compatRes = makeMockRes();
    await runRoute(app.routes['GET /api/popups'], { headers: {} }, compatRes);
    assert.ok(compatRes.body.customPopups.some((p) => p.id === createdId), '/api/popups must return real popups');

    // Clean up test popup
    const delRes = makeMockRes();
    await runRoute(app.routes['DELETE /api/admin/popups/custom/:id'], { headers: { 'x-admin-ok': '1' }, params: { id: createdId } }, delRes);
    assert.strictEqual(delRes.body.deleted, true);
  });

  await test('Admin Push Immediate Popup broadcasts over SSE live-events stream', async () => {
    const mockSseRes = makeMockRes();
    liveEventClients.add(mockSseRes);
    try {
      const pushRes = makeMockRes();
      await runRoute(
        app.routes['POST /api/admin/popups/push-now'],
        { headers: { 'x-admin-ok': '1' }, body: { title: 'Immediate Alert', message: 'Live push test', format: 'sticky' } },
        pushRes
      );
      assert.strictEqual(pushRes.statusCode, 200);
      assert.ok(pushRes.body.deliveredTo >= 1);
      const joined = mockSseRes.writes.join('');
      assert.ok(joined.includes('event: immediate_popup'));
      assert.ok(joined.includes('Immediate Alert'));
    } finally {
      liveEventClients.delete(mockSseRes);
    }
  });

  await test('Developer API v1 enforces x-api-key auth, serves /zones, and enforces rate limits', async () => {
    const noKeyRes = makeMockRes();
    await runRoute(app.routes['GET /api/v1/health'], { headers: {} }, noKeyRes);
    assert.strictEqual(noKeyRes.statusCode, 401);

    const issueRes = makeMockRes();
    await runRoute(app.routes['POST /api/workspace/api-keys'], {
      headers: {},
      user: { id: 'test_dev', email: 'dev@test.com' },
      body: { label: 'TestKey', rateLimitPerMin: 5 }
    }, issueRes);
    assert.strictEqual(issueRes.statusCode, 201);
    const rawKey = issueRes.body.rawKey;
    const keyId = issueRes.body.record.id;
    assert.ok(rawKey.startsWith('sk_live_'));

    const okHealth = makeMockRes();
    await runRoute(app.routes['GET /api/v1/health'], { headers: { 'x-api-key': rawKey } }, okHealth);
    assert.strictEqual(okHealth.statusCode, 200);
    assert.strictEqual(okHealth.body.ok, true);

    const zonesRes = makeMockRes();
    await runRoute(app.routes['GET /api/v1/zones'], { headers: { 'x-api-key': rawKey }, query: { city: 'Hyderabad', country: 'IN' } }, zonesRes);
    assert.strictEqual(zonesRes.statusCode, 200);
    assert.strictEqual(zonesRes.body.count, 2);

    // Trigger rate limit (limit is 5/min; 2 used so 3 more ok, 6th -> 429)
    for (let i = 0; i < 3; i++) {
      const r = makeMockRes();
      await runRoute(app.routes['GET /api/v1/health'], { headers: { 'x-api-key': rawKey } }, r);
      assert.strictEqual(r.statusCode, 200);
    }
    const limitedRes = makeMockRes();
    await runRoute(app.routes['GET /api/v1/health'], { headers: { 'x-api-key': rawKey } }, limitedRes);
    assert.strictEqual(limitedRes.statusCode, 429);

    // Revoke key
    const revRes = makeMockRes();
    await runRoute(app.routes['DELETE /api/admin/api-keys/:id'], { headers: { 'x-admin-ok': '1' }, params: { id: keyId } }, revRes);
    assert.strictEqual(revRes.body.revoked, true);
  });

  await test('extensionPolicy adopts Admin plan maxLanes & simultaneous Client+Master automatically', async () => {
    const proPolicy = getExtensionPolicy({ req: { user: { plan: 'pro' } }, edition: 'master', hardware: { ramGb: 32, cpuCores: 16 } });
    assert.strictEqual(proPolicy.allowMaster, true);
    assert.strictEqual(proPolicy.maxLanes, 10);

    const entPolicy = getExtensionPolicy({ req: { user: { plan: 'enterprise' } }, edition: 'master', hardware: { ramGb: 32, cpuCores: 16 } });
    assert.strictEqual(entPolicy.allowMaster, true);
    assert.strictEqual(entPolicy.maxLanes, 16);

    const premPolicy = getExtensionPolicy({ req: { user: { plan: 'premium_server' } }, edition: 'master', hardware: { ramGb: 32, cpuCores: 16 } });
    assert.strictEqual(premPolicy.allowMaster, true);
    assert.strictEqual(premPolicy.bypassExtensionGate, true);
    assert.strictEqual(premPolicy.priorityServerRam, true);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
})();
