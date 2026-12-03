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
const {
  foldGeoKey,
  foldGeoWords,
  normalizeAdminNameKey,
  resolveStateQualifier,
  STATE_ABBR_BY_COUNTRY,
  STATE_ABBR_DEFAULT
} = require('./geoCanonical');

const GZ_PATH = path.join(__dirname, 'places5.json.gz');
const DEFAULT_COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE'];

let _loaded = null;

function cleanAlphaNum(str) {
  return foldGeoKey(str);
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
          const stKey = foldGeoWords(state);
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
          const dFull = foldGeoWords(district);
          const dNorm = dFull.replace(/\b(district|county|parish|borough|shire|council)\b/g, '').trim();
          const dAdm = normalizeAdminNameKey(district);
          for (const dk of new Set([dFull, dNorm, dAdm].filter(Boolean))) {
            let dList = dMap.get(dk);
            if (!dList) { dList = []; dMap.set(dk, dList); }
            let dRec = dList.find((x) => foldGeoWords(x.state) === foldGeoWords(state) && normalizeAdminNameKey(x.district) === dAdm);
            if (!dRec) {
              dList.push({ district, state, country: cc, hq: name, pop, center: { lat, lng } });
            } else if (pop > dRec.pop) {
              dRec.hq = name;
              dRec.pop = pop;
              dRec.center = { lat, lng };
            }
          }
          const dtKey = `${cc}:${foldGeoWords(state)}:${dAdm}`;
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
  const code = String(cc || '').toUpperCase();
  const { entriesByCountry } = loadPlaces5();
  const entries = entriesByCountry.get(code) || [];
  const matches = [];
  for (const e of entries) {
    if (!e.key.startsWith(clean) || e.key === clean) continue;
    const top = e.list[0];
    if (!top) continue;
    // Allow IN Tier-1 mandals/industrial hubs (even pop=0 ADM3/PPLX stored in places5) alongside populated towns
    if (code !== 'IN' && (top.pop || 0) < 1500) continue;
    matches.push(top);
  }
  matches.sort((a, b) => (b.pop || 0) - (a.pop || 0));
  return matches.slice(0, limit);
}

const STATE_ABBREV_MAP = STATE_ABBR_DEFAULT;

function matchesStateOrDistrict(entry, qualifierRaw) {
  const q = foldGeoWords(qualifierRaw);
  if (!q) return true;
  const hay = `${foldGeoWords(entry.state)} ${foldGeoWords(entry.district)}`;
  if (hay.includes(q)) return true;
  const expanded = resolveStateQualifier(q, entry.country);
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

function findAdminInPlaces5(rawQuery, countryCode = 'IN', opts = {}) {
  const raw = String(rawQuery || '').trim();
  if (!raw) return null;
  const strict = Boolean(opts && opts.strict);
  const { statesByCountry, districtsByCountry } = loadPlaces5();
  const cc = String(countryCode || 'IN').toUpperCase();
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const primary = foldGeoWords(parts[0] || raw);
  const qual = foldGeoWords(parts.slice(1).join(' '));
  const expandedQual = qual ? resolveStateQualifier(qual, cc) : '';
  const ccMap = STATE_ABBR_BY_COUNTRY[cc] || {};

  const stMap = statesByCountry.get(cc);
  const resolvedSt = ccMap[primary] || resolveStateQualifier(primary, cc);
  const stHit = stMap?.get(primary) || (resolvedSt ? stMap?.get(resolvedSt) : null);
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
  const dAdm = normalizeAdminNameKey(parts[0] || raw);
  const dList = strict
    ? (dMap?.get(primary) || dMap?.get(dAdm) || [])
    : (dMap?.get(primary) || dMap?.get(dNorm) || dMap?.get(dAdm) || []);
  if (dList.length > 0) {
    const match = expandedQual
      ? dList.find((d) => foldGeoWords(d.state).includes(expandedQual)) || dList[0]
      : [...dList].sort((a, b) => (b.pop || 0) - (a.pop || 0))[0];
    if (strict && foldGeoWords(match.district) !== primary) {
      // Allow match only when the typed prefix itself literally equals the district name or includes an admin suffix
      const hasSuffix = /\b(district|dist|county|parish|borough|shire|council|region|lga|emirate|landkreis|bezirk|departement|province)\b/i.test(parts[0] || raw);
      if (!hasSuffix) return null;
    }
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
  const key = `${cc}:${foldGeoWords(stateName)}:${normalizeAdminNameKey(districtName)}`;
  return districtTowns.get(key) || [];
}

function searchAdminInPlaces5(prefix = '', countryCode = 'IN', limit = 12) {
  const { statesByCountry, districtsByCountry } = loadPlaces5();
  const cc = String(countryCode || 'IN').toUpperCase();
  const q = foldGeoWords(prefix);
  const qKey = foldGeoKey(prefix);
  const ccMap = STATE_ABBR_BY_COUNTRY[cc] || {};
  const abbrTarget = q ? (ccMap[q] || '') : '';
  const out = [];
  const seen = new Set();

  const stMap = statesByCountry.get(cc);
  if (stMap) {
    const statesSorted = Array.from(stMap.values()).sort((a, b) => (b.pop || 0) - (a.pop || 0));
    for (const st of statesSorted) {
      const sWords = foldGeoWords(st.name);
      const sKey = foldGeoKey(st.name);
      if (!q || sWords.includes(q) || sKey.startsWith(qKey) || (abbrTarget && sWords === abbrTarget)) {
        const dk = `state:${sWords}`;
        if (!seen.has(dk)) {
          seen.add(dk);
          out.push({
            name: st.name,
            displayName: st.name,
            stateName: st.name,
            country: cc,
            scope: 'state',
            districtCount: st.districts?.size || 0,
            coordinates: st.center
          });
        }
      }
    }
  }

  const dMap = districtsByCountry.get(cc);
  if (dMap) {
    const distPool = new Map();
    for (const list of dMap.values()) {
      for (const d of list) {
        const dk = `${foldGeoWords(d.state)}:${normalizeAdminNameKey(d.district)}`;
        if (!distPool.has(dk)) distPool.set(dk, d);
      }
    }
    const distsSorted = Array.from(distPool.values()).sort((a, b) => (b.pop || 0) - (a.pop || 0));
    for (const d of distsSorted) {
      const dWords = foldGeoWords(d.district);
      const dKey = foldGeoKey(d.district);
      const sWords = foldGeoWords(d.state);
      const hqWords = foldGeoWords(d.hq);
      if (!q || dWords.includes(q) || dKey.startsWith(qKey) || hqWords.includes(q) || sWords.includes(q)) {
        const dk = `dist:${normalizeAdminNameKey(d.district)}:${sWords}`;
        if (!seen.has(dk)) {
          seen.add(dk);
          out.push({
            name: d.district,
            displayName: `${d.district}, ${d.state}`,
            stateName: d.state,
            hqCity: d.hq,
            country: cc,
            scope: 'district',
            coordinates: d.center
          });
          if (out.length >= limit * 2) break;
        }
      }
    }
  }

  return out.slice(0, limit);
}

function getPlacesInBbox5(bounds, countryCode = 'IN') {
  if (!bounds) return [];
  const { byCountry } = loadPlaces5();
  const cc = String(countryCode || 'IN').toUpperCase();
  const cMap = byCountry.get(cc);
  if (!cMap) return [];
  const out = [];
  for (const list of cMap.values()) {
    for (const item of list) {
      if (
        item.lat >= bounds.minLat && item.lat <= bounds.maxLat &&
        item.lng >= bounds.minLng && item.lng <= bounds.maxLng
      ) {
        out.push(item);
      }
    }
  }
  out.sort((a, b) => (b.pop || 0) - (a.pop || 0));
  return out;
}

module.exports = {
  cleanAlphaNum,
  loadPlaces5,
  lookupPlaces5Exact,
  lookupPlaces5Prefix,
  findPlaceCoords5,
  findAdminInPlaces5,
  getDistrictTownsFromPlaces5,
  getPlacesInBbox5,
  searchAdminInPlaces5,
  STATE_ABBREV_MAP
};
