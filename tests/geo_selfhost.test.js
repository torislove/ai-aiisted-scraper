'use strict';

/**
 * tests/geo_selfhost.test.js
 * Proves the geo layer can be pointed at a self-hosted stack without editing
 * call sites, and that the five-country scope and public policy knobs behave.
 */

const assert = require('assert');
const {
  geoConfig,
  geoStatus,
  nominatimSearchUrl,
  photonSearchUrl,
  isSelfHostedUrl,
  parseCountries
} = require('../server/src/geo/geoFetch');

const ENV_KEYS = [
  'NOMINATIM_URL', 'PHOTON_URL', 'QLEVER_URL', 'OVERPASS_URLS',
  'GEO_COUNTRIES', 'GEO_CONTACT_EMAIL', 'GEO_MAX_CONCURRENCY', 'NOMINATIM_PUBLIC_GAP_MS'
];
const saved = {};
for (const key of ENV_KEYS) saved[key] = process.env[key];

function clearEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
}
function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
}

console.log('Testing self-hosted geo endpoint configuration...');
clearEnv();

// Defaults point at the local Nominatim instance (legacy public Photon/QLever off).
const base = geoConfig();
assert.strictEqual(base.mode, 'self-hosted', 'default mode must be local self-hosted');
assert.strictEqual(base.nominatim, 'http://127.0.0.1:8089');
assert.strictEqual(base.photon, '');
assert.strictEqual(base.photonOff, true);
assert.strictEqual(base.qlever, '');
assert.strictEqual(base.qleverOff, true);
assert.deepStrictEqual(base.countries, ['IN', 'US', 'GB', 'AU', 'AE']);

// A local endpoint flips the mode and must be recognised without a public host.
process.env.NOMINATIM_URL = 'http://nominatim:8080';
assert.strictEqual(geoConfig().mode, 'self-hosted');
assert.strictEqual(isSelfHostedUrl('http://127.0.0.1:8088'), true);
assert.strictEqual(isSelfHostedUrl('http://10.0.0.12:8080'), true);
assert.strictEqual(isSelfHostedUrl('http://192.168.1.5:8080'), true);
assert.strictEqual(isSelfHostedUrl('https://nominatim.openstreetmap.org'), false);

// Query builders must hit the configured host and keep every parameter.
const searchUrl = new URL(nominatimSearchUrl({ q: 'Guntur', countrycodes: 'in', polygon_geojson: 1 }));
assert.strictEqual(searchUrl.origin, 'http://nominatim:8080');
assert.strictEqual(searchUrl.pathname, '/search');
assert.strictEqual(searchUrl.searchParams.get('q'), 'Guntur');
assert.strictEqual(searchUrl.searchParams.get('countrycodes'), 'in');
assert.strictEqual(searchUrl.searchParams.get('polygon_geojson'), '1');

process.env.NOMINATIM_URL = 'http://nominatim:8080/';
assert(nominatimSearchUrl({ q: 'X' }).startsWith('http://nominatim:8080/search?'), 'trailing slash must be trimmed');

process.env.PHOTON_URL = 'http://photon:2322';
const photonUrl = new URL(photonSearchUrl('Siripuram', 6));
assert.strictEqual(photonUrl.origin, 'http://photon:2322');
assert.strictEqual(photonUrl.pathname, '/api/');
assert.strictEqual(photonUrl.searchParams.get('q'), 'Siripuram');
assert.strictEqual(photonUrl.searchParams.get('limit'), '6');

// QLever is a courtesy public service; 'off' must disable it cleanly.
process.env.QLEVER_URL = 'off';
assert.strictEqual(geoConfig().qlever, '');
assert.strictEqual(geoConfig().qleverOff, true);
process.env.QLEVER_URL = 'http://qlever:7001/api';
assert.strictEqual(geoConfig().qlever, 'http://qlever:7001/api');

process.env.OVERPASS_URLS = 'http://overpass:80, http://overpass-2:80/';
assert.deepStrictEqual(geoConfig().overpass, ['http://overpass:80', 'http://overpass-2:80']);

// Only the five sovereign countries, regardless of case or stray spaces.
process.env.GEO_COUNTRIES = 'in, us,gb';
assert.deepStrictEqual(geoConfig().countries, ['IN', 'US', 'GB']);
assert.deepStrictEqual(parseCountries(''), ['IN', 'US', 'GB', 'AU', 'AE']);

// Self-hosted gets real parallelism; public stays polite.
process.env.NOMINATIM_URL = 'http://nominatim:8080';
assert.strictEqual(geoStatus().concurrency, 8);
process.env.GEO_MAX_CONCURRENCY = '3';
assert.strictEqual(geoStatus().concurrency, 3);
delete process.env.GEO_MAX_CONCURRENCY;
process.env.NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
assert.strictEqual(geoStatus().concurrency, 2);

// Status always reports usable URLs (never undefined) for the diagnostics pill.
delete process.env.GEO_COUNTRIES;
const status = geoStatus();
assert.strictEqual(typeof status.mode, 'string');
assert(Array.isArray(status.countries) && status.countries.length === 5);
assert(status.nominatim.url.startsWith('http'));
assert.strictEqual(typeof status.photon.url, 'string');
assert(Array.isArray(status.overpass) && status.overpass.length >= 1);

// External public Nominatim/Photon endpoints must be skipped locally unless explicitly enabled.
clearEnv();
const { geoFetch } = require('../server/src/geo/geoFetch');
let skippedCode = null;
geoFetch('https://nominatim.openstreetmap.org/search?q=Mumbai&format=json', { kind: 'nominatim' })
  .catch((err) => { skippedCode = err && err.code; })
  .finally(() => {
    assert.strictEqual(skippedCode, 'GEO_LOCAL_FIRST_SKIP');
    restoreEnv();
    console.log('geo self-host config tests passed');
  });
