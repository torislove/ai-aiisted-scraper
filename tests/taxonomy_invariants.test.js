'use strict';

/**
 * Enforces the taxonomy contract for EVERY product family, not just computers:
 *  - sibling rejects exist
 *  - strict filters are not generic-only
 *  - all five enabled countries have subvectors
 *  - no family's subvectors leak a sibling vertical
 */

const assert = require('assert');
const { PRODUCT_TO_STORE_REGISTRY } = require('../server/src/taxonomy/intentDifferentiator');
const { classifyQuery } = require('../server/src/taxonomy/classifier');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');

const COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE'];

const VERTICALS = {
  computer: /\b(computer|laptop|desktop|\bpc\b|it hardware|peripheral)\b/i,
  mobile: /\b(mobile\s*phone|smartphone|iphone|cell\s*phone|tablet)\b/i,
  tv_appliance: /\b(appliance|refrigerator|washing\s*machine|television|\btv\b|microwave|air\s*conditioner|whitegoods)\b/i,
  cctv: /\b(cctv|surveillance|security\s*camera|biometric|access\s*control)\b/i
};

const FAMILY_VERTICAL = {
  computer_it_products: 'computer',
  mobile_phone_products: 'mobile',
  tv_appliance_products: 'tv_appliance',
  security_cctv_products: 'cctv'
};

const GENERIC = /(store|stores|shop|shops|showroom|showrooms|dealer|dealers|mart|outlet|retail|centre|center|supplier|suppliers)/gi;

for (const fam of PRODUCT_TO_STORE_REGISTRY) {
  assert.ok(fam.rejectRe, `${fam.key} must define rejectRe`);
  assert.ok(fam.strictFilterRe, `${fam.key} must define strictFilterRe`);

  const stripped = String(fam.strictFilterRe.source || '')
    .replace(GENERIC, ' ')
    .replace(/[|()\\[\]^$.*+?{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.ok(stripped.length >= 3, `${fam.key} strictFilterRe is generic-only`);

  for (const cc of COUNTRIES) {
    const subs = fam.byCountry && fam.byCountry[cc];
    assert.ok(Array.isArray(subs) && subs.length > 0, `${fam.key} missing ${cc} subvectors`);
  }

  const ownKey = FAMILY_VERTICAL[fam.key];
  if (!ownKey) continue;
  const ownRe = VERTICALS[ownKey];
  for (const [cc, subs] of Object.entries(fam.byCountry)) {
    for (const sub of subs) {
      for (const [vKey, vRe] of Object.entries(VERTICALS)) {
        if (vKey === ownKey) continue;
        assert.ok(!vRe.test(sub) || ownRe.test(sub), `${fam.key} ${cc} leaks ${vKey}: ${sub}`);
      }
    }
  }
}

// The four tech intents must stay distinct in every market.
for (const cc of COUNTRIES) {
  const computer = getSubvectorsForQuery('computer stores', cc);
  assert.ok(computer.length > 0 && computer.every((s) => !VERTICALS.mobile.test(s) && !VERTICALS.tv_appliance.test(s) && !VERTICALS.cctv.test(s)), `${cc} computer leak`);

  const cctv = getSubvectorsForQuery('cctv dealers', cc);
  assert.ok(cctv.length > 0 && cctv.every((s) => !VERTICALS.computer.test(s) && !VERTICALS.tv_appliance.test(s)), `${cc} cctv leak`);
}

assert.strictEqual(classifyQuery('computer stores', 'IN').key, 'computer_it_products');
assert.strictEqual(classifyQuery('mobile phone shop', 'IN').key, 'mobile_phone_products');
assert.strictEqual(classifyQuery('television showroom', 'IN').key, 'tv_appliance_products');
assert.strictEqual(classifyQuery('cctv dealers', 'IN').key, 'security_cctv_products');

// Store-vs-service precedence: "supplies" buys goods, "services"/"contractor" hires trades.
assert.strictEqual(classifyQuery('plumbing supplies', 'IN').key, 'plumbing_sanitary_products');
assert.strictEqual(classifyQuery('sanitaryware store', 'IN').key, 'plumbing_sanitary_products');
assert.strictEqual(classifyQuery('plumbing services', 'IN').intentType, 'service');
assert.strictEqual(classifyQuery('electrical supplies', 'IN').key, 'electrical_lighting_products');
assert.strictEqual(classifyQuery('electrical services', 'IN').intentType, 'service');
assert.strictEqual(classifyQuery('tile contractor', 'IN').intentType, 'service');
assert.strictEqual(classifyQuery('computer repair', 'IN').intentType, 'service');

console.log(`taxonomy_invariants: OK (${PRODUCT_TO_STORE_REGISTRY.length} families × ${COUNTRIES.length} countries)`);
