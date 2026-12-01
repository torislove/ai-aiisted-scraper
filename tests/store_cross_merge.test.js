'use strict';

const assert = require('assert');
const store = require('../server/src/store');
const { normalizeLead } = require('../server/src/engines/contract');

console.log('Testing store cross-engine merging for Prasanthi Hospital exemplar...');

const testSuffix = Math.random().toString(36).slice(2, 7);
const venueName = `Prasanthi Apex Hospital ${testSuffix}`;
const venuePlural = `Prasanthi Apex Hospitals ${testSuffix}`;

const rndMob = '+91 9849' + Math.floor(100000 + Math.random() * 900000);
const rndGmap = '09848' + Math.floor(100000 + Math.random() * 900000);

// 1. Initial OSM harvest (POI without phone, campus coords at Syndicate Bank Colony)
const osmRaw = {
  name: venuePlural,
  city: 'Vijayawada',
  locality: 'Mutyalammapadu',
  area: 'Syndicate Bank Colony',
  address: 'Syndicate Bank Colony, Mutyalammapadu, Vijayawada',
  lat: 16.5271,
  lng: 80.6386,
  category: 'Hospital',
  country: 'IN',
  source: 'osm_poi'
};
const osmLead = normalizeLead(osmRaw, 'osm_poi');
const res1 = store.saveVendor(osmLead, 'test_session_isolated');
assert(res1 && res1.lead, 'OSM lead should be saved');
const targetId = res1.lead.id;

// 2. Incoming Google Maps harvest (front road entrance, placeId, phone rndGmap)
const gmapRaw = {
  name: venueName,
  city: 'Vijayawada',
  locality: 'Satyanarayanapuram',
  address: '21-8-71A, near Govt. Press, Mutyalammapadu, Satyanarayanapuram, Vijayawada, Andhra Pradesh 520011',
  lat: 16.527167,
  lng: 80.638646,
  phone: rndGmap,
  phones: [rndGmap],
  placeId: `ChIJ_${testSuffix}`,
  category: 'Hospital',
  country: 'IN',
  source: 'gmap_direct_rpc'
};
const gmapLead = normalizeLead(gmapRaw, 'gmap_direct_rpc');
const res2 = store.saveVendor(gmapLead, 'test_session_isolated');

assert.strictEqual(res2.isNew, false, 'GMap lead should merge into existing record');
assert.strictEqual(res2.lead.id, targetId, 'GMap lead should merge into the same canonical id');
assert.strictEqual(res2.lead.placeId, `ChIJ_${testSuffix}`, 'placeId should be merged');
assert.strictEqual(res2.lead.phones.length, 1, 'Should have 1 phone after GMap');

// 3. Incoming JustDial harvest (mobile rndMob, rating 4.4, reviews 7)
const jdRaw = {
  name: venuePlural,
  city: 'Vijayawada',
  locality: 'Mutyalammapadu',
  phone: rndMob,
  mobilePhone: rndMob.replace(/\s+/g, ''),
  phones: [rndMob, rndMob.replace(/\s+/g, '')],
  rating: 4.4,
  reviewsCount: 7,
  category: 'Hospitals',
  country: 'IN',
  source: 'justdial'
};
const jdLead = normalizeLead(jdRaw, 'justdial');
const res3 = store.saveVendor(jdLead, 'test_session_isolated');

assert.strictEqual(res3.isNew, false, 'JustDial lead should merge into existing record');
assert.strictEqual(res3.lead.id, targetId, 'JustDial lead should merge into the same canonical id');

// Verify JustDial phone merged cleanly without dropping Google Maps phone
const finalLead = store.getVendorById(targetId);
assert(finalLead, 'Should find final merged lead');
assert.strictEqual(finalLead.phones.length, 2, `Expected exactly 2 distinct phones, got ${finalLead.phones.length}: ${JSON.stringify(finalLead.phones)}`);
assert.strictEqual(finalLead.rating, 4.4, 'Rating should be merged');
assert.strictEqual(finalLead.reviewsCount, 7, 'Reviews count should be merged');
assert(finalLead.sourceCount >= 3, `Expected at least 3 sources, got ${finalLead.sourceCount}`);

// 4. Cross-session category/subcategory isolation check:
// A later scrape session for "Dental Clinic" matching the same entity must NOT pollute
// the earlier "Hospital" session's category, subcategory, query, or searchZone, nor vice versa.
const dentalRaw = {
  name: venueName,
  city: 'Vijayawada',
  phone: rndMob,
  category: 'Dental Clinic',
  subcategory: 'Dental Clinics & Dental Care',
  matchedSubcategory: 'Implant & Cosmetic Dentistry',
  query: 'dentists',
  searchZone: 'Benz Circle',
  country: 'IN',
  source: 'gmap_direct_rpc'
};
const dentalLead = normalizeLead(dentalRaw, 'gmap_direct_rpc');
dentalLead.query = 'dentists';
dentalLead.searchZone = 'Benz Circle';
const resDental = store.saveVendor(dentalLead, 'test_session_dental_iso');
assert.strictEqual(resDental.lead.id, targetId, 'Should deduplicate to same entity');
assert.strictEqual(resDental.lead.category, 'Dental Clinic', 'Second session must see its own category');
assert.strictEqual(resDental.lead.subcategory, 'Dental Clinics & Dental Care', 'Second session must see its own subcategory');
assert.strictEqual(resDental.lead.query, 'dentists', 'Second session must see its own query');

const origSessView = store.getVendorsBySession('test_session_isolated').find((l) => l.id === targetId);
assert(origSessView, 'Original session must still contain the lead');
assert.strictEqual(origSessView.category, 'Hospital', 'Previous session category must remain isolated');
assert.strictEqual(origSessView.query !== 'dentists', true, 'Previous session query must not be overwritten');
const dentalSessView = store.getVendorsBySession('test_session_dental_iso').find((l) => l.id === targetId);
assert.strictEqual(dentalSessView.category, 'Dental Clinic', 'New session projection must keep Dental Clinic');
assert.strictEqual(dentalSessView.matchedSubcategory, 'Implant & Cosmetic Dentistry', 'New session matchedSubcategory must be isolated');

console.log('✔ All store cross-engine merging tests passed!');
