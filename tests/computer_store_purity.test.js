'use strict';

const assert = require('assert');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');

const COMPUTER = classifyQuery('computer stores', 'IN');

// 1. Classification is computer-only; no mobile / appliance / TV / CCTV fan-out.
assert.strictEqual(COMPUTER.key, 'computer_it_products');
assert.strictEqual(COMPUTER.expansionMode, 'expanded');
assert.ok(Array.isArray(COMPUTER.subvectors) && COMPUTER.subvectors.length >= 3);

const subs = getSubvectorsForQuery('computer stores', 'IN');
assert.ok(subs.length >= 3);
subs.forEach((sub) => {
  assert.ok(!/mobile|smartphone|appliance|television|\btv\b|cctv/i.test(sub), `leaked sibling subvector: ${sub}`);
});

// 2. Purity: computer shops and electronics stores explicitly carrying computers/laptops pass;
//    generic electricals, malls, mobile-only, appliance-only and CCTV vendors fail.
const accepts = (lead) => passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...lead }, COMPUTER);

assert.strictEqual(accepts({ name: 'Lenovo Exclusive Store', category: 'Computer store' }), true);
assert.strictEqual(accepts({ name: 'Sri Sai Computers', category: 'Computer hardware store' }), true);
assert.strictEqual(accepts({ name: 'Dell Laptop Store', category: 'Electronics store' }), true);

assert.strictEqual(accepts({ name: 'Sri Lakshmi Electricals', category: 'Electronics store' }), false);
assert.strictEqual(accepts({ name: 'Bajaj Electricals', category: 'Electrical supply store' }), false);
assert.strictEqual(accepts({ name: 'Croma', category: 'Electronics store' }), false);
assert.strictEqual(accepts({ name: 'Bajaj Electronics', category: 'Electronics store' }), false);
assert.strictEqual(accepts({ name: 'Reliance Digital', category: 'electronics' }), false);
assert.strictEqual(accepts({ name: 'GVK One Mall', category: 'Shopping mall' }), false);

assert.strictEqual(accepts({ name: 'Deekshitha general store', category: 'department store' }), false);
assert.strictEqual(accepts({ name: 'Kirana store', category: 'department store' }), false);
assert.strictEqual(accepts({ name: 'Laxmi Hardware', category: 'hardware' }), false);
assert.strictEqual(accepts({ name: 'Mathaji Plywood & Hardware', category: 'Hardware store' }), false);
assert.strictEqual(accepts({ name: 'Castrol Bike repair', category: 'hardware' }), false);
assert.strictEqual(accepts({ name: 'Infosys', category: 'Software company' }), false);
assert.strictEqual(accepts({ name: 'Soni Information Technology', category: 'Software Training Institute' }), false);
assert.strictEqual(accepts({ name: 'Krishna Dental Hospitals', category: 'Computer store' }), false);
assert.strictEqual(accepts({ name: 'Computech Hardware & Networking Solutions', category: 'Computer support and services' }), false);
assert.strictEqual(accepts({ name: 'Cisco Networking Academy', category: 'Computer networking service' }), false);
assert.strictEqual(accepts({ name: 'A-1 Computer Education & Technology', category: '' }), false);
assert.strictEqual(accepts({ name: 'TECH SCOPE', category: 'Electronics wholesaler' }), false);
assert.strictEqual(accepts({ name: 'Mobile Store', category: 'electronics' }), false);
assert.strictEqual(accepts({ name: 'Airtel 5gplus store', category: 'electronics' }), false);
assert.strictEqual(accepts({ name: 'UNIQUE ELECTRONICS', category: 'Electronics repair shop' }), false);
assert.strictEqual(accepts({ name: 'Marg Erp Solutions', category: 'Computer software store' }), false);
assert.strictEqual(accepts({ name: 'magicpinhttps://magicpin.in › Sun-ComputersSUN COMPUTERS', category: '' }), false);

assert.strictEqual(accepts({ name: 'Samsung Smartphone Store', category: 'Mobile phone store' }), false);
assert.strictEqual(accepts({ name: 'Whirlpool Appliance Showroom', category: 'Appliance store' }), false);
assert.strictEqual(accepts({ name: 'Hikvision CCTV Dealer', category: 'Security system supplier' }), false);
assert.strictEqual(accepts({ name: 'Watches and goggles order online', category: 'Computer store' }), false);

// 3. Sibling families no longer accept each other.
const MOBILE = classifyQuery('mobile phone shop', 'IN');
assert.strictEqual(MOBILE.key, 'mobile_phone_products');
assert.strictEqual(
  passesUniversalPurityGate({ name: 'Dell Laptop Store', category: 'Computer store', source: 'gosom_google_maps_fast' }, MOBILE),
  false
);

const CCTV = classifyQuery('cctv dealers', 'IN');
assert.strictEqual(CCTV.key, 'security_cctv_products');
assert.strictEqual(
  passesUniversalPurityGate({ name: 'Lenovo Laptop Shop', category: 'Computer store', source: 'gosom_google_maps_fast' }, CCTV),
  false
);

const TV = classifyQuery('television showroom', 'IN');
assert.strictEqual(TV.key, 'tv_appliance_products');
assert.strictEqual(
  passesUniversalPurityGate({ name: 'HP Computer World', category: 'Computer store', source: 'gosom_google_maps_fast' }, TV),
  false
);

// 4. Repair stays a service search, never a store expansion or fuzzy corruption ("retail").
assert.strictEqual(normalizeScrapeIntent('computer repair', 'Hyderabad', 'IN').query, 'computer repair');
assert.strictEqual(classifyQuery('computer repair', 'IN').intentType, 'service');

// 5. Every enabled market expands within the same vertical.
for (const country of ['IN', 'US', 'GB', 'AU', 'AE']) {
  const vectors = getSubvectorsForQuery('computer stores', country);
  assert.ok(vectors.length > 0, `no subvectors for ${country}`);
  vectors.forEach((v) => {
    assert.ok(!/mobile|smartphone|appliance|television|\btv\b|cctv/i.test(v), `${country} leaked sibling: ${v}`);
  });
}

// 6. Online-store noise never passes a non-product search.
assert.strictEqual(
  passesUniversalPurityGate(
    { name: 'Watches and goggles order online', category: 'Eye care center', source: 'gosom_google_maps_fast' },
    classifyQuery('hospitals', 'IN')
  ),
  false
);

console.log('computer_store_purity: OK');
