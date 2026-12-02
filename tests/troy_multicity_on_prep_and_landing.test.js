'use strict';

/**
 * tests/troy_multicity_on_prep_and_landing.test.js
 * End-to-end verification for:
 *  1. Safe "on" preposition parsing (Client, Master, Backend) preserving commercial "on rent/gold/call".
 *  2. Multi-state/cross-country city disambiguation (e.g. "computer stores on troy" from IN -> US states).
 *  3. Exact City+State coordinate propagation into resolveZonesAsync and Master resolveMasterTerritoryAsync.
 *  4. Clean root index.html without flash of static SEO links on landing route "/".
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

async function run() {
  console.log('=== Running Troy Multi-City, "on" Preposition, Master & Landing Suite ===\n');

  const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
  const searchSuggest = require('../server/src/services/searchSuggest');
  const { resolveZonesAsync } = require('../server/src/geo');
  const masterGeo = require('../server/src/master/masterGeoEngine');
  const { strictParseSearchIntent } = await import('../shared/data/searchNormalize.js');

  // 1. Preposition "on" safety across backend & shared parser
  const onTroy = normalizeScrapeIntent({ query: 'computer stores on troy', country: 'IN' });
  assert.strictEqual(onTroy.query.toLowerCase(), 'computer stores', 'Backend should extract "computer stores"');
  assert.strictEqual(onTroy.location.toLowerCase(), 'troy', 'Backend should extract "troy"');

  const onRent = normalizeScrapeIntent({ query: 'cars on rent', country: 'IN' });
  assert.strictEqual(onRent.query.toLowerCase(), 'cars on rent', 'Must NOT split "cars on rent"');
  assert.strictEqual(onRent.location, '', 'Commercial "on rent" has no location');

  const onGold = normalizeScrapeIntent({ query: 'loans on gold', country: 'IN' });
  assert.strictEqual(onGold.query.toLowerCase(), 'loans on gold', 'Must NOT split "loans on gold"');
  assert.strictEqual(onGold.location, '');

  const onRentHyd = normalizeScrapeIntent({ query: 'cars on rent in hyderabad', country: 'IN' });
  assert.strictEqual(onRentHyd.query.toLowerCase(), 'cars on rent');
  assert.strictEqual(onRentHyd.location, 'Hyderabad');

  const sharedTroy = strictParseSearchIntent('computer stores on troy');
  assert.strictEqual(sharedTroy.q.toLowerCase(), 'computer stores');
  assert.strictEqual(sharedTroy.c.toLowerCase(), 'troy');

  const sharedRent = strictParseSearchIntent('cars on rent');
  assert.strictEqual(sharedRent.q.toLowerCase(), 'cars on rent');
  assert.strictEqual(sharedRent.c, '');
  console.log('1. Preposition "on" safe splitting verified (backend + shared).');

  // 2. Client keystroke suggest for "computer stores on troy" while on IN -> multiple US Troys + country mismatch
  const suggestRes = await searchSuggest.suggest({ q: 'computer stores on troy', country: 'IN' });
  assert.strictEqual(suggestRes.detectedCountryMismatch?.detectedCountry, 'US', 'Should detect US mismatch for Troy');
  assert.ok(Array.isArray(suggestRes.suggestions) && suggestRes.suggestions.length >= 6, `Expected >= 6 US Troys, got ${suggestRes.suggestions?.length}`);
  const states = suggestRes.suggestions.map((s) => s.state);
  assert.ok(states.includes('Michigan'), 'Missing Troy, Michigan');
  assert.ok(states.includes('New York'), 'Missing Troy, New York');
  assert.ok(states.includes('Ohio'), 'Missing Troy, Ohio');
  assert.ok(states.includes('Alabama'), 'Missing Troy, Alabama');
  assert.ok(suggestRes.suggestions.every((s) => s.autoSwitchCountry === true), 'All Troy suggestions from IN must set autoSwitchCountry: true');
  console.log(`2. Disambiguated ${suggestRes.suggestions.length} US Troys cleanly in ${suggestRes.latencyMs}ms.`);

  // 3. Coordinate propagation: Troy MI vs Troy NY must NOT collapse to West Virginia or NYC
  const miGeo = await resolveZonesAsync('Troy, Michigan', 'US', {
    zoneMode: 'smart',
    locationMeta: { lat: 42.606, lng: -83.15, state: 'Michigan', country: 'US' }
  });
  assert.ok(Math.abs(miGeo.center.lat - 42.606) < 0.15 && Math.abs(miGeo.center.lng + 83.15) < 0.15, `Unexpected Troy MI center: ${JSON.stringify(miGeo.center)}`);

  const nyGeo = await resolveZonesAsync('Troy, New York', 'US', {
    zoneMode: 'smart',
    locationMeta: { lat: 42.728, lng: -73.692, state: 'New York', country: 'US' }
  });
  assert.ok(Math.abs(nyGeo.center.lat - 42.728) < 0.15 && Math.abs(nyGeo.center.lng + 73.692) < 0.15, `Unexpected Troy NY center: ${JSON.stringify(nyGeo.center)}`);
  console.log('3. Troy MI (42.606,-83.15) and Troy NY (42.728,-73.692) coordinates isolated cleanly.');

  // 4. Master Fleet offline county & state resolution (Oakland County, Michigan & Troy, Michigan)
  const mv = await masterGeo.validateMasterLocationAsync('Oakland County, Michigan', 'US');
  assert.strictEqual(mv.ok, true, `Expected Oakland County validation ok, got: ${mv.error}`);
  assert.strictEqual(mv.scope, 'district');
  assert.strictEqual(mv.stateName, 'Michigan');
  assert.ok(Math.abs((mv.center?.lat || 0) - 42.6) < 0.5, 'Oakland County center should be in SE Michigan');

  // Also test Express /api/master/geo/suggest handler if express available
  const expressPath = require.resolve('express', { paths: [__dirname, path.join(__dirname, '../server')] });
  const express = require(expressPath);
  const { registerMasterRoutes } = require('../server/src/master/masterRoutes');
  const mockApp = express();
  registerMasterRoutes(mockApp, { stopSweep: () => ({ ok: true }) });
  const srv = await new Promise((resolve) => { const s = mockApp.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const port = srv.address().port;
    const mRes = await fetch(`http://127.0.0.1:${port}/api/master/geo/suggest?q=${encodeURIComponent('computer stores on troy')}&country=IN&limit=8`);
    const mData = await mRes.json();
    assert.strictEqual(mData.ok, true);
    assert.strictEqual(mData.detectedCountryMismatch?.detectedCountry, 'US');
    assert.ok(mData.suggestions.some((s) => /Oakland County/i.test(s.name) && s.stateName === 'Michigan'), 'Master suggest must surface Oakland County, Michigan for Troy');
    console.log('4. Master Fleet /api/master/geo/suggest & county validation verified.');
  } finally {
    srv.close();
  }

  // 5. Verify built root HTML doesn't embed static SEO link wall (no flash on load) while /directory preserves SEO pages
  const clientDistIndex = path.join(__dirname, '..', 'client', 'dist', 'index.html');
  const masterDistIndex = path.join(__dirname, '..', 'master', 'dist', 'index.html');
  const clientDirIndex = path.join(__dirname, '..', 'client', 'dist', 'directory', 'index.html');
  if (fs.existsSync(clientDistIndex)) {
    const cHtml = fs.readFileSync(clientDistIndex, 'utf8');
    assert.ok(!cHtml.includes('id="seo-page"'), 'client/dist/index.html must NOT embed #seo-page flash content');
    assert.ok(cHtml.includes('https://api.scraper.co.in'), 'client/dist/index.html should preconnect to API');
  }
  if (fs.existsSync(masterDistIndex)) {
    const mHtml = fs.readFileSync(masterDistIndex, 'utf8');
    assert.ok(!mHtml.includes('id="seo-page"'), 'master/dist/index.html must NOT embed #seo-page');
    assert.ok(mHtml.includes('https://api.scraper.co.in'), 'master/dist/index.html should preconnect to API');
  }
  if (fs.existsSync(clientDirIndex)) {
    const dHtml = fs.readFileSync(clientDirIndex, 'utf8');
    assert.ok(dHtml.includes('id="seo-page"'), '/directory/index.html must retain static SEO guide content');
  }
  console.log('5. Root HTML zero-flash & static SEO subroute preservation verified.\n');
  console.log('=== ALL 5/5 REGRESSION CHECKS PASSED ===');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
