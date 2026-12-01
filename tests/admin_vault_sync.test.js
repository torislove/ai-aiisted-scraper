'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAdminVaultSync } = require('../server/src/services/adminVaultSync');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-vault-sync-'));
  const outboxFile = path.join(root, 'db', 'admin_vault_outbox.jsonl');
  const accepted = [];
  let failNext = true;
  const fetchImpl = async (url, options) => {
    assert.strictEqual(url, 'https://admin.example/api/admin/vault/ingest');
    assert.strictEqual(options.headers['x-master-key'], 'test-master-key');
    const { leads } = JSON.parse(options.body);
    if (failNext) {
      failNext = false;
      return { ok: false, status: 503, json: async () => ({ ok: false, error: 'temporarily unavailable' }) };
    }
    accepted.push(...leads);
    return { ok: true, status: 200, json: async () => ({ ok: true, ingested: leads.length }) };
  };

  const first = createAdminVaultSync({
    outboxFile,
    syncUrl: 'https://admin.example/',
    masterKey: 'test-master-key',
    originId: 'sandbox-a',
    fetchImpl,
    retryBaseMs: 60000
  });
  const lead = { id: 'lead-1', name: 'Example Business', sessionId: 'run-1', phone: '+12025550123' };

  assert.strictEqual(first.enqueue(lead), true);
  let status = await first.flush();
  assert.strictEqual(status.pending, 1, 'failed delivery stays queued');
  assert.match(status.lastError, /temporarily unavailable/);
  first.close();

  const restarted = createAdminVaultSync({
    outboxFile,
    syncUrl: 'https://admin.example',
    masterKey: 'test-master-key',
    originId: 'sandbox-a',
    fetchImpl,
    retryBaseMs: 60000
  });
  assert.strictEqual(restarted.status().pending, 1, 'unacknowledged outbox item survives restart');
  status = await restarted.flush();
  assert.strictEqual(status.pending, 0, 'confirmed delivery is acknowledged');
  assert.strictEqual(accepted.length, 1);
  assert.strictEqual(accepted[0].sandboxOriginId, 'sandbox-a');
  assert.strictEqual(restarted.enqueueExisting([lead]), 0, 'confirmed leads are not resent on restart');
  const legacyLead = { id: 'lead-legacy', name: 'Pre-existing Business' };
  assert.strictEqual(restarted.enqueueExisting([legacyLead]), 1, 'pre-existing local leads are backfilled');
  await restarted.flush();
  assert.strictEqual(accepted.length, 2);

  const enrichment = { ...lead, mobilePhone: '+12025550124' };
  restarted.enqueue(enrichment);
  status = await restarted.flush();
  assert.strictEqual(status.pending, 0);
  assert.strictEqual(accepted.length, 3, 'later lead updates also reach the Admin vault');
  assert.strictEqual(accepted[2].mobilePhone, '+12025550124');
  restarted.close();
  fs.rmSync(root, { recursive: true, force: true });
  console.log('admin_vault_sync: OK');
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
