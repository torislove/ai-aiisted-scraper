'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { normalizeScrapeIntent } = require('../server/src/services/queryNormalizer');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');
const { getSubvectorsForQuery } = require('../server/src/taxonomy');
const { UMBRELLA_REGISTRY } = require('../server/src/taxonomy/umbrellas');
const { PRODUCT_TO_STORE_REGISTRY } = require('../server/src/taxonomy/intentDifferentiator');
const { getOrLearnCategory } = require('../server/src/taxonomy/adaptiveLearner');
const { resolveOsmTagFilter } = require('../server/src/engines/osmPoi');
const { pumpMatchingVaultLeads } = require('../server/src/services/vaultPrePump');
const store = require('../server/src/store');

const PRIMARY_5 = ['IN', 'US', 'GB', 'AU', 'AE'];

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('Running Universal All-Categories, All-28-Umbrellas, Singular/Plural & 5-Country Purity Suite...');

// 1. ALL 28 Umbrellas x 5 Primary Countries + Trap Purity
test('All 28 umbrellas localize across IN, US, GB, AU, AE and reject cross-sector traps', () => {
  const UMBRELLA_CASES = [
    ['hospital', 'hospitals', 'hospitals', { name: 'Care Multi-Speciality Hospital', category: 'Hospital' }, { name: 'MedPlus Pharmacy', category: 'Pharmacy' }],
    ['clinic', 'clinics', 'clinics', { name: 'Apollo Family Clinic', category: 'Medical clinic' }, { name: 'Lenskart Opticals', category: 'Optician' }],
    ['dentist', 'dentists', 'dental', { name: 'Clove Dental Clinic', category: 'Dental clinic' }, { name: 'Apollo Multi-Speciality Hospital', category: 'Hospital' }],
    ['school', 'schools', 'schools', { name: 'Oakridge International School', category: 'High school' }, { name: 'Allen IIT JEE Coaching', category: 'Coaching center' }],
    ['college', 'colleges', 'colleges', { name: 'Osmania Engineering College', category: 'Engineering college' }, { name: 'Sunflower Kindergarten Preschool', category: 'Preschool' }],
    ['contractor', 'contractors', 'contractors', { name: 'Apex Civil & Building Contractors', category: 'General contractor' }, { name: 'Laxmi Hardware', category: 'Hardware store' }],
    ['lawyer', 'lawyers', 'lawyers', { name: 'Shardul Amarchand Law Firm', category: 'Law firm' }, { name: 'Quick Stamp & Xerox', category: 'Copy shop' }],
    ['restaurant', 'restaurants', 'restaurants', { name: 'Paradise Biryani Restaurant', category: 'Restaurant' }, { name: 'Reliance Fresh Supermarket', category: 'Supermarket' }],
    ['hotel', 'hotels', 'hotels', { name: 'Taj Krishna Hotel', category: 'Hotel' }, { name: 'Balaji Boys Hostel & PG', category: 'Hostel' }],
    ['travel agency', 'travel agencies', 'travel_tourism', { name: 'Thomas Cook Holiday & Tour Operators', category: 'Travel agency' }, { name: 'Blue Dart Courier & Cargo', category: 'Courier service' }],
    ['auto service', 'auto services', 'automotive', { name: 'Bosche Car Service Garage', category: 'Auto repair shop' }, { name: 'Royal Oak Furniture Showroom', category: 'Furniture showroom' }],
    ['salon', 'salons', 'salons', { name: 'Lakme Beauty Salon', category: 'Beauty salon' }, { name: 'Naturals Salon Equipment Supply', category: 'Beauty supply store' }],
    ['realtor', 'realtors', 'real_estate', { name: 'Knight Frank Real Estate Advisors', category: 'Real estate agency' }, { name: 'Sri Sai Hardware', category: 'Hardware store' }],
    ['accountant', 'accountants', 'financial', { name: 'Deloitte Chartered Accountants', category: 'Accountant' }, { name: 'HDFC ATM', category: 'ATM' }],
    ['manufacturer', 'manufacturers', 'manufacturing', { name: 'Bharat Precision CNC Manufacturing', category: 'Manufacturer' }, { name: 'Big Bazaar Retail', category: 'Department store' }],
    ['wholesaler', 'wholesalers', 'wholesale', { name: 'Metro Wholesale Distributors', category: 'Wholesaler' }, { name: 'Asian Paints Dealer Store', category: 'Paint store' }],
    ['pharmacy', 'pharmacies', 'pharmacies', { name: 'Apollo Pharmacy & Chemists', category: 'Pharmacy' }, { name: 'Clove Dental Clinic', category: 'Dental clinic' }],
    ['diagnostic', 'diagnostics', 'diagnostics', { name: 'Vijaya Diagnostic & Pathology Lab', category: 'Diagnostic center' }, { name: 'Dr. Reddy Dental Lab & Implants', category: 'Dental clinic' }],
    ['retail store', 'retail stores', 'retail', { name: 'Shoppers Stop Retail Store', category: 'Department store' }, { name: 'Apex Law Chambers', category: 'Lawyer' }],
    ['software company', 'software companies', 'it_software', { name: 'TCS Software Development', category: 'Software company' }, { name: 'Dell Computer Store', category: 'Computer store' }],
    ['courier', 'couriers', 'logistics', { name: 'Blue Dart Courier & Logistics', category: 'Logistics service' }, { name: 'MakeMyTrip Travel Desk', category: 'Travel agency' }],
    ['gym', 'gyms', 'fitness', { name: 'Golds Gym & Fitness Center', category: 'Gym' }, { name: 'MuscleBlaze Supplement Shop', category: 'Health food store' }],
    ['event planner', 'event planners', 'events', { name: 'Dream Wedding & Event Planners', category: 'Event planner' }, { name: 'Phoenix Marketcity', category: 'Shopping mall' }],
    ['photographer', 'photographers', 'photography', { name: 'Rao Wedding Photography Studio', category: 'Photographer' }, { name: 'Croma Camera Shop', category: 'Electronics store' }],
    ['caterer', 'caterers', 'catering', { name: 'Royal Wedding Caterers', category: 'Caterer' }, { name: 'Grand Banquet Hall', category: 'Banquet hall' }],
    ['banquet hall', 'banquet halls', 'banquet_halls', { name: 'Shubham Banquet & Function Hall', category: 'Banquet hall' }, { name: 'Raju Tent House Only', category: 'Tent house only' }],
    ['tent house', 'tent houses', 'tent_house', { name: 'Lakshmi Tent House & Shamiana', category: 'Party equipment rental' }, { name: 'Taj Palace Hotel', category: 'Hotel' }],
    ['kirana store', 'kirana stores', 'kirana', { name: 'Balaji Kirana & Provision Store', category: 'Grocery store' }, { name: 'Apollo Pharmacy', category: 'Pharmacy' }],
    ['veterinarian', 'veterinarians', 'veterinary', { name: 'Happy Paws Veterinary Hospital', category: 'Veterinary care' }, { name: 'Care Multi-Speciality Human Hospital', category: 'Hospital' }]
  ];

  assert.strictEqual(UMBRELLA_CASES.length, UMBRELLA_REGISTRY.length, 'Must test every single umbrella');

  for (const [sing, plur, expectedKey, goodLead, badLead] of UMBRELLA_CASES) {
    for (const cc of PRIMARY_5) {
      const qS = normalizeScrapeIntent(sing, '', cc).query;
      const qP = normalizeScrapeIntent(plur, '', cc).query;
      const cS = classifyQuery(qS, cc);
      const cP = classifyQuery(qP, cc);
      assert.strictEqual(cS.key, expectedKey, `${cc} singular "${sing}" -> ${cS.key} !== ${expectedKey}`);
      assert.strictEqual(cP.key, expectedKey, `${cc} plural "${plur}" -> ${cP.key} !== ${expectedKey}`);
      assert.strictEqual(cS.subvectors.length, cP.subvectors.length, `${cc} "${sing}" vs "${plur}" subvector count mismatch`);
      assert.ok(cS.subvectors.length >= 2, `${cc} "${expectedKey}" needs localized subvectors`);
      assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...goodLead }, cS), true, `${expectedKey} dropped valid lead ${goodLead.name}`);
      assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...badLead }, cS), false, `${expectedKey} leaked trap lead ${badLead.name}`);
    }
  }
});

// 2. ALL 22 Product Store Families x Singular/Plural x 5 Primary Countries + Generic Trap Elimination
test('All 22 product store families enforce strict purity & singular/plural equivalence across 5 countries', () => {
  const UNIVERSAL_BAD_TRAPS = [
    { name: 'Phoenix Marketcity', category: 'Shopping mall', exceptKeys: new Set(['shopping_malls']) },
    { name: 'Deekshitha General Store', category: 'General store', exceptKeys: new Set(['shopping_malls']) },
    { name: 'Unique Electronics Repair', category: 'Electronics repair shop', exceptKeys: new Set() },
    { name: 'Apollo Multi-Speciality Hospital', category: 'Hospital', exceptKeys: new Set() }
  ];

  const PRODUCT_CASES = [
    ['pvc pipe shop', 'pvc pipe shops', 'plumbing_sanitary_products', { name: 'Jaquar Bathroom & Sanitaryware Showroom', category: 'Hardware store' }, [{ name: 'Croma', category: 'Electronics store' }]],
    ['electrical shop', 'electrical shops', 'electrical_lighting_products', { name: 'Havells Galaxy Electricals', category: 'Electrical supply store' }, [{ name: 'Bajaj Electronics', category: 'Electronics store' }, { name: 'Croma', category: 'Electronics store' }]],
    ['paint store', 'paint stores', 'paint_waterproofing_chemicals', { name: 'Asian Paints Colour World', category: 'Hardware store' }, [{ name: 'Croma', category: 'Electronics store' }]],
    ['tile store', 'tile stores', 'tiles_marble_granite', { name: 'Kajaria Ceramic Tiles Showroom', category: 'Building materials store' }, [{ name: 'Croma', category: 'Electronics store' }]],
    ['hardware store', 'hardware stores', 'plywood_laminates_hardware', { name: 'Laxmi Hardware & Plywoods', category: 'Hardware store' }, [{ name: 'Croma', category: 'Electronics store' }]],
    ['computer shop', 'computer shops', 'computer_it_products', { name: 'Sri Sai Computers', category: 'Electronics store' }, [{ name: 'Sri Lakshmi Electricals', category: 'Electronics store' }, { name: 'Bajaj Electricals', category: 'Electrical supply store' }, { name: 'Croma', category: 'Electronics store' }]],
    ['mobile shop', 'mobile shops', 'mobile_phone_products', { name: 'Sangeetha Mobiles Store', category: 'Electronics store' }, [{ name: 'Lenovo Computer World', category: 'Computer store' }, { name: 'Croma', category: 'Electronics store' }]],
    ['appliance store', 'appliance stores', 'tv_appliance_products', { name: 'Croma TV & Home Appliances', category: 'Electronics store' }, [{ name: 'Lenovo Exclusive Computer Store', category: 'Computer store' }]],
    ['cctv dealer', 'cctv dealers', 'security_cctv_products', { name: 'Hikvision CCTV Security Systems', category: 'Electronics store' }, [{ name: 'Croma', category: 'Electronics store' }]],
    ['furniture store', 'furniture stores', 'home_furniture_products', { name: 'Royaloak Furniture & Sofa Showroom', category: 'Furniture store' }, [{ name: 'Laxmi Hardware', category: 'Hardware store' }, { name: 'Croma', category: 'Electronics store' }]],
    ['auto part store', 'auto parts stores', 'auto_tyre_products', { name: 'MRF Tyres & Auto Spares', category: 'Auto parts store' }, [{ name: 'Croma', category: 'Electronics store' }]],
    ['electronics store', 'electronics stores', 'consumer_electronics_products', { name: 'Best Buy Consumer Electronics', category: 'Electronics store' }, [{ name: 'Havells Cable Electricals', category: 'Electrical supply store' }]],
    ['jewellery shop', 'jewellery shops', 'jewellery_stores', { name: 'Tanishq Gold & Diamond Jewellers', category: 'Jewelry store' }, [{ name: 'Zara Clothing', category: 'Clothing store' }]],
    ['clothing store', 'clothing stores', 'clothing_apparel_stores', { name: 'Manyavar Saree & Apparel Boutique', category: 'Clothing store' }, [{ name: 'Tanishq Jewellers', category: 'Jewelry store' }]],
    ['bakery', 'bakeries', 'bakery_cake_products', { name: 'Karachi Bakery & Cakes', category: 'Bakery' }, [{ name: 'Paradise Biryani Restaurant', category: 'Restaurant' }]],
    ['florist', 'florists', 'florist_flower_products', { name: 'Ferns N Petals Florists', category: 'Florist' }, [{ name: 'Green Plant Nursery', category: 'Plant nursery' }]],
    ['book store', 'book stores', 'bookstore_stationery_products', { name: 'Crossword Bookshop & Stationery', category: 'Book store' }, [{ name: 'Allen IIT Coaching', category: 'Coaching center' }]],
    ['pet shop', 'pet shops', 'pet_shop_products', { name: 'Pet Paradise Aquarium & Pet Food', category: 'Pet store' }, [{ name: 'Happy Paws Veterinary Clinic', category: 'Veterinary care' }]],
    ['bike shop', 'bike shops', 'two_wheeler_bike_products', { name: 'Royal Enfield Motorcycle Showroom', category: 'Motorcycle dealer' }, [{ name: 'AutoZone Car Parts', category: 'Auto parts store' }]],
    ['optician', 'opticians', 'optical_eyewear_products', { name: 'Specsavers Opticals & Eyewear', category: 'Optician' }, [{ name: 'LV Prasad Eye Hospital', category: 'Eye hospital' }]],
    ['shopping mall', 'shopping malls', 'shopping_malls', { name: 'Westfield Shopping Mall', category: 'Shopping mall' }, [{ name: 'Dell Computer Store', category: 'Computer store' }]],
    ['medical supply', 'medical supplies', 'medical_pharma_products', { name: 'MedPlus Pharmacy & Chemists', category: 'Pharmacy' }, [{ name: 'Pet Paradise Store', category: 'Pet store' }]]
  ];

  assert.strictEqual(PRODUCT_CASES.length, PRODUCT_TO_STORE_REGISTRY.length, 'Must test every single product family');

  for (const [sing, plur, expectedKey, goodLead, extraTraps] of PRODUCT_CASES) {
    for (const cc of PRIMARY_5) {
      const nS = normalizeScrapeIntent(sing, '', cc).query;
      const nP = normalizeScrapeIntent(plur, '', cc).query;
      assert.ok(!/shopping mills/i.test(nS) && !/shopping mills/i.test(nP), `"${nP}" corrupted shopping malls to mills!`);
      const cS = classifyQuery(nS, cc);
      const cP = classifyQuery(nP, cc);
      assert.strictEqual(cS.key, expectedKey, `${cc} "${sing}" -> ${cS.key}`);
      assert.strictEqual(cP.key, expectedKey, `${cc} "${plur}" -> ${cP.key}`);
      assert.strictEqual(cS.intentType, 'store');
      assert.strictEqual(cP.intentType, 'store');
      assert.strictEqual(cS.subvectors.length, cP.subvectors.length, `${cc} "${sing}" vs "${plur}" subvector mismatch`);
      assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...goodLead }, cS), true, `${expectedKey} dropped valid lead ${goodLead.name}`);
      for (const trap of extraTraps) {
        assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...trap }, cS), false, `${expectedKey} leaked ${trap.name}`);
      }
      for (const baseTrap of UNIVERSAL_BAD_TRAPS) {
        if (baseTrap.exceptKeys.has(expectedKey)) continue;
        assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', name: baseTrap.name, category: baseTrap.category }, cS), false, `${expectedKey} leaked universal trap ${baseTrap.name}`);
      }
    }
  }
});

// 3. 5 Sovereign Country Vernacular & Regional Niche Coverage + Singular/Plural
test('All 5 primary countries resolve regional vernaculars cleanly in singular & plural', () => {
  const VERNACULARS = [
    ['IN', 'ca firm', 'ca firms', 'financial', { name: 'Rao & Co Chartered Accountants', category: 'Chartered accountant' }, { name: 'ABC Hardware', category: 'Hardware store' }],
    ['IN', 'coaching center', 'coaching centers', 'coaching_tuition', { name: 'Allen IIT JEE Coaching Institute', category: 'Coaching center' }, { name: 'Little Kids Preschool', category: 'Preschool' }],
    ['US', 'cpa firm', 'cpa firms', 'financial', { name: 'Deloitte CPA Tax Advisors', category: 'Certified public accountant' }, { name: 'Walmart Supercenter', category: 'Supermarket' }],
    ['US', 'auto repair', 'auto repairs', 'automotive', { name: 'Caliber Auto Repair & Body', category: 'Auto repair shop' }, { name: 'CVS Drugstore', category: 'Pharmacy' }],
    ['GB', 'mot garage', 'mot garages', 'automotive', { name: 'Halfords MOT & Car Garage', category: 'Car repair and maintenance' }, { name: 'Tesco Supermarket', category: 'Supermarket' }],
    ['AU', 'optometrist', 'optometrists', 'optical_eyewear_products', { name: 'OPSM Optometrist & Eyewear', category: 'Optician' }, { name: 'Sydney Dental Clinic', category: 'Dental clinic' }],
    ['AU', 'panel beater', 'panel beaters', 'au_panel_beaters', { name: 'Sydney Smash Repairs & Panel Beaters', category: 'Auto body shop' }, { name: 'Coles Supermarket', category: 'Supermarket' }],
    ['AE', 'typing center', 'typing centers', 'ae_typing_pro', { name: 'Al Najah Typing & Amer Center', category: 'Business center' }, { name: 'Carrefour Hypermarket', category: 'Hypermarket' }],
    ['AE', 'abaya', 'abayas', 'clothing_apparel_stores', { name: 'Dubai Luxury Abaya Boutique', category: 'Clothing store' }, { name: 'Al Ain Pharmacy', category: 'Pharmacy' }],
    ['AE', 'mep contractor', 'mep contractors', 'contractors', { name: 'Al Futtaim MEP Contracting', category: 'Contractor' }, { name: 'Lulu Hypermarket', category: 'Hypermarket' }]
  ];

  for (const [cc, sing, plur, expectedKey, goodLead, badLead] of VERNACULARS) {
    const cS = classifyQuery(normalizeScrapeIntent(sing, '', cc).query, cc);
    const cP = classifyQuery(normalizeScrapeIntent(plur, '', cc).query, cc);
    assert.strictEqual(cS.key, expectedKey, `${cc} "${sing}" -> ${cS.key}`);
    assert.strictEqual(cP.key, expectedKey, `${cc} "${plur}" -> ${cP.key}`);
    assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...goodLead }, cS), true, `${cc} "${sing}" dropped ${goodLead.name}`);
    assert.strictEqual(passesUniversalPurityGate({ source: 'gosom_google_maps_fast', ...badLead }, cS), false, `${cc} "${sing}" leaked ${badLead.name}`);
  }
});

// 4. Python directories & registry engines do NOT forge echoed categories
test('Python directories.py & practitioner registries never echo user query as lead category', () => {
  const pySrc = fs.readFileSync(path.join(__dirname, '../server/python/directories.py'), 'utf8');
  assert.ok(!/"category"\s*:\s*category\b/.test(pySrc), 'directories.py must never forge "category": category');

  const intlSrc = fs.readFileSync(path.join(__dirname, '../server/src/engines/registries/intlPractitionerEngine.js'), 'utf8');
  assert.ok(intlSrc.includes('passesUniversalPurityGate'), 'intlPractitionerEngine must enforce passesUniversalPurityGate');
  assert.ok(!intlSrc.includes('${String(category'), 'intlPractitionerEngine must not echo raw query into lead.category');

  const nppesSrc = fs.readFileSync(path.join(__dirname, '../server/src/engines/registries/nppesEngine.js'), 'utf8');
  assert.ok(nppesSrc.includes('passesUniversalPurityGate'), 'nppesEngine must enforce passesUniversalPurityGate');

  const practoSrc = fs.readFileSync(path.join(__dirname, '../server/src/engines/registries/practoEngine.js'), 'utf8');
  assert.ok(practoSrc.includes('passesUniversalPurityGate'), 'practoEngine must enforce passesUniversalPurityGate');

  // Verify wrong specialty doctors fail dermatologist / dentist gates across GB/AU/US/IN
  const dermAU = classifyQuery('dermatologists', 'AU');
  assert.strictEqual(passesUniversalPurityGate({ name: 'Dr. Sarah Lee Cardiology', category: 'Cardiology · Doctors & Medical Practitioners', source: 'au_healthengine_registry' }, dermAU), false);
  assert.strictEqual(passesUniversalPurityGate({ name: 'Dr. Emma Wilson', category: 'Dermatologist · Doctors & Medical Practitioners', source: 'au_healthengine_registry' }, dermAU), true);
});

// 5. OSM POI tags split colleges/schools, catering/restaurants, photography/events, diagnostics/hospitals cleanly
test('OSM tag resolution prevents cross-vertical POI bleed', () => {
  const colTags = resolveOsmTagFilter('colleges', 'venue');
  assert.ok(colTags.some((g) => g.tags.includes('"college"') && !g.tags.includes('"kindergarten"') && !g.tags.includes('"school"')));

  const schTags = resolveOsmTagFilter('schools', 'venue');
  assert.ok(schTags.some((g) => g.tags.includes('"school"') && !g.tags.includes('"college"')));

  const catTags = resolveOsmTagFilter('catering', 'service');
  assert.ok(catTags.some((g) => g.tags.includes('"caterer"') && !g.tags.includes('"restaurant"')));

  const photoTags = resolveOsmTagFilter('photographers', 'service');
  assert.ok(photoTags.some((g) => g.tags.includes('"photographer"')) && !photoTags.some((g) => g.tags.includes('"events_venue"')));

  const diagTags = resolveOsmTagFilter('diagnostics', 'healthcare');
  assert.ok(diagTags.some((g) => g.key === 'healthcare' && g.tags.includes('"laboratory"')));
  assert.ok(!diagTags.some((g) => g.tags.includes('"hospital"') || g.tags.includes('"doctors"')));
});

// 6. AdaptiveLearner never emits null strictFilterRe & rejects noise stores
test('AdaptiveLearner auto-builds domain regex filters so unknown searches stay pure', () => {
  const learned = getOrLearnCategory('custom robotics labs', 'US');
  assert.ok(learned && learned.strictFilterRe instanceof RegExp, 'AdaptiveLearner must produce compiled strictFilterRe');
  const cls = { ...learned, isGeneric: false, isParticular: true };
  assert.strictEqual(passesUniversalPurityGate({ name: 'Apex Robotics Lab', category: 'Education center', source: 'gosom_google_maps_fast' }, cls), true);
  assert.strictEqual(passesUniversalPurityGate({ name: 'Phoenix Marketcity', category: 'Shopping mall', source: 'gosom_google_maps_fast' }, cls), false);
});

// 7. Vault Pre-Pump & Cache Replay isolation across multiple categories
test('Vault pre-pump & findExistingLeadsForSearch block poisoned cross-category historical leads', () => {
  const tag = Date.now();
  const city = `PurityCity${tag}`;
  store.saveVendor({ id: `bad_mall_${tag}`, name: 'Croma', category: 'Electronics store', subcategory: 'Electrical Goods & Cable Stores', searchQuery: 'electrical shops', city, country: 'IN', phone: '+91 98480 11111', sessionId: `old1_${tag}`, ownerUserId: 'usr1' }, `old1_${tag}`);
  store.saveVendor({ id: `good_elec_${tag}`, name: 'Havells Galaxy Electricals', category: 'Electrical supply store', subcategory: 'Electrical Goods & Cable Stores', searchQuery: 'electrical shops', city, country: 'IN', phone: '+91 98480 22222', sessionId: `old2_${tag}`, ownerUserId: 'usr1' }, `old2_${tag}`);

  const pumped = pumpMatchingVaultLeads({
    query: 'electrical shops',
    city,
    country: 'IN',
    queriesToRun: getSubvectorsForQuery('electrical shops', 'IN'),
    sessionId: `new_${tag}`,
    ownerUserId: 'usr2'
  });
  assert.strictEqual(pumped.pumpedLeads.some((l) => l.name === 'Havells Galaxy Electricals'), true);
  assert.strictEqual(pumped.pumpedLeads.some((l) => l.name === 'Croma'), false);

  const replayed = store.findExistingLeadsForSearch({ city, query: 'electrical shops', country: 'IN', umbrellaKey: 'electrical_lighting_products' });
  assert.strictEqual(replayed.some((l) => l.name === 'Havells Galaxy Electricals'), true);
  assert.strictEqual(replayed.some((l) => l.name === 'Croma'), false);
});

// 8. 5-Country Trending, Slang, Abnormal Query Fixes & Singular/Plural Symmetry
test('5-country trending slang & abnormal queries keep intent, purity, OSM tags, and singular/plural symmetry', () => {
  const cases = [
    ['IN', 'wedding tent wale', 'tent_house', 'service'],
    ['IN', 'boys pg hostel', 'pg_hostels', 'service'],
    ['IN', 'bridal makeup artist', 'makeup_artists', 'service'],
    ['IN', 'water purifier repair', 'water_purifier_service', 'service'],
    ['IN', 'gold loan', 'gold_loan_finance', 'service'],
    ['IN', 'ev charging station', 'ev_charging_stations', 'service'],
    ['US', 'med spa', 'med_spa_aesthetics', 'service'],
    ['US', 'oil change shop', 'auto_lube_mot', 'service'],
    ['US', 'urgent care clinic', 'urgent_care_clinics', 'healthcare'],
    ['GB', 'carpet fitter', 'flooring_carpet_fitters', 'service'],
    ['GB', 'conveyancing solicitors', 'conveyancing_legal', 'service'],
    ['GB', 'off licence', 'bottle_shop_liquor', 'store'],
    ['AU', 'chippies', 'carpentry_joinery', 'service'],
    ['AU', 'sparkies', 'electrical_trades', 'service'],
    ['AU', 'bulk billing gp', 'clinics', 'healthcare'],
    ['AU', 'discount chemist', 'pharmacies', 'store'],
    ['AU', 'ndis providers', 'ndis_disability_care', 'service'],
    ['AE', 'amer center', 'ae_typing_pro', 'service'],
    ['AE', 'golden visa typing', 'ae_typing_pro', 'service'],
    ['AE', 'freezone company setup', 'business_formation_pro', 'service'],
    ['AE', 'perfume wholesale traders', 'oud_perfume_stores', 'b2b']
  ];
  for (const [cc, q, expectedKey, expectedIntent] of cases) {
    const norm = normalizeScrapeIntent(q, '', cc);
    assert.ok(!/\bweld/i.test(norm.query), `${cc} "${q}" corrupted to "${norm.query}"`);
    const cls = classifyQuery(norm.query, cc);
    assert.strictEqual(cls.key, expectedKey, `${cc} "${q}" -> ${cls.key}`);
    assert.strictEqual(cls.intentType, expectedIntent, `${cc} "${q}" intent -> ${cls.intentType}`);
    assert.ok(cls.strictFilterRe instanceof RegExp, `${cc} "${q}" missing strictFilterRe`);
  }

  // Singular/plural symmetry on newly added trending niches
  const pairs = [
    ['IN', 'gold loan', 'gold loans'],
    ['US', 'dumpster rental', 'dumpster rentals'],
    ['GB', 'carpet fitter', 'carpet fitters'],
    ['GB', 'locksmith', 'locksmiths'],
    ['AU', 'conveyancer', 'conveyancers'],
    ['AU', 'chippie', 'chippies'],
    ['AE', 'desert safari operator', 'desert safari operators'],
    ['AE', 'yacht charter', 'yacht charters']
  ];
  for (const [cc, sing, plur] of pairs) {
    const cS = classifyQuery(normalizeScrapeIntent(sing, '', cc).query, cc);
    const cP = classifyQuery(normalizeScrapeIntent(plur, '', cc).query, cc);
    assert.strictEqual(cS.key, cP.key, `${cc} singular/plural mismatch: ${sing}=${cS.key} vs ${plur}=${cP.key}`);
    assert.strictEqual(cS.intentType, cP.intentType, `${cc} intent mismatch: ${sing} vs ${plur}`);
  }

  // Verify OSM tag coverage for trending queries that previously returned 0 clauses
  assert.ok(resolveOsmTagFilter('ac repair near me', 'service').length > 0, 'ac repair must map to HVAC OSM tags');
  assert.ok(resolveOsmTagFilter('modular kitchen showroom', 'store').length > 0, 'modular kitchen must map to furniture OSM tags');
  assert.ok(resolveOsmTagFilter('ev charging station', 'service').some((c) => c.tags.includes('"charging_station"')));
  assert.ok(resolveOsmTagFilter('xerox and printing shop', 'service').some((c) => c.tags.includes('"copyshop"')));
});

console.log(`universal_all_categories_5countries_purity: ${passed} suites passed.`);
process.exit(process.exitCode || 0);
