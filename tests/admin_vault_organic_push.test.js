'use strict';

const assert = require('assert');
const http = require('http');
const express = require('../server/node_modules/express');
const store = require('../server/src/store');
const folderStore = require('../server/src/folderStore');
const { pumpMatchingVaultLeadsOrganic } = require('../server/src/services/vaultPrePump');
const { registerFolderRoutes } = require('../server/src/routes/folderRoutes');

async function main() {
  // 1. Seed existing scraped server leads in store + folderStore
  const srcSessionId = 'test_src_session_' + Date.now();
  const sampleLeads = [
    { id: 't1_' + Date.now(), name: 'Sri Balaji Paint House', category: 'Paint Shop', city: 'Hyderabad', country: 'IN', phone: '+91 98480 11111', sessionId: srcSessionId },
    { id: 't2_' + Date.now(), name: 'Asian Paints Colour World', category: 'Paint Dealer', city: 'Hyderabad', country: 'IN', phone: '+91 98480 22222', sessionId: srcSessionId },
    { id: 't3_' + Date.now(), name: 'Deccan Paints & Hardware', category: 'Paint Store', city: 'Hyderabad', country: 'IN', phone: '+91 98480 33333', sessionId: srcSessionId }
  ];
  for (const l of sampleLeads) store.saveVendor(l, srcSessionId);
  const folder = folderStore.startFolder({
    sessionId: srcSessionId,
    query: 'paint shops',
    city: 'Hyderabad',
    country: 'IN',
    totalZones: 10,
    completedZones: 10,
    ownerUserId: 'default'
  });

  // 2. Test organic paced drip into a live session (without blocking or zone caching)
  const targetSessionId = 'test_target_session_' + Date.now();
  const pumped = [];
  const ac = new AbortController();
  const dripRes = await pumpMatchingVaultLeadsOrganic({
    query: 'paint shops',
    city: 'Hyderabad',
    country: 'IN',
    queriesToRun: ['paint shops', 'paint dealer'],
    sessionId: targetSessionId,
    isAdmin: true,
    batchSize: 2,
    intervalMs: 15,
    signal: ac.signal,
    onLeadPumped: (lead) => pumped.push(lead)
  });
  assert.ok(dripRes.pumpedCount >= 3, `Expected >= 3 organically dripped leads, got ${dripRes.pumpedCount}`);
  assert.strictEqual(pumped.length, dripRes.pumpedCount);
  assert.ok(pumped.every((l) => l.organicServerSync === true && l.vaultPumped === true));

  // 3. Test Admin /api/admin/vault/sync-all & /api/admin/folders/:id/push
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: 'admin1', role: 'admin' }; next(); });
  let syncedCount = 0;
  registerFolderRoutes(app, {
    vaultSync: { enqueueExisting: (leads) => { syncedCount += leads.length; } }
  });

  // Stub outbound webhook fetch for https://hooks.example.com/vault (while keeping local test server fetch real)
  let webhookReceived = null;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://hooks.example.com/')) {
      webhookReceived = JSON.parse(opts?.body || '{}');
      return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(url, opts);
  };

  const apiSrv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${apiSrv.address().port}`;

  try {
    const syncResp = await fetch(`${baseUrl}/api/admin/vault/sync-all`, { method: 'POST' });
    const syncJson = await syncResp.json();
    assert.strictEqual(syncResp.status, 200);
    assert.strictEqual(syncJson.ok, true);
    assert.ok(syncJson.totalFolders >= 1);
    assert.ok(syncedCount >= 3, `Expected syncedCount >= 3, got ${syncedCount}`);

    const pushSessResp = await fetch(`${baseUrl}/api/admin/folders/${encodeURIComponent(folder.id)}/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: 'session', targetSessionId: 'admin_push_sess_' + Date.now(), organic: false })
    });
    const pushSessJson = await pushSessResp.json();
    assert.strictEqual(pushSessResp.status, 200);
    assert.strictEqual(pushSessJson.ok, true);
    assert.ok(pushSessJson.delivered >= 3);

    const pushHookResp = await fetch(`${baseUrl}/api/admin/folders/${encodeURIComponent(folder.id)}/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: 'webhook', webhookUrl: 'https://hooks.example.com/vault' })
    });
    const pushHookJson = await pushHookResp.json();
    assert.strictEqual(pushHookResp.status, 200);
    assert.strictEqual(pushHookJson.ok, true);
    assert.ok(webhookReceived && Array.isArray(webhookReceived.leads) && webhookReceived.leads.length >= 3);
  } finally {
    globalThis.fetch = origFetch;
    apiSrv.close();
  }

  console.log('[admin_vault_organic_push.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
