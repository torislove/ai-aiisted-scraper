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
const zoneTopologyStore = require('../geo/zoneTopologyStore');
const { COUNTRY_CENTROIDS } = require('../geo/worldCountries');
const { fetchNominatimAdmin, fetchDistrictBoundary, fetchQleverSubdivisions, resolveCoordsForPlaces } = require('./masterOsmFetcher');
const { haversineKm, isPointInGeoJson } = require('../geo/osmPolygon');
const {
  findAdminInPlaces5,
  findPlaceCoords5,
  getDistrictTownsFromPlaces5,
  getPlacesInBbox5,
  searchAdminInPlaces5
} = require('../geo/places5Index');
const { lookupIndiaPin, lookupIndiaPinPrefix, lookupIndiaAlphaExact, getDistrictSettlementsFromIndiaExtras } = require('../geo/indiaExtrasIndex');
const { queryNearbyPlaces } = require('../geo/geonamesIndex');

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
  diskCache = { version: 4, entries: {} };
  return diskCache;
}

function saveCache() {
  // No-op: never persist stale master_geo_cache.json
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
    error: `Master Edition supports ${labels.level2} & ${labels.level1} sweeps only — standalone cities, towns, and mandals like "${clean}" run in Client Edition.${suggestedLocation ? ` Try ${suggestedLocation}.` : ''}`,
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
  const rawHqCity = districtMeta.hqCity || districtMeta.hq || distName;
  const hqCity = String(rawHqCity).replace(/\s+(Urban|Rural)\s*$/i, '').trim() || rawHqCity;
  const staticDist = findStaticDistrict(distName, cc, { strict: false });
  const center = staticDist?.center || districtMeta.center || (districtMeta.nominatimHit
    ? { lat: Number(districtMeta.nominatimHit.lat), lng: Number(districtMeta.nominatimHit.lon) }
    : null);

  // Stage 1: District Headquarters Urban Wards (uses Client geo engine in genuine municipal mode)
  const hqState = districtMeta.stateName || staticDist?.state || '';
  let hqPlan = null;
  try {
    hqPlan = await resolveDynamicCity(hqCity, cc, {
      zoneMode: 'all',
      pinCenter: center || undefined,
      state: hqState,
      fallbackCentroid: center || COUNTRY_CENTROIDS[cc] || { lat: 0, lng: 0 }
    });
  } catch (_) { }
  const resolvedCenter = hqPlan?.center || center || { lat: 20.5937, lng: 78.9629 };
  const stateName = districtMeta.stateName || staticDist?.state || '';
  const boundary = await fetchDistrictBoundary(distName, stateName, cc).catch(() => null);
  const fallbackSpan = cc === 'AE' ? 1.5 : (cc === 'AU' ? 0.85 : 0.6);
  const boundarySpanOk = boundary?.bbox &&
    (boundary.bbox.maxLat - boundary.bbox.minLat) >= 0.18 &&
    (boundary.bbox.maxLng - boundary.bbox.minLng) >= 0.18;
  const districtBbox = boundarySpanOk ? boundary.bbox : {
    minLat: resolvedCenter.lat - fallbackSpan,
    maxLat: resolvedCenter.lat + fallbackSpan,
    minLng: resolvedCenter.lng - fallbackSpan,
    maxLng: resolvedCenter.lng + fallbackSpan
  };
  const insideDistrict = (lat, lng) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (boundarySpanOk && boundary?.geojson) {
      try {
        if (isPointInGeoJson(lat, lng, boundary.geojson)) return true;
      } catch (_) { /* fall through to bbox */ }
    }
    return lat >= districtBbox.minLat && lat <= districtBbox.maxLat &&
      lng >= districtBbox.minLng && lng <= districtBbox.maxLng;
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
    stageLabel: `${hqCity} ${labels.stageNames?.hqWards || 'HQ Urban Wards'}`,
    districtName: distName,
    stateName,
    searchLocation: hqCity,
    priority: 1
  }));

  // Stage 2, Stage 3 & Stage 4: Big Cities/Towns + Mandals/Sub-Divisions + Villages
  const [osmSubdivs, gnNearby] = await Promise.all([
    fetchQleverSubdivisions(districtBbox, resolvedCenter, 10000),
    queryNearbyPlaces(cc, resolvedCenter.lat, resolvedCenter.lng, cc === 'AE' ? 85 : 48, { maxWaitMs: 3200 }).catch(() => ({ wards: [], otherTowns: [] }))
  ]);
  const gnWards = Array.isArray(gnNearby?.wards) ? gnNearby.wards : [];
  const p5Towns = getDistrictTownsFromPlaces5(distName, stateName, cc);
  const p5Bbox = getPlacesInBbox5(districtBbox, cc);
  const p5BboxTowns = cc === 'IN' ? [] : p5Bbox.filter((x) => (x.pop || 0) >= 25000);
  const p5BboxVillages = p5Bbox.filter((x) => (x.pop || 0) < 25000);
  const inExtras = cc === 'IN'
    ? await getDistrictSettlementsFromIndiaExtras(distName, stateName, districtBbox)
    : { mandals: [], towns: [], villages: [] };

  const hqNorm = normKey(hqCity);
  const seenTowns = new Set([hqNorm]);
  const townNames = [];
  for (const t of [
    ...(staticDist?.towns || []),
    ...p5Towns.map((x) => x.name),
    ...p5BboxTowns.map((x) => x.name),
    ...inExtras.towns.map((x) => x.name),
    ...osmSubdivs.towns.map((x) => x.name)
  ]) {
    const nk = normKey(t);
    if (!nk || seenTowns.has(nk)) continue;
    seenTowns.add(nk);
    townNames.push(t);
  }
  const p5TownMap = new Map([...p5BboxTowns, ...p5Towns].map((t) => [normKey(t.name), t]));
  const inTownMap = new Map(inExtras.towns.map((t) => [normKey(t.name), t]));
  const osmTownMap = new Map(osmSubdivs.towns.map((t) => [normKey(t.name), t]));
  const inVillageMap = new Map(inExtras.villages.map((v) => [normKey(v.name), v]));
  const osmVillageMap = new Map(osmSubdivs.villages.map((v) => [normKey(v.name), v]));
  const gnVillageMap = new Map(gnWards.map((v) => [normKey(v.name), v]));
  const nomContext = stateName ? `${stateName}, ${COUNTRY_NAMES[cc] || cc}` : `${distName}, ${COUNTRY_NAMES[cc] || cc}`;

  const missingTownCoords = [];
  for (const t of townNames) {
    const k = normKey(t);
    if (osmTownMap.has(k) || p5TownMap.has(k) || inTownMap.has(k) || osmVillageMap.has(k) || inVillageMap.has(k) || gnVillageMap.has(k)) continue;
    const p5Hit = findPlaceCoords5(stateName ? `${t}, ${stateName}` : t, cc);
    if (p5Hit && insideDistrict(p5Hit.lat, p5Hit.lng)) {
      p5TownMap.set(k, p5Hit);
    } else {
      missingTownCoords.push(t);
    }
  }
  const resolvedMissingTowns = missingTownCoords.length > 0
    ? await resolveCoordsForPlaces(missingTownCoords, nomContext, cc, resolvedCenter)
    : [];
  const missingTownMap = new Map(resolvedMissingTowns.map((t) => [normKey(t.name), t]));

  const staticTownSet = new Set((staticDist?.towns || []).map((t) => normKey(t)));
  const resolvedTownCandidates = townNames.map((name) => {
    const k = normKey(name);
    const pt = osmTownMap.get(k) || p5TownMap.get(k) || inTownMap.get(k) || osmVillageMap.get(k) || inVillageMap.get(k) || gnVillageMap.get(k) || missingTownMap.get(k);
    if (!pt || !insideDistrict(pt.lat, pt.lng)) return null;
    const isMajorCity = staticTownSet.has(k) || (pt.pop || 0) >= 25000 || pt.placeTag === 'city';
    return { name, k, pt, isMajorCity };
  }).filter(Boolean);

  const majorTownsToExpand = resolvedTownCandidates
    .filter((t) => t.isMajorCity)
    .sort((a, b) => (b.pt?.pop || 0) - (a.pt?.pop || 0))
    .slice(0, 12);
  const majorTownGridMap = new Map();
  const settled = await Promise.all(majorTownsToExpand.map(async (t) => {
    try {
      const tQuery = stateName ? `${t.name}, ${stateName}` : t.name;
      const plan = await Promise.race([
        resolveDynamicCity(tQuery, cc, {
          zoneMode: 'all',
          pinCenter: { lat: t.pt.lat, lng: t.pt.lng },
          state: stateName,
          fallbackCentroid: { lat: t.pt.lat, lng: t.pt.lng }
        }),
        new Promise((r) => setTimeout(() => r(null), 9000))
      ]);
      return { k: t.k, zones: Array.isArray(plan?.zones) ? plan.zones : [] };
    } catch (_) {
      return { k: t.k, zones: [] };
    }
  }));
  for (const item of settled) {
    if (item.zones.length > 1) majorTownGridMap.set(item.k, item.zones);
  }

  const townStageLabel = labels.stageNames?.towns || 'Towns & Municipalities';
  const townZones = [];
  for (const t of resolvedTownCandidates) {
    const grid = majorTownGridMap.get(t.k);
    if (grid && grid.length > 1) {
      for (const gz of grid) {
        if (!insideDistrict(gz.lat, gz.lng)) continue;
        townZones.push({
          name: `${gz.name} (${t.name})`,
          rawUnitName: t.name,
          parentTown: t.name,
          lat: gz.lat,
          lng: gz.lng,
          radiusKm: gz.radiusKm || 2.5,
          stage: 'towns',
          stageLabel: townStageLabel,
          districtName: distName,
          stateName,
          searchLocation: `${gz.name}, ${t.name}, ${distName}`,
          priority: 2
        });
      }
    } else {
      townZones.push({
        name: `${t.name} (Town)`,
        rawUnitName: t.name,
        lat: t.pt.lat,
        lng: t.pt.lng,
        radiusKm: 4.5,
        stage: 'towns',
        stageLabel: townStageLabel,
        districtName: distName,
        stateName,
        searchLocation: `${t.name}, ${distName}`,
        priority: 2
      });
    }
  }

  const seenMandals = new Set([hqNorm]);
  const mandalNames = [];
  for (const m of [
    ...(staticDist?.mandals || []),
    ...inExtras.mandals.map((x) => x.name),
    ...osmSubdivs.mandals.map((x) => x.name)
  ]) {
    const nk = normKey(m);
    if (!nk || seenMandals.has(nk)) continue;
    seenMandals.add(nk);
    mandalNames.push(m);
  }
  const inMandalMap = new Map(inExtras.mandals.map((m) => [normKey(m.name), m]));
  const osmMandalMap = new Map(osmSubdivs.mandals.map((m) => [normKey(m.name), m]));
  const missingMandals = [];
  for (const m of mandalNames) {
    const k = normKey(m);
    if (osmMandalMap.has(k) || inMandalMap.has(k) || osmVillageMap.has(k) || inVillageMap.has(k) || gnVillageMap.has(k) || osmTownMap.has(k) || p5TownMap.has(k)) continue;
    const p5Hit = findPlaceCoords5(stateName ? `${m}, ${stateName}` : m, cc);
    if (p5Hit && insideDistrict(p5Hit.lat, p5Hit.lng)) {
      inMandalMap.set(k, p5Hit);
    } else {
      missingMandals.push(m);
    }
  }
  const resolvedMissingMandals = missingMandals.length > 0
    ? await resolveCoordsForPlaces(missingMandals, nomContext, cc, resolvedCenter)
    : [];
  const missingMandalMap = new Map(resolvedMissingMandals.map((m) => [normKey(m.name), m]));

  const mandalUnitTag = labels.level3.split('/')[0].trim();
  const mandalStageLabel = labels.stageNames?.mandals || labels.level3;
  const mandalZones = mandalNames.map((name) => {
    const k = normKey(name);
    const pt = osmMandalMap.get(k) || inMandalMap.get(k) || osmVillageMap.get(k) || inVillageMap.get(k) || gnVillageMap.get(k) || osmTownMap.get(k) || p5TownMap.get(k) || missingMandalMap.get(k);
    if (!pt || !insideDistrict(pt.lat, pt.lng)) return null;
    return {
      name: `${name} (${mandalUnitTag})`,
      rawUnitName: name,
      lat: pt.lat,
      lng: pt.lng,
      radiusKm: 6.0,
      stage: 'mandals',
      stageLabel: mandalStageLabel,
      districtName: distName,
      stateName,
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
    if (!nearExisting(tz, 0.9)) zones.push(tz);
  }
  const seenMandalCenters = new Set();
  for (const mz of mandalZones) {
    const ck = `${normKey(mz.rawUnitName || mz.name)}`;
    if (seenMandalCenters.has(ck)) continue;
    seenMandalCenters.add(ck);
    zones.push(mz);
  }

  // Stage 4: Villages / Gram Panchayats / Neighbourhoods inside each Mandal/Sub-Div
  const mandalAnchors = mandalZones.length > 0 ? mandalZones : townZones;
  const findNearestMandal = (lat, lng) => {
    if (mandalAnchors.length === 0) return hqCity;
    let best = mandalAnchors[0];
    let bestKm = Infinity;
    for (const m of mandalAnchors) {
      const km = haversineKm(lat, lng, m.lat, m.lng);
      if (km < bestKm) {
        bestKm = km;
        best = m;
      }
    }
    return best?.rawUnitName || best?.name || hqCity;
  };

  const seenVillages = new Set([...seenMandals, ...seenTowns]);
  for (const z of hqZones) {
    const nk = normKey(z.name);
    if (nk) seenVillages.add(nk);
  }
  const villageStageLabel = labels.stageNames?.villages || labels.level4 || 'Villages / Localities';
  for (const v of [...osmSubdivs.villages, ...inExtras.villages, ...gnWards, ...p5BboxVillages]) {
    const nk = normKey(v.name);
    if (!nk || seenVillages.has(nk)) continue;
    if (!insideDistrict(v.lat, v.lng)) continue;
    seenVillages.add(nk);
    if (nearExisting(v, 0.8)) continue;
    const parentMandal = findNearestMandal(v.lat, v.lng);
    zones.push({
      name: v.name,
      rawUnitName: v.name,
      lat: v.lat,
      lng: v.lng,
      radiusKm: 2.5,
      stage: 'villages',
      stageLabel: villageStageLabel,
      parentMandal,
      districtName: distName,
      stateName,
      searchLocation: parentMandal ? `${v.name}, ${parentMandal}, ${distName}` : `${v.name}, ${distName}`,
      priority: 4
    });
  }

  const compactedDist = compactVillageCatchments(zones, 4.5);
  return {
    scope: 'district',
    districtName: distName,
    stateName,
    hqCity,
    center: resolvedCenter,
    bounds: districtBbox,
    counts: {
      hqWards: hqZones.length,
      towns: compactedDist.zones.filter((z) => z.stage === 'towns').length,
      mandals: compactedDist.zones.filter((z) => z.stage === 'mandals').length,
      villages: compactedDist.villageCount,
      unresolvedTowns: townNames.filter((name) => !osmTownMap.has(normKey(name)) && !p5TownMap.has(normKey(name)) && !inTownMap.has(normKey(name)) && !gnVillageMap.has(normKey(name)) && !missingTownMap.has(normKey(name))).length,
      unresolvedMandals: mandalNames.filter((name) => !osmMandalMap.has(normKey(name)) && !inMandalMap.has(normKey(name)) && !osmVillageMap.has(normKey(name)) && !inVillageMap.has(normKey(name)) && !gnVillageMap.has(normKey(name)) && !missingMandalMap.has(normKey(name))).length,
      total: compactedDist.zones.length
    },
    zones: compactedDist.zones
  };
}

const _hydratingStates = new Set();

function buildInstantStateWave0({ stateName, districtNames = [], cc = 'IN', labels = null } = {}) {
  const effLabels = labels || getCountryAdminLabels(cc);
  const districtsOut = [];
  const allZones = [];
  const seenKeys = new Set();

  const pushUniqueZone = (z, targetArr) => {
    const key = `${normKey(z.name)}|${Number(z.lat).toFixed(3)}|${Number(z.lng).toFixed(3)}`;
    if (!z.name || !Number.isFinite(Number(z.lat)) || !Number.isFinite(Number(z.lng)) || seenKeys.has(key)) return;
    seenKeys.add(key);
    targetArr.push(z);
    allZones.push(z);
  };

  for (const dName of districtNames) {
    const staticDist = findStaticDistrict(dName, cc, { strict: false });
    const hqCity = staticDist?.hq || dName.replace(/\b(District|County|Region|Emirate|Landkreis|Borough)\b/gi, '').trim() || dName;
    const p5Center = staticDist?.center || findPlaceCoords5(stateName ? `${hqCity}, ${stateName}` : hqCity, cc) || findPlaceCoords5(dName, cc);
    const inPin = cc === 'IN' ? lookupIndiaPin(hqCity) : null;
    const center = p5Center?.lat
      ? { lat: Number(p5Center.lat), lng: Number(p5Center.lng) }
      : (inPin?.lat ? { lat: Number(inPin.lat), lng: Number(inPin.lng) } : (COUNTRY_CENTROIDS[cc] || { lat: 20.5937, lng: 78.9629 }));

    const dZones = [];
    // Include pre-stored HQ / hub city wards from SQLite or bundled Atlas (<1ms)
    const cityHit = zoneTopologyStore.getTerritory({ scope: 'city', country: cc, name: hqCity });
    if (cityHit && Array.isArray(cityHit.allZones)) {
      for (const cz of cityHit.allZones) {
        pushUniqueZone({
          name: `${cz.name} (${hqCity})`,
          rawUnitName: cz.name,
          lat: cz.lat,
          lng: cz.lng,
          radiusKm: cz.radiusKm || 2.5,
          stage: 'hq_wards',
          stageLabel: effLabels.stageNames?.hq || 'Headquarters Wards',
          districtName: dName,
          stateName,
          searchLocation: `${cz.name}, ${hqCity}, ${stateName}`,
          priority: 1
        }, dZones);
      }
    }
    if (dZones.length === 0) {
      pushUniqueZone({
        name: `${hqCity} (HQ)`,
        rawUnitName: hqCity,
        lat: center.lat,
        lng: center.lng,
        radiusKm: 4.0,
        stage: 'hq_wards',
        stageLabel: effLabels.stageNames?.hq || 'Headquarters Wards',
        districtName: dName,
        stateName,
        searchLocation: `${hqCity}, ${stateName}`,
        priority: 1
      }, dZones);
    }

    // Add offline towns & mandals from bundled packs + places5 without blocking on network
    const townNames = Array.isArray(staticDist?.towns) ? staticDist.towns : [];
    const p5Towns = getDistrictTownsFromPlaces5(dName, stateName, cc, center, 45) || [];
    const extraIn = cc === 'IN' ? getDistrictSettlementsFromIndiaExtras(dName, stateName, center) : { towns: [], mandals: [] };
    for (const t of [...townNames.map((n) => ({ name: n })), ...p5Towns, ...(extraIn?.towns || [])]) {
      const tName = typeof t === 'string' ? t : t.name;
      if (!tName) continue;
      const pt = (Number.isFinite(Number(t.lat)) && Number.isFinite(Number(t.lng)))
        ? { lat: Number(t.lat), lng: Number(t.lng) }
        : findPlaceCoords5(stateName ? `${tName}, ${stateName}` : tName, cc);
      if (!pt) continue;
      pushUniqueZone({
        name: `${tName} (Town)`,
        rawUnitName: tName,
        lat: Number(pt.lat),
        lng: Number(pt.lng),
        radiusKm: 4.5,
        stage: 'towns',
        stageLabel: effLabels.stageNames?.towns || 'Towns & Municipalities',
        districtName: dName,
        stateName,
        searchLocation: `${tName}, ${dName}, ${stateName}`,
        priority: 2
      }, dZones);
    }
    for (const m of [...(staticDist?.mandals || []), ...(extraIn?.mandals || []).map((x) => x.name)].slice(0, 24)) {
      const pt = findPlaceCoords5(stateName ? `${m}, ${stateName}` : m, cc);
      if (!pt) continue;
      pushUniqueZone({
        name: `${m} (${effLabels.level3.split('/')[0].trim()})`,
        rawUnitName: m,
        lat: Number(pt.lat),
        lng: Number(pt.lng),
        radiusKm: 6.0,
        stage: 'mandals',
        stageLabel: effLabels.stageNames?.mandals || effLabels.level3,
        districtName: dName,
        stateName,
        searchLocation: `${m}, ${dName}, ${stateName}`,
        priority: 3
      }, dZones);
    }

    districtsOut.push({
      districtName: dName,
      hqCity,
      center,
      counts: {
        hqWards: dZones.filter((z) => z.stage === 'hq_wards').length,
        towns: dZones.filter((z) => z.stage === 'towns').length,
        mandals: dZones.filter((z) => z.stage === 'mandals').length,
        villages: 0,
        total: dZones.length
      },
      zones: dZones
    });
  }

  const lats = allZones.map((z) => z.lat).filter(Number.isFinite);
  const lngs = allZones.map((z) => z.lng).filter(Number.isFinite);
  const firstCenter = districtsOut[0]?.center || COUNTRY_CENTROIDS[cc] || { lat: 20.5937, lng: 78.9629 };
  return {
    country: cc,
    scope: 'state',
    locationName: stateName,
    stateName,
    hqCity: districtsOut[0]?.hqCity || stateName,
    labels: effLabels,
    center: firstCenter,
    bounds: {
      minLat: lats.length ? Math.min(...lats) : firstCenter.lat - 1.5,
      maxLat: lats.length ? Math.max(...lats) : firstCenter.lat + 1.5,
      minLng: lngs.length ? Math.min(...lngs) : firstCenter.lng - 1.5,
      maxLng: lngs.length ? Math.max(...lngs) : firstCenter.lng + 1.5
    },
    counts: {
      districts: districtsOut.length,
      hqWards: allZones.filter((z) => z.stage === 'hq_wards').length,
      towns: allZones.filter((z) => z.stage === 'towns').length,
      mandals: allZones.filter((z) => z.stage === 'mandals').length,
      villages: 0,
      total: allZones.length
    },
    districts: districtsOut.map((d) => ({
      districtName: d.districtName,
      hqCity: d.hqCity,
      center: d.center,
      counts: d.counts,
      zones: d.zones
    })),
    zones: allZones,
    progressiveHydrating: true
  };
}

function scheduleBackgroundStateHydration(stateName, districtNames, cc, labels, fullCacheKey) {
  const hKey = `${cc}:${slugLower(stateName)}`;
  if (_hydratingStates.has(hKey) || !Array.isArray(districtNames) || districtNames.length === 0) return;
  _hydratingStates.add(hKey);
  setImmediate(async () => {
    try {
      const districtPlans = [];
      for (let i = 0; i < districtNames.length; i += 2) {
        const batch = districtNames.slice(i, i + 2);
        const settled = await Promise.allSettled(batch.map(async (dName) => {
          const v = await validateMasterLocationAsync(dName, cc);
          const distMeta = v.ok ? v : { canonicalName: dName, districtName: dName, stateName, hqCity: dName.replace(/\b(District|County)\b/gi, '').trim() };
          return buildDistrictPlan(distMeta, cc, labels);
        }));
        for (const s of settled) {
          if (s.status === 'fulfilled' && s.value) districtPlans.push(s.value);
        }
      }
      if (districtPlans.length === 0) return;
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
          villages: plan.zones.filter((z) => z.stage === 'villages').length,
          total: plan.zones.length
        };
      }
      const compactedState = compactVillageCatchments(districtPlans.flatMap((d) => d.zones), 4.5);
    const allZones = compactedState.zones;
      const primary = districtPlans[0]?.center || { lat: 20.5937, lng: 78.9629 };
      const fullPayload = {
        country: cc,
        scope: 'state',
        locationName: stateName,
        stateName,
        hqCity: districtPlans[0]?.hqCity || stateName,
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
          villages: districtPlans.reduce((s, d) => s + (d.counts.villages || 0), 0),
          total: allZones.length
        },
        districts: districtPlans.map((d) => ({ districtName: d.districtName, hqCity: d.hqCity, center: d.center, counts: d.counts, zones: d.zones })),
        zones: allZones,
        progressiveHydrating: false
      };
      zoneTopologyStore.saveTerritory({
        scope: 'state',
        country: cc,
        name: stateName,
        stateName,
        hqCity: fullPayload.hqCity,
        center: fullPayload.center,
        bounds: fullPayload.bounds,
        counts: fullPayload.counts,
        districts: fullPayload.districts,
        zones: fullPayload.zones,
        source: 'full_hydrated'
      });
      const cache = loadCache();
      cache.entries[fullCacheKey] = { ts: Date.now(), data: fullPayload };
      saveCache();
    } catch (_) {
    } finally {
      _hydratingStates.delete(hKey);
    }
  });
}

async function filterForeignIndiaDistrictZones(zones = [], targetDistrictName = '', stateName = '') {
  if (!Array.isArray(zones) || zones.length === 0) return zones;
  const normDist = (s) => String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(district|dist\.?|zilla)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const targetNorm = normDist(targetDistrictName);
  if (!targetNorm) return zones;

  const cleanUnit = (s) => String(s || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/\s*·.*$/g, '')
    .replace(/\b(mandal|tehsil|taluk|town|hq)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const unitCache = new Map();
  const lookupUnit = async (name) => {
    const k = name.toLowerCase();
    if (unitCache.has(k)) return unitCache.get(k);
    let hits = await lookupIndiaAlphaExact(name, stateName, 10).catch(() => []);
    if ((!hits || hits.length === 0) && /\b(rural|urban)\b/i.test(name)) {
      const stripped = name.replace(/\b(rural|urban)\b/gi, '').replace(/\s+/g, ' ').trim();
      if (stripped.length >= 3) hits = await lookupIndiaAlphaExact(stripped, stateName, 10).catch(() => []);
    }
    unitCache.set(k, hits || []);
    return hits || [];
  };

  const out = [];
  for (const z of zones) {
    if (!z || z.stage === 'hq_wards') {
      out.push(z);
      continue;
    }
    const unitName = cleanUnit(z.parentTown || z.rawUnitName || z.name);
    if (!unitName || unitName.length < 3 || unitName.includes(',')) {
      out.push(z);
      continue;
    }
    const hits = await lookupUnit(unitName);
    if (!hits.length) {
      out.push(z);
      continue;
    }
    const hasCoords = Number.isFinite(Number(z.lat)) && Number.isFinite(Number(z.lng));
    const nearby = hasCoords
      ? hits.filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng) && haversineKm(Number(z.lat), Number(z.lng), h.lat, h.lng) <= 18)
      : hits;
    const pool = nearby.length > 0 ? nearby : hits;
    const hasTargetMatch = pool.some((h) => {
      const hd = normDist(h.district);
      return !hd || hd === targetNorm || hd.includes(targetNorm) || targetNorm.includes(hd);
    });
    if (hasTargetMatch) {
      out.push(z);
    }
  }
  return out;
}

function compactVillageCatchments(zones = [], minGapKm = 4.5) {
  if (!Array.isArray(zones) || zones.length === 0) return { zones: [], villageCount: 0 };
  const core = [];
  const villages = [];
  for (const z of zones) {
    if (z?.stage === 'villages') villages.push(z);
    else core.push(z);
  }
  if (villages.length <= 120) {
    return { zones, villageCount: villages.length };
  }
  const cellDeg = 0.05;
  const buckets = new Map();
  const addBucket = (z) => {
    const lat = Number(z.lat);
    const lng = Number(z.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const key = `${Math.floor(lat / cellDeg)}|${Math.floor(lng / cellDeg)}`;
    let arr = buckets.get(key);
    if (!arr) { arr = []; buckets.set(key, arr); }
    arr.push(z);
  };
  for (const c of core) addBucket(c);

  const kept = [...core];
  let villageCount = 0;
  for (const v of villages) {
    const vLat = Number(v.lat);
    const vLng = Number(v.lng);
    if (!Number.isFinite(vLat) || !Number.isFinite(vLng)) continue;
    const cy = Math.floor(vLat / cellDeg);
    const cx = Math.floor(vLng / cellDeg);
    let tooClose = false;
    for (let dy = -1; dy <= 1 && !tooClose; dy++) {
      for (let dx = -1; dx <= 1 && !tooClose; dx++) {
        const arr = buckets.get(`${cy + dy}|${cx + dx}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const k = arr[i];
          if (haversineKm(vLat, vLng, Number(k.lat), Number(k.lng)) < minGapKm) {
            tooClose = true;
            break;
          }
        }
      }
    }
    if (tooClose) continue;
    villageCount += 1;
    const hub = { ...v, radiusKm: Math.max(5.5, Number(v.radiusKm) || 5.5) };
    kept.push(hub);
    addBucket(hub);
  }
  return { zones: kept, villageCount };
}

async function resolveMasterTerritoryAsync(rawLocation, countryCode = 'IN', { maxStateDistricts = 0, instantStateFast = true } = {}) {
  const cc = String(countryCode || 'IN').toUpperCase();
  const labels = getCountryAdminLabels(cc);
  const validation = await validateMasterLocationAsync(rawLocation, cc);
  if (!validation.ok) {
    return { ok: false, code: validation.code, error: validation.error, suggestions: validation.suggestions, labels };
  }

  const cacheKey = `v14:${cc}:${validation.scope}:${slugLower(validation.canonicalName)}`;
  // Persistent SQLite / Bundled Atlas lookup (<3ms, 0 HTTP)
  const storedHit = zoneTopologyStore.getTerritory({ scope: validation.scope, country: cc, name: validation.canonicalName });
  const isSparseAtlasDistrict = Boolean(
    storedHit &&
    (storedHit.source === 'atlas' || storedHit.source === 'places5_atlas') &&
    validation.scope === 'district' &&
    (() => {
      const hqCnt = Number(storedHit.counts?.hqWards || 0);
      const vilCnt = Number(storedHit.counts?.villages || 0);
      if (cc === 'IN' && (vilCnt === 0 || hqCnt < 5)) return true;
      if (hqCnt < 30) {
        const hqName = String(storedHit.hqCity || validation.hqCity || '').replace(/\s+(Urban|Rural)\s*$/i, '').trim();
        const p5Hq = hqName ? findPlaceCoords5(hqName, cc) : null;
        if (p5Hq && Number(p5Hq.pop || 0) >= 150000) return true;
      }
      return false;
    })()
  );
  if (storedHit && !isSparseAtlasDistrict && Array.isArray(storedHit.allZones) && storedHit.allZones.length > 0) {
    if (validation.scope !== 'state' || maxStateDistricts === 0 || (storedHit.districts?.length || 0) <= maxStateDistricts) {
      let baseZones = storedHit.allZones;
      if (cc === 'IN' && validation.scope === 'district') {
        baseZones = await filterForeignIndiaDistrictZones(
          baseZones,
          storedHit.locationName || validation.canonicalName,
          storedHit.stateName || validation.stateName || ''
        );
      }
      const compacted = compactVillageCatchments(baseZones, 4.5);
      const counts = {
        ...(storedHit.counts || {}),
        hqWards: compacted.zones.filter((z) => z.stage === 'hq_wards').length,
        towns: compacted.zones.filter((z) => z.stage === 'towns').length,
        mandals: compacted.zones.filter((z) => z.stage === 'mandals').length,
        villages: compacted.villageCount,
        total: compacted.zones.length
      };
      const keptSet = new Set(compacted.zones);
      const districtsOut = Array.isArray(storedHit.districts)
        ? storedHit.districts.map((d) => {
            if (!Array.isArray(d.zones)) return d;
            const dz = d.zones.filter((z) => keptSet.has(z) || z.stage !== 'villages');
            return {
              ...d,
              zones: dz,
              counts: {
                ...(d.counts || {}),
                villages: dz.filter((z) => z.stage === 'villages').length,
                total: dz.length
              }
            };
          })
        : [];
      return {
        ok: true,
        country: cc,
        scope: validation.scope,
        locationName: storedHit.locationName || validation.canonicalName,
        stateName: storedHit.stateName || validation.stateName || '',
        hqCity: storedHit.hqCity || validation.hqCity || '',
        labels,
        center: storedHit.center,
        bounds: storedHit.bounds,
        counts,
        districts: districtsOut,
        zones: compacted.zones,
        cached: true,
        progressiveHydrating: storedHit.source === 'wave0_instant'
      };
    }
  }

  const cache = loadCache();
  // Bump when the subdivision algorithm changes so a 7-day disk cache can never
  // keep serving fake pins or truncated territories after a deploy.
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
    const targetDistricts = maxStateDistricts > 0 ? districtNames.slice(0, maxStateDistricts) : districtNames;
    if (instantStateFast !== false && targetDistricts.length > 3) {
      const wave0 = buildInstantStateWave0({ stateName: validation.stateName, districtNames: targetDistricts, cc, labels });
      try {
        zoneTopologyStore.saveTerritory({
          scope: 'state',
          country: cc,
          name: validation.stateName,
          stateName: validation.stateName,
          hqCity: wave0.hqCity,
          center: wave0.center,
          bounds: wave0.bounds,
          counts: wave0.counts,
          districts: wave0.districts.map((d) => ({ districtName: d.districtName, hqCity: d.hqCity, center: d.center, counts: d.counts })),
          zones: wave0.zones,
          source: 'wave0_instant'
        });
      } catch (_) {}
      scheduleBackgroundStateHydration(validation.stateName, targetDistricts, cc, labels, cacheKey);
      return { ok: true, ...wave0, cached: false };
    }
    const districtPlans = [];
    for (let i = 0; i < targetDistricts.length; i += 3) {
      const batch = targetDistricts.slice(i, i + 3);
      const settled = await Promise.allSettled(batch.map(async (dName) => {
        const v = await validateMasterLocationAsync(dName, cc);
        const distMeta = v.ok ? v : { canonicalName: dName, districtName: dName, stateName: validation.stateName, hqCity: dName.replace(/\b(District|County)\b/gi, '').trim() };
        return buildDistrictPlan(distMeta, cc, labels);
      }));
      for (const s of settled) {
        if (s.status === 'fulfilled' && s.value) districtPlans.push(s.value);
      }
    }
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
        villages: plan.zones.filter((z) => z.stage === 'villages').length,
        total: plan.zones.length
      };
    }
    const compactedState = compactVillageCatchments(districtPlans.flatMap((d) => d.zones), 4.5);
    const allZones = compactedState.zones;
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
        villages: districtPlans.reduce((s, d) => s + (d.counts.villages || 0), 0),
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

  try {
    zoneTopologyStore.saveTerritory({
      scope: payload.scope,
      country: cc,
      name: payload.locationName || validation.canonicalName,
      stateName: payload.stateName || '',
      districtName: payload.scope === 'district' ? (payload.locationName || '') : '',
      hqCity: payload.hqCity || '',
      center: payload.center,
      bounds: payload.bounds,
      counts: payload.counts,
      districts: (payload.districts || []).map((d) => ({ districtName: d.districtName, hqCity: d.hqCity, center: d.center, counts: d.counts })),
      zones: payload.zones || [],
      source: 'full_hydrated'
    });
  } catch (_) {}
  cache.entries[cacheKey] = { ts: Date.now(), data: payload };
  saveCache();
  return { ok: true, ...payload, cached: false };
}

module.exports = {
  validateMasterLocationAsync,
  suggestMasterLocations,
  resolveMasterTerritoryAsync,
  buildInstantStateWave0
};
