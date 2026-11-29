'use strict';

const assert = require('assert');
const { normalizeLead } = require('../server/src/engines/contract');
const { mergeIntoExisting, buildCsvForLeads } = require('../server/src/store');

console.log('--- Running Photo & Logo Pipeline Tests ---');

// 1. Contract Photo & Logo Normalization
{
  const rawWithPhoto = {
    name: 'Sentini City Hospital',
    photo: 'https://lh5.googleusercontent.com/--EOcBXX7JJQ/AAAAAAAAAAI/AAAAAAAAAAA/9Z67yzvU99o/s400-p-k-no-ns-nd/photo.jpg',
    website: 'https://sentinicityhospital.com',
    city: 'Vijayawada',
    country: 'IN'
  };
  const lead1 = normalizeLead(rawWithPhoto, 'gmap_direct_rpc');
  assert.strictEqual(lead1.photo, rawWithPhoto.photo, 'Photo URL should match raw photo');
  assert.ok(lead1.logo.includes('google.com/s2/favicons?domain=sentinicityhospital.com'), 'Logo should use Google S2 favicon for domain');
  assert.ok(lead1.photos.includes(rawWithPhoto.photo), 'Photos array should contain primary photo');
  console.log('✓ Test 1 Passed: Contract normalized photo and generated Google S2 favicon logo.');
}

// 2. Contract Fallback when no website is provided
{
  const rawNoWeb = {
    name: 'Local Diagnostic Clinic',
    photo: 'https://lh4.googleusercontent.com/test-photo/s400/photo.jpg',
    city: 'Vijayawada'
  };
  const lead2 = normalizeLead(rawNoWeb, 'justdial_turbo');
  assert.strictEqual(lead2.photo, rawNoWeb.photo);
  assert.strictEqual(lead2.logo, rawNoWeb.photo, 'Logo should fallback to photo when no website exists');
  console.log('✓ Test 2 Passed: Contract logo correctly falls back to photo when no website.');
}

// 3. Store Non-Destructive Photo & Logo Merging
{
  const existing = {
    id: 'lead_test_123',
    name: 'Apollo Clinic',
    city: 'Vijayawada',
    country: 'IN',
    website: 'https://apolloclinic.com',
    logo: 'https://www.google.com/s2/favicons?domain=apolloclinic.com&sz=128',
    photo: '',
    photos: []
  };

  const incomingGmap = {
    name: 'Apollo Clinic',
    city: 'Vijayawada',
    country: 'IN',
    photo: 'https://lh3.googleusercontent.com/apollo-storefront/s400/photo.jpg',
    photos: ['https://lh3.googleusercontent.com/apollo-storefront/s400/photo.jpg', 'https://lh3.googleusercontent.com/apollo-interior/s400/photo.jpg'],
    logo: 'https://lh3.googleusercontent.com/apollo-storefront/s400/photo.jpg'
  };

  mergeIntoExisting(existing, incomingGmap);

  assert.strictEqual(existing.photo, incomingGmap.photo, 'Existing lead should inherit photo from incoming engine');
  assert.strictEqual(existing.logo, incomingGmap.logo, 'Generic favicon should upgrade to authentic venue photo/logo');
  assert.strictEqual(existing.photos.length, 2, 'Photos array should merge all distinct incoming photos');
  console.log('✓ Test 3 Passed: Store seamlessly merged photo, upgraded logo, and unified gallery.');
}

// 4. CSV Export Includes Photo and Logo Columns
{
  const testLeads = [
    {
      name: 'Manipal Hospital',
      category: 'Hospital',
      matchedSubcategory: 'Multi-Speciality Hospitals',
      searchZone: 'Tadepalle',
      phone: '+91 866 249 9999',
      mobilePhone: '+91 98480 12345',
      mobileVerified: 'Yes',
      website: 'https://manipalhospitals.com',
      photo: 'https://lh4.googleusercontent.com/manipal-building/s400/photo.jpg',
      logo: 'https://www.google.com/s2/favicons?domain=manipalhospitals.com&sz=128',
      city: 'Vijayawada',
      country: 'IN',
      rating: 4.8,
      reviewsCount: 3200
    }
  ];

  const csv = buildCsvForLeads(testLeads);
  const lines = csv.split('\n');
  assert.ok(lines[0].includes('Photo'), 'CSV Header must include Photo column');
  assert.ok(lines[0].includes('Logo'), 'CSV Header must include Logo column');
  assert.ok(lines[1].includes('manipal-building'), 'CSV Row must include Photo URL');
  assert.ok(lines[1].includes('google.com/s2/favicons'), 'CSV Row must include Logo URL');
  console.log('✓ Test 4 Passed: CSV Export successfully formatted Photo and Logo columns.');
}

console.log('\n--- All Photo & Logo Pipeline Tests Passed Successfully! ---');
