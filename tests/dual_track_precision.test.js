'use strict';

const assert = require('assert');
const { normalizeCategory, disambiguateEntity } = require('../server/src/services/queryNormalizer');
const { resolveQuerySync } = require('../server/src/taxonomy/universalBrain');
const { normalizeLead } = require('../server/src/engines/contract');

console.log('🧪 Starting Dual-Track Precision & Semantic Shield Test Suite...\n');

// 1. Semantic Shield: investor never becomes inverter
console.log('1. Testing Semantic Typo Shield on Angel Investors:');
const test1 = normalizeCategory('angel investor');
assert.strictEqual(test1.value, 'angel investor', 'angel investor should remain angel investor');
assert.strictEqual(test1.changed, false);
console.log('   ✅ "angel investor" preserved cleanly without coercion');

const test2 = normalizeCategory('angel investers');
assert.strictEqual(test2.value, 'angel investors', 'angel investers should correct to angel investors');
assert.strictEqual(test2.changed, true);
console.log('   ✅ "angel investers" auto-corrected to "angel investors" (0% inverter)');

// 2. Entity Disambiguation Engine: Industry vs Individual Practitioner
console.log('\n2. Testing Entity Disambiguation Engine (Industry vs Practitioner):');
const e1 = disambiguateEntity('photography in guntur');
assert.strictEqual(e1.entityType, 'establishment');
assert.strictEqual(e1.isEstablishment, true);
console.log('   ✅ "photography in guntur" -> Business Establishment');

const e2 = disambiguateEntity('photographer in guntur');
assert.strictEqual(e2.entityType, 'individual');
assert.strictEqual(e2.isIndividual, true);
console.log('   ✅ "photographer in guntur" -> Individual Practitioner');

const e3 = disambiguateEntity('dental clinics in hyderabad');
assert.strictEqual(e3.entityType, 'establishment');
console.log('   ✅ "dental clinics" -> Business Establishment');

const e4 = disambiguateEntity('dental doctors in hyderabad');
assert.strictEqual(e4.entityType, 'individual');
console.log('   ✅ "dental doctors" -> Individual Practitioner');

const e5 = disambiguateEntity('angel investors in dallas');
assert.strictEqual(e5.entityType, 'individual');
console.log('   ✅ "angel investors" -> Individual Practitioner');

const e6 = disambiguateEntity('venture capital in london');
assert.strictEqual(e6.entityType, 'establishment');
console.log('   ✅ "venture capital" -> Business Establishment');

// 3. Universal Taxonomy Brain resolution across 5 nations
console.log('\n3. Testing 5-Country Universal Taxonomy Brain for Angel Investors:');
for (const cc of ['IN', 'US', 'GB', 'AU', 'AE']) {
  const resolved = resolveQuerySync('angel investors', cc);
  assert.ok(resolved, `Should resolve angel investors for ${cc}`);
  assert.strictEqual(resolved.key, 'angel_investors');
  assert.ok(resolved.subvectors.length >= 3, `Should have subvectors for ${cc}`);
  console.log(`   ✅ ${cc}: ${resolved.label} with ${resolved.subvectors.length} localized subvectors`);
}

// 4. Contract Schema: Practitioner fields & entityType preserved
console.log('\n4. Testing Lead Contract Schema for Individual Practitioners:');
const sampleDoctor = normalizeLead({
  name: 'Dr. Bharani Bellam',
  category: 'Doctors & Medical Practitioners',
  matchedSubcategory: 'Endocrinologist',
  clinicAffiliation: 'Aster Ramesh Hospital',
  city: 'Guntur',
  country: 'IN',
  phone: '0863-2377777',
  mobilePhone: '+91 98490 12345',
  entityType: 'individual',
  practoUrl: 'https://www.practo.com/guntur/doctor/dr-bharani-bellam',
  source: 'practo_registry'
}, 'practo_registry');

assert.strictEqual(sampleDoctor.entityType, 'individual');
assert.strictEqual(sampleDoctor.clinicAffiliation, 'Aster Ramesh Hospital');
assert.strictEqual(sampleDoctor.practoUrl, 'https://www.practo.com/guntur/doctor/dr-bharani-bellam');
assert.strictEqual(sampleDoctor.isMobile, true);
assert.strictEqual(sampleDoctor.whatsappAvailable, true);
console.log('   ✅ Individual doctor lead normalized with clinic affiliation, WhatsApp, and Practo profile');

console.log('\n🎉 ALL DUAL-TRACK PRECISION TESTS PASSED CLEANLY (100% SUCCESS)!');
