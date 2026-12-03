'use strict';

const assert = require('assert');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL: ${name} -> ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('Running Local Dev Sovereign Entity vs Production Enforcement E2E tests...');

const searchUsage = require('../server/src/services/searchUsage');
const sse = require('../server/src/sse');

test('Local Dev explicit bypass (ENFORCE_LOCAL_QUOTA=0) allows unlimited Starter sweeps', () => {
  process.env.NODE_ENV = 'development';
  process.env.ENFORCE_LOCAL_QUOTA = '0';
  const uid = `usr_local_test_${Date.now()}`;
  const expiredStarter = {
    id: uid,
    role: 'user',
    plan: 'starter',
    trialStartedAt: '2020-01-01T00:00:00.000Z',
    trialExpiresAt: '2020-01-16T00:00:00.000Z',
    clientSearchesRemaining: 0,
    masterSampleSearchesRemaining: 0
  };
  const k1 = `local-client-${Date.now()}`;
  const r1 = searchUsage.reserve(expiredStarter, { edition: 'client', idempotencyKey: k1 });
  assert.strictEqual(r1.trial, false, 'Local dev must never trigger trial limits on Client');
  searchUsage.release(uid, k1);

  const k2 = `local-master-${Date.now()}`;
  const r2 = searchUsage.reserve(expiredStarter, { edition: 'master', idempotencyKey: k2 });
  assert.strictEqual(r2.trial, false, 'Local dev must never trigger trial limits on Master');
  searchUsage.release(uid, k2);

  const k3 = `local-resume-${Date.now()}`;
  const r3 = searchUsage.reserveResume(expiredStarter, { edition: 'client', idempotencyKey: k3, sourceSessionId: 'sweep_any_local_1' });
  assert.strictEqual(r3.trial, false, 'Local dev must allow resuming any sweep');
  searchUsage.release(uid, k3);
});

test('Local Dev SSE on loopback connects without auth token and streams live', () => {
  process.env.NODE_ENV = 'development';
  const out = { statusCode: 200, chunks: [] };
  const res = {
    status(c) { out.statusCode = c; return this; },
    json() { return this; },
    writeHead(c) { out.statusCode = c; },
    write(chunk) { out.chunks.push(String(chunk)); },
    end() {},
    on() {}
  };
  sse.addClient({
    user: null,
    query: { scope: 'client' },
    headers: { origin: 'http://localhost:5173' },
    socket: { remoteAddress: '127.0.0.1' },
    on() {}
  }, res);
  assert.strictEqual(out.statusCode, 200);
  assert.ok(out.chunks.join('').includes('event: connected'));
});

test('Strict quota enforces 5 Client + 1 Master scrapes (zero 15-day clock) & rejects unauthenticated SSE in production', () => {
  process.env.NODE_ENV = 'production';
  delete process.env.ENFORCE_LOCAL_QUOTA;
  const uid = `usr_prod_exhausted_${Date.now()}`;
  const exhaustedStarter = {
    id: uid,
    role: 'user',
    plan: 'starter',
    clientSearchesRemaining: 0,
    masterSampleSearchesRemaining: 0
  };
  assert.throws(
    () => searchUsage.reserve(exhaustedStarter, { edition: 'client', idempotencyKey: `prod-exp-${Date.now()}` }),
    (err) => err.statusCode === 403 && err.reason === 'client_searches_exhausted' && err.upgradeRequired === true
  );
  assert.throws(
    () => searchUsage.reserve(exhaustedStarter, { edition: 'master', idempotencyKey: `prod-mexp-${Date.now()}` }),
    (err) => err.statusCode === 403 && err.reason === 'master_samples_exhausted' && err.upgradeRequired === true
  );

  // Unauthenticated SSE in production -> strictly 401
  const out = { statusCode: 200 };
  const res = {
    status(c) { out.statusCode = c; return this; },
    json() { return this; },
    writeHead(c) { out.statusCode = c; },
    write() {},
    end() {},
    on() {}
  };
  sse.addClient({
    user: null,
    query: { scope: 'client' },
    headers: { origin: 'https://scraper.co.in' },
    socket: { remoteAddress: '127.0.0.1' },
    on() {}
  }, res);
  assert.strictEqual(out.statusCode, 401);
});

console.log(`Completed: ${passed} passed.`);
process.exit(process.exitCode || 0);
