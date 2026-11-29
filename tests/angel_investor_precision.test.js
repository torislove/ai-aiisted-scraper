'use strict';

const assert = require('assert');
const { normalizeCategory, normalizeScrapeIntent, disambiguateEntity } = require('../server/src/services/queryNormalizer');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { resolveOsmTagFilter } = require('../server/src/engines/osmPoi');
const { scrapeSovereignRegistries } = require('../server/src/engines/registries');
const store = require('../server/src/store');

async function runAngelInvestorPrecisionTests() {
  console.log('--- Running Angel Investor Precision & Cross-Domain Tests ---');

  // Test 1: Typo normalizer must correct "angel inester" to "angel investors", NEVER "angel inverter"
  const catFix = normalizeCategory('angel inester');
  console.log('1. normalizeCategory("angel inester"):', catFix.value);
  assert.strictEqual(catFix.value, 'angel investors', 'Should normalize to angel investors');
  assert.ok(!catFix.value.includes('inverter'), 'Must never coerce to inverter');

  // Test 2: Full intent parsing with city
  const intent = normalizeScrapeIntent('angel inester in hyderabad');
  console.log('2. normalizeScrapeIntent("angel inester in hyderabad"):', intent);
  assert.strictEqual(intent.query, 'angel investors');
  assert.strictEqual(intent.location, 'Hyderabad');

  // Test 3: Entity disambiguation for angel inester
  const entity = disambiguateEntity('angel inester');
  console.log('3. disambiguateEntity("angel inester"):', entity);
  assert.strictEqual(entity.isIndividual, true);
  assert.strictEqual(entity.vertical, 'investment');

  // Test 4: OSM POI Tag Filter must NOT match hospital / amenity tags for Angel Investors & Venture Capital
  const osmTags = resolveOsmTagFilter('Angel Investors & Venture Capital');
  console.log('4. OSM tag clauses for Angel Investors & Venture Capital:', osmTags);
  const tagStrings = JSON.stringify(osmTags);
  assert.ok(!tagStrings.includes('hospital'), 'Must not query hospital amenity in OSM');
  assert.ok(!tagStrings.includes('clinic'), 'Must not query clinic amenity in OSM');
  assert.ok(!tagStrings.includes('doctors'), 'Must not query doctors amenity in OSM');
  assert.ok(tagStrings.includes('financial') || tagStrings.includes('investment'), 'Must query financial/investment office tags');

  // Test 5: Universal Purity Gate must REJECT all medical/hospital leads for Angel Investors
  const angelSpec = classifyQuery('Angel Investors & Venture Capital', 'IN');
  assert.strictEqual(passesUniversalPurityGate({ name: 'AMMA EYE CARE HOSPITAL', category: 'Dental clinic' }, angelSpec), false);
  assert.strictEqual(passesUniversalPurityGate({ name: 'Harsha Hospitals', category: 'Dentist' }, angelSpec), false);
  assert.strictEqual(passesUniversalPurityGate({ name: 'Sri Sai Clinic', category: 'Dental implants periodontist' }, angelSpec), false);
  assert.strictEqual(passesUniversalPurityGate({ name: 'HARI AUM Physiotherapy & Pain Relief Clinic', category: 'clinic' }, angelSpec), false);
  assert.strictEqual(passesUniversalPurityGate({ name: 'Vasan Eye Care Hospital', category: 'Hospital' }, angelSpec), false);

  // Test 6: Universal Purity Gate must ACCEPT genuine investment entities
  assert.strictEqual(passesUniversalPurityGate({ name: 'Hyderabad Angels', category: 'Angel investor network' }, angelSpec), true);
  assert.strictEqual(passesUniversalPurityGate({ name: 'Endiya Partners', category: 'Venture capital firm' }, angelSpec), true);
  assert.strictEqual(passesUniversalPurityGate({ name: 'T-Hub Seed Capital', category: 'Startup accelerator & seed fund' }, angelSpec), true);
  console.log('5 & 6. Purity Gate cross-domain checks passed cleanly.');

  // Test 7: Store findExistingLeadsForSearch must NEVER pre-hydrate medical leads into Angel Investors
  const cachedAngel = store.findExistingLeadsForSearch({ city: 'Hyderabad', query: 'Angel Investors & Venture Capital' });
  const medLeaks = cachedAngel.filter((l) => /\b(hospital|clinic|dental|dentist|eye\s*care|physiotherap|medical|pharmacy)\b/i.test(`${l.name || ''} ${l.category || ''}`));
  console.log(`7. findExistingLeadsForSearch for Angel Investors: ${cachedAngel.length} leads (${medLeaks.length} medical leaks)`);
  assert.strictEqual(medLeaks.length, 0, 'Must return 0 medical leads for Angel Investors');

  // Test 8: Sovereign Angel Registry Engine emits verified Hyderabad Angel contacts
  const angelLeads = await scrapeSovereignRegistries({ category: 'angel investors', city: 'Hyderabad', countryCode: 'IN' });
  console.log('8. Sovereign Angel Registry harvested leads in Hyderabad:', angelLeads.length);
  assert.ok(angelLeads.length >= 8, 'Should find at least 8 sovereign angel ecosystem entities');
  const hydAngels = angelLeads.find(l => l.name.includes('Hyderabad Angels'));
  assert.ok(hydAngels, 'Must include Hyderabad Angels');
  assert.ok(hydAngels.email.includes('hyderabadangels.in'), 'Must have verified email');

  console.log('--- ALL 8 ANGEL INVESTOR PRECISION TESTS PASSED ---');
}

runAngelInvestorPrecisionTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
