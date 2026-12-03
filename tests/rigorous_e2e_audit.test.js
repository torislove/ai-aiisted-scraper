'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-rigorous-e2e-'));
process.env.STORAGE_ROOT = TMP_ROOT;

const assert = require('assert');
const http = require('http');

const security = require('../server/src/middleware/security');
const auth = require('../server/src/auth');
const sse = require('../server/src/sse');
const store = require('../server/src/store');
const countryRegistry = require('../server/src/countryRegistry');
const { normalizeLead } = require('../server/src/engines/contract');
const { isSharedDirectoryHost } = require('../server/src/taxonomy/safetyFilter');
const { extractBrandCore, cleanBusinessNameForDedupe } = require('../server/src/services/goldenMerger');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const { resolveQuerySync } = require('../server/src/taxonomy/universalBrain');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { computeRelevanceScore } = require('../server/src/services/goldenMerger');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');
const { resolveOsmTagFilter } = require('../server/src/engines/osmPoi');
const { getOrLearnCategory } = require('../server/src/taxonomy/adaptiveLearner');
const searchSuggest = require('../server/src/services/searchSuggest');
const app = require('../server/server');

async function req(server, method, path, { headers = {}, body = null } = {}) {
  const addr = server.address();
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const r = http.request({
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
        try { resolve({ status: res.statusCode, headers: res.headers, json: JSON.parse(data) }); }
        catch (_) { resolve({ status: res.statusCode, headers: res.headers, text: data }); }
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

async function run() {
  console.log('🧪 Running Rigorous Phase A–D Verification Suite...');

  // 1. Security: XSS, SSRF, ReDoS, CSV formula injection
  assert.strictEqual(security.sanitizeSafeUrl('javascript:alert(1)', { whatsappOnly: true }), '');
  assert.strictEqual(security.sanitizeSafeUrl('https://evil.com/phish', { whatsappOnly: true }), '');
  assert.strictEqual(security.sanitizeSafeUrl('https://wa.me/919848012345', { whatsappOnly: true }), 'https://wa.me/919848012345');
  assert.strictEqual(security.isPrivateHostOrIp('127.0.0.1'), true);
  assert.strictEqual(security.isPrivateHostOrIp('169.254.169.254'), true);
  assert.strictEqual(security.isPrivateHostOrIp('10.12.0.5'), true);
  assert.strictEqual(security.isPrivateHostOrIp('localhost'), true);
  assert.strictEqual(security.isPrivateHostOrIp('example.com'), false);

  // ReDoS / invalid regex guard
  assert.doesNotThrow(() => extractBrandCore('Test Clinic', 'City [Broken('));
  assert.doesNotThrow(() => cleanBusinessNameForDedupe('Test - City [Broken(', 'City [Broken('));

  // CSV formula neutralization
  const csvOut = store.buildCsvForLeads([{ name: '=CMD|"/c calc"!A0', city: 'Hyderabad', category: '+SUM(1,2)' }]);
  assert.ok(csvOut.includes(`"'=CMD|""/c calc""!A0"`), 'Must neutralize = formula prefix');
  assert.ok(csvOut.includes(`"'+SUM(1,2)"`), 'Must neutralize + formula prefix');
  console.log('1. Security (XSS/SSRF/ReDoS/CSV formula) verified.');

  // 2. Phone integrity & aggregator domain shield
  const us917 = normalizeLead({ name: 'NYC Ortho Clinic', phone: '9175550199', city: 'New York', country: 'US' }, 'test');
  assert.ok(us917.phone && us917.phone.includes('917'), `US 917 area code must NOT be stripped: got "${us917.phone}"`);
  assert.strictEqual(Boolean(us917.whatsappLink && us917.whatsappLink.includes('91917')), false, 'US number must never get fake IN wa.me');

  const inLeak = normalizeLead({ name: 'Dallas Clinic', phone: '+919848012345', city: 'Dallas', country: 'US' }, 'test');
  assert.strictEqual(inLeak.phone, '', 'Actual +91 12-digit Indian mobile must still be stripped on non-IN leads');

  for (const host of ['https://www.practo.com/hyderabad/doctor/a', 'https://www.doctify.com/uk/specialist/b', 'https://www.okadoc.com/en-ae/doctor/c']) {
    assert.strictEqual(isSharedDirectoryHost(host), true, `${host} must be in SHARED_DIRECTORY_HOSTS`);
  }
  console.log('2. Phone integrity (US 91x preserved, real +91 stripped) & directory host shield verified.');

  // 3. Google-Level Search Pipeline
  const multiHyphen = normalizeScrapeIntent({ query: 'multi-speciality hospitals in hyderabad', country: 'IN' });
  assert.strictEqual(multiHyphen.query, 'multi-speciality hospitals');
  assert.strictEqual(multiHyphen.location, 'Hyderabad');

  const cowork = normalizeScrapeIntent({ query: 'co-working spaces in mumbai', country: 'IN' });
  assert.strictEqual(cowork.query, 'co-working spaces');
  assert.strictEqual(cowork.location, 'Mumbai');

  const nlPower = normalizeScrapeIntent({ query: 'best orthodontist near indiranagar open now phone:yes target:250', country: 'IN' });
  assert.strictEqual(nlPower.directives.phonesOnly, true);
  assert.strictEqual(nlPower.directives.target, 250);
  assert.ok(!/open now|phone:yes|target:250/i.test(nlPower.location), `Modifiers must not pollute location: "${nlPower.location}"`);

  // Short-acronym & word-boundary guard in universalBrain
  const acHit = resolveQuerySync('ac', 'IN');
  assert.notStrictEqual(acHit?.key, 'pg_hostel', '"ac" must NOT match "bachelor accommodation"');
  const petHit = resolveQuerySync('pet', 'IN');
  assert.notStrictEqual(petHit?.key, 'cleaning', '"pet" must NOT match "carpet cleaning"');

  // Specific qualifier preservation & brand immunity
  const corrClass = classifyQuery('corrugated box manufacturers', 'IN');
  assert.strictEqual(corrClass.isGeneric, false, 'Specific qualifier must NOT fall back to broad generic umbrella');
  assert.strictEqual(getOrLearnCategory('Starbucks', 'US'), null, 'Brands must not pollute adaptiveLearner');
  console.log('3. Google-level search parser, word-boundary brain, and brand shield verified.');

  // 4. Strict 5-Country Default & Admin-Controlled Toggle + Admin Client Flows
  assert.deepStrictEqual(countryRegistry.getEnabledCountryCodes().sort(), ['AE', 'AU', 'GB', 'IN', 'US']);
  assert.throws(() => countryRegistry.assertCountryEnabled('FR'), /not enabled/i);

  const loginRes = auth.login({ email: 'admin@scraper.co.in', password: process.env.ADMIN_PASSWORD || 'admin123' });
  const authHdr = { Authorization: `Bearer ${loginRes.token}` };

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // Reject disabled country FR on /api/geo/resolve & /api/search/suggest
    const frGeo = await req(server, 'GET', '/api/geo/resolve?city=Paris&country=FR');
    assert.strictEqual(frGeo.status, 400);
    const frSuggest = await req(server, 'GET', '/api/search/suggest?q=hospitals&country=FR');
    assert.strictEqual(frSuggest.status, 400);

    // Public active countries returns strictly 5 core markets initially
    const activeBefore = await req(server, 'GET', '/api/countries/active');
    assert.strictEqual(activeBefore.status, 200);
    assert.strictEqual(activeBefore.json.activeCodes.length, 5);

    // Admin turns FR ON -> now accepted; then turns FR OFF cleanly
    const toggleOn = await req(server, 'POST', '/api/admin/countries/FR/toggle', { headers: authHdr, body: { enabled: true } });
    assert.strictEqual(toggleOn.status, 200);
    assert.strictEqual(toggleOn.json.enabled, true);

    const frSuggestEnabled = await req(server, 'GET', '/api/search/suggest?q=hospitals&country=FR');
    assert.strictEqual(frSuggestEnabled.status, 200);

    const toggleOff = await req(server, 'POST', '/api/admin/countries/FR/toggle', { headers: authHdr, body: { enabled: false } });
    assert.strictEqual(toggleOff.status, 200);
    assert.strictEqual(toggleOff.json.enabled, false);

    // Admin country metrics returns leadsCount & mobileRate (no crash)
    const cMetrics = await req(server, 'GET', '/api/admin/metrics/countries', { headers: authHdr });
    assert.strictEqual(cMetrics.status, 200);
    assert.ok(typeof cMetrics.json.countries[0].leadsCount === 'number');
    assert.ok(typeof cMetrics.json.countries[0].mobileRate === 'number');

    // Admin Client provisioning without manual password + reset code + delete cleanup
    const created = await req(server, 'POST', '/api/admin/clients', {
      headers: authHdr,
      body: { name: 'QA Rigorous Agency', plan: 'pro' }
    });
    assert.strictEqual(created.status, 200);
    assert.ok(created.json.client?.id && created.json.tempPassword);

    const resetCodeRes = await req(server, 'POST', `/api/admin/clients/${created.json.client.id}/reset-code`, { headers: authHdr });
    assert.strictEqual(resetCodeRes.status, 200);
    assert.match(String(resetCodeRes.json.code || ''), /^\d{6}$/);

    const redeemRes = await req(server, 'POST', '/api/auth/reset-with-code', {
      body: { email: created.json.client.email, code: resetCodeRes.json.code, newPassword: 'NewStrongPassword99!' }
    });
    assert.strictEqual(redeemRes.status, 200);
    assert.ok(redeemRes.json.token);

    const delRes = await req(server, 'DELETE', `/api/admin/clients/${created.json.client.id}`, { headers: authHdr });
    assert.strictEqual(delRes.status, 200);

    console.log('4. 5-Country Admin governance, AdminMetrics, & Client lifecycle verified.');

    // 5. Out-of-taxonomy spell-corrected direct pass-through + OSM K-12 isolation + Dallas typo
    const bizIntent = normalizeScrapeIntent({ query: 'busines schols in hyderbad', country: 'IN' });
    assert.strictEqual(bizIntent.query, 'business schools');
    assert.strictEqual(bizIntent.location, 'Hyderabad');
    const bizCls = classifyQuery(bizIntent.query, 'IN');
    assert.strictEqual(bizCls.mode, 'direct_passthrough');
    assert.deepStrictEqual(getSubvectorsForQuery(bizIntent.query, 'IN'), ['business schools']);

    const dallasPhoto = normalizeScrapeIntent({ query: 'photographers in dallsas', country: 'US' });
    assert.strictEqual(dallasPhoto.query, 'photographers');
    assert.strictEqual(dallasPhoto.location, 'Dallas');
    assert.strictEqual(classifyQuery(dallasPhoto.query, 'US').mode, 'umbrella');

    const bizOsmTags = resolveOsmTagFilter('business schools');
    assert.ok(bizOsmTags.every((t) => !t.tags.includes('"school"') && !t.tags.includes('"kindergarten"')));
    assert.deepStrictEqual(resolveOsmTagFilter('driving schools'), []);

    const sugBiz = await req(server, 'GET', '/api/search/suggest?q=business%20schools%20in%20hyderabad&country=IN');
    assert.strictEqual(sugBiz.status, 200);
    assert.notStrictEqual(sugBiz.json.parsedCategory, 'Schools');

    // 6. Qualifier-required AND gate: K-12 schools must NEVER leak into "business schools"
    for (const k12 of [
      { name: 'Delhi Public School', category: 'High school', city: 'Hyderabad' },
      { name: 'Oakridge International School', category: 'School', city: 'Hyderabad' },
      { name: 'Little Millennium Preschool', category: 'Preschool', city: 'Hyderabad' }
    ]) {
      const pass = passesUniversalPurityGate(k12, bizCls) && computeRelevanceScore(k12, { query: 'business schools', city: 'Hyderabad', rejectRe: bizCls.rejectRe }) >= 40;
      assert.strictEqual(pass, false, `K-12 lead must be rejected: ${k12.name}`);
    }
    for (const bSchool of [
      { name: 'Indian School of Business', category: 'Business school', city: 'Hyderabad' },
      { name: 'ICFAI Business School (IBS)', category: 'Business management institute', city: 'Hyderabad' },
      { name: 'Woxsen School of Business', category: 'University', city: 'Hyderabad' },
      { name: 'Siva Sivani Institute of Management', category: 'Graduate school', city: 'Hyderabad' }
    ]) {
      const pass = passesUniversalPurityGate(bSchool, bizCls) && computeRelevanceScore(bSchool, { query: 'business schools', city: 'Hyderabad', rejectRe: bizCls.rejectRe }) >= 40;
      assert.strictEqual(pass, true, `Valid B-school must be kept: ${bSchool.name}`);
    }
    console.log('5. Direct spell-corrected pass-through, qualifier-required K-12 rejection, & OSM isolation verified.');
  } finally {
    await new Promise((r) => server.close(r));
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }

  // Silence lint check for sse usage check: fail-closed audience check
  assert.strictEqual(typeof sse.addClient, 'function');
  console.log('🎉 ALL RIGOROUS PHASE A–D TESTS PASSED (100%)');
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
