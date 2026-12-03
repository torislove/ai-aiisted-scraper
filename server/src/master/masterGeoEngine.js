'use strict';

/**
 * server/src/master/masterGeoEngine.js
 * Sovereign Master Fleet Geographic Resolution Engine (11 Countries).
 * Strictly limited to District (County/LGA/Landkreis/Departement/Region) and
 * State (Province/Bundesland/Region/Emirate) sweeps.
 * Execution order:
 *   District -> [1] HQ Urban Wards -> [2] Towns/Municipalities -> [3] Mandals/Sub-Divisions
 *   State    -> Capital/Major District first -> All Districts (each HQ -> Towns -> Mandals)
 */

const fs = require('fs');
const path = require('path');
const { MASTER_ADMIN_PACK, getCountryAdminLabels, findParentTerritoryForCity } = require('./adminRegistry');
const { resolveDynamicCity } = require('../geo/dynamicZones');
const { COUNTRY_CENTROIDS } = require('../geo/worldCountries');
const { fetchNominatimAdmin, fetchQleverSubdivisions, resolveCoordsForPlaces } = require('./masterOsmFetcher');
const {
  findAdminInPlaces5,
  findPlaceCoords5,
  getDistrictTownsFromPlaces5,
  searchAdminInPlaces5
} = require('../geo/places5Index');
const { lookupIndiaPin, lookupIndiaPinPrefix } = require('../geo/indiaExtrasIndex');

const CACHE_FILE = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, 'db/master_geo_cache.json')
  : path.resolve(__dirname, '../../db/master_geo_cache.json');
const COUNTRY_NAMES = {
  IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia',
  CA: 'Canada', DE: 'Germany', FR: 'France', AE: 'United Arab Emirates',
  SG: 'Singapore', NZ: 'New Zealand', IE: 'Ireland'
};

let diskCache = null;
function loadCache() {
  if (diskCache) return diskCache;
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      if (parsed && parsed.version === 3 && parsed.entries) {
        diskCache = parsed;
        return diskCache;
      }
    }
  } catch (_) {}
  diskCache = { version: 3, entries: {} };
  return diskCache;
}

function saveCache() {
  try {
    const dir = path.dirname(CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(diskCache, null, 2), 'utf8');
  } catch (_) {}
}

const normKey = (v) => String(v || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[(),]/g, ' ')
  .replace(/\b(district|dist|zilla|county|parish|borough|shire|lga|region|landkreis|kreis|bezirk|departement|province|state|emirate)\b/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const slugLower = (v) => String(v || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

function findStaticState(raw, cc) {
  const pack = MASTER_ADMIN_PACK[cc];
  if (!pack?.states) return null;
  const q = slugLower(raw);
  const qNorm = normKey(raw);
  const hasLevel2Suffix = /\b(district|dist\.?|zilla|county|parish|borough|shire|lga|region|emirate|landkreis|bezirk|council)\b/i.test(String(raw || ''));
  return pack.states.find((s) => {
    const sLow = slugLower(s.name);
    if (sLow === q) return true;
    if (!hasLevel2Suffix && normKey(s.name) === qNorm) return true;
    return Array.isArray(s.aliases) && s.aliases.some((a) => slugLower(a) === q);
  }) || null;
}

function findStaticDistrict(raw, cc, { strict = true } = {}) {
  const pack = MASTER_ADMIN_PACK[cc];
  if (!pack?.districts) return null;
  const parts = String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
  const primaryRaw = parts[0] || String(raw || '').trim();
  const stateQual = parts.slice(1).join(' ').trim();
  const q = slugLower(primaryRaw);
  const qNorm = normKey(primaryRaw);
  const qQual = stateQual ? slugLower(stateQual) : '';
  for (const [k, info] of Object.entries(pack.districts)) {
    const kSlug = slugLower(k);
    const kNorm = normKey(k);
    if (qQual && info.state && !slugLower(info.state).includes(qQual) && slugLower(info.state) !== qQual) {
      continue;
    }
    const matched = strict
      ? (kSlug === q)
      : (kSlug === q || kNorm === qNorm || slugLower(info.hq) === qNorm);
    if (matched) {
      const exactFromState = (pack.states || [])
        .flatMap((s) => s.districts || [])
        .find((d) => slugLower(d) === kSlug);
      const canonicalName = exactFromState || k.replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\bOf\b/g, 'of');
      return { key: k, canonicalName, ...info };
    }
  }
  for (const st of pack.states || []) {
    if (qQual && !slugLower(st.name).includes(qQual)) continue;
    for (const dName of st.districts || []) {
      const matched = strict ? (slugLower(dName) === q) : (slugLower(dName) === q || normKey(dName) === qNorm);
      if (matched) {
        return {
          key: dName.toLowerCase(),
          canonicalName: dName,
          state: st.name,
          hq: dName.replace(/\b(District|County|Region|Emirate|Landkreis)\b/gi, '').replace(/\(\d+\)/g, '').trim() || dName,
          center: null,
          towns: [],
          mandals: []
        };
      }
    }
  }
  return null;
}

function buildCityRejection(clean, cc, labels, parentList = []) {
  const unique = [];
  const seen = new Set();
  for (const raw of parentList) {
    const txt = String(raw || '').trim();
    if (!txt) continue;
    const k = txt.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    unique.push(txt);
  }
  const fallback = unique.length > 0
    ? unique
    : suggestMasterLocations(clean, cc, 4).map((s) => s.displayName || s.name);
  const suggestedLocation = fallback[0] || '';
  return {
    ok: false,
    code: 'CITY_NOT_ALLOWED_IN_MASTER',
    rejectedInput: clean,
    error: `Master Edition supports ${labels.level2} & ${labels.level1} sweeps only — standalone cities/towns like "${clean}" run in Client Edition.${suggestedLocation ? ` Try ${suggestedLocation}.` : ''}`,
    suggestedLocation,
    suggestions: fallback.slice(0, 6),
    labels
  };
}

async function validateMasterLocationAsync(rawLocation, countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  const labels = getCountryAdminLabels(cc);
  const clean = String(rawLocation || '').trim();
  if (!clean) {
    return {
      ok: false,
      code: 'EMPTY_LOCATION',
      error: `Enter a ${labels.level2} or ${labels.level1} name.`,
      suggestions: suggestMasterLocations('', cc, 6).map((s) => s.displayName || s.name),
      labels
    };
  }

  // 0. Always reject PIN / ZIP / postcodes as Master target (suggest parent District)
  const compactDigits = clean.replace(/\s+/g, '');
  if (/^\d{4,6}$/.test(compactDigits) || /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(clean)) {
    const parents = [];
    if (cc === 'IN' && /^\d{6}$/.test(compactDigits)) {
      const pinHit = lookupIndiaPin(compactDigits);
      if (pinHit?.district) parents.push(`${pinHit.district} District${pinHit.state ? `, ${pinHit.state}` : ''}`);
      if (pinHit?.state) parents.push(pinHit.state);
    }
    return buildCityRejection(clean, cc, labels, parents);
  }

  // Explicitly catch NYC / "New York City" so it doesn't silently match NY State as a city request
  if (/^(new york city|nyc)$/i.test(clean)) {
    return buildCityRejection(clean, cc, labels, ['New York County, New York', 'New York']);
  }

  const staticState = findStaticState(clean, cc);
  if (staticState) {
    return {
      ok: true,
      scope: 'state',
      country: cc,
      canonicalName: staticState.name,
      stateName: staticState.name,
      labels
    };
  }

  const staticDist = findStaticDistrict(clean, cc, { strict: true });
  if (staticDist) {
    return {
      ok: true,
      scope: 'district',
      country: cc,
      canonicalName: staticDist.canonicalName,
      districtName: staticDist.canonicalName,
      stateName: staticDist.state,
      hqCity: staticDist.hq,
      labels
    };
  }

  // Reject bare HQ / city / town inputs before loose places5 lookup when no admin suffix is present
  const barePart = clean.split(',')[0].trim();
  const hasAdminSuffix = Boolean(labels.districtSuffixRe?.test(barePart));
  const staticParentFirst = !hasAdminSuffix ? findParentTerritoryForCity(barePart, cc) : null;
  if (staticParentFirst?.label) {
    return buildCityRejection(clean, cc, labels, [staticParentFirst.label, staticParentFirst.stateName].filter(Boolean));
  }

  // Strict offline GeoNames check: matches exact canonical States or canonical Districts/Counties/LGAs only
  const p5Strict = findAdminInPlaces5(clean, cc, { strict: true });
  if (p5Strict) {
    const p5NameNorm = slugLower(p5Strict.districtName || p5Strict.canonicalName || '');
    const p5HqNorm = slugLower(p5Strict.hqCity || '');
    if (p5Strict.scope === 'district' && !hasAdminSuffix && p5HqNorm && p5HqNorm === slugLower(barePart) && p5NameNorm === p5HqNorm) {
      const distLabel = cc === 'IN' && !/\bdistrict\b/i.test(p5Strict.districtName)
        ? `${p5Strict.districtName} District`
        : p5Strict.districtName;
      const suggested = p5Strict.stateName ? `${distLabel}, ${p5Strict.stateName}` : distLabel;
      return buildCityRejection(clean, cc, labels, [suggested, p5Strict.stateName].filter(Boolean));
    }
    return {
      ok: true,
      ...p5Strict,
      labels
    };
  }

  // Collect parent District/County/LGA hints when a user enters a bare city, HQ, or town
  const hintedParents = [];
  const staticParent = findParentTerritoryForCity(clean.split(',')[0].trim(), cc);
  if (staticParent?.label) hintedParents.push(staticParent.label);
  const p5City = findPlaceCoords5(clean, cc) || findPlaceCoords5(clean.split(',')[0].trim(), cc);
  if (p5City?.district) {
    hintedParents.push(p5City.state ? `${p5City.district}, ${p5City.state}` : p5City.district);
  }
  if (p5City?.state) hintedParents.push(p5City.state);
  const p5LooseAdmin = findAdminInPlaces5(clean, cc, { strict: false });
  if (p5LooseAdmin?.scope === 'district' && p5LooseAdmin.districtName) {
    hintedParents.push(p5LooseAdmin.stateName ? `${p5LooseAdmin.districtName}, ${p5LooseAdmin.stateName}` : p5LooseAdmin.districtName);
  }
  if (hintedParents.length > 0 && !labels.districtSuffixRe?.test(clean)) {
    return buildCityRejection(clean, cc, labels, hintedParents);
  }

  // Live check for international / uncovered districts or states via Nominatim (rejects city/town/suburb/village)
  const hits = await fetchNominatimAdmin(`${clean}, ${COUNTRY_NAMES[cc] || cc}`, cc);
  for (const h of hits) {
    const addType = String(h.addresstype || h.type || '').toLowerCase();
    const adminLevel = Number(h.extratags?.admin_level || 0);
    if (['city', 'town', 'village', 'suburb', 'neighbourhood', 'hamlet', 'quarter', 'postcode'].includes(addType)) {
      continue;
    }
    if (addType === 'state' || (addType === 'region' && adminLevel === 4) || (h.class === 'boundary' && adminLevel === 4)) {
      const stateName = h.name || h.address?.state || clean;
      return { ok: true, scope: 'state', country: cc, canonicalName: stateName, stateName, nominatimHit: h, labels };
    }
    if (
      addType === 'county' || addType === 'state_district' || addType === 'district' ||
      addType === 'ceremonial_county' ||
      (h.class === 'boundary' && (adminLevel === 5 || adminLevel === 6))
    ) {
      const districtName = h.name || h.address?.state_district || h.address?.county || clean;
      const hqCity = h.address?.city || h.address?.town || districtName.replace(/\b(District|County|Landkreis)\b/gi, '').trim();
      return {
        ok: true,
        scope: 'district',
        country: cc,
        canonicalName: districtName,
        districtName,
        stateName: h.address?.state || '',
        hqCity: hqCity || districtName,
        nominatimHit: h,
        labels
      };
    }
  }

  const firstHit = hits[0];
  const parentDistrict = firstHit?.address?.state_district || firstHit?.address?.county || '';
  const parentState = firstHit?.address?.state || '';
  if (parentDistrict) hintedParents.push(parentState ? `${parentDistrict}, ${parentState}` : parentDistrict);
  if (parentState) hintedParents.push(parentState);
  return buildCityRejection(clean, cc, labels, hintedParents);
}

function suggestMasterLocations(prefix = '', countryCode = 'IN', limit = 12) {
  const cc = String(countryCode || 'IN').toUpperCase();
  const labels = getCountryAdminLabels(cc);
  const pack = MASTER_ADMIN_PACK[cc] || { states: [], districts: {} };
  const q = slugLower(prefix);
  const out = [];
  const seen = new Set();

  // 0. PIN code prefix matching for India (3-6 digits) -> promotes parent District ONLY (never raw PIN/town)
  const digits = String(prefix || '').replace(/\s+/g, '');
  if (cc === 'IN' && /^\d{3,6}$/.test(digits)) {
    const pinMatches = digits.length === 6 ? [lookupIndiaPin(digits)].filter(Boolean) : lookupIndiaPinPrefix(digits, limit);
    for (const pm of pinMatches) {
      const distName = pm.district ? `${pm.district} District` : pm.state;
      const key = `dist:${normKey(distName)}:${normKey(pm.state)}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({
          name: distName,
          displayName: `${distName}, ${pm.state}`,
          state: pm.state,
          stateName: pm.state,
          district: distName,
          country: 'IN',
          scope: 'district',
          isDisambiguated: true,
          coordinates: { lat: pm.lat, lng: pm.lng },
          badge: `${labels.level2} · IN`,
          subtitle: `Includes PIN ${pm.pin} (${pm.area || pm.district}) · ${distName}, ${pm.state}`
        });
      }
    }
    if (out.length > 0) return out.slice(0, limit);
  }

  // Promote parent District immediately when typing a known HQ, town, or mandal (without returning the city itself)
  if (q.length >= 2) {
    const parentHit = findParentTerritoryForCity(q, cc);
    if (parentHit) {
      const key = `dist:${normKey(parentHit.districtName)}:${normKey(parentHit.stateName)}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({
          name: parentHit.districtName,
          displayName: parentHit.label,
          state: parentHit.stateName,
          stateName: parentHit.stateName,
          district: parentHit.districtName,
          country: cc,
          scope: 'district',
          badge: `${labels.level2} · ${cc}`,
          subtitle: `Includes ${prefix.trim()} · Full ${parentHit.districtName} sweep`
        });
      }
    }
  }

  for (const st of pack.states || []) {
    if (!q || slugLower(st.name).includes(q) || (st.aliases || []).some((a) => slugLower(a).includes(q))) {
      const key = `state:${normKey(st.name)}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({
          name: st.name,
          displayName: st.name,
          stateName: st.name,
          country: cc,
          scope: 'state',
          badge: labels.level1,
          subtitle: `${(st.districts || []).length} ${labels.level2}s · Full ${labels.level1} Sweep`
        });
      }
    }
    for (const d of st.districts || []) {
      const staticInfo = findStaticDistrict(d, cc, { strict: false });
      const hq = staticInfo?.hq || '';
      const inTowns = Array.isArray(staticInfo?.towns) && staticInfo.towns.some((t) => slugLower(t).includes(q));
      if (!q || slugLower(d).includes(q) || slugLower(st.name).includes(q) || (hq && slugLower(hq).includes(q)) || inTowns) {
        const key = `dist:${normKey(d)}:${normKey(st.name)}`;
        if (!seen.has(key)) {
          seen.add(key);
          const fullDistLabel = d.toLowerCase() === st.name.toLowerCase() ? `${d}, ${st.name}` : `${d}, ${st.name}`;
          out.push({
            name: d,
            displayName: fullDistLabel,
            stateName: st.name,
            country: cc,
            scope: 'district',
            badge: `${labels.level2} · ${cc}`,
            subtitle: `${d}, ${st.name}${hq ? ` (Includes ${hq})` : ''} · Towns & ${labels.level3}`
          });
        }
      }
    }
  }

  // Merge offline places5 coverage (ALL 36 Indian States/UTs & 749 Districts + US/GB/AU/AE admin divisions)
  if (out.length < limit) {
    const p5Admins = searchAdminInPlaces5(prefix, cc, limit * 2);
    for (const item of p5Admins) {
      const key = item.scope === 'state'
        ? `state:${normKey(item.stateName || item.name)}`
        : `dist:${normKey(item.name)}:${normKey(item.stateName || '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        name: item.name,
        displayName: item.displayName || item.name,
        stateName: item.stateName || item.name,
        country: cc,
        scope: item.scope,
        coordinates: item.coordinates,
        badge: item.scope === 'state' ? labels.level1 : `${labels.level2} · ${cc}`,
        subtitle: item.scope === 'state'
          ? `${item.districtCount || 'All'} ${labels.level2}s · Full ${labels.level1} Sweep`
          : `${item.name}, ${item.stateName}${item.hqCity ? ` (Includes ${item.hqCity})` : ''} · Towns & ${labels.level3}`
      });
      if (out.length >= limit) break;
    }
  }

  return out.slice(0, limit);
}

async function buildDistrictPlan(districtMeta, cc, labels) {
  const distName = districtMeta.canonicalName || districtMeta.districtName;
  const hqCity = districtMeta.hqCity || districtMeta.hq || distName;
  const staticDist = findStaticDistrict(distName, cc, { strict: false });
  const center = staticDist?.center || districtMeta.center || (districtMeta.nominatimHit
    ? { lat: Number(districtMeta.nominatimHit.lat), lng: Number(districtMeta.nominatimHit.lon) }
    : null);

  // Stage 1: District Headquarters Urban Wards (uses Client geo engine in genuine municipal mode)
  const hqState = districtMeta.stateName || staticDist?.state || '';
  const hqQuery = hqState && !String(hqCity).includes(',') ? `${hqCity}, ${hqState}` : hqCity;
  let hqPlan = null;
  try {
    hqPlan = await resolveDynamicCity(hqQuery, cc, {
      zoneMode: 'smart',
      pinCenter: center || undefined,
      state: hqState,
      fallbackCentroid: center || COUNTRY_CENTROIDS[cc] || { lat: 0, lng: 0 }
    });
  } catch (_) {}
  const resolvedCenter = hqPlan?.center || center || { lat: 20.5937, lng: 78.9629 };
  const districtBbox = {
    minLat: resolvedCenter.lat - 0.55,
    maxLat: resolvedCenter.lat + 0.55,
    minLng: resolvedCenter.lng - 0.55,
    maxLng: resolvedCenter.lng + 0.55
  };

  const rawHqWards = Array.isArray(hqPlan?.zones) && hqPlan.zones.length > 0
    ? hqPlan.zones
    : [{ name: `${hqCity} Central`, lat: resolvedCenter.lat, lng: resolvedCenter.lng, radiusKm: 3.0 }];

  const hqZones = rawHqWards.map((z) => ({
    name: z.name,
    lat: z.lat,
    lng: z.lng,
    radiusKm: z.radiusKm || 2.5,
    stage: 'hq_wards',
    stageLabel: `${hqCity} HQ Wards`,
    districtName: distName,
    stateName: districtMeta.stateName || staticDist?.state || '',
    searchLocation: hqCity,
    priority: 1
  }));

  // Stage 2 & Stage 3: Towns + Mandals/Sub-Divisions from static pack + live QLever OSM
  // Static seeds are a floor, never a ceiling. Always ask OSM as well so a
  // district with a small seed file still resolves every live suburb/village.
  const osmSubdivs = await fetchQleverSubdivisions(districtBbox, resolvedCenter, 7000);
  const p5Towns = getDistrictTownsFromPlaces5(distName, districtMeta.stateName || staticDist?.state || '', cc);
  const hqNorm = normKey(hqCity);
  const seenTowns = new Set([hqNorm]);
  const townNames = [];
  for (const t of [...(staticDist?.towns || []), ...p5Towns.map((x) => x.name), ...osmSubdivs.towns.map((x) => x.name)]) {
    const nk = normKey(t);
    if (!nk || seenTowns.has(nk)) continue;
    seenTowns.add(nk);
    townNames.push(t);
  }
  const p5TownMap = new Map(p5Towns.map((t) => [normKey(t.name), t]));
  const osmTownMap = new Map(osmSubdivs.towns.map((t) => [normKey(t.name), t]));
  const missingTownCoords = townNames.filter((t) => !osmTownMap.has(normKey(t)) && !p5TownMap.has(normKey(t)));
  const resolvedMissingTowns = missingTownCoords.length > 0
    ? await resolveCoordsForPlaces(missingTownCoords, `${distName}, ${COUNTRY_NAMES[cc] || cc}`, cc, resolvedCenter)
    : [];
  const missingTownMap = new Map(resolvedMissingTowns.map((t) => [normKey(t.name), t]));

  const townZones = townNames.slice(0, 40).map((name) => {
    const pt = osmTownMap.get(normKey(name)) || p5TownMap.get(normKey(name)) || missingTownMap.get(normKey(name));
    if (!pt) return null;
    return {
      name: `${name} (Town)`,
      rawUnitName: name,
      lat: pt.lat,
      lng: pt.lng,
      radiusKm: 4.5,
      stage: 'towns',
      stageLabel: 'Towns & Municipalities',
      districtName: distName,
      stateName: districtMeta.stateName || staticDist?.state || '',
      searchLocation: `${name}, ${distName}`,
      priority: 2
    };
  }).filter(Boolean);

  const seenMandals = new Set([...seenTowns]);
  const mandalNames = [];
  for (const m of [...(staticDist?.mandals || []), ...osmSubdivs.mandals.map((x) => x.name)]) {
    const nk = normKey(m);
    if (!nk || seenMandals.has(nk)) continue;
    seenMandals.add(nk);
    mandalNames.push(m);
  }
  const osmMandalMap = new Map(osmSubdivs.mandals.map((m) => [normKey(m.name), m]));
  const missingMandals = mandalNames.filter((m) => !osmMandalMap.has(normKey(m)));
  const resolvedMissingMandals = missingMandals.length > 0
    ? await resolveCoordsForPlaces(missingMandals.slice(0, 20), `${distName}, ${COUNTRY_NAMES[cc] || cc}`, cc, resolvedCenter)
    : [];
  const missingMandalMap = new Map(resolvedMissingMandals.map((m) => [normKey(m.name), m]));

  const mandalZones = mandalNames.slice(0, 80).map((name) => {
    const pt = osmMandalMap.get(normKey(name)) || missingMandalMap.get(normKey(name));
    if (!pt) return null;
    return {
      name: `${name} (${labels.level3.split('/')[0].trim()})`,
      rawUnitName: name,
      lat: pt.lat,
      lng: pt.lng,
      radiusKm: 6.0,
      stage: 'mandals',
      stageLabel: labels.level3,
      districtName: distName,
      stateName: districtMeta.stateName || staticDist?.state || '',
      searchLocation: `${name}, ${distName}`,
      priority: 3
    };
  }).filter(Boolean);

  const zones = [...hqZones];
  const nearExisting = (pt, minKm = 1.4) => zones.some((z) => {
    const dLat = (pt.lat - z.lat) * 111;
    const dLng = (pt.lng - z.lng) * 111 * Math.cos((z.lat * Math.PI) / 180);
    return Math.hypot(dLat, dLng) < minKm;
  });
  for (const tz of townZones) {
    if (!nearExisting(tz, 1.4)) zones.push(tz);
  }
  for (const mz of mandalZones) {
    if (!nearExisting(mz, 1.4)) zones.push(mz);
  }

  return {
    scope: 'district',
    districtName: distName,
    stateName: districtMeta.stateName || staticDist?.state || '',
    hqCity,
    center: resolvedCenter,
    bounds: districtBbox,
    counts: {
      hqWards: hqZones.length,
      towns: zones.filter((z) => z.stage === 'towns').length,
      mandals: zones.filter((z) => z.stage === 'mandals').length,
      unresolvedTowns: townNames.filter((name) => !osmTownMap.has(normKey(name)) && !p5TownMap.has(normKey(name)) && !missingTownMap.has(normKey(name))).length,
      unresolvedMandals: mandalNames.filter((name) => !osmMandalMap.has(normKey(name)) && !missingMandalMap.has(normKey(name))).length,
      total: zones.length
    },
    zones
  };
}

async function resolveMasterTerritoryAsync(rawLocation, countryCode = 'IN', { maxStateDistricts = 20 } = {}) {
  const cc = String(countryCode || 'IN').toUpperCase();
  const labels = getCountryAdminLabels(cc);
  const validation = await validateMasterLocationAsync(rawLocation, cc);
  if (!validation.ok) {
    return { ok: false, error: validation.error, suggestions: validation.suggestions, labels };
  }

  const cache = loadCache();
  // Bump when the subdivision algorithm changes so a 7-day disk cache can never
  // keep serving fake pins or truncated territories after a deploy.
  const cacheKey = `v7:${cc}:${validation.scope}:${slugLower(validation.canonicalName)}`;
  const cached = cache.entries[cacheKey];
  if (cached && cached.ts && Date.now() - cached.ts < 7 * 86400 * 1000 && cached.data?.zones?.length > 0) {
    return { ok: true, ...cached.data, cached: true };
  }

  let payload;
  if (validation.scope === 'district') {
    const distPlan = await buildDistrictPlan(validation, cc, labels);
    payload = {
      country: cc,
      scope: 'district',
      locationName: distPlan.districtName,
      stateName: distPlan.stateName,
      hqCity: distPlan.hqCity,
      labels,
      center: distPlan.center,
      bounds: distPlan.bounds,
      counts: distPlan.counts,
      districts: [distPlan],
      zones: distPlan.zones
    };
  } else {
    const staticSt = findStaticState(validation.stateName, cc);
    let districtNames = staticSt?.districts ? [...staticSt.districts] : [];
    const cap = staticSt?.capitalDistrict;
    if (cap) {
      districtNames = [cap, ...districtNames.filter((d) => d.toLowerCase() !== cap.toLowerCase())];
    }
    if (districtNames.length === 0) {
      const p5St = findAdminInPlaces5(validation.stateName, cc);
      districtNames = p5St?.districts?.length ? p5St.districts : [`${validation.stateName} Central`];
    }
    const targetDistricts = districtNames.slice(0, maxStateDistricts);
    const planPromises = targetDistricts.map(async (dName) => {
      const v = await validateMasterLocationAsync(dName, cc);
      const distMeta = v.ok ? v : { canonicalName: dName, districtName: dName, stateName: validation.stateName, hqCity: dName.replace(/\b(District|County)\b/gi, '').trim() };
      return buildDistrictPlan(distMeta, cc, labels);
    });
    const settled = await Promise.allSettled(planPromises);
    const districtPlans = settled.filter((s) => s.status === 'fulfilled' && s.value).map((s) => s.value);
    // Capital/metro districts overlap satellite districts (e.g. Greater Sydney and
    // Parramatta both emit the same ward). Dedupe across the whole state, not only
    // inside one district, or the sweep pays to query and enrich the same pin twice.
    const seenStateZones = new Set();
    for (const plan of districtPlans) {
      plan.zones = plan.zones.filter((z) => {
        const key = `${normKey(z.name)}|${Number(z.lat).toFixed(4)}|${Number(z.lng).toFixed(4)}`;
        if (seenStateZones.has(key)) return false;
        seenStateZones.add(key);
        return true;
      });
      plan.counts = {
        ...plan.counts,
        hqWards: plan.zones.filter((z) => z.stage === 'hq_wards').length,
        towns: plan.zones.filter((z) => z.stage === 'towns').length,
        mandals: plan.zones.filter((z) => z.stage === 'mandals').length,
        total: plan.zones.length
      };
    }
    const allZones = districtPlans.flatMap((d) => d.zones);
    const primary = districtPlans[0]?.center || { lat: 20.5937, lng: 78.9629 };
    payload = {
      country: cc,
      scope: 'state',
      locationName: validation.stateName,
      stateName: validation.stateName,
      hqCity: districtPlans[0]?.hqCity || validation.stateName,
      labels,
      center: primary,
      bounds: {
        minLat: Math.min(...districtPlans.map((d) => d.bounds.minLat)),
        maxLat: Math.max(...districtPlans.map((d) => d.bounds.maxLat)),
        minLng: Math.min(...districtPlans.map((d) => d.bounds.minLng)),
        maxLng: Math.max(...districtPlans.map((d) => d.bounds.maxLng))
      },
      counts: {
        districts: districtPlans.length,
        hqWards: districtPlans.reduce((s, d) => s + d.counts.hqWards, 0),
        towns: districtPlans.reduce((s, d) => s + d.counts.towns, 0),
        mandals: districtPlans.reduce((s, d) => s + d.counts.mandals, 0),
        unresolvedTowns: districtPlans.reduce((s, d) => s + (d.counts.unresolvedTowns || 0), 0),
        unresolvedMandals: districtPlans.reduce((s, d) => s + (d.counts.unresolvedMandals || 0), 0),
        total: allZones.length
      },
      districts: districtPlans.map((d) => ({
        districtName: d.districtName,
        hqCity: d.hqCity,
        center: d.center,
        counts: d.counts,
        zones: d.zones
      })),
      zones: allZones
    };
  }

  cache.entries[cacheKey] = { ts: Date.now(), data: payload };
  saveCache();
  return { ok: true, ...payload, cached: false };
}

module.exports = {
  validateMasterLocationAsync,
  suggestMasterLocations,
  resolveMasterTerritoryAsync
};
