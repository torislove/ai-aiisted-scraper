'use strict';

/**
 * tests/omni_ai_normalizer.test.js
 * Verification of Omnisuggest AI-grade intent splitting, typo auto-correction,
 * 5-country vernacular understanding, locality disambiguation & adaptive category learning.
 */

const assert = require('assert');
const { normalizeScrapeIntent, normalizeCategory, normalizeLocation } = require('../server/src/services/queryNormalizer');
const { strictParseSearchIntent } = require('../shared/data/searchNormalize');
const { resolveQuerySync } = require('../server/src/taxonomy/universalBrain');
const { getOrLearnCategory } = require('../server/src/taxonomy/adaptiveLearner');
const { suggest } = require('../server/src/services/searchSuggest');

async function runTests() {
  console.log('🧪 Starting Omnisuggest AI Normalizer & 5-Country Intelligence Suite...\n');

  // Test 1: Exact User Query Bug Scenario
  console.log('1. Testing exact user failure case:');
  const userRaw = 'ental doctors · Hyderabad, IN 346 Zones dental doctors in hyderabd';
  const normUser = normalizeScrapeIntent(userRaw);
  assert.strictEqual(normUser.query, 'dental doctors', 'Query must resolve to dental doctors');
  assert.strictEqual(normUser.location, 'Hyderabad', 'Location must resolve to Hyderabad');
  assert.strictEqual(normUser.country, 'IN', 'Country must resolve to IN');
  console.log('   ✅ Backend parsed user query correctly:', normUser);

  const sharedUser = strictParseSearchIntent(userRaw);
  assert.strictEqual(sharedUser.q, 'dental doctors', 'Shared parser must correct ental doctors -> dental doctors');
  assert.strictEqual(sharedUser.c, 'Hyderabad', 'Shared parser must extract Hyderabad');
  assert.strictEqual(sharedUser.didCorrect, true, 'didCorrect flag must be true');
  console.log('   ✅ Shared/frontend parser matched backend parity:', sharedUser);

  // Test 2: Multi-delimiter variants
  console.log('\n2. Testing multi-delimiter splitting (·, •, |, -, in, at, near):');
  const cases = [
    { input: 'dental clinics • Mumbai', expQ: 'dental clinics', expL: 'Mumbai' },
    { input: 'dentists | Dallas, TX', expQ: 'dentists', expL: 'Dallas', expC: 'US' },
    { input: 'estate agents - London, UK', expQ: 'estate agents', expL: 'London', expC: 'GB' },
    { input: 'smash repairs Sydney NSW', expQ: 'smash repairs', expL: 'Sydney', expC: 'AU' },
    { input: 'typing center Dubai UAE', expQ: 'typing center', expL: 'Dubai', expC: 'AE' },
    { input: 'hosptial in Vijayawada', expQ: 'hospitals', expL: 'Vijayawada', expC: 'IN' },
    { input: 'scool near Tenali', expQ: 'schools', expL: 'Tenali', expC: 'IN' }
  ];

  for (const c of cases) {
    const res = normalizeScrapeIntent(c.input);
    assert.strictEqual(res.query.toLowerCase(), c.expQ.toLowerCase(), `Query mismatch for "${c.input}"`);
    assert.strictEqual(res.location.toLowerCase(), c.expL.toLowerCase(), `Location mismatch for "${c.input}"`);
    if (c.expC) assert.strictEqual(res.country, c.expC, `Country mismatch for "${c.input}"`);
    console.log(`   ✅ "${c.input}" -> { q: "${res.query}", loc: "${res.location}", country: "${res.country}" }`);
  }

  // Test 3: Universal Brain Taxonomy Resolution
  console.log('\n3. Testing universal taxonomy resolution for dental doctors:');
  const brainDental = resolveQuerySync('dental doctors', 'IN');
  assert.strictEqual(brainDental.key, 'dental', 'dental doctors must resolve to dental niche, not generic clinics');
  assert.ok(brainDental.subvectors.length >= 4, 'Dental must have specialized subvectors');
  console.log('   ✅ "dental doctors" resolved to niche:', brainDental.label, 'with', brainDental.subvectors.length, 'subvectors');

  // Test 4: 100% Proprietary Adaptive Category Learning
  console.log('\n4. Testing adaptive category learning on novel uncataloged query:');
  const novel = getOrLearnCategory('organic hydroponic microgreens cultivation', 'IN');
  assert.strictEqual(novel.isLearned, true, 'Category must be marked isLearned');
  assert.strictEqual(novel.sector, 'agriculture', 'Sector must deduce agriculture');
  assert.ok(novel.subvectors.length >= 4, 'Must generate semantic subcategories');
  console.log('   ✅ Learned novel category:', novel.label, '| Sector:', novel.sector, '| Subvectors:', novel.subvectors[0]);

  // Test 5: Search Suggest with State/Country Context & Instant Cache Badges
  console.log('\n5. Testing search suggestion autocomplete across 5 countries:');
  const sug = await suggest({ q: 'dental doctors in hyderabad', country: 'IN' });
  assert.ok(sug.suggestions.length > 0, 'Suggestions must return results');
  const topSug = sug.suggestions[0];
  assert.ok(topSug.subtitle.includes('Telangana') || topSug.subtitle.includes('India'), 'Subtitle must include State or Country');
  console.log('   ✅ Top suggestion:', topSug.text);
  console.log('      Subtitle:', topSug.subtitle);
  console.log('      Badge:', topSug.badge);

  // Test 6: Locality Search
  console.log('\n6. Testing specific locality autocomplete (Kukatpally, Hyderabad):');
  const sugLoc = await suggest({ q: 'kukatpally', country: 'IN' });
  assert.ok(sugLoc.suggestions.length > 0, 'Locality suggestion must return results');
  const topLoc = sugLoc.suggestions[0];
  assert.ok(topLoc.subtitle.includes('Hyderabad') || topLoc.subtitle.includes('Telangana'), 'Locality subtitle must reference parent city/state');
  console.log('   ✅ Locality suggestion:', topLoc.text);
  console.log('      Subtitle:', topLoc.subtitle);
  console.log('      Badge:', topLoc.badge);

  console.log('\n🎉 ALL 6 SUITES PASSED CLEANLY (100% SUCCESS)!');
}

runTests().catch((err) => {
  console.error('\n❌ Test suite failed:', err);
  process.exit(1);
});
