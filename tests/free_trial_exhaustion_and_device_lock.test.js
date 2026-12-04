'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-trial-device-lock-'));
process.env.STORAGE_ROOT = TMP_ROOT;
process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = 'test-trial-lock-jwt-secret-minimum-length-32';
process.env.ADMIN_EMAIL = 'admin@scraper.co.in';
process.env.ADMIN_PASSWORD = 'TestAdminPassword123!';
process.env.ALLOW_SELF_SIGNUP = '1';
process.env.ENFORCE_LOCAL_QUOTA = '1';

const auth = require('../server/src/auth');
const orchestrator = require('../server/src/orchestrator');
const masterOrchestrator = require('../server/src/master/masterOrchestrator');

// Stub orchestrator sweep starters BEFORE mounting routes so HTTP E2E tests quota, device locks & response codes instantaneously
orchestrator.startSweep = async ({ query, location, ownerUserId }) => ({
  ok: true,
  sessionId: `stub_client_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  runId: `stub_client_run_${Date.now()}`,
  status: 'running',
  query,
  location,
  ownerUserId,
  totalZones: 10
});
masterOrchestrator.startMasterSweep = async ({ query, location, country, ownerUserId }) => ({
  ok: true,
  isMaster: true,
  sessionId: `stub_master_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  runId: `stub_master_run_${Date.now()}`,
  status: 'running',
  query,
  location,
  country,
  ownerUserId,
  totalZones: 10
});

const app = require('../server/server');

async function httpJson(baseUrl, method, urlPath, { headers = {}, body = null } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function main() {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const machine1Headers = {
      'x-device-id': 'dev-machine-alpha-0001',
      'x-system-sig': 'sys-hw-alpha-8c-16g-1080p'
    };

    // 1. Account #1 signs up from Machine #1 -> receives 5 Client + 1 Master free trial
    const reg1 = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      headers: machine1Headers,
      body: { name: 'Trial User One', email: 'trial1@example.com', password: 'Password@123' }
    });
    assert.strictEqual(reg1.status, 200);
    assert.strictEqual(reg1.json.user.clientSearchesRemaining, 5);
    assert.strictEqual(reg1.json.user.masterSampleSearchesRemaining, 1);
    const hdr1 = { Authorization: `Bearer ${reg1.json.token}`, ...machine1Headers };

    // 2. Run 5 Client scrapes -> all 5 succeed (200)
    for (let i = 1; i <= 5; i += 1) {
      const r = await httpJson(baseUrl, 'POST', '/api/scrape/auto', {
        headers: { ...hdr1, 'Idempotency-Key': `m1_c_${i}` },
        body: { query: 'paint shops', city: 'Hyderabad', country: 'IN' }
      });
      assert.strictEqual(r.status, 200, `Client scrape #${i} must succeed`);
      assert.strictEqual(r.json.allowance.remaining, 5 - i);
    }

    // 3. 6th Client scrape returns 403 upgradeRequired (NEVER 401 or 502)
    const c6 = await httpJson(baseUrl, 'POST', '/api/scrape/auto', {
      headers: { ...hdr1, 'Idempotency-Key': 'm1_c_6' },
      body: { query: 'paint shops', city: 'Hyderabad', country: 'IN' }
    });
    assert.strictEqual(c6.status, 403, 'Exhausted Client trial must return HTTP 403, never 401/502');
    assert.strictEqual(c6.json.upgradeRequired, true);
    assert.strictEqual(c6.json.reason, 'client_searches_exhausted');
    assert.match(String(c6.json.error || ''), /free Client/i);

    // 4. Master scrape #1 succeeds (200), Master scrape #2 returns 403 upgradeRequired
    const m1 = await httpJson(baseUrl, 'POST', '/api/master/scrape/start', {
      headers: { ...hdr1, 'Idempotency-Key': 'm1_m_1' },
      body: { query: 'paint shops', location: 'Guntur District', country: 'IN' }
    });
    assert.strictEqual(m1.status, 200);
    assert.strictEqual(m1.json.allowance.remaining, 0);

    const m2 = await httpJson(baseUrl, 'POST', '/api/master/scrape/start', {
      headers: { ...hdr1, 'Idempotency-Key': 'm1_m_2' },
      body: { query: 'paint shops', location: 'Guntur District', country: 'IN' }
    });
    assert.strictEqual(m2.status, 403, 'Exhausted Master trial must return HTTP 403, never 401/502');
    assert.strictEqual(m2.json.upgradeRequired, true);
    assert.strictEqual(m2.json.reason, 'master_samples_exhausted');

    // 5. Account #2 signs up on the SAME computer -> 0 free scrapes + 403 device_trial_exhausted
    const reg2 = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      headers: machine1Headers,
      body: { name: 'Second Account Same PC', email: 'trial2@example.com', password: 'Password@123' }
    });
    assert.strictEqual(reg2.status, 200);
    assert.strictEqual(reg2.json.user.clientSearchesRemaining, 0);
    assert.strictEqual(reg2.json.user.masterSampleSearchesRemaining, 0);
    assert.strictEqual(reg2.json.user.deviceTrialBlocked, true);

    const hdr2 = { Authorization: `Bearer ${reg2.json.token}`, ...machine1Headers };
    const u2Client = await httpJson(baseUrl, 'POST', '/api/scrape/auto', {
      headers: { ...hdr2, 'Idempotency-Key': 'm1_u2_c1' },
      body: { query: 'dentists', city: 'Mumbai', country: 'IN' }
    });
    assert.strictEqual(u2Client.status, 403);
    assert.strictEqual(u2Client.json.upgradeRequired, true);
    assert.strictEqual(u2Client.json.reason, 'device_trial_exhausted');

    const u2Master = await httpJson(baseUrl, 'POST', '/api/master/scrape/start', {
      headers: { ...hdr2, 'Idempotency-Key': 'm1_u2_m1' },
      body: { query: 'dentists', location: 'Guntur District', country: 'IN' }
    });
    assert.strictEqual(u2Master.status, 403);
    assert.strictEqual(u2Master.json.reason, 'device_trial_exhausted');

    // 6. Account #3 clears localStorage (new x-device-id) on SAME hardware x-system-sig -> STILL blocked!
    const wipedStorageHeaders = {
      'x-device-id': 'dev-cleared-browser-9999',
      'x-system-sig': machine1Headers['x-system-sig']
    };
    const reg3 = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      headers: wipedStorageHeaders,
      body: { name: 'Cleared Cache Same PC', email: 'trial3@example.com', password: 'Password@123' }
    });
    assert.strictEqual(reg3.status, 200);
    assert.strictEqual(reg3.json.user.clientSearchesRemaining, 0);
    assert.strictEqual(reg3.json.user.deviceTrialBlocked, true);
    const u3Client = await httpJson(baseUrl, 'POST', '/api/scrape/auto', {
      headers: { Authorization: `Bearer ${reg3.json.token}`, ...wipedStorageHeaders, 'Idempotency-Key': 'm1_u3_c1' },
      body: { query: 'clinics', city: 'Hyderabad', country: 'IN' }
    });
    assert.strictEqual(u3Client.status, 403);
    assert.strictEqual(u3Client.json.reason, 'device_trial_exhausted');

    // 7. Upgrading Account #2 to a Paid Plan unlocks scraping even on Machine #1
    auth.updateUser(reg2.json.user.id, { plan: 'pro' });
    const u2Paid = await httpJson(baseUrl, 'POST', '/api/scrape/auto', {
      headers: { ...hdr2, 'Idempotency-Key': 'm1_u2_paid_1' },
      body: { query: 'dentists', city: 'Mumbai', country: 'IN' }
    });
    assert.strictEqual(u2Paid.status, 200, 'Paid plan must work on previously trial-claimed system');

    // 8. Brand-new Computer #2 gets its own 5 + 1 free trial cleanly
    const machine2Headers = {
      'x-device-id': 'dev-machine-beta-0002',
      'x-system-sig': 'sys-hw-beta-12c-32g-1440p'
    };
    const reg4 = await httpJson(baseUrl, 'POST', '/api/auth/register', {
      headers: machine2Headers,
      body: { name: 'Other PC User', email: 'trial4@example.com', password: 'Password@123' }
    });
    assert.strictEqual(reg4.status, 200);
    assert.strictEqual(reg4.json.user.clientSearchesRemaining, 5);
    assert.strictEqual(reg4.json.user.masterSampleSearchesRemaining, 1);

    const u4Client = await httpJson(baseUrl, 'POST', '/api/scrape/auto', {
      headers: { Authorization: `Bearer ${reg4.json.token}`, ...machine2Headers, 'Idempotency-Key': 'm2_u4_c1' },
      body: { query: 'clinics', city: 'Hyderabad', country: 'IN' }
    });
    assert.strictEqual(u4Client.status, 200);

    // 9. Malformed JSON payload returns 400 JSON cleanly (not uncaught crash)
    const badJsonRes = await new Promise((resolve) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: '/api/auth/login',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      }, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => resolve({ status: res.statusCode, text: data }));
      });
      req.write('{"broken":');
      req.end();
    });
    assert.strictEqual(badJsonRes.status, 400);
    assert.doesNotThrow(() => JSON.parse(badJsonRes.text));

    console.log('[free_trial_exhaustion_and_device_lock.test.js] ALL ASSERTIONS PASSED');
  } finally {
    await new Promise((r) => server.close(r));
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
