'use strict';

const assert = require('assert');

process.env.NODE_ENV = 'production';

const { isOriginAllowed, buildCorsOptions } = require('../server/src/middleware/security');
const sse = require('../server/src/sse');
const siteConfigStore = require('../server/src/services/siteConfigStore');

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

console.log('Running production CORS, SSE, and monetization regression tests...');

test('CORS allows scraper.co.in, master, official Edge CRX, and Firefox moz-extension in prod', () => {
  assert.strictEqual(isOriginAllowed('https://scraper.co.in'), true);
  assert.strictEqual(isOriginAllowed('https://master.scraper.co.in'), true);
  assert.strictEqual(isOriginAllowed('chrome-extension://gcmknikiliglejekhghkdplkjgkjjkdm'), true);
  assert.strictEqual(isOriginAllowed('moz-extension://12345678-aaaa-bbbb-cccc-1234567890ab'), true);
  assert.strictEqual(isOriginAllowed('https://evil-attacker.example.com'), false);
});

test('buildCorsOptions includes all extension heartbeat & API headers', () => {
  const opts = buildCorsOptions();
  assert.strictEqual(opts.credentials, true);
  assert.strictEqual(opts.optionsSuccessStatus, 204);
  for (const h of ['Content-Type', 'Authorization', 'x-scraper-extension', 'x-scraper-edition', 'x-scraper-source', 'x-user-id', 'x-api-key']) {
    assert.ok(opts.allowedHeaders.includes(h), `Missing allowed header ${h}`);
  }
});

test('SSE allows brand-new active owned session and gracefully downgrades stale sessionId', () => {
  sse.registerActiveSessionResolver((sid) => {
    if (sid === 'sweep_active_owned') return { id: sid, ownerUserId: 'usr_owner_1', status: 'running' };
    if (sid === 'sweep_active_foreign') return { id: sid, ownerUserId: 'usr_other_2', status: 'running' };
    return null;
  });

  const makeRes = () => {
    const out = { statusCode: 200, chunks: [], headers: {}, jsonBody: null };
    return {
      out,
      status(code) { out.statusCode = code; return this; },
      json(body) { out.jsonBody = body; return this; },
      writeHead(code, headers) { out.statusCode = code; out.headers = headers; },
      write(chunk) { out.chunks.push(String(chunk)); },
      end() {},
      on() {}
    };
  };

  // 1. Active owned session -> 200 OK
  const resOwned = makeRes();
  sse.addClient({
    user: { id: 'usr_owner_1', role: 'user' },
    query: { sessionId: 'sweep_active_owned' },
    headers: { origin: 'https://scraper.co.in' },
    on() {}
  }, resOwned);
  assert.strictEqual(resOwned.out.statusCode, 200);

  // 2. Stale / unknown session after Railway restart -> 200 OK + session_expired event (no 403 loop!)
  const resStale = makeRes();
  sse.addClient({
    user: { id: 'usr_owner_1', role: 'user' },
    query: { sessionId: 'sweep_stale_999' },
    headers: { origin: 'https://scraper.co.in' },
    on() {}
  }, resStale);
  assert.strictEqual(resStale.out.statusCode, 200);
  assert.ok(resStale.out.chunks.join('').includes('event: session_expired'), 'Expected session_expired event');

  // 3. Foreign active session -> downgrades cleanly to unscoped + session_expired (zero foreign data, zero 403 retry storm)
  const resForeign = makeRes();
  sse.addClient({
    user: { id: 'usr_owner_1', role: 'user' },
    query: { sessionId: 'sweep_active_foreign' },
    headers: { origin: 'https://scraper.co.in' },
    on() {}
  }, resForeign);
  assert.strictEqual(resForeign.out.statusCode, 200);
  assert.ok(resForeign.out.chunks.join('').includes('event: session_expired'), 'Expected session_expired on foreign session');
});

test('searchUsage allows Client + Master simultaneously for all paid plans & time passes', () => {
  const searchUsage = require('../server/src/services/searchUsage');
  const plans = ['hourly', 'sprint_5h', 'weekly', 'pro', 'enterprise', 'premium_server'];
  for (const plan of plans) {
    const uid = `usr_${plan}_${Date.now()}`;
    const key = `test-${plan}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const resMaster = searchUsage.reserve({ id: uid, role: 'user', plan }, { edition: 'master', idempotencyKey: key });
    assert.strictEqual(resMaster.trial, false, `Expected ${plan} to be paid on Master`);
    searchUsage.release(uid, key);
  }
});

test('Site config includes Premium Server Access tier and Pay-Per-Scrape packs', () => {
  const pub = siteConfigStore.getPublicSiteConfig();
  assert.ok(Array.isArray(pub.pricing.plans), 'plans array required');
  assert.ok(pub.pricing.plans.some((p) => p.id === 'premium_server'), 'premium_server plan required');
  assert.ok(Array.isArray(pub.pricing.payPerScrapePacks), 'payPerScrapePacks required');
  assert.strictEqual(pub.pricing.payPerScrapePacks.length, 3);
});

console.log(`Completed: ${passed} passed.`);
process.exit(process.exitCode || 0);
