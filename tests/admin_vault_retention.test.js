'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-vault-retention-'));
process.env.STORAGE_ROOT = storage;
process.env.SANDBOX_USER_ID = 'retention-test';
delete process.env.ADMIN_VAULT_SYNC_URL;

const store = require('../server/src/store');
const folders = require('../server/src/folderStore');

const sessionId = 'retention-run-1';
const result = store.saveVendor({
  id: 'admin-vault-retention-lead',
  name: 'Retained Example Business',
  query: 'plumbers',
  city: 'London',
  country: 'GB',
  source: 'test'
}, sessionId);
assert.ok(result?.lead, 'scraped lead should be stored');

const folder = folders.startFolder({
  sessionId,
  query: 'plumbers',
  city: 'London',
  country: 'GB',
  ownerUserId: 'client-user-1'
});
assert.ok(folder);

const archived = folders.deleteFolder(folder.id);
assert.strictEqual(archived.deleted, true);
assert.ok(folders.listAllFoldersForAdmin().some((f) => f.id === folder.id && f.userArchived));

const lead = store.getVendorById('admin-vault-retention-lead');
assert.ok(lead, 'user folder deletion must not remove the central lead record');
assert.strictEqual(lead.userHidden, true, 'user delete only archives/hides the lead in that workspace');
assert.ok(lead.archivedAt, 'archive marker persists on the lead record');
assert.ok(store.getAllVendors().some((item) => item.id === lead.id), 'Admin vault still lists the archived lead');
assert.strictEqual(store.getAdminVaultSyncStatus().configured, false, 'single-server Admin vault works without remote replication');

store.flushSync();
const journal = fs.readFileSync(path.join(storage, 'retention-test', 'db', 'vendors_journal.jsonl'), 'utf8');
const persisted = journal.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
assert.ok(persisted.some((item) => item.id === lead.id && item.userHidden && item.archivedAt), 'archive status survives a server restart');

folders.resetAllFolders({ forcePermanentDelete: true });
store.resetLeads({ forcePermanentDelete: true });
fs.rmSync(storage, { recursive: true, force: true });
console.log('admin_vault_retention: OK');
