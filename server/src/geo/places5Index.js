'use strict';

/**
 * server/src/geo/places5Index.js
 * Compact 5-country GeoNames gazetteer (IN, US, GB, AU, AE) loaded from
 * committed places5.json.gz (30,101 settlements across 106 states & 3,195 districts).
 * Provides <1ms exact, qualified (City, State), prefix, and cross-country lookup
 * offline in both local dev and cloud deployments.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const GZ_PATH = path.join(__dirname, 'places5.json.gz');
const DEFAULT_COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE'];

let _loaded = null;

function cleanAlphaNum(str) {
  return String(str || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function loadPlaces5() {
  if (_loaded) return _loaded;
  const byCountry = new Map();
  const entriesByCountry = new Map();
  const statesByCountry = new Map();
  const districtsByCountry = new Map();
  const districtTowns = new Map();
  try {
    if (fs.existsSync(GZ_PATH)) {
      const raw = zlib.gunzipSync(fs.readFileSync(GZ_PATH)).toString('utf8');
      const parsed = JSON.parse(raw);
      const states = Array.isArray(parsed?.states) ? parsed.states : [];
      const districts = Array.isArray(parsed?.districts) ? parsed.districts : [];
      const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
      for (const r of rows) {
        const name = String(r[0] || '').trim();
        const state = r[1] >= 0 ? (states[r[1]] || '') : '';
        const cc = String(r[2] || '').toUpperCase();
        const lat = Number(r[3]);
        const lng = Number(r[4]);
        const pop = Number(r[5] || 0);
        const district = (r.length >= 7 && r[6] >= 0) ? (districts[r[6]] || '') : '';
        const key = cleanAlphaNum(name);
        if (!key || !cc || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        const entry = { name, state, district, country: cc, lat, lng, pop };
        let cMap = byCountry.get(cc);
        if (!cMap) {
          cMap = new Map();
          byCountry.set(cc, cMap);
        }
        let list = cMap.get(key);
        if (!list) {
          list = [];
          cMap.set(key, list);
        }
        list.push(entry);

        if (state) {
          let stMap = statesByCountry.get(cc);
          if (!stMap) { stMap = new Map(); statesByCountry.set(cc, stMap); }
          const stKey = state.toLowerCase();
          let stRec = stMap.get(stKey);
          if (!stRec) {
            stRec = { name: state, country: cc, center: { lat, lng }, pop, districts: new Set() };
            stMap.set(stKey, stRec);
          } else if (pop > stRec.pop) {
            stRec.center = { lat, lng };
            stRec.pop = pop;
          }
          if (district) stRec.districts.add(district);
        }

        if (district) {
          let dMap = districtsByCountry.get(cc);
          if (!dMap) { dMap = new Map(); districtsByCountry.set(cc, dMap); }
          const dNorm = district.toLowerCase().replace(/\b(district|county|parish|borough|shire|council)\b/g, '').trim();
          for (const dk of new Set([district.toLowerCase(), dNorm].filter(Boolean))) {
            let dList = dMap.get(dk);
            if (!dList) { dList = []; dMap.set(dk, dList); }
            let dRec = dList.find((x) => x.state.toLowerCase() === state.toLowerCase() && x.district.toLowerCase() === district.toLowerCase());
            if (!dRec) {
              dList.push({ district, state, country: cc, hq: name, pop, center: { lat, lng } });
            } else if (pop > dRec.pop) {
              dRec.hq = name;
              dRec.pop = pop;
              dRec.center = { lat, lng };
            }
          }
          const dtKey = `${cc}:${state.toLowerCase()}:${district.toLowerCase()}`;
          let dtList = districtTowns.get(dtKey);
          if (!dtList) { dtList = []; districtTowns.set(dtKey, dtList); }
          dtList.push({ name, lat, lng, pop });
        }
      }
      for (const [cc, cMap] of byCountry.entries()) {
        const entries = [];
        for (const [key, list] of cMap.entries()) {
          if (list.length > 1) list.sort((a, b) => (b.pop || 0) - (a.pop || 0));
          entries.push({ key, list });
        }
        entriesByCountry.set(cc, entries);
      }
      for (const dtList of districtTowns.values()) {
        dtList.sort((a, b) => (b.pop || 0) - (a.pop || 0));
      }
    }
  } catch (_) {}
  _loaded = { byCountry, entriesByCountry, statesByCountry, districtsByCountry, districtTowns };
  return _loaded;
}

function lookupPlaces5Exact(key, cc) {
  const { byCountry } = loadPlaces5();
  const code = String(cc || '').toUpperCase();
  return byCountry.get(code)?.get(cleanAlphaNum(key)) || [];
}

function lookupPlaces5Prefix(prefixKey, cc, limit = 8) {
  const clean = cleanAlphaNum(prefixKey);
  if (clean.length < 3) return [];
  const { entriesByCountry } = loadPlaces5();
  const entries = entriesByCountry.get(String(cc || '').toUpperCase()) || [];
  const matches = [];
  for (const e of entries) {
    if (!e.key.startsWith(clean) || e.key === clean) continue;
    const top = e.list[0];
    if (!top || (top.pop || 0) < 3000) continue;
    matches.push(top);
  }
  matches.sort((a, b) => (b.pop || 0) - (a.pop || 0));
  return matches.slice(0, limit);
}

const STATE_ABBREV_MAP = {
  tx: 'texas', ca: 'california', ny: 'new york', fl: 'florida', il: 'illinois', wa: 'washington',
  ma: 'massachusetts', mo: 'missouri', oh: 'ohio', or: 'oregon', va: 'virginia', ga: 'georgia',
  nc: 'north carolina', az: 'arizona', pa: 'pennsylvania', nj: 'new jersey', co: 'colorado',
  tn: 'tennessee', mi: 'michigan', mn: 'minnesota', nv: 'nevada', ut: 'utah', wi: 'wisconsin',
  al: 'alabama', in: 'indiana', ky: 'kentucky', la: 'louisiana', md: 'maryland', ks: 'kansas',
  vic: 'victoria', nsw: 'new south wales', qld: 'queensland', sa: 'south australia',
  act: 'australian capital territory', nt: 'northern territory', tas: 'tasmania',
  ap: 'andhra pradesh', ts: 'telangana', tg: 'telangana', ka: 'karnataka',
  mh: 'maharashtra', dl: 'delhi', gj: 'gujarat', kl: 'kerala', wb: 'west bengal',
  rj: 'rajasthan', up: 'uttar pradesh', mp: 'madhya pradesh', pb: 'punjab', hr: 'haryana',
  dxb: 'dubai', auh: 'abu dhabi'
};

function matchesStateOrDistrict(entry, qualifierRaw) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = norm(qualifierRaw).trim();
  if (!q) return true;
  const hay = `${norm(entry.state)} ${norm(entry.district)}`;
  if (hay.includes(q)) return true;
  const expanded = STATE_ABBREV_MAP[q];
  return Boolean(expanded && hay.includes(expanded));
}

function findPlaceCoords5(rawLocation, countryCode = 'IN', enabledCountries = DEFAULT_COUNTRIES) {
  const raw = String(rawLocation || '').trim();
  if (!raw) return null;
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const cityKey = cleanAlphaNum(parts[0] || raw);
  const qualifier = parts.slice(1).join(' ');
  const cc = String(countryCode || 'IN').toUpperCase();
  const order = [cc, ...enabledCountries.filter((c) => c !== cc)];

  for (const market of order) {
    const exact = lookupPlaces5Exact(cityKey, market);
    if (!exact.length) continue;
    if (qualifier) {
      const qualified = exact.find((item) => matchesStateOrDistrict(item, qualifier));
      if (qualified) return qualified;
    }
    if (market === cc || qualifier) return exact[0];
  }
  return null;
}

function findAdminInPlaces5(rawQuery, countryCode = 'IN') {
  const raw = String(rawQuery || '').trim();
  if (!raw) return null;
  const { statesByCountry, districtsByCountry } = loadPlaces5();
  const cc = String(countryCode || 'IN').toUpperCase();
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const primary = (parts[0] || raw).toLowerCase();
  const qual = parts.slice(1).join(' ').toLowerCase().trim();
  const expandedQual = STATE_ABBREV_MAP[qual] || qual;

  const stMap = statesByCountry.get(cc);
  const stHit = stMap?.get(primary) || (STATE_ABBREV_MAP[primary] ? stMap?.get(STATE_ABBREV_MAP[primary]) : null);
  if (stHit && !qual) {
    return {
      scope: 'state',
      country: cc,
      canonicalName: stHit.name,
      stateName: stHit.name,
      center: stHit.center,
      districts: Array.from(stHit.districts)
    };
  }

  const dMap = districtsByCountry.get(cc);
  const dNorm = primary.replace(/\b(district|county|parish|borough|shire|council)\b/g, '').trim();
  const dList = dMap?.get(primary) || dMap?.get(dNorm) || [];
  if (dList.length > 0) {
    const match = expandedQual
      ? dList.find((d) => d.state.toLowerCase().includes(expandedQual)) || dList[0]
      : [...dList].sort((a, b) => (b.pop || 0) - (a.pop || 0))[0];
    return {
      scope: 'district',
      country: cc,
      canonicalName: match.district,
      districtName: match.district,
      stateName: match.state,
      hqCity: match.hq,
      center: match.center
    };
  }
  return null;
}

function getDistrictTownsFromPlaces5(districtName, stateName, countryCode = 'IN') {
  const { districtTowns } = loadPlaces5();
  const cc = String(countryCode || 'IN').toUpperCase();
  const key = `${cc}:${String(stateName || '').toLowerCase()}:${String(districtName || '').toLowerCase()}`;
  return districtTowns.get(key) || [];
}

module.exports = {
  cleanAlphaNum,
  loadPlaces5,
  lookupPlaces5Exact,
  lookupPlaces5Prefix,
  findPlaceCoords5,
  findAdminInPlaces5,
  getDistrictTownsFromPlaces5,
  STATE_ABBREV_MAP
};
