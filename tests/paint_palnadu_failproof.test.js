'use strict';

/**
 * tests/paint_palnadu_failproof.test.js
 * End-to-end regression suite for:
 *  - Typos ("oaint store in chilakluripet", "chilakluriper", "chilaklutipet", "paalnadu")
 *  - AP 2022 District Reorg (Chilakaluripet / Narasaraopet / Sattenapalle -> Palnadu District)
 *  - Non-hijack 11-country Search Suggestions (Toronto CA, Berlin DE)
 *  - Leaf vs Umbrella ("Paint Stores & Asian Paints Dealers" stays single leaf; "paint store" expands)
 *  - Florists vs Clothing ("Florists & Fresh Flower Boutiques" -> florist_flower_products)
 *  - Zero "in this locality" suffix & zero false UNIVERSAL_MISMATCH_RE suppression on Bakery/Salon/Vet
 *  - Guntur Paintings store / Home goods store / Store purity acceptance + outer bounds
 *  - No stale historical subcategory cache reuse across searches (store, vaultPrePump, adaptiveLearner)
 *  - No fetch-failed :8089 crashes across countries + all missing OSM categories wired
 */

const assert = require('assert');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const { strictParseSearchIntent } = require('../shared/data/searchNormalize');
const { suggest } = require('../server/src/services/searchSuggest');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');
const { computeRelevanceScore } = require('../server/src/services/goldenMerger');
const { isWithinCityBounds, KNOWN_CITIES, resolveZones } = require('../server/src/geo');
const { MASTER_ADMIN_PACK } = require('../server/src/master/adminRegistry');
const { resolveOsmTagFilter } = require('../server/src/engines/osmPoi');
const { getEngineHealth } = require('../server/src/services/engineHealth');
const { expandJdKeywords, resolveParentHubs } = require('../server/src/engines/justdial');
const { parseIndiaMartCards } = require('../server/src/engines/directories/indiaMart');
const { parseDdgLiteCards, cardsToLeads } = require('../server/src/engines/serp');
const store = require('../server/src/store');
const { pumpMatchingVaultLeads } = require('../server/src/services/vaultPrePump');
const { resolveCityBoundary } = require('../server/src/geo/osmPolygon');

async function run() {
  console.log('🧪 Running Fail-Proof Typos, Palnadu, Purity, Cache-Free & Engine Suite...');

  // 1. Typo & district normalization (backend + shared parity)
  const oaint = normalizeScrapeIntent('oaint store in chilakluripet');
  assert.strictEqual(oaint.query, 'paint store');
  assert.strictEqual(oaint.location, 'Chilakaluripet');

  const sharedOaint = strictParseSearchIntent('oaint store in chilakluriper');
  assert.strictEqual(sharedOaint.q, 'paint store');
  assert.strictEqual(sharedOaint.c, 'Chilakaluripet');

  const paal = normalizeScrapeIntent('paint shops in paalnadu');
  assert.strictEqual(paal.location, 'Palnadu District');

  // 2. Chilakaluripet -> Palnadu District (geo & masterRegistry)
  assert.strictEqual(KNOWN_CITIES.chilakaluripet.district, 'Palnadu District');
  assert.ok(MASTER_ADMIN_PACK.IN.districts['palnadu district'], 'Palnadu District must exist in MASTER_ADMIN_PACK');
  assert.ok(MASTER_ADMIN_PACK.IN.districts['palnadu district'].towns.includes('Chilakaluripet'));
  assert.ok(!MASTER_ADMIN_PACK.IN.districts['guntur district'].towns.includes('Chilakaluripet'));

  // 3. Search Suggestions: Chilakaluripet -> Palnadu, bare Paalnadu, Toronto CA, Berlin DE
  const suggChlk = await suggest({ q: 'oaint store in chilakluripet', country: 'IN' });
  assert.ok(suggChlk.suggestions.some((s) => s.district === 'Palnadu District'), 'Chilakaluripet suggestion must show Palnadu District');

  const suggPaal = await suggest({ q: 'paalnadu', country: 'IN' });
  assert.ok(suggPaal.suggestions.some((s) => /Palnadu District/i.test(s.text)), 'Bare typo "paalnadu" must resolve Palnadu District');

  const suggToronto = await suggest({ q: 'cafes in toronto', country: 'IN' });
  assert.strictEqual(suggToronto.suggestions[0].country, 'CA', 'Toronto must resolve CA instead of AU');

  const suggBerlin = await suggest({ q: 'autowerkstatt in berlin', country: 'IN' });
  assert.strictEqual(suggBerlin.suggestions[0].country, 'DE', 'Berlin must resolve DE instead of US');

  // 4. Leaf vs Broad Umbrella & Florists / Medical Store fixes
  const leafCls = classifyQuery('Paint Stores & Asian Paints Dealers', 'IN');
  assert.strictEqual(leafCls.expansionMode, 'leaf');
  const leafSubs = getSubvectorsForQuery('Paint Stores & Asian Paints Dealers', 'IN');
  assert.deepStrictEqual(leafSubs, ['Paint Stores & Asian Paints Dealers'], 'Leaf query must not expand into Berger/Waterproofing');

  const broadSubs = getSubvectorsForQuery('paint store', 'IN');
  assert.ok(broadSubs.length >= 3, 'Broad paint store query must still expand across paint subvectors');

  assert.strictEqual(classifyQuery('Florists & Fresh Flower Boutiques', 'IN').key, 'florist_flower_products');
  const medSubs = getSubvectorsForQuery('Medical Stores & Chemists', 'IN');
  assert.ok(medSubs.every((s) => !/in this locality/i.test(s)), 'Subvectors must never append "in this locality"');

  // 5. Guntur paint recall rescue & zero false relevance suppression
  const paintSpec = classifyQuery('paint store', 'IN');
  for (const [name, cat] of [
    ['Techno Paints Guntur', 'Paintings store'],
    ['Birla Opus Paint Gallery', 'Paintings store'],
    ['Rama Hardware paints', 'Home goods store'],
    ['Sri Rajendra Paints', 'Store']
  ]) {
    assert.strictEqual(
      passesUniversalPurityGate({ name, category: cat, source: 'gmap_direct_rpc' }, paintSpec),
      true,
      `Genuine Guntur paint store dropped: ${name} (${cat})`
    );
  }
  assert.strictEqual(
    isWithinCityBounds({ name: 'S R . Paints', latitude: 16.395, longitude: 80.44, country: 'IN' }, 'Guntur'),
    true,
    'Outer Guntur ring paint shop must remain within city bounds'
  );

  const cakeSpec = classifyQuery('cake shops', 'US');
  const bakeryScore = computeRelevanceScore({ name: 'Karachi Bakery', category: 'Bakery' }, { query: 'cake shops', strictFilterRe: cakeSpec.strictFilterRe });
  assert.ok(bakeryScore >= 40, `Expected Bakery relevance >= 40, got ${bakeryScore}`);

  // 6. No stale historical subcategory cache reuse across searches
  const ts = Date.now();
  const mockCity = `CleanTestCity${ts}`;
  const uniquePhone = `+91 98${String(ts).slice(-8)}`;
  store.saveVendor({
    id: `stale_sub_${ts}`,
    name: `Apex Colours ${ts}`,
    category: 'Paint store',
    subcategory: 'Totally Unrelated Stale Berger Bucket',
    matchedSubcategory: 'Totally Unrelated Stale Berger Bucket',
    searchQuery: 'paint',
    city: mockCity,
    country: 'IN',
    phone: uniquePhone,
    sessionId: `old_sess_${ts}`
  }, `old_sess_${ts}`);

  const staleLookup = store.findExistingLeadsForSearch({
    city: mockCity,
    query: 'Totally Unrelated Stale Berger Bucket',
    country: 'IN'
  });
  assert.strictEqual(staleLookup.length, 0, 'Store must not match old leads via stale historical subcategory strings');

  const pumped = pumpMatchingVaultLeads({
    query: 'paint store',
    city: mockCity,
    country: 'IN',
    queriesToRun: ['Paint Stores & Dealers'],
    sessionId: `new_sess_${ts}`
  });
  const apex = pumped.pumpedLeads.find((l) => l.name === `Apex Colours ${ts}`);
  assert.ok(apex, 'Genuine paint lead must pump on current query');
  assert.strictEqual(apex.matchedSubcategory, 'Paint Stores & Dealers', 'Vault pre-pump must overwrite stale subcategory with present search context');

  // 7. OSM POI coverage for previously missing categories
  for (const cat of ['ayurveda clinic', 'coaching centers', 'dj sound service', 'architects', 'insurance agency', 'banks', 'rice mill', 'paint store']) {
    const clauses = resolveOsmTagFilter(cat, 'service');
    assert.ok(Array.isArray(clauses) && clauses.length > 0, `Missing OSM tag mapping for "${cat}"`);
  }

  // 8. Local-only geo circuit-breaker never throws unhandled when :8089 unavailable
  process.env.GEO_LOCAL_ONLY = '1';
  const offlineBound = await resolveCityBoundary('SmallUnknownVillage', 'DE');
  assert.strictEqual(offlineBound, null);
  delete process.env.GEO_LOCAL_ONLY;

  // 9. EngineHealth reports complete stack cleanly
  const health = await getEngineHealth(true);
  assert.ok(health.engines.gosom && health.engines.justdial && health.engines.osmPoi && health.engines.serp && health.engines.tlsSidecar);

  // 10. Direct geo typo normalization, Justdial Palnadu hub + Shalimar free-text modifiers, IndiaMART, and DDG Lite listicle rejection
  const syncGeo = resolveZones('chilakluriper', 'IN');
  assert.strictEqual(syncGeo.cityName, 'Chilakaluripet');
  assert.strictEqual(syncGeo.district, 'Palnadu District');

  const hubs = resolveParentHubs('Chilakaluripet', 'Palnadu District');
  assert.ok(hubs.includes('Palnadu') && hubs.includes('Narasaraopet'), `Expected Palnadu + Narasaraopet hubs, got ${hubs}`);

  const paintKws = expandJdKeywords('paint store');
  assert.ok(paintKws.includes('Paint Dealers-Shalimar') && paintKws.includes('Paint Dealers-Asian Paints'), 'Paint JD modifiers must cover brand dealers');

  assert.strictEqual(
    isWithinCityBounds({ name: 'JC Paints', address: 'Chilakalurupet', country: 'IN' }, 'Chilakaluripet'),
    true,
    'Postal Chilakalurupet spelling must pass Chilakaluripet city bounds'
  );

  const imHtml = `<article class="nameonly-grid-card"><div class="nameonly-grid-header"><span class="fs14" id="9">Enamel Paints</span></div><a href="https://www.indiamart.com/company/228488692/">JC Paints</a><span itemProp="addressLocality">Chilakalurupet</span></article>`;
  const imParsed = parseIndiaMartCards(imHtml, 'Chilakaluripet', 'paint store');
  assert.strictEqual(imParsed.length, 1);
  assert.strictEqual(imParsed[0].name, 'JC Paints');
  assert.strictEqual(imParsed[0].locality, 'Chilakaluripet');

  const ddgHtml = `<a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.justdial.com%2FPalnadu%2FJaya-Nursing-Home" class="result-link">Jaya Nursing Home, Chilakaluripet - Hospital - Justdial</a><td class="result-snippet">Private Hospital in Chilakaluripet, Call +91 98480 12345</td><a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.justdial.com%2Fhospitals" class="result-link">Hospitals in Chilakaluripet - Justdial</a><td class="result-snippet">List of hospitals in Chilakaluripet</td>`;
  const ddgCards = parseDdgLiteCards(ddgHtml);
  assert.strictEqual(ddgCards.length, 2);
  const ddgLeads = cardsToLeads(ddgCards, 'Hospitals', 'Chilakaluripet', 'IN');
  assert.ok(ddgLeads.some((l) => /Jaya Nursing Home/i.test(l.name)), 'Named SERP lead must survive');
  assert.ok(!ddgLeads.some((l) => /^Hospitals in Chilakaluripet/i.test(l.name)), 'Directory listicle heading must be rejected');

  // 11. Foreign city suggestion suppression + AU directories JSON-LD BreadcrumbList regression guard
  const { execFileSync } = require('child_process');
  const torontoSug = await suggest({ q: 'cafes in toronto', country: 'IN', skipGeo: false });
  assert.ok(
    !(torontoSug.suggestions || []).some((s) => String(s.country || '').toUpperCase() === 'IN' && /toronto/i.test(`${s.city || ''} ${s.text || ''}`)),
    'Toronto suggestions must never emit a fake India (IN) entry'
  );
  const pyBin = process.platform === 'win32' ? 'python' : 'python3';
  const pyOut = execFileSync(pyBin, ['-c', `
import json, sys; sys.path.insert(0, 'server/python')
from selectolax.lexbor import LexborHTMLParser
import directories
html = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home"},{"@type":"ListItem","position":2,"name":"Sydney"}]}</script><script type="application/ld+json">{"@type":"Plumber","name":"Sydney Drain King","telephone":"+61 2 9000 1111","address":{"streetAddress":"12 George St","addressLocality":"Sydney","addressRegion":"NSW"}}</script>'
leads = directories._extract_jsonld_leads(LexborHTMLParser(html), 'Plumber', 'Sydney', 'AU', 'yp_au')
print(json.dumps(leads))
`], { encoding: 'utf8' });
  const auLeads = JSON.parse(pyOut);
  assert.strictEqual(auLeads.length, 1, 'BreadcrumbList without @type must be skipped cleanly in AU directories');
  assert.strictEqual(auLeads[0].name, 'Sydney Drain King');

  console.log('✅ ALL FAIL-PROOF TYPO, PALNADU, PURITY, AU, TORONTO & ENGINE CHECKS PASSED');
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
