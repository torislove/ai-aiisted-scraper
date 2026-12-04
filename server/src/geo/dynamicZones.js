'use strict';

/**
 * server/src/geo/dynamicZones.js
 * Zero-Cost, Zero-Rate-Limit OSM + Offline GeoNames Zone Resolver ($0 forever):
 *  - Cache file: server/db/geo_cache.json (stores ALL clean parsed places so smart/all switches in <1ms)
 *  - Primary boundary: 1-call Nominatim Polygon/BBox
 *  - Primary places: QLever OSM Planet SPARQL (400-1200ms) + Offline GeoNames + Curated Anchor Merge
 *  - Fallback: Wikipedia GeoSearch CDN + Overpass mirror race + Polygon Gap Grid
 */

const fs = require('fs');
const path = require('path');
const { resolveCityBoundary, classifyCityTierLabel } = require('./osmPolygon');
const { queryNearbyPlaces, findPlaceByName } = require('./geonamesIndex');
const { findPlaceCoords5, getPlacesInBbox5 } = require('./places5Index');
const { fetchQleverOsmZones, fetchOverpassWards, fetchWikipediaPlaces } = require('./externalHarvesters');
const { buildCityZonePlan } = require('./coveragePlanner');
const { COUNTRY_CENTROIDS } = require('./worldCountries');
const zoneTopologyStore = require('./zoneTopologyStore');

const DB_DIR = process.env.STORAGE_ROOT
  ? require('path').resolve(process.env.STORAGE_ROOT, 'db')
  : path.resolve(__dirname, '../../db');
const CACHE_FILE = path.join(DB_DIR, 'geo_cache.json');
const GEO_CACHE_VERSION = 6;

const memoryCache = new Map();
const inFlight = new Map();

function loadDiskCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (v && v.cacheVersion === GEO_CACHE_VERSION && Array.isArray(v.smartZones) && v.smartZones.length > 0) {
          memoryCache.set(k, v);
        }
      }
    }
  } catch (_) {}
}

function saveDiskCache() {
  try {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
    const obj = {};
    for (const [k, v] of memoryCache.entries()) obj[k] = v;
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj), 'utf8');
  } catch (_) {}
}

loadDiskCache();

function cacheKey(city, countryCode) {
  const c = String(city || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const cc = String(countryCode || 'IN').toUpperCase();
  return `${cc}:${c}`;
}

function mergeCuratedIntoEntry(entry, curatedCity) {
  if (!entry || !curatedCity || !Array.isArray(curatedCity.zones)) return entry;
  const existingNames = new Set((entry.allZones || []).map((z) => z.name.toLowerCase()));
  const smartNames = new Set((entry.smartZones || []).map((z) => z.name.toLowerCase()));
  for (const cz of curatedCity.zones) {
    const low = cz.name.toLowerCase();
    if (!existingNames.has(low)) {
      entry.allZones.push(cz);
      existingNames.add(low);
    }
    if (!smartNames.has(low)) {
      entry.smartZones.push(cz);
      smartNames.add(low);
    }
  }
  if (curatedCity.bounds) {
    entry.bounds = {
      minLat: Math.min(entry.bounds?.minLat ?? curatedCity.bounds.minLat, curatedCity.bounds.minLat),
      maxLat: Math.max(entry.bounds?.maxLat ?? curatedCity.bounds.maxLat, curatedCity.bounds.maxLat),
      minLng: Math.min(entry.bounds?.minLng ?? curatedCity.bounds.minLng, curatedCity.bounds.minLng),
      maxLng: Math.max(entry.bounds?.maxLng ?? curatedCity.bounds.maxLng, curatedCity.bounds.maxLng)
    };
  }
  return entry;
}

function formatModeResult(entry, zoneMode = 'smart', cached = false) {
  const mode = zoneMode === 'all' ? 'all' : 'smart';
  const zones = mode === 'all' ? entry.allZones : entry.smartZones;
  return {
    cityName: entry.cityName,
    state: entry.state || '',
    country: entry.country,
    center: entry.center,
    bounds: entry.bounds,
    tier: entry.tier,
    mode,
    totalAllPlaces: entry.allZones.length,
    smartCount: entry.smartZones.length,
    zones,
    resolutionMeta: {
      ...(entry.resolutionMeta || {}),
      cached,
      mode
    }
  };
}

const { lookupIndiaPin, getIndiaSettlementsInBbox } = require('./indiaExtrasIndex');

async function resolveDynamicCity(
  location,
  countryCode = 'IN',
  { zoneMode = 'smart', curatedCity = null, fallbackCentroid = null, pinCenter = null, state = '' } = {}
) {
  let cleanCity = String(location || curatedCity?.city || '').trim();
  const cc = String(countryCode || curatedCity?.country || 'IN').toUpperCase();
  const rawPinMatch = cc === 'IN' ? cleanCity.match(/\b(\d{6})\b/) : null;
  const resolvedPinInfo = rawPinMatch ? lookupIndiaPin(rawPinMatch[1]) : null;
  if (resolvedPinInfo && /^\d{6}$/.test(cleanCity)) {
    cleanCity = [resolvedPinInfo.area || resolvedPinInfo.district, resolvedPinInfo.state].filter(Boolean).join(', ') || cleanCity;
  }
  const effectivePinCenter = pinCenter || (resolvedPinInfo ? { lat: resolvedPinInfo.lat, lng: resolvedPinInfo.lng } : null);
  const validPin = effectivePinCenter && Number.isFinite(Number(effectivePinCenter.lat)) && Number.isFinite(Number(effectivePinCenter.lng))
    ? { lat: Number(effectivePinCenter.lat), lng: Number(effectivePinCenter.lng) }
    : null;
  // Never inherit India's centroid for another country. Prefer verified pinCenter over generic country centroid.
  const safeFallback = validPin || fallbackCentroid || COUNTRY_CENTROIDS[cc] || { lat: 0, lng: 0 };

  if (!cleanCity) {
    return {
      cityName: 'Global',
      country: cc,
      center: safeFallback,
      bounds: null,
      tier: { id: 'tier4', label: 'Tier 4 · Compact Town' },
      mode: 'smart',
      totalAllPlaces: 1,
      smartCount: 1,
      zones: [{ name: 'Central Zone', lat: safeFallback.lat, lng: safeFallback.lng, radiusKm: 3.0 }],
      resolutionMeta: { cached: false, source: 'centroid' }
    };
  }

  const key = cacheKey(cleanCity, cc);
  const putMemory = (entryObj) => {
    if (memoryCache.has(key)) memoryCache.delete(key);
    if (memoryCache.size >= 100) memoryCache.delete(memoryCache.keys().next().value);
    memoryCache.set(key, entryObj);
  };

  if (memoryCache.has(key)) {
    const cachedEntry = memoryCache.get(key);
    const p5Mem = (cachedEntry?.allZones?.length || 0) < 45 ? findPlaceCoords5(cleanCity, cc) : null;
    const isSparseMem = (cachedEntry?.allZones?.length || 0) < 45 && (
      (p5Mem && Number(p5Mem.pop || 0) >= 150000) ||
      (cachedEntry?.source === 'places5_atlas' && (cachedEntry?.allZones?.length || 0) <= 30)
    );
    const cachedDistKm = validPin && cachedEntry?.center
      ? Math.hypot((cachedEntry.center.lat - validPin.lat) * 111, (cachedEntry.center.lng - validPin.lng) * 111 * Math.cos((validPin.lat * Math.PI) / 180))
      : 0;
    if (!isSparseMem && (!validPin || cachedDistKm <= 50)) {
      const entry = mergeCuratedIntoEntry(cachedEntry, curatedCity);
      return formatModeResult(entry, zoneMode, true);
    }
  }

  const baseCityName = cleanCity.includes(',') ? cleanCity.split(',')[0].trim() : cleanCity;
  // Persistent SQLite / bundled Gzip Atlas check (<3ms across localhost & Railway deploys)
  const storedEntry = zoneTopologyStore.getTerritory({ scope: 'city', country: cc, name: cleanCity })
    || (baseCityName !== cleanCity ? zoneTopologyStore.getTerritory({ scope: 'city', country: cc, name: baseCityName }) : null);
  if (storedEntry && Array.isArray(storedEntry.allZones) && storedEntry.allZones.length > 0) {
    const storedCount = storedEntry.allZones.length;
    const p5Stored = storedCount < 45 ? findPlaceCoords5(cleanCity, cc) : null;
    const isSparseStored = storedCount < 45 && (
      (p5Stored && Number(p5Stored.pop || 0) >= 150000) ||
      (storedEntry.source === 'places5_atlas' && storedCount <= 30)
    );
    const storedDistKm = validPin && storedEntry?.center
      ? Math.hypot((storedEntry.center.lat - validPin.lat) * 111, (storedEntry.center.lng - validPin.lng) * 111 * Math.cos((validPin.lat * Math.PI) / 180))
      : 0;
    if (!isSparseStored && (!validPin || storedDistKm <= 50)) {
      const entry = mergeCuratedIntoEntry(storedEntry, curatedCity);
      putMemory(entry);
      return formatModeResult(entry, zoneMode, true);
    }
  }

  if (inFlight.has(key)) {
    const entry = await inFlight.get(key);
    return formatModeResult(entry, zoneMode, false);
  }

  const task = (async () => {
    const rawBoundary = await resolveCityBoundary(cleanCity, cc);
    const boundaryTooFar = Boolean(
      rawBoundary?.center && validPin &&
      (Math.hypot((rawBoundary.center.lat - validPin.lat) * 111, (rawBoundary.center.lng - validPin.lng) * 111 * Math.cos((validPin.lat * Math.PI) / 180)) > 65)
    );
    const boundary = boundaryTooFar ? null : rawBoundary;
    const p5Meta = findPlaceCoords5(cleanCity, cc) || (baseCityName !== cleanCity ? findPlaceCoords5(baseCityName, cc) : null);
    const offlineFallbackHit = (!boundary?.center && !curatedCity?.center && !validPin)
      ? (p5Meta || findPlaceByName(cleanCity, cc))
      : null;
    const offlineCenter = offlineFallbackHit && Number.isFinite(Number(offlineFallbackHit.lat)) && Number.isFinite(Number(offlineFallbackHit.lng))
      ? { lat: Number(offlineFallbackHit.lat), lng: Number(offlineFallbackHit.lng) }
      : null;
    const center = boundary?.center || curatedCity?.center || validPin || offlineCenter || safeFallback;
    const curatedBounds = curatedCity?.bounds
      ? {
          ...curatedCity.bounds,
          heightKm: Math.abs(curatedCity.bounds.maxLat - curatedCity.bounds.minLat) * 111,
          widthKm: Math.abs(curatedCity.bounds.maxLng - curatedCity.bounds.minLng) * 111 * Math.cos(((curatedCity.center?.lat || center.lat) * Math.PI) / 180)
        }
      : null;
    if (curatedBounds) {
      curatedBounds.areaKm2 = Math.round(curatedBounds.heightKm * curatedBounds.widthKm);
    }

    // If Nominatim returned a tiny inner-CBD polygon (e.g. "City of Sydney" 26km² vs Greater Sydney bounds),
    // prefer the broader metropolitan curated bounds without clipping outer suburbs to the CBD polygon!
    const useCuratedMetroBounds = Boolean(
      curatedBounds && (!boundary?.bounds || boundary.bounds.areaKm2 < curatedBounds.areaKm2 * 0.45)
    );
    const fallbackPop = Number(p5Meta?.pop || offlineFallbackHit?.pop || 0);
    const fallbackDeg = fallbackPop >= 1000000 ? 0.22 : (fallbackPop >= 250000 ? 0.14 : 0.08);
    const fallbackKm = Math.round(fallbackDeg * 222);
    let bounds = useCuratedMetroBounds
      ? curatedBounds
      : boundary?.bounds || {
          minLat: center.lat - fallbackDeg,
          maxLat: center.lat + fallbackDeg,
          minLng: center.lng - fallbackDeg,
          maxLng: center.lng + fallbackDeg,
          heightKm: fallbackKm,
          widthKm: fallbackKm,
          areaKm2: fallbackKm * fallbackKm
        };
    if (!useCuratedMetroBounds && fallbackPop >= 250000 && Number(bounds.areaKm2 || 0) < (fallbackPop >= 1000000 ? 450 : 180)) {
      const minDeg = fallbackPop >= 1000000 ? 0.20 : 0.14;
      bounds = {
        minLat: Math.min(bounds.minLat, center.lat - minDeg),
        maxLat: Math.max(bounds.maxLat, center.lat + minDeg),
        minLng: Math.min(bounds.minLng, center.lng - minDeg),
        maxLng: Math.max(bounds.maxLng, center.lng + minDeg)
      };
      bounds.heightKm = Math.round(Math.abs(bounds.maxLat - bounds.minLat) * 111);
      bounds.widthKm = Math.round(Math.abs(bounds.maxLng - bounds.minLng) * 111 * Math.cos((center.lat * Math.PI) / 180));
      bounds.areaKm2 = Math.round(bounds.heightKm * bounds.widthKm);
    }
    const geojson = useCuratedMetroBounds ? null : boundary?.geojson || null;

    const radiusKm = Math.max(8, Math.min(24, Math.max(bounds.heightKm || 14, bounds.widthKm || 14) * 0.6));

    // Primary OSM QLever (9.5s generous budget — zero rate limits) + Offline GeoNames
    const [qleverRes, gnRes] = await Promise.allSettled([
      fetchQleverOsmZones(bounds, cleanCity, 9500),
      queryNearbyPlaces(cc, center.lat, center.lng, radiusKm, { maxWaitMs: 3200 })
    ]);

    let qlever = qleverRes.status === 'fulfilled' ? qleverRes.value : [];
    const gn = gnRes.status === 'fulfilled' ? gnRes.value : { wards: [], otherTowns: [] };

    // Hit secondary Overpass/Wikipedia fallbacks whenever QLever is sparse or disabled
    let fallbackPlaces = [];
    if (qlever.length < 40) {
      const [ovRes, wpRes] = await Promise.allSettled([
        fetchOverpassWards({ bounds }, cleanCity, 4000),
        fetchWikipediaPlaces(center.lat, center.lng, radiusKm, cleanCity, 2800)
      ]);
      if (ovRes.status === 'fulfilled') fallbackPlaces.push(...ovRes.value);
      if (wpRes.status === 'fulfilled') fallbackPlaces.push(...wpRes.value);
    }

    // Always merge bundled offline 5-country + all-India settlements inside city bounds
    // so cloud/Docker deployments never miss neighbourhoods even if external OSM APIs fail.
    const p5BboxCandidates = getPlacesInBbox5(bounds, cc).map((p) => ({
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      placeTag: (p.pop || 0) >= 25000 ? 'suburb' : 'neighbourhood',
      source: 'places5',
      weight: 86
    }));
    const inBboxCandidates = cc === 'IN' ? await getIndiaSettlementsInBbox(bounds).catch(() => []) : [];

    const curatedCandidates = Array.isArray(curatedCity?.zones)
      ? curatedCity.zones.map((z) => ({ ...z, placeTag: 'suburb', source: 'curated', weight: 100 }))
      : [];

    const candidates = [...curatedCandidates, ...qlever, ...gn.wards, ...fallbackPlaces, ...p5BboxCandidates, ...inBboxCandidates];
    const { allZones, smartZones } = buildCityZonePlan({
      cityName: boundary?.displayName || curatedCity?.city || cleanCity,
      center,
      bounds,
      geojson,
      candidates,
      otherTowns: gn.otherTowns
    });

    const entry = {
      cacheVersion: GEO_CACHE_VERSION,
      cityName: boundary?.displayName || curatedCity?.city || cleanCity,
      state: state || curatedCity?.state || '',
      country: cc,
      center,
      bounds: {
        minLat: bounds.minLat,
        maxLat: bounds.maxLat,
        minLng: bounds.minLng,
        maxLng: bounds.maxLng
      },
      tier: classifyCityTierLabel(allZones.length, bounds.areaKm2 || 150),
      allZones: allZones.length > 0 ? allZones : curatedCandidates,
      smartZones: smartZones.length > 0 ? smartZones : curatedCandidates,
      resolutionMeta: {
        boundarySource: boundary ? (geojson ? 'OSM Municipal Relation Polygon' : 'Nominatim Urban Bounds') : 'Curated Pack',
        hasPolygon: Boolean(geojson),
        areaKm2: Math.round(bounds.areaKm2 || 150),
        counts: {
          qleverOsm: qlever.length,
          geoNames: gn.wards.length,
          curated: curatedCandidates.length,
          allPlaces: allZones.length,
          smartZones: smartZones.length
        }
      }
    };

    mergeCuratedIntoEntry(entry, curatedCity);

    // Persist into SQLite topology store + bounded memory LRU when strong (>=2 zones with QLever or offline places)
    if (entry.allZones.length >= 2 && (qlever.length > 0 || !boundary || entry.allZones.length >= 4)) {
      putMemory(entry);
      saveDiskCache();
      try {
        zoneTopologyStore.saveTerritory({
          scope: 'city',
          country: cc,
          name: cleanCity,
          stateName: entry.state || '',
          tier: entry.tier,
          center: entry.center,
          bounds: entry.bounds,
          counts: entry.resolutionMeta?.counts || {},
          resolutionMeta: entry.resolutionMeta,
          zones: entry.allZones,
          smartZones: entry.smartZones,
          source: qlever.length > 0 ? 'qlever_osm' : 'offline_places'
        });
      } catch (_) {}
    }
    return entry;
  })();

  inFlight.set(key, task);
  try {
    const entry = await task;
    return formatModeResult(entry, zoneMode, false);
  } finally {
    inFlight.delete(key);
  }
}

function getCachedCity(location, countryCode, zoneMode = 'all') {
  const key = cacheKey(location, countryCode);
  let entry = memoryCache.get(key);
  if (!entry) {
    const cc = String(countryCode || 'IN').toUpperCase();
    entry = zoneTopologyStore.getTerritory({ scope: 'city', country: cc, name: location });
    if (entry) {
      if (memoryCache.size >= 100) memoryCache.delete(memoryCache.keys().next().value);
      memoryCache.set(key, entry);
    }
  }
  return entry ? formatModeResult(entry, zoneMode, true) : null;
}

function clearDynamicZoneCache() {
  memoryCache.clear();
  inFlight.clear();
  try { zoneTopologyStore.closeZoneTopologyStore(); } catch (_) {}
  for (const fname of ['geo_cache.json', 'master_geo_cache.json', 'zones_topology.sqlite']) {
    try {
      const f = path.join(DB_DIR, fname);
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (_) {}
  }
}

module.exports = {
  resolveDynamicCity,
  getCachedCity,
  clearDynamicZoneCache
};
