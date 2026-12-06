'use strict';

/**
 * Integration tests for:
 *  - Developer API v1 metering (2-scrape sandbox cap -> 402 exhausted, refund on invalid Master city)
 *  - Dedicated /api/v1/master/labels, /api/v1/master/territories & /api/v1/master/search endpoints
 *  - Contacts Share security: zero ?passcode= in URLs, signed ?et= export tokens, 5-attempt PIN lockout (429),
 *    CSV formula injection defense, and X-Robots-Tag: noindex on private shares
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('../server/node_modules/express');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'locintel-sec-meter-test-'));
process.env.STORAGE_ROOT = tempRoot;
process.env.SANDBOX_USER_ID = 'sec_meter_suite';

const siteConfigStore = require('../server/src/services/siteConfigStore');
const shareStore = require('../server/src/services/shareStore');
const store = require('../server/src/store');
const geo = require('../server/src/geo');
const { registerShareRoutes } = require('../server/src/routes/shareRoutes');
const { registerSiteConfigRoutes } = require('../server/src/routes/siteConfigRoutes');
const { registerDeveloperApiRoutes } = require('../server/src/routes/developerApiRoutes');

async function main() {
  let srv;
  try {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'usr_starter_1', email: 'starter@test.example', role: 'user', plan: 'starter' };
      next();
    });

    const fakeOrchestrator = {
      activeSessions: new Map(),
      startSweep: async (opts) => ({ sessionId: `cs_${Date.now()}`, cityName: opts.location, totalZones: 12 }),
      stopSweep: () => ({ ok: true })
    };

    registerShareRoutes(app, { requireAuth: (req, res, next) => req.user ? next() : res.sendStatus(401) });
    registerSiteConfigRoutes(app, { requireAdmin: (_req, _res, next) => next() });
    registerDeveloperApiRoutes(app, {
      orchestrator: fakeOrchestrator,
      store,
      geo,
      suggestFn: async ({ q, country }) => ({ query: q, country, suggestions: [] })
    });

    srv = http.createServer(app);
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${srv.address().port}`;

    // 1. Starter self-serve key is capped at 2 sandbox API scrapes
    const keyRes = await fetch(`${base}/api/workspace/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Starter Sandbox Key', editionScope: 'both' })
    }).then((r) => r.json());
    assert.strictEqual(keyRes.ok, true);
    assert.strictEqual(keyRes.record.apiTier, 'sandbox');
    assert.strictEqual(keyRes.record.scrapeCreditsRemaining, 2);

    const apiHdrs = { 'x-api-key': keyRes.rawKey, 'Content-Type': 'application/json' };

    // 2. Master API labels & strict territories promote parent County cleanly
    const lbls = await fetch(`${base}/api/v1/master/labels?country=US`, { headers: apiHdrs }).then((r) => r.json());
    assert.strictEqual(lbls.ok, true);
    assert.ok(/County/i.test(lbls.labels.level2));

    const terr = await fetch(`${base}/api/v1/master/territories?q=austin&country=US`, { headers: apiHdrs }).then((r) => r.json());
    assert.strictEqual(terr.ok, true);
    assert.ok(terr.territories.some((t) => /Travis County/i.test(t.name)));

    // 3. Bare city submitted to /api/v1/master/search is rejected (400) and consumes 0 credits
    const badMaster = await fetch(`${base}/api/v1/master/search`, {
      method: 'POST',
      headers: apiHdrs,
      body: JSON.stringify({ query: 'dentists', location: 'Austin', country: 'US' })
    });
    assert.strictEqual(badMaster.status, 400);
    const badMasterJson = await badMaster.json();
    assert.strictEqual(badMasterJson.code, 'CITY_NOT_ALLOWED_IN_MASTER');

    const healthBefore = await fetch(`${base}/api/v1/health`, { headers: apiHdrs }).then((r) => r.json());
    assert.strictEqual(healthBefore.scrapeCreditsRemaining, 2, 'Failed Master city validation must consume zero credits');

    // 4. Consume 2 Client API scrapes -> 3rd attempt blocked with HTTP 402
    const s1 = await fetch(`${base}/api/v1/search`, {
      method: 'POST',
      headers: apiHdrs,
      body: JSON.stringify({ query: 'paint store', city: 'Chilakaluripet', country: 'IN' })
    });
    assert.strictEqual(s1.status, 202);
    const s2 = await fetch(`${base}/api/v1/search`, {
      method: 'POST',
      headers: apiHdrs,
      body: JSON.stringify({ query: 'clinics', city: 'Guntur', country: 'IN' })
    });
    assert.strictEqual(s2.status, 202);
    const s3 = await fetch(`${base}/api/v1/search`, {
      method: 'POST',
      headers: apiHdrs,
      body: JSON.stringify({ query: 'builders', city: 'Vijayawada', country: 'IN' })
    });
    assert.strictEqual(s3.status, 402, '3rd scrape on 2-credit sandbox key must return HTTP 402');

    // 5. Contacts Share Security: no ?passcode= in URLs, POST unlock -> ?et=, brute force lockout (429), CSV injection safe
    const created = await fetch(`${base}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Private Test List',
        city: 'Guntur District',
        country: 'IN',
        passcode: '9876',
        recipientEmails: ['guest@test.example'],
        leads: [{ id: 'l1', name: '=CMD|"/C calc"!A0', phone: '+91 98480 00001', city: 'Guntur' }]
      })
    }).then((r) => r.json());
    assert.strictEqual(created.ok, true);
    const tok = created.share.token;

    // 5 wrong guesses -> 6th attempt returns 429 lockout
    for (let i = 0; i < 5; i += 1) {
      const badPin = await fetch(`${base}/api/public/shares/${tok}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: `000${i}` })
      });
      assert.strictEqual(badPin.status, 401);
    }
    const lockedOut = await fetch(`${base}/api/public/shares/${tok}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '9876' })
    });
    assert.strictEqual(lockedOut.status, 429, '5 failed attempts must enforce brute-force cooldown');

    // Create a second locked share for clean unlock + ?et= CSV test (testing formula guard & zero passcode leak)
    const created2 = await fetch(`${base}/api/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Private Formula Check',
        city: 'Guntur District',
        country: 'IN',
        passcode: '5544',
        recipientEmails: ['guest@test.example'],
        leads: [{ id: 'l2', name: '=HYPERLINK("http://evil")', phone: '+91 98480 00002', city: 'Guntur' }]
      })
    }).then((r) => r.json());
    const tok2 = created2.share.token;

    const unlockOk = await fetch(`${base}/api/public/shares/${tok2}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '5544' })
    });
    assert.strictEqual(unlockOk.status, 200);
    assert.match(String(unlockOk.headers.get('x-robots-tag') || ''), /noindex/i);
    const unlockJson = await unlockOk.json();
    assert.ok(!unlockJson.share.csvUrl.includes('5544'), 'Plaintext passcode must NEVER appear in csvUrl');
    assert.ok(unlockJson.share.csvUrl.includes('et='), 'csvUrl must use short-lived signed et token');

    const etParam = encodeURIComponent(unlockJson.exportToken);
    const csvRes = await fetch(`${base}/api/public/shares/${tok2}/export?format=csv&et=${etParam}`);
    assert.strictEqual(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("'=HYPERLINK"), 'CSV export must neutralize leading formula characters');

    console.log('[developer_api_metering_and_share_security.test.js] ALL ASSERTIONS PASSED');
  } finally {
    if (srv) await new Promise((resolve) => srv.close(resolve));
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
