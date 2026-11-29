import assert from 'node:assert';
import { getAllDisplayPhones } from '../client/src/utils/phoneClassify.js';

console.log('Testing getAllDisplayPhones UI deduplication...');

const vendorWithDuplicates = {
  name: 'Prasanthi Hospitals',
  city: 'Vijayawada',
  country: 'IN',
  phone: '+91 98494 22540',
  mobilePhone: '+919849422540',
  landlinePhone: '098487 34048',
  phones: [
    '+91 98494 22540',
    '+919849422540',
    '098487 34048',
    '+91 98487 34048',
    '9849422540'
  ]
};

const dual = getAllDisplayPhones(vendorWithDuplicates, 'IN');

// dual.all must have EXACTLY 2 distinct phones (the 9849422540 mobile and 9848734048 phone)
assert.strictEqual(dual.all.length, 2, `Expected 2 distinct phones, got ${dual.all.length}: ${JSON.stringify(dual.all)}`);

const digits = dual.all.map(p => (p.e164 || p.display).replace(/\D/g, '').slice(-10));
assert(digits.includes('9849422540'), 'Should contain 9849422540');
assert(digits.includes('9848734048'), 'Should contain 9848734048');

// Assert zero duplicate subscriber keys
assert.strictEqual(new Set(digits).size, dual.all.length, 'Every phone in dual.all must have a distinct 10-digit subscriber number');

console.log('✔ All UI phone deduplication tests passed!');
