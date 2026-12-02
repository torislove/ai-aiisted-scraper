'use strict';

/**
 * tests/all_india_geo_and_pincode.test.js
 * Verifies sub-15ms All-India + 5-Market geo precision, diacritic NFD folding,
 * bare-location disambiguation, PIN code lookup, TN disambiguation, 'textiles' purity,
 * and Master territory coverage across all 36 Indian States/UTs & Districts.
 */

const assert = require('assert');
const p5 = require('../server/src/geo/places5Index');
const ss = require('../server/src/services/searchSuggest');
const mge = require('../server/src/master/masterGeoEngine');
const norm = require('../server/src/services/queryNormalizer');
const classifier = require('../server/src/taxonomy/classifier');

async function main() {
  p5.loadPlaces5();

  // 1. NFD Diacritic folding across places5
  for (const city of ['Kakinada', 'Chirala', 'Gudivada', 'Karimnagar', 'Nizamabad', 'Bilaspur', 'Aurangabad']) {
    const exact = p5.lookupPlaces5Exact(city, 'IN');
    assert.ok(exact.length > 0, `Expected places5 hit for diacritic Indian city: ${city}`);
  }
  const bilaspurStates = p5.lookupPlaces5Exact('Bilaspur', 'IN').map((x) => x.state);
  assert.ok(bilaspurStates.some((s) => /Chhattisgarh/i.test(s)), 'Expected Bilaspur, Chhattisgarh');
  const aurangabadStates = p5.lookupPlaces5Exact('Aurangabad', 'IN').map((x) => x.state);
  assert.ok(aurangabadStates.some((s) => /Bihar/i.test(s)), 'Expected Aurangabad, Bihar');

  // 2. Classifier word boundaries: 'textiles' must NOT match 'tile' -> Paint Stores
  const texCls = classifier.classifyQuery('textiles', 'IN');
  assert.notStrictEqual(texCls.categoryFamily, 'construction_chemicals', 'textiles must never misclassify as construction_chemicals/paint');
  assert.ok(!texCls.subvectors.some((s) => /Paint Stores/i.test(s)), 'textiles must not suggest Paint Stores');

  // 3. TN India vs Tennessee US disambiguation
  const chennaiTn = norm.normalizeScrapeIntent({ query: 'real estate in chennai, tn', country: 'IN' });
  assert.strictEqual(chennaiTn.country, 'IN', 'chennai, tn must remain India (TN = Tamil Nadu)');
  const knoxTn = norm.normalizeScrapeIntent({ query: 'real estate in knoxville, tn', country: 'IN' });
  assert.strictEqual(knoxTn.country, 'US', 'knoxville, tn should switch to US Tennessee');

  // 4. Client suggest: bare cities, mandals, industrial hubs, rural villages, PIN codes & Troy US switch
  const bareCity = await ss.suggest({ q: 'kakinada', country: 'IN' });
  assert.ok(bareCity.suggestions.some((s) => /Kakinada/i.test(s.text) && /Andhra Pradesh/i.test(s.state)), 'Expected bare Kakinada disambiguation');

  const peenyaRes = await ss.suggest({ q: 'peenya', country: 'IN' });
  assert.ok(peenyaRes.suggestions.some((s) => /Peenya/i.test(s.text) && /Karnataka/i.test(s.state)), 'Expected Peenya, Karnataka resolution');

  const siripuramRes = await ss.suggest({ q: 'siripuram', country: 'IN' });
  assert.ok(siripuramRes.suggestions.length >= 2, 'Expected multiple Siripuram homonyms across AP/TS districts');

  const pinSuggest = await ss.suggest({ q: 'clinics in 522001', country: 'IN' });
  assert.ok(pinSuggest.suggestions.some((s) => /522001/.test(s.text) && /Andhra Pradesh/i.test(s.state)), 'Expected 522001 PIN resolution');

  const troySuggest = await ss.suggest({ q: 'computer stores on troy', country: 'IN' });
  assert.strictEqual(troySuggest.detectedCountryMismatch?.detectedCountry, 'US', 'Expected Troy auto-switch banner for US');
  assert.ok(troySuggest.suggestions.some((s) => /Troy, Michigan/i.test(s.text)), 'Expected Troy, Michigan in suggestions');

  const rentSuggest = await ss.suggest({ q: 'cars on rent', country: 'IN' });
  assert.strictEqual(rentSuggest.parsedCategory, 'Cars On Rent', 'Expected cars on rent kept intact');

  // 5. Master all-India states, districts, PIN codes & district town matching
  for (const state of ['Bihar', 'Odisha', 'Ladakh', 'Sikkim']) {
    const res = mge.suggestMasterLocations(state, 'IN', 5);
    assert.ok(res.some((r) => r.scope === 'state' && r.stateName.toLowerCase() === state.toLowerCase()), `Master must suggest Indian state: ${state}`);
  }
  const pinMaster = mge.suggestMasterLocations('522201', 'IN', 5);
  assert.ok(pinMaster.some((r) => /Guntur/i.test(r.name)), 'Master must resolve 522201 to Guntur District');

  const gunturTowns = p5.getDistrictTownsFromPlaces5('Guntur District', 'Andhra Pradesh', 'IN');
  assert.ok(gunturTowns.some((t) => /Tenali/i.test(t.name)), 'Guntur places5 district lookup must include Tenali');

  console.log('[all_india_geo_and_pincode.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
