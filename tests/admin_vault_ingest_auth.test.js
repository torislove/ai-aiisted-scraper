'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

async function request(server, method, requestPath, body = {}) {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: server.address().port,
      method,
      path: requestPath,
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
        'x-master-key': process.env.MASTER_KEY
      }
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function run() {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-vault-auth-'));
  process.env.STORAGE_ROOT = storage;
  process.env.SANDBOX_USER_ID = 'auth-test';
  process.env.MASTER_KEY = 'only-vault-ingest-test-key';
  delete process.env.ADMIN_VAULT_SYNC_URL;

  const app = require('../server/server');
  const store = require('../server/src/store');
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  try {
    const ingest = await request(server, 'POST', '/api/admin/vault/ingest', {
      leads: [{ id: 'protected-ingest-lead', name: 'Protected Ingest Lead', country: 'US' }]
    });
    assert.strictEqual(ingest.status, 200);
    assert.strictEqual(ingest.json.ingested, 1);
    assert.ok(store.getVendorById('protected-ingest-lead'));

    const reset = await request(server, 'POST', '/api/admin/data/reset-leads', { confirmReset: 'CONFIRM_RESET' });
    assert.strictEqual(reset.status, 401, 'the shared replication key cannot erase the Admin vault');
    const dump = await request(server, 'GET', '/api/admin/data/leads');
    assert.strictEqual(dump.status, 401, 'the shared replication key cannot read Admin data');
    console.log('admin_vault_ingest_auth: OK');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    store.resetLeads({ forcePermanentDelete: true });
    try { fs.rmSync(storage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
