'use strict';

const assert = require('assert');
const { normalizeLead } = require('../server/src/engines/contract');
const { parsePhoneDetails } = require('../server/src/engines/phoneUtils');

console.log('Testing normalizeLead multi-phone deduplication...');

// Test 1: Spaced and unspaced variants of same phone are deduplicated
const lead1 = normalizeLead({
  name: 'Prasanthi Hospitals',
  city: 'Vijayawada',
  phone: '+91 98494 22540',
  mobilePhone: '+919849422540',
  phones: ['+91 98494 22540', '+919849422540'],
  country: 'IN'
}, 'justdial');

assert.strictEqual(lead1.phones.length, 1, `Expected 1 unique phone, got ${lead1.phones.length}: ${JSON.stringify(lead1.phones)}`);
assert.strictEqual(lead1.mobilePhone, '+91 98494 22540');
assert.strictEqual(lead1.isMobile, true);
assert.strictEqual(lead1.whatsappAvailable, true);

// Test 2: Dual phones (Google Maps landline + JustDial mobile) are both preserved
const lead2 = normalizeLead({
  name: 'Prasanthi Hospital',
  city: 'Vijayawada',
  phone: '098487 34048',
  mobilePhone: '+919849422540',
  phones: ['098487 34048', '+91 98494 22540', '+919849422540'],
  country: 'IN'
}, 'polyglot');

assert.strictEqual(lead2.phones.length, 2, `Expected 2 unique phones, got ${lead2.phones.length}: ${JSON.stringify(lead2.phones)}`);
assert(lead2.phones.some(p => p.includes('98494 22540')), 'Should contain JustDial mobile');
assert(lead2.phones.some(p => p.includes('98487 34048')), 'Should contain Google Maps mobile');
assert.strictEqual(lead2.isMobile, true);

// Test 3: Dummy phones are filtered out
const lead3 = normalizeLead({
  name: 'Fake Clinic',
  city: 'Vijayawada',
  phone: '9999999999',
  phones: ['9999999999', '1234567890'],
  country: 'IN'
}, 'osm');

assert.strictEqual(lead3.phones.length, 0, 'Dummy numbers should be filtered');

// Test 4: US NANP FIXED_LINE_OR_MOBILE must survive as a landline (no fake mobile)
const us = parsePhoneDetails('(415) 555-2671', 'US');
assert(us.landline, 'US ambiguous number should be kept as a landline');
assert.strictEqual(us.isLandline, true);
assert.strictEqual(us.mobile, '', 'US landline must not be stamped as a mobile');
assert.strictEqual(us.whatsappLink, '', 'US landline must not get a wa.me link');

// Test 5: Indian STD landlines with repeated digits must not be treated as dummy
const inLandline = parsePhoneDetails('044 2222 2222', 'IN');
assert(inLandline.landline, 'Indian landline with repeated digits should survive');
assert.strictEqual(inLandline.isLandline, true);
assert.strictEqual(inLandline.mobile, '');

// Test 6: Real dummy mobiles are still rejected
assert.strictEqual(parsePhoneDetails('9999999999', 'IN').primary, '');
assert.strictEqual(parsePhoneDetails('8180000000', 'IN').primary, '');

console.log('✔ All contract phone tests passed!');
