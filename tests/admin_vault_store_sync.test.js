'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function run() {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-vault-store-sync-'));
  const sentBatches = [];
  process.env.STORAGE_ROOT = storage;
  process.env.SANDBOX_USER_ID = 'sync-test';
  process.env.ADMIN_VAULT_SYNC_URL = 'https://admin.example';
  process.env.MASTER_KEY = 'test-master-key';
  global.fetch = async (url, options) => {
    assert.strictEqual(url, 'https://admin.example/api/admin/vault/ingest');
    assert.strictEqual(options.headers['x-master-key'], 'test-master-key');
    const { leads } = JSON.parse(options.body);
    sentBatches.push(leads);
    return { ok: true, status: 200, json: async () => ({ ok: true, ingested: leads.length }) };
  };

  const store = require('../server/src/store');
  const folders = require('../server/src/folderStore');
  const sessionId = 'sync-test-session';
  const lead = {
    id: 'sync-test-lead', name: 'Sync Example', query: 'plumbers', city: 'London',
    country: 'GB', source: 'test', phone: '020 7946 0958'
  };
  store.saveVendor(lead, sessionId);
  await store.flushAdminVaultSync();
  assert.strictEqual(sentBatches.flat().length, 1, 'new scraped lead reaches the central Admin vault');

  const beforeReceiverIngest = sentBatches.flat().length;
  store.saveVendor({ id: 'receiver-only-lead', name: 'Central Receiver Copy' }, 'vault_sync_sandbox-a', { skipVaultSync: true });
  await store.flushAdminVaultSync();
  assert.strictEqual(sentBatches.flat().length, beforeReceiverIngest, 'central ingestion does not echo data back to the sender');

  store.saveVendor({ ...lead, website: 'https://example-business.test' }, sessionId);
  await store.flushAdminVaultSync();
  const enriched = sentBatches.flat().at(-1);
  assert.strictEqual(enriched.website, 'https://example-business.test', 'lead enrichment is replicated');

  const folder = folders.startFolder({
    sessionId, query: 'plumbers', city: 'London', country: 'GB', ownerUserId: 'client-user-2'
  });
  folders.deleteFolder(folder.id);
  await store.flushAdminVaultSync();
  const archived = sentBatches.flat().at(-1);
  assert.strictEqual(archived.userHidden, true, 'user deletion sends only an archive update to Admin');
  assert.ok(archived.archivedAt);
  assert.ok(store.getVendorById(lead.id), "deleting a user's folder never removes the lead");

  store.flushSync();
  folders.resetAllFolders({ forcePermanentDelete: true });
  store.resetLeads({ forcePermanentDelete: true });
  fs.rmSync(storage, { recursive: true, force: true });
  console.log('admin_vault_store_sync: OK');
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
