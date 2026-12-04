'use strict';

const assert = require('assert');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');
const { resolveOsmTagFilter } = require('../server/src/engines/osmPoi');
const { pumpMatchingVaultLeads } = require('../server/src/services/vaultPrePump');
const store = require('../server/src/store');

const ELEVEN_COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE', 'CA', 'DE', 'FR', 'IE', 'NZ', 'SG'];

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('Running 11-Country Taxonomy, Search Purity & Cache Isolation Suite...');

// 1. Protected modifiers & fuzzy normalizer safety (zero corruptions)
test('Normalizer preserves protected domain modifiers without fuzzy corruption', () => {
  const cases = [
    ['ac repair', 'Hyderabad', 'IN', 'ac repair'],
    ['computer repair', 'Hyderabad', 'IN', 'computer repair'],
    ['mobile repair', 'Guntur', 'IN', 'mobile repair'],
    ['tent rental', 'Hyderabad', 'IN', 'tent rental'],
    ['boys hostel', 'Hyderabad', 'IN', 'boys hostel'],
    ['house painter', 'Hyderabad', 'IN', 'house painter'],
    ['dairy shops', 'Hyderabad', 'IN', 'dairy shops'],
    ['flower shops', 'Guntur', 'IN', 'flower shops'],
    ['bike shops', 'Guntur', 'IN', 'bike shops'],
    ['pet shops', 'Guntur', 'IN', 'pet shops'],
    ['book stores', 'Guntur', 'IN', 'book stores'],
    ['bakery', 'Guntur', 'IN', 'bakery'],
    ['typing centers', 'Dubai', 'AE', 'typing centers'],
    ['panel beaters', 'Sydney', 'AU', 'panel beaters'],
    ['ca firms', 'Mumbai', 'IN', 'ca firms'],
    ['optical shops', 'Bengaluru', 'IN', 'optical shops']
  ];
  for (const [raw, city, country, expected] of cases) {
    const res = normalizeScrapeIntent(raw, city, country);
    assert.strictEqual(res.query, expected, `"${raw}" (${country}) corrupted to "${res.query}"`);
  }
});

// 2. Hyderabad & Guntur Computer Shops vs Electricals / Malls / Generic Electronics
test('Computer shops in IN strictly accept PC/Laptop stores & reject Electricals/Malls/Unqualified Electronics', () => {
  const cls = classifyQuery('computer shops', 'IN');
  assert.strictEqual(cls.key, 'computer_it_products');
  assert.strictEqual(cls.intentType, 'store');

  const accept = (name, category) => passesUniversalPurityGate({ source: 'gosom_google_maps_fast', name, category }, cls);
  assert.strictEqual(accept('Dell Exclusive Store', 'Computer store'), true);
  assert.strictEqual(accept('Sri Sai Computers', 'Electronics store'), true);
  assert.strictEqual(accept('HP World', 'Computer hardware store'), true);

  assert.strictEqual(accept('Sri Lakshmi Electricals', 'Electronics store'), false);
  assert.strictEqual(accept('Bajaj Electricals', 'Electrical supply store'), false);
  assert.strictEqual(accept('Croma', 'Electronics store'), false);
  assert.strictEqual(accept('Reliance Digital', 'Electronics store'), false);
  assert.strictEqual(accept('Phoenix Marketcity', 'Shopping mall'), false);
  assert.strictEqual(accept('Sangeetha Mobiles', 'Mobile phone store'), false);
});

// 3. Dedicated product verticals NEVER collapse into broad 'retail' umbrella
test('Dedicated product store searches resolve to their exact vertical, never generic retail', () => {
  const checks = [
    ['electrical shops', 'electrical_lighting_products'],
    ['furniture stores', 'home_furniture_products'],
    ['jewellery shops', 'jewellery_stores'],
    ['clothing stores', 'clothing_apparel_stores'],
    ['electronics stores', 'consumer_electronics_products'],
    ['bakery', 'bakery_cake_products'],
    ['flower shops', 'florist_flower_products'],
    ['book stores', 'bookstore_stationery_products'],
    ['pet shops', 'pet_shop_products'],
    ['bike shops', 'two_wheeler_bike_products'],
    ['optical shops', 'optical_eyewear_products']
  ];
  for (const [query, expectedKey] of checks) {
    for (const country of ELEVEN_COUNTRIES) {
      const cls = classifyQuery(query, country);
      assert.strictEqual(cls.key, expectedKey, `${country} "${query}" resolved to ${cls.key} instead of ${expectedKey}`);
      const subs = getSubvectorsForQuery(query, country);
      assert.ok(Array.isArray(subs) && subs.length >= 2, `${country} "${query}" returned fewer than 2 subvectors`);
    }
  }
});

// 4. All 11 sovereign countries resolve localized subvectors & vernaculars cleanly
test('All 11 sovereign countries localize core and regional queries accurately', () => {
  const regionalTests = [
    { country: 'IN', query: 'kirana stores', expectedKey: 'kirana', passLead: { name: 'Balaji Kirana & General Store', category: 'Grocery store' }, failLead: { name: 'Apollo Hospital', category: 'Hospital' } },
    { country: 'IN', query: 'ca firms', expectedKey: 'financial', passLead: { name: 'Rao & Co Chartered Accountants', category: 'Chartered accountant' }, failLead: { name: 'ABC Builders', category: 'Construction company' } },
    { country: 'US', query: 'drugstores', expectedKey: 'pharmacies', passLead: { name: 'CVS Pharmacy', category: 'Pharmacy' }, failLead: { name: 'Best Buy Computers', category: 'Computer store' } },
    { country: 'GB', query: 'solicitors', expectedKey: 'lawyers', passLead: { name: 'Smith & Partners Solicitors', category: 'Law firm' }, failLead: { name: 'Tesco Supermarket', category: 'Supermarket' } },
    { country: 'AU', query: 'panel beaters', expectedKey: 'au_panel_beaters', passLead: { name: 'Sydney Smash Repairs & Panel Beaters', category: 'Auto body shop' }, failLead: { name: 'Coles Supermarket', category: 'Supermarket' } },
    { country: 'AE', query: 'typing centers', expectedKey: 'ae_typing_pro', passLead: { name: 'Al Najah Typing & Amer Center', category: 'Business center' }, failLead: { name: 'Carrefour', category: 'Hypermarket' } },
    { country: 'CA', query: 'opticians', expectedKey: 'optical_eyewear_products', passLead: { name: 'Hakim Optical', category: 'Optician' }, failLead: { name: 'Canadian Tire Hardware', category: 'Hardware store' } },
    { country: 'DE', query: 'bäckerei', expectedKey: 'bakery_cake_products', passLead: { name: 'Stadtbäckerei München', category: 'Bakery' }, failLead: { name: 'MediaMarkt Electronics', category: 'Electronics store' } },
    { country: 'DE', query: 'schulen', expectedKey: 'schools', passLead: { name: 'Gymnasium Nord', category: 'High school' }, failLead: { name: 'Saturn Computer Store', category: 'Computer store' } },
    { country: 'FR', query: 'boulangerie', expectedKey: 'bakery_cake_products', passLead: { name: 'Boulangerie Paul', category: 'Bakery' }, failLead: { name: 'Fnac Electronics', category: 'Electronics store' } },
    { country: 'FR', query: 'écoles', expectedKey: 'schools', passLead: { name: 'Lycée Victor Hugo', category: 'High school' }, failLead: { name: 'Boulangerie Patisserie', category: 'Bakery' } },
    { country: 'IE', query: 'chemists', expectedKey: 'pharmacies', passLead: { name: 'Hickey Pharmacy & Chemist', category: 'Pharmacy' }, failLead: { name: 'Dunnes Hardware', category: 'Hardware store' } },
    { country: 'NZ', query: 'dairies', expectedKey: 'kirana', passLead: { name: 'Corner Dairy & Superette', category: 'Convenience store' }, failLead: { name: 'Noel Leeming Computer Store', category: 'Computer store' } },
    { country: 'SG', query: 'hdb renovation', expectedKey: 'sg_hdb_renovation', passLead: { name: 'Sky Creation HDB Renovation Contractor', category: 'Interior designer' }, failLead: { name: 'NTUC FairPrice', category: 'Supermarket' } }
  ];

  for (const tc of regionalTests) {
    const cls = classifyQuery(tc.query, tc.country);
    assert.strictEqual(cls.key, tc.expectedKey, `${tc.country} "${tc.query}" -> expected ${tc.expectedKey}, got ${cls.key}`);
    const subs = getSubvectorsForQuery(tc.query, tc.country);
    assert.ok(subs.length > 0, `${tc.country} "${tc.query}" must return localized subvectors`);
    assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...tc.passLead }, cls), true, `${tc.country} "${tc.query}" dropped valid lead ${tc.passLead.name}`);
    assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...tc.failLead }, cls), false, `${tc.country} "${tc.query}" leaked invalid lead ${tc.failLead.name}`);
  }

  for (const country of ELEVEN_COUNTRIES) {
    const subs = getSubvectorsForQuery('hospitals', country);
    assert.ok(subs.length >= 3, `${country} hospitals must expand`);
    const compSubs = getSubvectorsForQuery('computer shops', country);
    assert.ok(compSubs.length >= 3, `${country} computer shops must expand`);
  }
});

// 5. OSM Tag Resolution surgical purity (no 10-tag mega-dump, no sibling leakage)
test('OSM POI tag resolver isolates vertical tags strictly without cross-category mega-dump', () => {
  const compTags = resolveOsmTagFilter('computer shops');
  assert.ok(compTags.some((g) => g.tags.includes('"computer"')), 'computer shops must include shop=computer');
  assert.ok(!compTags.some((g) => g.tags.includes('"electrical"') || g.tags.includes('"mobile_phone"') || g.tags.includes('"furniture"')), 'computer shops leaked non-computer OSM tags');

  const elecTags = resolveOsmTagFilter('electrical shops');
  assert.ok(elecTags.some((g) => g.tags.includes('"electrical"')), 'electrical shops must include shop=electrical');
  assert.ok(!elecTags.some((g) => g.tags.includes('"computer"')), 'electrical shops leaked shop=computer');

  const coachTags = resolveOsmTagFilter('coaching institutes');
  assert.ok(!coachTags.some((g) => g.tags.includes('"school"') || g.tags.includes('"hospital"')), 'coaching institutes leaked school/hospital OSM tags');

  const unknownSpecificTags = resolveOsmTagFilter('telescope shops');
  assert.strictEqual(unknownSpecificTags.length, 0, 'unmatched specific store query must not trigger 10-tag mega-dump');
});

// 6. Vault Pre-Pump & Cache Replay never replay wrongly categorized historical leads
test('Vault pre-pump & findExistingLeadsForSearch block poisoned Electrical leads tagged under old computer queries', () => {
  const tag = Date.now();
  const city = `GunturTest${tag}`;
  const poisonId = `poison_elec_${tag}`;
  const validId = `valid_comp_${tag}`;

  store.saveVendor({
    id: poisonId,
    name: 'Sri Lakshmi Electricals',
    category: 'Electronics store',
    subcategory: 'Computer & Laptop Stores',
    searchQuery: 'computer shops',
    city,
    country: 'IN',
    phone: '+91 98480 00001',
    sessionId: `old_poison_${tag}`,
    ownerUserId: 'usr_old'
  }, `old_poison_${tag}`);

  store.saveVendor({
    id: validId,
    name: 'Dell Exclusive Store',
    category: 'Computer store',
    subcategory: 'Computer & Laptop Stores',
    searchQuery: 'computer shops',
    city,
    country: 'IN',
    phone: '+91 98480 00002',
    sessionId: `old_valid_${tag}`,
    ownerUserId: 'usr_old'
  }, `old_valid_${tag}`);

  const pumped = pumpMatchingVaultLeads({
    query: 'computer shops',
    city,
    country: 'IN',
    queriesToRun: getSubvectorsForQuery('computer shops', 'IN'),
    sessionId: `new_sess_${tag}`,
    ownerUserId: 'usr_old'
  });

  assert.strictEqual(pumped.pumpedLeads.some((l) => l.name === 'Dell Exclusive Store'), true, 'Valid computer store must pump');
  assert.strictEqual(pumped.pumpedLeads.some((l) => l.name === 'Sri Lakshmi Electricals'), false, 'Poisoned electrical store must NEVER pump for computer shops');

  const cached = store.findExistingLeadsForSearch({
    city,
    query: 'computer shops',
    country: 'IN',
    umbrellaKey: 'computer_it_products'
  });
  assert.strictEqual(cached.some((l) => l.name === 'Dell Exclusive Store'), true, 'Valid computer store must pass cache replay');
  assert.strictEqual(cached.some((l) => l.name === 'Sri Lakshmi Electricals'), false, 'Poisoned electrical store must NEVER replay from cache');
});

console.log(`taxonomy_11_countries_purity: ${passed} suites passed.`);
process.exit(process.exitCode || 0);
