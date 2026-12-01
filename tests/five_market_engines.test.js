'use strict';

/**
 * Offline five-market verification.
 * Proves, without any network call, that IN / US / GB / AU / AE each have:
 *   - a resolvable zone plan with bounds,
 *   - a strict geographic gate that rejects out-of-country leads,
 *   - country-correct phone contracts (mobile vs landline, no fake WhatsApp),
 *   - a complete engine stack in the matrix,
 *   - directory-engine wiring in the per-zone coordinator.
 * Live engine reachability is covered separately by scripts/verify/five-market-engines.mjs.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const geo = require('../server/src/geo');
const countryRegistry = require('../server/src/countryRegistry');
const { normalizeLead } = require('../server/src/engines/contract');
const { parsePhoneDetails } = require('../server/src/engines/phoneUtils');
const { classifyQuery } = require('../server/src/taxonomy/classifier');
const { resolveQuerySync } = require('../server/src/taxonomy/universalBrain');
const matrix = require('../server/src/services/engineMatrix');

const CASES = [
  { cc: 'IN', city: 'Hyderabad', category: 'hospitals', lat: 17.385, lng: 78.4867 },
  { cc: 'US', city: 'Dallas', category: 'plumbers', lat: 32.7767, lng: -96.797 },
  { cc: 'GB', city: 'London', category: 'plumbers', lat: 51.5074, lng: -0.1278 },
  { cc: 'AU', city: 'Sydney', category: 'plumbers', lat: -33.8688, lng: 151.2093 },
  { cc: 'AE', city: 'Dubai', category: 'plumbers', lat: 25.2048, lng: 55.2708 }
];

function checkMatrix() {
  const report = matrix.validateMatrix();
  assert.strictEqual(report.ok, true, 'Engine matrix must cover all five markets');
  assert.deepStrictEqual([...matrix.MARKETS].sort(), ['AE', 'AU', 'GB', 'IN', 'US']);
  for (const cc of matrix.MARKETS) {
    const entry = report.markets[cc];
    assert.ok(entry.zoneEngineCount >= 3, `${cc} needs at least 3 zone-layer engines, got ${entry.zoneEngineCount}`);
    assert.ok(entry.cityEngineCount >= 1, `${cc} needs at least 1 city-layer engine`);
    assert.deepStrictEqual(entry.missing, [], `${cc} is missing required engines`);
    assert.strictEqual(entry.covered, true);
  }
  // Country-specific directory routing must stay distinct.
  assert.deepStrictEqual(matrix.marketsForEngine('yellowpages'), ['US']);
  assert.deepStrictEqual(matrix.marketsForEngine('justdial'), ['IN']);
  assert.deepStrictEqual(matrix.marketsForEngine('directory'), ['GB', 'AU', 'AE']);
  assert.strictEqual(matrix.enginesForCountry('FR').length, 0, 'Unsupported market must return no engines');
  console.log(`   ✅ engine matrix: ${Object.keys(matrix.ENGINES).length} engines across 5 markets`);
}

function checkCountryRegistry() {
  assert.deepStrictEqual(countryRegistry.getEnabledCountryCodes().sort(), ['AE', 'AU', 'GB', 'IN', 'US']);
  assert.throws(() => countryRegistry.assertCountryEnabled('FR'), /not enabled/i);
  assert.deepStrictEqual([...geo.ACTIVE_MARKETS].sort(), ['AE', 'AU', 'GB', 'IN', 'US']);
  console.log('   ✅ country governance: exactly IN/US/GB/AU/AE enabled, FR rejected');
}

function checkZonesAndBounds() {
  for (const { cc, city, lat, lng } of CASES) {
    const key = geo.resolveCityKey(city, cc);
    assert.ok(key, `${cc}: ${city} must resolve to a city key`);
    const plan = geo.resolveZones(city, cc);
    assert.strictEqual(plan.country, cc, `${cc}: zone plan country mismatch`);
    assert.ok(Array.isArray(plan.zones) && plan.zones.length > 0, `${cc}: zone plan is empty`);
    assert.ok(plan.bounds, `${cc}: zone plan is missing bounds`);
    for (const zone of plan.zones.slice(0, 5)) {
      assert.ok(Number.isFinite(Number(zone.lat)) && Number.isFinite(Number(zone.lng)), `${cc}: zone without coordinates`);
    }

    // In-market coordinate must pass the geo gate.
    assert.strictEqual(
      geo.isWithinCityBounds({ name: `${city} Demo Co`, city, country: cc, lat, lng }, city, plan),
      true,
      `${cc}: in-market lead at ${lat},${lng} was wrongly rejected`
    );
    // A coordinate from another market must fail closed.
    const foreign = CASES.find((c) => c.cc !== cc);
    assert.strictEqual(
      geo.isWithinCityBounds({ name: 'Foreign Co', city: foreign.city, country: cc, lat: foreign.lat, lng: foreign.lng }, city, plan),
      false,
      `${cc}: out-of-market coordinate (${foreign.cc}) was wrongly accepted`
    );
    console.log(`   ✅ ${cc} ${city}: ${plan.zones.length} zones, bounds gate both ways`);
  }
}

function checkPhones() {
  const cases = [
    { phone: '+91 98480 12345', cc: 'IN', field: 'mobile', prefix: '+91' },
    { phone: '044 2222 2222', cc: 'IN', field: 'landline', prefix: '044' },
    { phone: '(214) 555-0199', cc: 'US', field: 'landline', prefix: '(214)' },
    { phone: '020 7946 0958', cc: 'GB', field: 'landline', prefix: '020' },
    { phone: '(02) 9374 4000', cc: 'AU', field: 'landline', prefix: '(02)' },
    { phone: '+971 50 123 4567', cc: 'AE', field: 'mobile', prefix: '+971' }
  ];
  for (const c of cases) {
    const parsed = parsePhoneDetails(c.phone, c.cc);
    assert.ok(parsed.primary, `${c.cc}: ${c.phone} must survive as primary`);
    assert.ok(parsed[c.field], `${c.cc}: ${c.phone} must be detected as ${c.field}`);
    assert.ok(parsed.primary.startsWith(c.prefix) || parsed[c.field].includes(parsed.primary.replace(/\D/g, '').slice(-6)), `${c.cc}: unexpected normalisation ${parsed.primary}`);
  }

  const inMobile = parsePhoneDetails('+91 98480 12345', 'IN');
  assert.ok(inMobile.whatsappLink.includes('919848012345'), 'IN mobile must get a real wa.me link');

  for (const landline of [['(214) 555-0199', 'US'], ['020 7946 0958', 'GB'], ['(02) 9374 4000', 'AU']]) {
    const parsed = parsePhoneDetails(landline[0], landline[1]);
    assert.strictEqual(parsed.whatsappLink, '', `${landline[1]} landline must never get a WhatsApp link`);
    assert.strictEqual(parsed.mobile, '', `${landline[1]} landline must not be stamped as mobile`);
  }

  const leaked = normalizeLead({ name: 'Dallas Clinic', phone: '+919848012345', city: 'Dallas', country: 'US' }, 'test');
  assert.strictEqual(leaked.phone, '', 'Indian mobile must be stripped from a US lead');
  const usArea = normalizeLead({ name: 'NYC Clinic', phone: '9175550199', city: 'New York', country: 'US' }, 'test');
  assert.ok(usArea.phone.includes('917'), 'US 917 area code must be preserved');
  console.log('   ✅ phone contracts: IN / US / GB / AU / AE normalise and never fake WhatsApp');
}

function checkTaxonomy() {
  for (const { cc, category } of CASES) {
    const cls = classifyQuery(category, cc);
    assert.ok(cls && typeof cls.mode === 'string' && cls.mode.length > 0, `${cc}: classifyQuery returned no mode`);
    const angel = resolveQuerySync('angel investors', cc);
    assert.ok(angel && angel.subvectors.length >= 3, `${cc}: taxonomy brain has no angel investor subvectors`);
    console.log(`   ✅ ${cc} taxonomy: "${category}" -> ${cls.mode}, angel subvectors=${angel.subvectors.length}`);
  }
}

function checkCoordinatorWiring() {
  const file = path.join(__dirname, '..', 'server', 'src', 'engines', 'directories', 'index.js');
  const src = fs.readFileSync(file, 'utf8');
  for (const fn of ['scrapeJustdialSingleZone', 'scrapeYellowpagesTls', 'scrapeDirectoryTls', 'scrapeOsmCommercialPois', 'scrapeDeepWebSerp', 'scrapeSulekha']) {
    assert.ok(src.includes(fn), `Per-zone coordinator no longer calls ${fn}`);
  }
  // Every market must be reachable from the coordinator's routing branches.
  for (const cc of matrix.MARKETS) {
    const branch = cc === 'IN' ? "cc === 'IN'" : (cc === 'US' ? "cc === 'US'" : "cc === 'GB' || cc === 'AU' || cc === 'AE'");
    assert.ok(src.includes(branch) || (cc === 'GB' || cc === 'AU' || cc === 'AE') && src.includes("cc === 'GB'"), `Coordinator has no routing branch for ${cc}`);
  }
  const py = fs.readFileSync(path.join(__dirname, '..', 'server', 'python', 'directories.py'), 'utf8');
  for (const marker of ['yell.com', 'yellowpages.com.au', 'yellowpages-uae', 'bing.com/maps']) {
    assert.ok(py.includes(marker), `Python sidecar lost directory route ${marker}`);
  }
  console.log('   ✅ per-zone coordinator + Python sidecar keep all 5 market routes wired');
}

function run() {
  console.log('🧪 Five-market engine contract (IN / US / GB / AU / AE)');
  checkMatrix();
  checkCountryRegistry();
  checkZonesAndBounds();
  checkPhones();
  checkTaxonomy();
  checkCoordinatorWiring();
  console.log('🎉 FIVE-MARKET CONTRACT PASSED');
}

try {
  run();
} catch (err) {
  console.error('❌ Five-market contract failed:', err.message);
  process.exit(1);
}
