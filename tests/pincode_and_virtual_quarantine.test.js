'use strict';

const assert = require('assert');
const { parseAddress } = require('../server/src/services/addressParser');
const { isVirtualProxyInPhone, isTollFreeNumber, parsePhoneDetails } = require('../server/src/engines/phoneUtils');
const { normalizeLead } = require('../server/src/engines/contract');
const store = require('../server/src/store');
const { extractBrandCore } = require('../server/src/services/goldenMerger');

console.log('=== TEST 1: PINCODE REMOVAL & ADDRESS PURITY ===');
// 1. Auto Nagar, Vijayawada must NEVER be stamped with Guntur 522006
const p1 = parseAddress('Auto Nagar, Vijayawada', 'IN', 'Vijayawada');
assert.strictEqual(p1.postalCode, '', 'Auto Nagar in Vijayawada must have empty postalCode if none in text (never Guntur 522006)');
assert.strictEqual(p1.city, 'Vijayawada', 'City must be Vijayawada');

// 2. Main Road, Vijayawada must NEVER be stamped with Guntur 522001
const p2 = parseAddress('Main Road, Vijayawada', 'IN', 'Vijayawada');
assert.strictEqual(p2.postalCode, '', 'Main Road in Vijayawada must not be stamped with Guntur 522001');

// 3. Authentic pincode in address text must be preserved accurately
const p3 = parseAddress('29-12-43, Venkataratnam Street, Suryaraopet, Vijayawada, Andhra Pradesh 520010', 'IN', 'Vijayawada');
assert.strictEqual(p3.postalCode, '520010', 'Authentic pincode 520010 must be preserved');
assert.strictEqual(p3.state, 'Andhra Pradesh', 'State must be Andhra Pradesh');

console.log('  -> Test 1 PASSED: Pincode logic cleanly removed with zero false injections.\n');

console.log('=== TEST 2: JUSTDIAL VIRTUAL IVR QUARANTINE ===');
const jdVirtualMobiles = [
  '+91 84015 87422',
  '+91 73830 66467',
  '+91 70412 06490',
  '+91 97246 33432',
  '+91 74116 61525',
  '+91 85112 34567',
  '+91 81051 29578',
  '+91 84880 45558',
  '+91 87924 83381',
  '+91 87329 59565'
];

for (const vmob of jdVirtualMobiles) {
  assert.strictEqual(isVirtualProxyInPhone(vmob), true, `Number ${vmob} must be recognized as JustDial virtual proxy`);
  const parsed = parsePhoneDetails(vmob, 'IN');
  assert.strictEqual(parsed.isMobile, false, `${vmob} must NOT be categorized as direct mobile`);
  assert.strictEqual(parsed.mobileVerified, 'Proxy', `${vmob} must be tagged with mobileVerified = Proxy`);
}

// Toll-free check
assert.strictEqual(isTollFreeNumber('018001024647'), true, '01800 number must be recognized as toll-free');
assert.strictEqual(isTollFreeNumber('18002082000'), true, '1800 number must be recognized as toll-free');

// Contract check: virtual phone must not become primary mobile
const rawJdLead = {
  name: 'Test Hospital',
  phone: '+91 84015 87422',
  mobilePhone: '+91 84015 87422',
  source: 'justdial'
};
const normLead = normalizeLead(rawJdLead, 'justdial');
assert.strictEqual(normLead.mobilePhone, '', 'Virtual proxy phone must NOT be assigned to mobilePhone');
assert.strictEqual(normLead.isVirtualProxy, true, 'isVirtualProxy must be true');
assert.strictEqual(normLead.mobileVerified, 'Proxy', 'mobileVerified must be Proxy');

console.log('  -> Test 2 PASSED: JustDial virtual IVRs and toll-free lines fully quarantined.\n');

console.log('=== TEST 3: BRAND CORE DEDUPLICATION & CAMPUS FUSION ===');
assert.strictEqual(extractBrandCore('Aster Ramesh Hospital', 'Vijayawada'), 'asterramesh');
assert.strictEqual(extractBrandCore('Manipal Hospital Department of Robotic Surgery', 'Vijayawada'), 'manipal');
assert.strictEqual(extractBrandCore('Sentini Super Speciality Hospital, Nabh Accredited Hospital', 'Vijayawada'), 'sentini');
assert.strictEqual(extractBrandCore('Sentini City Hospital | Best Multi-speciality Hospital in Vijayawada', 'Vijayawada'), 'sentinicity');

store.resetLeads();
const sid = 'test_dedup_session';

// 1. Ingest Google Maps flagship record
const gmapLead = normalizeLead({
  name: 'Aster Ramesh Hospital',
  city: 'Vijayawada',
  lat: 16.502,
  lng: 80.640,
  phone: '0866 244 2333',
  mobilePhone: '+91 98487 34048',
  placeId: 'ChIJAsterRamesh01',
  source: 'google_maps'
}, 'google_maps');
store.saveVendor(gmapLead, sid);

// 2. Ingest OpenStreetMap record on the same campus (within 300m)
const osmLead = normalizeLead({
  name: 'Aster Ramesh Hospitals',
  city: 'Vijayawada',
  lat: 16.503,
  lng: 80.641,
  phone: '0866 244 2333',
  source: 'openstreetmap'
}, 'openstreetmap');
store.saveVendor(osmLead, sid);

// 3. Ingest coordinate-free JustDial directory record with JustDial phone
const jdLead = normalizeLead({
  name: 'Aster Ramesh Hospital',
  city: 'Vijayawada',
  phone: '+91 98494 22540',
  source: 'justdial'
}, 'justdial');
store.saveVendor(jdLead, sid);

const sessionLeads = store.getVendorsBySession(sid);
assert.strictEqual(sessionLeads.length, 1, `Expected exactly 1 merged Aster Ramesh golden record, found ${sessionLeads.length}`);
const merged = sessionLeads[0];
assert.strictEqual(merged.placeId, 'ChIJAsterRamesh01', 'Golden placeId preserved from Google Maps');
assert.ok(merged.phones.length >= 2, `Phones array must contain multiple merged numbers, found ${merged.phones.length}`);

// 4. Ingest a distinct branch 5km away (Andhra Hospitals Bhavanipuram vs Governorpet)
const branch1 = normalizeLead({
  name: 'Andhra Hospitals',
  city: 'Vijayawada',
  locality: 'Governorpet',
  lat: 16.508,
  lng: 80.631,
  phone: '0866 257 4757',
  source: 'google_maps'
}, 'google_maps');
store.saveVendor(branch1, sid);

const branch2 = normalizeLead({
  name: 'Andhra Hospitals - Bhavanipuram',
  city: 'Vijayawada',
  locality: 'Bhavanipuram',
  lat: 16.526,
  lng: 80.598,
  phone: '0866 241 5757',
  source: 'google_maps'
}, 'google_maps');
store.saveVendor(branch2, sid);

const afterBranches = store.getVendorsBySession(sid);
assert.strictEqual(afterBranches.length, 3, `Expected 3 records (1 Aster Ramesh + 2 distinct Andhra Hospital branches), found ${afterBranches.length}`);

console.log('  -> Test 3 PASSED: Campus and coordinate-free entity deduplication succeeded without collapsing distinct branches.\n');

console.log('=== TEST 4: OUTER CORRIDOR EXPANSION ===');
const geo = require('../server/src/geo');
(async () => {
  const vjaEntry = await geo.resolveZonesAsync('Vijayawada', 'IN', { zoneMode: 'all', lockCountry: true });
  assert.ok(vjaEntry && Array.isArray(vjaEntry.zones), 'IN:vijayawada must resolve via live geo engine');
  const zoneNames = new Set(vjaEntry.zones.map(z => z.name.toLowerCase()));

  const expectedCorridors = [
    'poranki', 'penamaluru', 'tadigadapa', 'kanuru', 'ramavarappadu',
    'prasadampadu', 'enikepadu', 'nidamanuru', 'gannavaram', 'gollapudi',
    'ibrahimpatnam', 'vidyadharapuram', 'nunna', 'kankipadu', 'tadepalli', 'mangalagiri'
  ];

  for (const corridor of expectedCorridors) {
    assert.ok(zoneNames.has(corridor), `Outer corridor "${corridor}" must be present in IN:vijayawada zones`);
  }
  console.log(`  -> Test 4 PASSED: All 16 outer corridors verified in IN:vijayawada (${vjaEntry.zones.length} total zones).\n`);

  console.log('ALL TESTS PASSED CLEANLY (100% PASS RATE).');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
