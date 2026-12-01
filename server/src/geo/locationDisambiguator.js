'use strict';

/**
 * server/src/geo/locationDisambiguator.js
 * Universal sub-millisecond Location Disambiguation & Geo Disambiguation Engine.
 * Resolves multi-match homonymous localities (e.g. Siripuram, Springfield, Richmond,
 * Gandhi Nagar, Auto Nagar) across all 195 countries using:
 * 1. Curated high-precision homonymous gazetteer (IN, US, GB, AU, AE).
 * 2. Local 11-country city packs (cities_<cc>.js) & GeoNames index (geonames_<CC>.json).
 * 3. Proximity District/City/State mapper for coordinates.
 * 4. TTL-cached local OSM Nominatim lookup (no external public Photon calls by default).
 */

const { photonSearch, nominatimSearch, geoConfig } = require('./geoFetch');
const { loadCachedCountry } = require('./geonamesIndex');

const citiesIn = require('./cities_in');
const citiesUs = require('./cities_us');
const citiesGb = require('./cities_gb');
const citiesAu = require('./cities_au');
const citiesCa = require('./cities_ca');
const citiesDe = require('./cities_de');
const citiesFr = require('./cities_fr');
const citiesAe = require('./cities_ae');
const citiesSg = require('./cities_sg');
const citiesNz = require('./cities_nz');
const citiesIe = require('./cities_ie');

const ALL_CITY_PACKS = {
  ...citiesIn, ...citiesUs, ...citiesGb, ...citiesAu, ...citiesCa,
  ...citiesDe, ...citiesFr, ...citiesAe, ...citiesSg, ...citiesNz, ...citiesIe
};

const COUNTRY_NAMES = {
  IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', AE: 'United Arab Emirates',
  CA: 'Canada', DE: 'Germany', FR: 'France', IE: 'Ireland', NZ: 'New Zealand', SG: 'Singapore'
};

// In-memory caches for sub-millisecond keystroke responses (shared with geonamesIndex RAM cache)
const countryGeoNameMaps = new Map();
const curatedCitiesByCountry = new Map();
const osmCache = new Map();
const MAX_CACHE = 800;
const OSM_CACHE_TTL_MS = 5 * 60 * 1000;
const OSM_EMPTY_TTL_MS = 60 * 1000;

// Curated authoritative multi-match places
const CURATED_HOMONYMS = {
  siripuram: [
    { name: 'Siripuram', mandal: 'Medikonduru Mandal', district: 'Guntur District', state: 'Andhra Pradesh', country: 'IN', lat: 16.3500, lng: 80.2500, badge: 'Guntur · AP' },
    { name: 'Siripuram', mandal: 'Visakhapatnam Urban', district: 'Visakhapatnam District', state: 'Andhra Pradesh', country: 'IN', lat: 17.7231, lng: 83.3013, badge: 'Vizag · AP' },
    { name: 'Siripuram', mandal: 'Madhira Mandal', district: 'Khammam District', state: 'Telangana', country: 'IN', lat: 17.0200, lng: 80.4500, badge: 'Khammam · TS' },
    { name: 'Siripuram', mandal: 'Manthani Mandal', district: 'Peddapalli District', state: 'Telangana', country: 'IN', lat: 18.7185, lng: 79.5991, badge: 'Peddapalli · TS' },
    { name: 'Siripuram', mandal: 'Palasa Mandal', district: 'Srikakulam District', state: 'Andhra Pradesh', country: 'IN', lat: 18.8015, lng: 84.4190, badge: 'Srikakulam · AP' },
    { name: 'Siripuram', mandal: 'Karapa Mandal', district: 'Kakinada District', state: 'Andhra Pradesh', country: 'IN', lat: 16.8508, lng: 82.0952, badge: 'Kakinada · AP' }
  ],
  springfield: [
    { name: 'Springfield', state: 'Illinois', country: 'US', lat: 39.7817, lng: -89.6501, badge: 'IL · US' },
    { name: 'Springfield', state: 'Massachusetts', country: 'US', lat: 42.1015, lng: -72.5898, badge: 'MA · US' },
    { name: 'Springfield', state: 'Missouri', country: 'US', lat: 37.2090, lng: -93.2923, badge: 'MO · US' },
    { name: 'Springfield', state: 'Ohio', country: 'US', lat: 39.9242, lng: -83.8088, badge: 'OH · US' },
    { name: 'Springfield', state: 'Oregon', country: 'US', lat: 44.0462, lng: -123.0220, badge: 'OR · US' }
  ],
  arlington: [
    { name: 'Arlington', state: 'Texas', country: 'US', lat: 32.7357, lng: -97.1081, badge: 'TX · US' },
    { name: 'Arlington', state: 'Virginia', country: 'US', lat: 38.8799, lng: -77.1068, badge: 'VA · US' }
  ],
  richmond: [
    { name: 'Richmond', state: 'Virginia', country: 'US', lat: 37.5407, lng: -77.4360, badge: 'VA · US' },
    { name: 'Richmond', state: 'California', country: 'US', lat: 37.9358, lng: -122.3477, badge: 'CA · US' },
    { name: 'Richmond', state: 'Greater London', country: 'GB', lat: 51.4613, lng: -0.3037, badge: 'London · GB' },
    { name: 'Richmond', state: 'Victoria', country: 'AU', lat: -37.8230, lng: 144.9980, badge: 'VIC · AU' }
  ],
  newcastle: [
    { name: 'Newcastle upon Tyne', state: 'Tyne and Wear', country: 'GB', lat: 54.9783, lng: -1.6178, badge: 'Tyne · GB' },
    { name: 'Newcastle-under-Lyme', state: 'Staffordshire', country: 'GB', lat: 53.0109, lng: -2.2276, badge: 'Staffs · GB' },
    { name: 'Newcastle', state: 'New South Wales', country: 'AU', lat: -32.9283, lng: 151.7817, badge: 'NSW · AU' }
  ],
  gandhinagar: [
    { name: 'Gandhinagar', state: 'Gujarat', country: 'IN', lat: 23.2156, lng: 72.6369, badge: 'Gujarat · IN' },
    { name: 'Gandhi Nagar', district: 'Central Delhi', state: 'Delhi NCR', country: 'IN', lat: 28.6600, lng: 77.2700, badge: 'Delhi · IN' },
    { name: 'Gandhi Nagar', district: 'Bengaluru Urban', state: 'Karnataka', country: 'IN', lat: 12.9800, lng: 77.5800, badge: 'Bengaluru · IN' },
    { name: 'Gandhi Nagar', district: 'Hyderabad', state: 'Telangana', country: 'IN', lat: 17.4100, lng: 78.4900, badge: 'Hyderabad · TS' }
  ],
  autonagar: [
    { name: 'Auto Nagar', district: 'NTR District', state: 'Andhra Pradesh', country: 'IN', lat: 16.5000, lng: 80.6800, badge: 'Vijayawada · AP' },
    { name: 'Auto Nagar', district: 'Guntur District', state: 'Andhra Pradesh', country: 'IN', lat: 16.3200, lng: 80.4700, badge: 'Guntur · AP' },
    { name: 'Auto Nagar', district: 'Rangareddy District', state: 'Telangana', country: 'IN', lat: 17.3400, lng: 78.5800, badge: 'Hyderabad · TS' }
  ],
  kothapet: [
    { name: 'Kothapet', district: 'Rangareddy District', state: 'Telangana', country: 'IN', lat: 17.3685, lng: 78.5441, badge: 'Hyderabad · TS' },
    { name: 'Kothapet', district: 'Guntur District', state: 'Andhra Pradesh', country: 'IN', lat: 16.3000, lng: 80.4400, badge: 'Guntur · AP' }
  ]
};

// Key Indian District Centroids for instant coordinate classification
const IN_DISTRICT_CENTROIDS = [
  { name: 'Guntur District', state: 'Andhra Pradesh', lat: 16.3067, lng: 80.4365, parent: 'Guntur' },
  { name: 'Visakhapatnam District', state: 'Andhra Pradesh', lat: 17.7231, lng: 83.3013, parent: 'Visakhapatnam' },
  { name: 'NTR District', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.6480, parent: 'Vijayawada' },
  { name: 'Khammam District', state: 'Telangana', lat: 17.2473, lng: 80.1514, parent: 'Khammam' },
  { name: 'Hyderabad District', state: 'Telangana', lat: 17.3850, lng: 78.4867, parent: 'Hyderabad' },
  { name: 'Warangal District', state: 'Telangana', lat: 17.9689, lng: 79.5941, parent: 'Warangal' },
  { name: 'Peddapalli District', state: 'Telangana', lat: 18.6163, lng: 79.3732, parent: 'Peddapalli' },
  { name: 'Srikakulam District', state: 'Andhra Pradesh', lat: 18.2969, lng: 83.8968, parent: 'Srikakulam' },
  { name: 'Vizianagaram District', state: 'Andhra Pradesh', lat: 18.1067, lng: 83.3956, parent: 'Vizianagaram' },
  { name: 'Kakinada District', state: 'Andhra Pradesh', lat: 16.9891, lng: 82.2475, parent: 'Kakinada' },
  { name: 'East Godavari District', state: 'Andhra Pradesh', lat: 17.0005, lng: 81.8040, parent: 'Rajahmundry' },
  { name: 'SPSR Nellore District', state: 'Andhra Pradesh', lat: 14.4426, lng: 79.9865, parent: 'Nellore' },
  { name: 'Tirupati District', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192, parent: 'Tirupati' },
  { name: 'Bengaluru Urban District', state: 'Karnataka', lat: 12.9716, lng: 77.5946, parent: 'Bengaluru' },
  { name: 'Chennai District', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, parent: 'Chennai' },
  { name: 'Mumbai Suburban District', state: 'Maharashtra', lat: 19.0760, lng: 72.8777, parent: 'Mumbai' },
  { name: 'Pune District', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, parent: 'Pune' },
  { name: 'Central Delhi District', state: 'Delhi NCR', lat: 28.6139, lng: 77.2090, parent: 'New Delhi' }
];

function haversineDist(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveNearestDistrict(lat, lng) {
  let best = null;
  let minD = 999999;
  for (const d of IN_DISTRICT_CENTROIDS) {
    const dist = haversineDist(lat, lng, d.lat, d.lng);
    if (dist < minD) {
      minD = dist;
      best = { ...d, distKm: Math.round(dist) };
    }
  }
  return best;
}

function cleanAlphaNum(str) {
  return String(str || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getCuratedCitiesMap(countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  if (curatedCitiesByCountry.has(cc)) return curatedCitiesByCountry.get(cc);
  const map = new Map();
  const pushEntry = (key, entry) => {
    if (!key || !Number.isFinite(entry.lat) || !Number.isFinite(entry.lng)) return;
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(entry);
  };
  for (const conf of Object.values(ALL_CITY_PACKS)) {
    if (!conf || String(conf.country || '').toUpperCase() !== cc) continue;
    const cityCenter = conf.center || {};
    const state = conf.state || '';
    const district = conf.district || '';
    const country = conf.country || cc;
    if (Number.isFinite(cityCenter.lat) && Number.isFinite(cityCenter.lng)) {
      pushEntry(cleanAlphaNum(conf.city), {
        name: conf.city,
        parentCity: conf.city,
        district,
        state,
        country,
        lat: Number(cityCenter.lat),
        lng: Number(cityCenter.lng),
        pop: 10000000,
        badge: district ? `${district.replace(/\s+District$/i, '')} · ${state || country}` : `${state || country} · ${country}`,
        label: district ? `${conf.city} (${district}, ${state || country})` : `${conf.city} (${state || COUNTRY_NAMES[country] || country})`
      });
    }
    for (const z of Array.isArray(conf.zones) ? conf.zones : []) {
      const zName = String(z.name || '').trim();
      const zKey = cleanAlphaNum(zName);
      if (!zName || !zKey || zKey === cleanAlphaNum(conf.city)) continue;
      pushEntry(zKey, {
        name: zName,
        parentCity: conf.city,
        district: district || conf.city,
        state,
        country,
        lat: Number(z.lat),
        lng: Number(z.lng),
        pop: 500000,
        badge: `${conf.city} · ${state || country}`,
        label: `${zName}, ${conf.city}, ${state || COUNTRY_NAMES[country] || country}`
      });
    }
  }
  curatedCitiesByCountry.set(cc, map);
  return map;
}

function resolveNearestParentCity(lat, lng, countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  if (cc === 'IN') {
    const distInfo = resolveNearestDistrict(lat, lng);
    if (distInfo && distInfo.distKm <= 120) return distInfo;
  }
  let best = null;
  let minD = 999999;
  for (const conf of Object.values(ALL_CITY_PACKS)) {
    if (!conf || String(conf.country || '').toUpperCase() !== cc) continue;
    const c = conf.center;
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
    const d = haversineDist(lat, lng, c.lat, c.lng);
    if (d < minD) {
      minD = d;
      best = { name: conf.district || `${conf.city} Area`, state: conf.state || COUNTRY_NAMES[cc] || cc, parent: conf.city, distKm: Math.round(d) };
    }
  }
  return best;
}

function getCountryGeoNamesMap(countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  if (countryGeoNameMaps.has(cc)) return countryGeoNameMaps.get(cc);
  const map = new Map();
  const rows = loadCachedCountry(cc);
  if (Array.isArray(rows)) {
    for (const r of rows) {
      if (!r || typeof r[0] !== 'string') continue;
      const key = cleanAlphaNum(r[0]);
      if (!key) continue;
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push({
        name: r[0],
        lat: Number(r[1]),
        lng: Number(r[2]),
        fcode: r[3],
        pop: Number(r[4] || 0)
      });
    }
    for (const list of map.values()) {
      if (list.length > 1) list.sort((a, b) => (b.pop || 0) - (a.pop || 0));
    }
  }
  countryGeoNameMaps.set(cc, map);
  return map;
}

async function photonHits(cleanLocation, countryCode) {
  const allowPublic = process.env.GEO_ALLOW_PUBLIC_FALLBACK === '1';
  const cfg = geoConfig();
  if (!cfg.photon || (!cfg.selfHostedPhoton && !allowPublic)) return [];
  const data = await photonSearch(cleanLocation, { limit: 6, timeoutMs: 1800, tag: 'photon-disambiguate' });
  const hits = [];
  if (!Array.isArray(data?.features)) return hits;
  for (const f of data.features) {
    const props = f.properties || {};
    const coords = f.geometry?.coordinates || [];
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const name = props.name || cleanLocation;
    const district = props.district || props.county || '';
    const state = props.state || '';
    const country = (props.countrycode || countryCode).toUpperCase();
    hits.push({
      name,
      district: district ? `${district} District` : '',
      state,
      country,
      lat,
      lng,
      badge: district ? `${district} · ${state}` : state
    });
  }
  return hits;
}

async function nominatimLocalityHits(cleanLocation, countryCode) {
  const rows = await nominatimSearch({
    format: 'jsonv2',
    addressdetails: 1,
    limit: 6,
    countrycodes: String(countryCode || '').toLowerCase(),
    q: cleanLocation
  }, { timeoutMs: 1500, tag: 'nominatim-locality' });
  const hits = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const addr = row.address || {};
    const lat = Number(row.lat);
    const lng = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const name = row.name || addr.suburb || addr.town || addr.village || addr.city || cleanLocation;
    const districtRaw = addr.state_district || addr.county || addr.city_district || '';
    const district = districtRaw ? String(districtRaw).replace(/\s+District$/i, '') + ' District' : '';
    const state = addr.state || addr.region || '';
    const country = String(addr.country_code || countryCode || '').toUpperCase();
    hits.push({
      name,
      district,
      state,
      country,
      lat,
      lng,
      badge: district ? district.replace(/\s+District$/, '') + ' · ' + state : state
    });
  }
  return hits;
}

async function queryLocalNominatim(cleanLocation, countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  const cacheKey = `${cc}:${String(cleanLocation || '').trim().toLowerCase()}`;
  const cached = osmCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) return cached.hits;

  let hits = [];
  try {
    hits = await nominatimLocalityHits(cleanLocation, cc);
  } catch (_) {
    hits = [];
  }
  if (hits.length === 0) {
    try {
      hits = await photonHits(cleanLocation, cc);
    } catch (_) {
      hits = [];
    }
  }
  if (osmCache.size >= MAX_CACHE) osmCache.clear();
  osmCache.set(cacheKey, {
    hits,
    exp: Date.now() + (hits.length > 0 ? OSM_CACHE_TTL_MS : OSM_EMPTY_TTL_MS)
  });
  return hits;
}

const QUALIFIER_ABBREVS = {
  tx: 'texas', ca: 'california', ny: 'new york', fl: 'florida', il: 'illinois', wa: 'washington',
  ma: 'massachusetts', mo: 'missouri', oh: 'ohio', or: 'oregon', va: 'virginia', ga: 'georgia',
  nc: 'north carolina', az: 'arizona', pa: 'pennsylvania', nj: 'new jersey', co: 'colorado',
  tn: 'tennessee', mi: 'michigan', mn: 'minnesota', nv: 'nevada', ut: 'utah', wi: 'wisconsin',
  vic: 'victoria', nsw: 'new south wales', qld: 'queensland', sa: 'south australia',
  act: 'australian capital territory', nt: 'northern territory', tas: 'tasmania',
  ap: 'andhra pradesh', ts: 'telangana', tg: 'telangana', ka: 'karnataka', tn_in: 'tamil nadu',
  mh: 'maharashtra', dl: 'delhi', gj: 'gujarat', kl: 'kerala', wb: 'west bengal',
  rj: 'rajasthan', up: 'uttar pradesh', mp: 'madhya pradesh', pb: 'punjab', hr: 'haryana',
  uk: 'united kingdom', gb: 'united kingdom', uae: 'united arab emirates', dxb: 'dubai', auh: 'abu dhabi'
};

function matchesQualifier(place, qualifier) {
  if (!qualifier) return true;
  const hay = `${place.name || ''} ${place.parentCity || ''} ${place.district || ''} ${place.state || ''} ${place.badge || ''}`.toLowerCase();
  if (hay.includes(qualifier)) return true;
  const expanded = QUALIFIER_ABBREVS[qualifier];
  return Boolean(expanded && hay.includes(expanded));
}

/**
 * Disambiguates a typed location into an array of qualified geographic entities.
 */
async function disambiguateLocation(rawLocation = '', countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  const segments = String(rawLocation || '').split(',').map(s => s.trim()).filter(Boolean);
  const primaryRaw = segments[0] || String(rawLocation || '').trim();
  const qualifier = segments.slice(1).join(' ').toLowerCase().trim();
  const clean = cleanAlphaNum(primaryRaw);
  const fullClean = cleanAlphaNum(rawLocation);
  if (!clean || clean.length < 2) return [];

  const results = [];
  const seenKey = new Set();

  // 1. Instant check against Curated Homonyms
  const curated = CURATED_HOMONYMS[clean] || CURATED_HOMONYMS[fullClean];
  if (Array.isArray(curated)) {
    const ccFiltered = curated.filter(p => String(p.country || '').toUpperCase() === cc);
    const pool = ccFiltered.length > 0 ? ccFiltered : curated;
    for (const place of pool) {
      if (qualifier && !matchesQualifier(place, qualifier)) continue;
      const k = `${place.name}:${place.district || place.state}:${place.country}`.toLowerCase();
      if (!seenKey.has(k)) {
        seenKey.add(k);
        results.push({
          ...place,
          isDisambiguated: true,
          label: place.mandal ? `${place.name} (${place.mandal}, ${place.district || place.state})` : `${place.name} (${place.state})`
        });
      }
    }
    if (results.length > 0) return results;
  }

  // 2. Instant check against Local Curated City & Zone Packs (all 11 countries)
  const cityMap = getCuratedCitiesMap(cc);
  const curatedCityMatches = cityMap.get(clean) || cityMap.get(fullClean) || [];
  for (const m of curatedCityMatches) {
    if (qualifier && !matchesQualifier(m, qualifier)) continue;
    const k = `${m.name}:${m.state || m.district}:${m.country}`.toLowerCase();
    if (!seenKey.has(k)) {
      seenKey.add(k);
      results.push({
        ...m,
        isDisambiguated: true
      });
    }
  }

  // 3. Query In-Memory GeoNames Index across all 11 sovereign countries (server/db/geonames_<CC>.json)
  const gMap = getCountryGeoNamesMap(cc);
  const matches = gMap.get(clean) || gMap.get(fullClean) || [];
  for (const m of matches.slice(0, 12)) {
    const distInfo = resolveNearestParentCity(m.lat, m.lng, cc);
    const fallbackCountry = COUNTRY_NAMES[cc] || cc;
    const districtName = distInfo ? distInfo.name : '';
    const stateName = distInfo ? distInfo.state : fallbackCountry;
    const parentCity = distInfo ? distInfo.parent : m.name;
    const badge = distInfo
      ? `${parentCity} · ${stateName}`
      : fallbackCountry;
    const label = distInfo
      ? (districtName && districtName !== stateName ? `${m.name}, ${districtName}, ${stateName}` : `${m.name}, ${stateName}`)
      : `${m.name} (${fallbackCountry})`;
    const candidate = {
      name: m.name,
      parentCity,
      district: districtName || stateName,
      state: stateName,
      country: cc,
      lat: m.lat,
      lng: m.lng,
      badge,
      isDisambiguated: true,
      label
    };
    if (qualifier && !matchesQualifier(candidate, qualifier)) continue;
    const k = `${m.name}:${stateName}:${cc}`.toLowerCase();
    if (!seenKey.has(k)) {
      seenKey.add(k);
      results.push(candidate);
      if (results.length >= 8) break;
    }
  }
  if (results.length > 0) return results.slice(0, 8);

  // 4. Local Nominatim fallback (http://127.0.0.1:8089, zero public rate limit)
  const osmHits = await queryLocalNominatim(primaryRaw, cc);
  if (Array.isArray(osmHits) && osmHits.length > 0) {
    for (const hit of osmHits) {
      if (qualifier && !matchesQualifier(hit, qualifier)) continue;
      const k = `${hit.name}:${hit.district || hit.state}:${hit.country}`.toLowerCase();
      if (!seenKey.has(k)) {
        seenKey.add(k);
        results.push({
          ...hit,
          isDisambiguated: true,
          label: hit.district ? `${hit.name}, ${hit.district}, ${hit.state}` : `${hit.name}, ${hit.state}`
        });
      }
    }
  }

  return results;
}

module.exports = {
  disambiguateLocation,
  resolveNearestDistrict,
  CURATED_HOMONYMS
};
