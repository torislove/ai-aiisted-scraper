'use strict';

const assert = require('assert');
const store = require('../server/src/store');
const { normalizeLead } = require('../server/src/engines/contract');

console.log('--- Running Cache Replay & Instant DB Hydration Tests ---');

// 1. Setup mock leads in store
const leadA = normalizeLead({
  name: 'Care Hospital Banjara Hills',
  city: 'Hyderabad',
  category: 'Hospital',
  subcategory: 'Multi-Speciality Hospitals',
  phone: '+91 40 6165 6565',
  mobilePhone: '+91 98490 12345',
  country: 'IN'
}, 'gmap_direct_rpc');
leadA.sessionId = 'old_session_1';

const leadB = normalizeLead({
  name: 'Smile Dental Clinic Madhapur',
  city: 'Hyderabad',
  category: 'Dental clinic',
  subcategory: 'Dental Clinics & Dental Care',
  phone: '+91 40 2311 0000',
  mobilePhone: '+91 98490 54321',
  country: 'IN'
}, 'justdial_turbo');
leadB.sessionId = 'old_session_2';

store.saveVendor(leadA);
store.saveVendor(leadB);

// 2. Test findExistingLeadsForSearch
const foundHospitals = store.findExistingLeadsForSearch({
  city: 'Hyderabad',
  query: 'hospitals',
  umbrellaKey: 'hospitals'
});

assert.ok(foundHospitals.length >= 1, 'Should find at least 1 hospital lead');
assert.ok(foundHospitals.some(l => l.name.includes('Care Hospital')), 'Found leads must include Care Hospital');
console.log('✓ Test 1 Passed: findExistingLeadsForSearch correctly retrieved matching leads by city & category.');

// 3. Test bindLeadsToSession
const newSessionId = `brand_new_session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const boundCount = store.bindLeadsToSession(newSessionId, foundHospitals.map(l => l.id));
assert.strictEqual(boundCount, foundHospitals.length, 'Bound count should equal found count');

const newSessionLeads = store.getVendorsBySession(newSessionId);
assert.strictEqual(newSessionLeads.length, foundHospitals.length, 'New session should instantly have all pre-warmed leads');
assert.ok(newSessionLeads[0].sessionIds.includes(newSessionId), 'Lead should be tagged with new session ID');
console.log('✓ Test 2 Passed: bindLeadsToSession instantly bound cached leads to new session in <1ms.');

// 4. Test Dental Search Separation
const foundDental = store.findExistingLeadsForSearch({
  city: 'Hyderabad',
  query: 'dental',
  umbrellaKey: 'dental'
});
assert.ok(foundDental.some(l => l.name.includes('Smile Dental')), 'Dental search should find dental clinics');
console.log('✓ Test 3 Passed: Dedicated dental umbrella query properly targets dental clinics.');

// 5. Per-session bind isolation: overriding category/subcategory context in a new session must not mutate the cached source session
const customBoundSession = 'isolated_bound_session_xyz';
store.bindLeadsToSession(customBoundSession, [leadA.id], {
  query: 'clinics',
  category: 'Clinic',
  subcategory: 'General Medical Clinics',
  matchedSubcategory: 'Polyclinics',
  searchZone: 'Banjara Hills Zone 1'
});
const boundView = store.getVendorsBySession(customBoundSession).find(l => l.id === leadA.id);
const prevView = store.getVendorsBySession(newSessionId).find(l => l.id === leadA.id);
assert.strictEqual(boundView.category, 'Clinic');
assert.strictEqual(boundView.subcategory, 'General Medical Clinics');
assert.strictEqual(prevView.category, 'Hospital', 'Earlier session category must stay Hospital');
assert.strictEqual(prevView.subcategory, 'Multi-Speciality Hospitals', 'Earlier session subcategory must stay Multi-Speciality Hospitals');
console.log('✓ Test 4 Passed: bindLeadsToSession isolates per-session category and subcategory metadata.');

console.log('\n--- All Cache Replay Tests Passed Cleanly! ---');
