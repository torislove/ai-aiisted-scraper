'use strict';

/**
 * Integration tests for:
 *  - Branded Custom-Domain Contact & CSV/vCard Sharing (shareStore + shareRoutes)
 *  - Universal CRM Connectors & HMAC-SHA256 Webhook Delivery (crmService + crmRoutes)
 *  - Advanced Developer API v1 (/api/v1/*)
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('../server/node_modules/express');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'locintel-share-crm-test-'));
process.env.STORAGE_ROOT = tempRoot;
process.env.SANDBOX_USER_ID = 'test_suite_user';
process.env.CRM_ALLOW_LOCALHOST = '1';

const siteConfigStore = require('../server/src/services/siteConfigStore');
const shareStore = require('../server/src/services/shareStore');
const crmService = require('../server/src/services/crmService');
const store = require('../server/src/store');
const geo = require('../server/src/geo');
const { registerShareRoutes } = require('../server/src/routes/shareRoutes');
const { registerCrmRoutes } = require('../server/src/routes/crmRoutes');
const { registerSiteConfigRoutes } = require('../server/src/routes/siteConfigRoutes');
const { registerDeveloperApiRoutes } = require('../server/src/routes/developerApiRoutes');

async function startWebhookReceiver() {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      received.push({
        method: req.method,
        headers: req.headers,
        rawBody,
        json: JSON.parse(rawBody || '{}')
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return { server, url: `http://127.0.0.1:${addr.port}/hook`, received };
}

async function runTests() {
  let webhook;
  let apiServer;
  try {
    webhook = await startWebhookReceiver();

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'usr_test_1', email: 'dev@testuser.example', role: 'user' };
      next();
    });

    const mockSessionId = `sweep_${Date.now()}_abc`;
    const sampleLeads = [
      {
        id: 'lead_jc_1',
        name: 'JC Paints',
        category: 'Paint Store',
        phone: '+91 99594 37819',
        mobilePhone: '+91 99594 37819',
        email: 'sales@jcpaints.example',
        website: 'https://jcpaints.example',
        address: 'Pandaripuram, Chilakaluripet',
        zone: 'Pandaripuram',
        city: 'Chilakaluripet',
        country: 'IN'
      },
      {
        id: 'lead_demo_2',
        name: 'Sri Sai Hardware & Paints',
        category: 'Paint Store',
        phone: '+91 98480 11122',
        zone: 'Guntur Road',
        city: 'Chilakaluripet',
        country: 'IN'
      }
    ];

    const fakeOrchestrator = {
      activeSessions: new Map([
        [mockSessionId, {
          id: mockSessionId,
          status: 'completed',
          query: 'paint store',
          location: 'Chilakaluripet',
          country: 'IN',
          completedSteps: 29,
          totalSteps: 29,
          currentZone: 'Pandaripuram',
          leadsHarvested: sampleLeads.length,
          startTime: Date.now() - 2000,
          activeWorkers: {}
        }]
      ]),
      startSweep: async (opts) => {
        fakeOrchestrator.activeSessions.get(mockSessionId).ownerUserId = opts.ownerUserId;
        return { sessionId: mockSessionId, cityName: opts.location, totalZones: 29 };
      },
      stopSweep: (id) => ({ ok: true, sessionId: id, status: 'stopped' })
    };

    const originalGetBySession = store.getVendorsBySession;
    store.getVendorsBySession = (sid) => (sid === mockSessionId ? sampleLeads : originalGetBySession.call(store, sid));

    registerShareRoutes(app, { requireAuth: (req, res, next) => req.user ? next() : res.sendStatus(401) });
    registerCrmRoutes(app);
    registerSiteConfigRoutes(app, { requireAdmin: (_req, _res, next) => next() });
    registerDeveloperApiRoutes(app, {
      orchestrator: fakeOrchestrator,
      store,
      geo,
      suggestFn: async ({ q, country }) => ({ query: q, country, suggestions: [{ title: 'Paint Store', city: 'Chilakaluripet' }] })
    });

    apiServer = http.createServer(app);
    await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${apiServer.address().port}`;

    // 1. Custom domain normalization & Share creation with passcode
    const domRes = await fetch(`${base}/api/shares/domain`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customDomain: 'leads.mycompany.in/' })
    }).then((r) => r.json());
    assert.strictEqual(domRes.ok, true);
    assert.strictEqual(domRes.customDomain, 'https://leads.mycompany.in');

    const shareCreate = await fetch(`${base}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Chilakaluripet Paint Dealers',
        query: 'paint store',
        city: 'Chilakaluripet',
        country: 'IN',
        leads: sampleLeads,
        recipientEmails: ['guest@testuser.example'],
        passcode: '4321'
      })
    }).then((r) => r.json());
    assert.strictEqual(shareCreate.ok, true);
    assert.ok(shareCreate.share.shareUrl.startsWith('https://leads.mycompany.in/s/'));
    assert.strictEqual(shareCreate.share.hasPasscode, true);

    const token = shareCreate.share.token;
    const lockedRes = await fetch(`${base}/api/public/shares/${token}`);
    assert.strictEqual(lockedRes.status, 401);

    const unlocked = await fetch(`${base}/api/public/shares/${token}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '4321' })
    }).then((r) => r.json());
    assert.strictEqual(unlocked.ok, true);
    assert.strictEqual(unlocked.leads.length, 2);

    const exportAccess = encodeURIComponent(unlocked.exportToken);
    const csvRes = await fetch(`${base}/api/public/shares/${token}/export?format=csv&et=${exportAccess}`);
    assert.strictEqual(csvRes.status, 200);
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.strictEqual(csvBuf[0], 0xef);
    assert.strictEqual(csvBuf[1], 0xbb);
    assert.strictEqual(csvBuf[2], 0xbf);
    const csvText = csvBuf.toString('utf8');
    assert.ok(csvText.includes('JC Paints'), 'CSV should contain JC Paints');

    const vcfText = await fetch(`${base}/api/public/shares/${token}/export?format=vcf&et=${exportAccess}`).then((r) => r.text());
    assert.ok(vcfText.includes('BEGIN:VCARD') && vcfText.includes('+919959437819'));

    const revRes = await fetch(`${base}/api/shares/${token}`, { method: 'DELETE' }).then((r) => r.json());
    assert.strictEqual(revRes.revoked, true);
    const afterRevoke = await fetch(`${base}/api/public/shares/${token}`);
    assert.strictEqual(afterRevoke.status, 404);

    // 2. CRM Connector Save, Test Webhook + HMAC Signature Verification, Push Leads & Logs
    assert.ok(crmService.CRM_CONNECTORS.length >= 9, 'Should expose all CRM connectors');
    const connSave = await fetch(`${base}/api/crm/connections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        connectorId: 'custom_webhook',
        name: 'Local QA Webhook',
        endpointUrl: webhook.url,
        apiSecret: 'super_secret_hmac_key',
        autoSync: true
      })
    }).then((r) => r.json());
    assert.strictEqual(connSave.ok, true);
    const connId = connSave.connection.id;
    const testDelivery = await fetch(`${base}/api/crm/connections/${connId}/test`, { method: 'POST' });
    assert.strictEqual(testDelivery.status, 200);
    assert.strictEqual(webhook.received.length, 1);

    const pushRes = await fetch(`${base}/api/crm/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectionId: connId, leads: sampleLeads })
    }).then((r) => r.json());
    assert.strictEqual(pushRes.ok, true);
    assert.strictEqual(pushRes.totalDelivered, 2);
    assert.strictEqual(webhook.received.length, 2);

    const hookReq = webhook.received[1];
    const expectedSig = `sha256=${crypto.createHmac('sha256', 'super_secret_hmac_key').update(hookReq.rawBody).digest('hex')}`;
    assert.strictEqual(hookReq.headers['x-scraper-signature'], expectedSig);

    const logsRes = await fetch(`${base}/api/crm/logs`).then((r) => r.json());
    assert.strictEqual(logsRes.ok, true);
    assert.ok(logsRes.logs.length >= 1 && logsRes.logs[0].status === 'delivered');

    // 3. Developer API v1 Key Verification, Health, Suggest, Search, Job Filter & Export
    const unauth = await fetch(`${base}/api/v1/health`);
    assert.strictEqual(unauth.status, 401);

    const { rawKey } = siteConfigStore.createApiKey({ label: 'CI Test Key', rateLimitPerMin: 60 });
    const headers = { 'x-api-key': rawKey, 'Content-Type': 'application/json' };

    const health = await fetch(`${base}/api/v1/health`, { headers });
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.headers.get('x-ratelimit-limit'), '60');
    const healthJson = await health.json();
    assert.ok(healthJson.capabilities.includes('hmac-webhooks'));

    const suggest = await fetch(`${base}/api/v1/suggest?q=paint&country=IN`, { headers }).then((r) => r.json());
    assert.strictEqual(suggest.ok, true);
    assert.strictEqual(suggest.suggestions[0].city, 'Chilakaluripet');

    const search = await fetch(`${base}/api/v1/search`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query: 'paint store', city: 'Chilakaluripet', country: 'IN', maxLeads: 100 })
    }).then((r) => r.json());
    assert.strictEqual(search.ok, true);
    assert.strictEqual(search.jobId, mockSessionId);

    const jobPoll = await fetch(`${base}/api/v1/jobs/${mockSessionId}?phonesOnly=1&limit=1`, { headers }).then((r) => r.json());
    assert.strictEqual(jobPoll.total, 2);
    assert.strictEqual(jobPoll.leads.length, 1);

    const jobExport = await fetch(`${base}/api/v1/jobs/${mockSessionId}/export?format=csv`, { headers }).then((r) => r.text());
    assert.ok(jobExport.includes('JC Paints'));

    // 4. External Developer API Request -> Admin 1-Click Approval -> Valid Key
    const reqRes = await fetch(`${base}/api/public/api-interest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kiran Dev',
        email: 'dev@testuser.example',
        company: 'Palnadu Labs',
        editionScope: 'both',
        expectedVolume: '50k - 250k leads/mo',
        useCase: 'Sync city leads cleanly'
      })
    }).then((r) => r.json());
    assert.strictEqual(reqRes.ok, true);

    const apiPlan = siteConfigStore.getSiteConfig().pricing.apiPlans.find((plan) => /scale/i.test(plan.id));
    assert.ok(apiPlan);
    const approveRes = await fetch(`${base}/api/admin/api-interest/${encodeURIComponent(reqRes.id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiPlanId: apiPlan.id })
    }).then((r) => r.json());
    assert.strictEqual(approveRes.ok, true);
    assert.strictEqual(approveRes.rawKey, undefined);
    assert.strictEqual(approveRes.request.status, 'approved');

    const claimed = await fetch(`${base}/api/workspace/api-interest/${encodeURIComponent(reqRes.id)}/claim`, { method: 'POST' }).then((r) => r.json());
    assert.ok(claimed.rawKey.startsWith('sk_live_'));
    const approvedHealth = await fetch(`${base}/api/v1/health`, { headers: { 'x-api-key': claimed.rawKey } }).then((r) => r.json());
    assert.strictEqual(approvedHealth.ok, true);
    assert.strictEqual(approvedHealth.editionScope, 'both');

    // 5. Client/Master Self-Serve Workspace Keys & Edition Scope Guard
    const wsKeyRes = await fetch(`${base}/api/workspace/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Client City App', editionScope: 'client', rateLimitPerMin: 20 })
    }).then((r) => r.json());
    assert.strictEqual(wsKeyRes.ok, true);
    assert.strictEqual(wsKeyRes.record.editionScope, 'client');

    const listKeysRes = await fetch(`${base}/api/workspace/api-keys`).then((r) => r.json());
    assert.strictEqual(listKeysRes.ok, true);
    assert.ok(listKeysRes.keys.some((k) => k.id === wsKeyRes.record.id));
    assert.ok(listKeysRes.keys.some((k) => k.id === claimed.record.id), 'Workspace user should also see the claimed key');

    const blockedMasterSearch = await fetch(`${base}/api/v1/search`, {
      method: 'POST',
      headers: { 'x-api-key': wsKeyRes.rawKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'paint store', city: 'Chilakaluripet', country: 'IN', edition: 'master' })
    });
    assert.strictEqual(blockedMasterSearch.status, 403, 'Client-only API key must reject master scope requests cleanly');

    const revocation = await fetch(`${base}/api/workspace/api-keys/${claimed.record.id}`, { method: 'DELETE' });
    assert.strictEqual(revocation.status, 200);
    assert.strictEqual((await fetch(`${base}/api/v1/health`, { headers: { 'x-api-key': claimed.rawKey } })).status, 401);

    console.log('✅ ALL SHARE, CUSTOM DOMAIN, CRM WEBHOOK & DEVELOPER API V1 TESTS PASSED!');
  } finally {
    await new Promise((resolve) => (apiServer ? apiServer.close(resolve) : resolve()));
    await new Promise((resolve) => (webhook?.server ? webhook.server.close(resolve) : resolve()));
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
}

runTests().catch((err) => {
  console.error('❌ share_crm_api_v1.test.js failed:', err);
  process.exit(1);
});
