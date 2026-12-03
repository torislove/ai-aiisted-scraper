'use strict';

const assert = require('assert');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');
const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const { resolveOsmTagFilter } = require('../server/src/engines/osmPoi');
const { parseContactDataFromHtml, discoverContactSubpages } = require('../server/src/engines/contactExtractor');
const { cardsToLeads } = require('../server/src/engines/serp');
const { parseSerpCardsForLead } = require('../server/src/services/leadEnricher');

const ALL_11_COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE', 'CA', 'DE', 'FR', 'IE', 'NZ', 'SG'];

// 1. Travel & Tourism umbrella across all 11 countries
for (const cc of ALL_11_COUNTRIES) {
  const cls = classifyQuery('travel agencies', cc);
  assert.strictEqual(cls.key, 'travel_tourism', `${cc} travel agencies resolved to ${cls.key}`);
  const subs = getSubvectorsForQuery('travel agencies', cc);
  assert.ok(Array.isArray(subs) && subs.length >= 4, `${cc} missing travel_tourism subvectors`);
  assert.strictEqual(
    passesUniversalPurityGate({ source: 'gosom_google_maps_fast', name: 'Apex Holidays & Tour Operators', category: 'Travel agency' }, cls),
    true,
    `${cc} rejected valid travel agency`
  );
  assert.strictEqual(
    passesUniversalPurityGate({ source: 'gosom_google_maps_fast', name: 'Blue Dart Courier & Cargo', category: 'Courier service' }, cls),
    false,
    `${cc} leaked courier under travel_tourism`
  );
}

// 2. Typo normalization for hotel/travel terms
assert.strictEqual(normalizeScrapeIntent('hotl', 'Goa', 'IN').query, 'hotels');
assert.strictEqual(normalizeScrapeIntent('travle', 'Dubai', 'AE').query, 'travel');

// 3. OSM tag mapping for hotels, homestays, travel agencies, and tourist transport
const hotelTags = resolveOsmTagFilter('Boutique Hotels & Homestays', 'venue');
assert.ok(hotelTags.some((c) => c.key === 'tourism' && c.tags.includes('"hotel"') && c.tags.includes('"chalet"')));
assert.ok(hotelTags.some((c) => c.key === 'leisure' && c.tags.includes('"resort"')));

const travelTags = resolveOsmTagFilter('Travel Agencies & Tour Operators', 'service');
assert.ok(travelTags.some((c) => c.key === 'office' && c.tags.includes('"travel_agent"')));
assert.ok(travelTags.some((c) => c.key === 'shop' && c.tags.includes('"travel_agency"')));

const cabTags = resolveOsmTagFilter('Airport Transfer & Taxi Service', 'service');
assert.ok(cabTags.some((c) => c.key === 'amenity' && c.tags.includes('"taxi"') && c.tags.includes('"car_rental"')));

// 4. Contact extractor hospitality routes & General Manager / Reservation Manager extraction
const subpages = discoverContactSubpages(`
  <a href="/reservations">Reservations</a>
  <a href="/packages">Tour Packages</a>
  <a href="/concierge">Concierge</a>
  <a href="/privacy">Privacy</a>
`, 'https://palmresort.example/');
assert.ok(subpages.includes('https://palmresort.example/reservations'));
assert.ok(subpages.includes('https://palmresort.example/packages'));
assert.ok(subpages.includes('https://palmresort.example/concierge'));

const hotelHtml = `
  <html><body>
    <p>General Manager: Vikram Nair</p>
    <a href="mailto:reservations@palmresort.example">Book Room</a>
    <a href="tel:+919849012345">+91 98490 12345</a>
  </body></html>
`;
const parsedHotel = parseContactDataFromHtml(hotelHtml, 'IN');
assert.ok(parsedHotel.emails.includes('reservations@palmresort.example'));
assert.strictEqual(parsedHotel.decisionMaker?.name, 'Vikram Nair');
assert.match(parsedHotel.decisionMaker?.title || '', /GENERAL MANAGER/i);

// Lowercase prose after "owner" must NOT be captured as a fake person name
const falseDm = parseContactDataFromHtml('<p>The owner of the apartment is responsible for check-in.</p>', 'IN');
assert.strictEqual(falseDm.decisionMaker, null);

// 5. SERP never saves OTA URLs (Booking/Tripadvisor/MMT/Viator) as official website
const serpLeads = cardsToLeads([
  {
    rawUrl: 'https://www.booking.com/hotel/in/palm-bay-resort.html',
    title: 'Palm Bay Resort - Goa',
    snippet: 'Palm Bay Resort in Goa. Call +91 98490 55667 or email stay@palmbaygoa.com.'
  },
  {
    rawUrl: 'https://www.palmbaygoa.com/rooms',
    title: 'Palm Bay Resort | Official Website Goa',
    snippet: 'Luxury beachfront resort in Goa. Reservations: +91 98490 55667 bookings@palmbaygoa.com'
  }
], 'hotels', 'Goa', 'IN');
assert.strictEqual(serpLeads.length, 2);
assert.strictEqual(serpLeads[0].website, '', 'OTA URL must not be saved as hotel official website');
assert.strictEqual(serpLeads[1].website, 'https://www.palmbaygoa.com/', 'Official hotel website must be preserved');

// 6. SERP card identity-locked email, website & social rescue for no-website leads
const rescued = parseSerpCardsForLead([
  {
    url: 'https://www.palmbaygoa.com/contact',
    title: 'Palm Bay Resort Goa - Contact Us',
    snippet: 'Palm Bay Resort, Calangute, Goa. Email reservations@palmbaygoa.com Phone +91 98490 55667'
  },
  {
    url: 'https://www.instagram.com/palmbaygoa/',
    title: 'Palm Bay Resort (@palmbaygoa) • Instagram',
    snippet: 'Palm Bay Resort in Goa - bookings@palmbaygoa.com'
  },
  {
    url: 'https://unrelatedhotel.com',
    title: 'Blue Ocean Villa Jaipur',
    snippet: 'Contact info@blueoceanjaipur.com'
  }
], { name: 'Palm Bay Resort', city: 'Goa', country: 'IN' }, 'IN');

assert.strictEqual(rescued.website, 'https://www.palmbaygoa.com');
assert.ok(rescued.emails.includes('reservations@palmbaygoa.com'));
assert.ok(!rescued.emails.includes('info@blueoceanjaipur.com'), 'Unrelated hotel email must not leak');
assert.strictEqual(rescued.instagram, 'https://instagram.com/palmbaygoa');
assert.ok(rescued.mobilePhone, 'Mobile phone should be extracted from SERP snippet');

console.log('hotel_travel_easy_engines: OK');
