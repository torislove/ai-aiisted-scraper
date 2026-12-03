'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-audit-remediation-'));
process.env.STORAGE_ROOT = TMP_ROOT;

const assert = require('assert');
const crypto = require('crypto');
const http = require('http');

const auth = require('../server/src/auth');
const security = require('../server/src/middleware/security');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const searchSuggest = require('../server/src/services/searchSuggest');
const store = require('../server/src/store');
const { scrapeSovereignRegistries } = require('../server/src/engines/registries');
const { REGISTRY_DOMAINS_BY_COUNTRY } = require('../server/src/engines/registries/intlPractitionerEngine');
const app = require('../server/server');

async function httpRequest(server, method, path, { headers = {}, body = null } = {}) {
  const addr = server.address();
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: addr.port,
      path,
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, json: JSON.parse(data) });
        } catch (_) {
          resolve({ status: res.statusCode, headers: res.headers, text: data });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runAuditRemediationTests() {
  console.log('🧪 Running Full Audit & Connectivity Verification Suite...');

  // 1. Security: CORS origin validation
  assert.strictEqual(security.isOriginAllowed('http://localhost:5173'), true);
  assert.strictEqual(security.isOriginAllowed('http://127.0.0.1:5175'), true);
  assert.strictEqual(security.isOriginAllowed('https://evil-attacker.example.com'), false);
  console.log('1. CORS origin allowlist verified.');

  // 2. Security: Forged Firebase JWT rejection
  const fakePayload = Buffer.from(JSON.stringify({ email: 'admin@scraper.co.in', email_verified: true, aud: 'scraper-37c72' })).toString('base64url');
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'nonexistent' })).toString('base64url');
  const forgedToken = `${fakeHeader}.${fakePayload}.${Buffer.from('forgedsig').toString('base64url')}`;
  await assert.rejects(
    () => auth.loginWithFirebase({ idToken: forgedToken }),
    /expired|issuer|signature|Unknown|Malformed/i,
    'Forged Firebase JWT must be rejected cryptographically'
  );
  console.log('2. Forged Firebase token rejected cleanly.');

  // 3. Security: Auth login, backward-compatible upgrade & token revocation
  const loginRes = auth.login({ email: 'admin@scraper.co.in', password: process.env.ADMIN_PASSWORD || 'admin123' });
  assert.strictEqual(loginRes.success, true);
  assert.ok(loginRes.token && loginRes.user.role === 'admin');
  assert.ok(auth.verifyToken(loginRes.token), 'Issued token must verify');
  console.log('3. Admin auth & token issuance verified.');

  // 4. Search & NLP: State-code isolation and multi-word state support
  const paIntent = normalizeScrapeIntent({ query: 'pa system in hyderabad', country: 'IN' });
  assert.strictEqual(paIntent.country, 'IN', 'Lowercase "pa" in "pa system" must NOT flip country to US');
  assert.ok(paIntent.query.toLowerCase().includes('pa'), 'Must preserve "pa" token in query');

  const coIntent = normalizeScrapeIntent({ query: 'co working spaces in mumbai', country: 'IN' });
  assert.strictEqual(coIntent.country, 'IN', 'Lowercase "co" in "co working" must NOT flip country to US');

  const usIntent = normalizeScrapeIntent({ query: 'dentists | Dallas, TX', country: 'IN' });
  assert.strictEqual(usIntent.country, 'US');
  assert.strictEqual(usIntent.location, 'Dallas');

  const nmIntent = normalizeScrapeIntent({ query: 'doctors in New Mexico', country: 'IN' });
  assert.strictEqual(nmIntent.country, 'US');

  const suggestClean = await searchSuggest.suggest({ q: 'diagnostic in hyderabad', country: 'IN' });
  assert.strictEqual(suggestClean.detectedCountryMismatch, null, 'No spurious country switch on substring match');
  console.log('4. Search intent parity & state false-positive guards verified.');

  // 5. International Practitioner Registry (GB/AU/AE) coverage
  assert.ok(REGISTRY_DOMAINS_BY_COUNTRY.GB?.length >= 2);
  assert.ok(REGISTRY_DOMAINS_BY_COUNTRY.AU?.length >= 2);
  assert.ok(REGISTRY_DOMAINS_BY_COUNTRY.AE?.length >= 2);
  assert.strictEqual(typeof scrapeSovereignRegistries, 'function');
  console.log('5. GB/AU/AE individual practitioner registries verified.');

  // 6. Store cityIndex fast cache lookup
  const cachedHyb = store.findExistingLeadsForSearch({ city: 'Hyderabad', query: 'hospitals' });
  assert.ok(Array.isArray(cachedHyb));
  console.log(`6. Store cityIndex search lookup verified (${cachedHyb.length} Hyderabad matches).`);

  // 7. HTTP API Integration & Connectivity Checks (on isolated ephemeral port)
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // 7a. Security headers & fail-closed requireAdmin
    const unauthAdmin = await httpRequest(server, 'GET', '/api/admin/overview');
    assert.strictEqual(unauthAdmin.status, 401, 'Admin route must fail closed with 401 when unauthenticated');
    assert.strictEqual(unauthAdmin.headers['x-content-options'] || unauthAdmin.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(unauthAdmin.headers['x-frame-options'], 'DENY');

    // 7b. Authenticated Admin routes + Data Vault Lead Shaping contract
    const authHdr = { Authorization: `Bearer ${loginRes.token}` };
    const overview = await httpRequest(server, 'GET', '/api/admin/overview', { headers: authHdr });
    assert.strictEqual(overview.status, 200);
    assert.strictEqual(overview.json.ok, true);

    const vaultLeads = await httpRequest(server, 'GET', '/api/admin/data/leads?limit=5&sort=quality', { headers: authHdr });
    assert.strictEqual(vaultLeads.status, 200);
    assert.strictEqual(vaultLeads.json.ok, true);
    if (vaultLeads.json.leads.length > 0) {
      const sample = vaultLeads.json.leads[0];
      assert.ok('family' in sample, 'Shaped lead must include family');
      assert.ok('scraperSource' in sample, 'Shaped lead must include scraperSource');
      assert.ok('subVector' in sample, 'Shaped lead must include subVector');
      assert.ok('hasWhatsApp' in sample, 'Shaped lead must include hasWhatsApp');
      assert.ok('qualityScore' in sample, 'Shaped lead must include qualityScore');
    }

    // 7c. Destructive vault reset requires explicit confirmation string
    const blockedReset = await httpRequest(server, 'POST', '/api/admin/data/reset-leads', { headers: authHdr, body: {} });
    assert.strictEqual(blockedReset.status, 400);

    // 7d. Master deep-enrich-batch vendorIds contract
    const batchRes = await httpRequest(server, 'POST', '/api/leads/deep-enrich-batch', { body: { vendorIds: [] } });
    assert.strictEqual(batchRes.status, 200);
    assert.strictEqual(batchRes.json.ok, true);

    // 7e. Scrape resume route exists (no 404 HTML)
    const resumeMissing = await httpRequest(server, 'POST', '/api/scrape/resume', { body: { sessionId: 'nonexistent_id' } });
    assert.strictEqual(resumeMissing.status, 404);
    assert.strictEqual(resumeMissing.json.ok, false);

    // 7f. Admin password change rotates token & updates session cookie
    const cpRes = await httpRequest(server, 'POST', '/api/auth/change-password', {
      headers: authHdr,
      body: { currentPassword: process.env.ADMIN_PASSWORD || 'admin123', newPassword: 'Scraper@NewPass123' }
    });
    assert.strictEqual(cpRes.status, 200);
    assert.strictEqual(cpRes.json.success, true);
    assert.ok(cpRes.json.token && cpRes.json.token !== loginRes.token, 'Change-password must rotate token');
    assert.ok(cpRes.headers['set-cookie'], 'Change-password must refresh session cookie');
    const rotatedHdr = { Authorization: `Bearer ${cpRes.json.token}` };

    // 7g. Logout revokes bearer token
    const logoutRes = await httpRequest(server, 'POST', '/api/auth/logout', { headers: rotatedHdr });
    assert.strictEqual(logoutRes.status, 200);
    const meAfterLogout = await httpRequest(server, 'GET', '/api/auth/me', { headers: rotatedHdr });
    assert.strictEqual(meAfterLogout.status, 401, 'Revoked token must be rejected immediately');

    console.log('7. Live Express HTTP security & connectivity checks passed.');
  } finally {
    await new Promise((r) => server.close(r));
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }

  console.log('🎉 ALL AUDIT REMEDIATION TESTS PASSED (100%)');
}

runAuditRemediationTests().catch((err) => {
  console.error('❌ Audit Remediation Test Failed:', err);
  process.exit(1);
});
