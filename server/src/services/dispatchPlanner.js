'use strict';

/**
 * server/src/services/dispatchPlanner.js
 * Resolves user-typed categories/subvectors AND all stored/instant zones across
 * Cities, Districts, and States in ALL countries into ready-to-dispatch packets.
 */

const geo = require('../geo');
const { resolveMasterTerritoryAsync } = require('../master/masterGeoEngine');
const { getSubvectorsForQuery } = require('../taxonomy');
const { classifyQuery } = require('../taxonomy/classifier');
const { expandCompoundSearchPhrases, normalizeScrapeIntent } = require('./queryNormalizer');
const { buildZoneExecutionPlan } = require('../orchestrator');
const HardwareSafetyEngine = require('./hardwareSafety');
const zoneTopologyStore = require('../geo/zoneTopologyStore');
const { assertCountryEnabled } = require('../countryRegistry');

function buildCategoryPlan(rawQuery, country = 'IN', explicitSubcategories = []) {
  const cc = String(country || 'IN').toUpperCase();
  const cleanQuery = String(rawQuery || '').trim();
  const specificity = classifyQuery(cleanQuery || 'businesses', cc);
  const isLeafMode = specificity?.expansionMode === 'leaf';
  const defaultSubvectors = cleanQuery ? getSubvectorsForQuery(cleanQuery, cc) : [];
  const activeSubvectors = Array.isArray(explicitSubcategories) && explicitSubcategories.length > 0
    ? explicitSubcategories.map((s) => String(s || '').trim()).filter(Boolean)
    : defaultSubvectors;
  const expandedPhrases = cleanQuery ? expandCompoundSearchPhrases(cleanQuery) : [];
  const queriesToRun = cleanQuery
    ? Array.from(new Set(
      (isLeafMode && (!Array.isArray(explicitSubcategories) || explicitSubcategories.length === 0)
        ? [cleanQuery, ...expandedPhrases]
        : [...expandedPhrases, ...activeSubvectors]
      ).map((s) => String(s || '').trim()).filter(Boolean)
    ))
    : [];
  return { cleanQuery, specificity, queriesToRun };
}

async function resolveTargetZones({ location, country = 'IN', scope = 'auto', zoneMode = 'all' } = {}) {
  const cc = assertCountryEnabled(country || 'IN');
  const cleanLoc = String(location || '').trim();
  if (!cleanLoc) throw Object.assign(new Error('location is required'), { statusCode: 400 });

  const normalizedScope = String(scope || 'auto').toLowerCase();
  if (normalizedScope === 'district' || normalizedScope === 'state') {
    const master = await resolveMasterTerritoryAsync(cleanLoc, cc, { instantStateFast: true });
    if (master?.ok) {
      return {
        scope: master.scope || normalizedScope,
        country: cc,
        locationName: master.locationName || cleanLoc,
        stateName: master.stateName || '',
        districtName: master.scope === 'district' ? (master.locationName || cleanLoc) : '',
        hqCity: master.hqCity || '',
        center: master.center,
        bounds: master.bounds,
        counts: master.counts || {},
        zones: master.zones || [],
        cached: Boolean(master.cached),
        progressiveHydrating: Boolean(master.progressiveHydrating)
      };
    }
    if (normalizedScope === 'state' || normalizedScope === 'district') {
      // Fall back gracefully if auto wasn't used or suggest parent
      if (normalizedScope === 'state') {
        const stored = zoneTopologyStore.getTerritory({ scope: 'state', country: cc, name: cleanLoc });
        if (stored) {
          return {
            scope: 'state',
            country: cc,
            locationName: stored.locationName,
            stateName: stored.stateName,
            districtName: '',
            hqCity: stored.hqCity,
            center: stored.center,
            bounds: stored.bounds,
            counts: stored.counts,
            zones: stored.allZones,
            cached: true,
            progressiveHydrating: false
          };
        }
      }
    }
  }

  if (normalizedScope === 'auto') {
    const stateHit = zoneTopologyStore.getTerritory({ scope: 'state', country: cc, name: cleanLoc });
    if (stateHit && stateHit.allZones?.length > 0) {
      return {
        scope: 'state',
        country: cc,
        locationName: stateHit.locationName,
        stateName: stateHit.stateName,
        districtName: '',
        hqCity: stateHit.hqCity,
        center: stateHit.center,
        bounds: stateHit.bounds,
        counts: stateHit.counts,
        zones: stateHit.allZones,
        cached: true,
        progressiveHydrating: stateHit.source === 'wave0_instant'
      };
    }
    const masterCheck = await resolveMasterTerritoryAsync(cleanLoc, cc, { instantStateFast: true }).catch(() => null);
    if (masterCheck?.ok && (masterCheck.scope === 'state' || /district|county|emirate|lga/i.test(cleanLoc))) {
      return {
        scope: masterCheck.scope,
        country: cc,
        locationName: masterCheck.locationName || cleanLoc,
        stateName: masterCheck.stateName || '',
        districtName: masterCheck.scope === 'district' ? (masterCheck.locationName || cleanLoc) : '',
        hqCity: masterCheck.hqCity || '',
        center: masterCheck.center,
        bounds: masterCheck.bounds,
        counts: masterCheck.counts || {},
        zones: masterCheck.zones || [],
        cached: Boolean(masterCheck.cached),
        progressiveHydrating: Boolean(masterCheck.progressiveHydrating)
      };
    }
  }

  const cityRes = await geo.resolveZonesAsync(cleanLoc, cc, { zoneMode, lockCountry: true });
  return {
    scope: 'city',
    country: cc,
    locationName: cityRes.cityName || cleanLoc,
    stateName: cityRes.state || '',
    districtName: '',
    hqCity: cityRes.cityName || cleanLoc,
    center: cityRes.center,
    bounds: cityRes.bounds,
    counts: { total: cityRes.zones?.length || 0, smart: cityRes.smartCount || 0 },
    zones: cityRes.zones || [],
    cached: Boolean(cityRes.resolutionMeta?.cached),
    progressiveHydrating: false
  };
}

async function prepareCategoryZoneDispatch({
  query = '',
  subcategories = [],
  location = '',
  country = 'IN',
  scope = 'auto',
  zoneMode = 'all',
  maxZones = 0
} = {}) {
  const t0 = Date.now();
  const reqCc = assertCountryEnabled(country || 'IN');
  const norm = normalizeScrapeIntent({ query: String(query || '').trim(), location: String(location || '').trim(), country: reqCc });
  const cc = assertCountryEnabled(norm.country || reqCc);
  const cleanLoc = norm.location || String(location || '').trim();
  const cleanCatInput = norm.query || String(query || '').trim();

  const target = await resolveTargetZones({ location: cleanLoc, country: cc, scope, zoneMode });
  const zones = maxZones > 0 ? target.zones.slice(0, maxZones) : target.zones;
  const catPlan = buildCategoryPlan(cleanCatInput, cc, subcategories);

  const profile = HardwareSafetyEngine.getProfile();
  const effectiveGb = Number(profile.totalGb) || 1;
  const isMaster = target.scope === 'district' || target.scope === 'state';
  const queries = catPlan.queriesToRun.length > 0 ? catPlan.queriesToRun : (cleanCatInput ? [cleanCatInput] : ['Businesses']);

  const packets = zones.map((z, idx) => {
    const plan = buildZoneExecutionPlan({
      zonesCount: zones.length,
      zoneIndex: idx,
      zoneStage: z.stage || '',
      zoneMode,
      allQueries: queries,
      effectiveGb,
      isMaster
    });
    return {
      zoneIndex: idx,
      zoneName: z.name,
      lat: z.lat,
      lng: z.lng,
      radiusKm: z.radiusKm || 3.0,
      stage: z.stage || '',
      districtName: z.districtName || target.districtName || '',
      stateName: z.stateName || target.stateName || '',
      searchLocation: z.searchLocation || `${z.name}, ${target.locationName}`,
      categoryChunks: plan.categoryChunks,
      gmapPages: plan.gmapPages,
      gmapSecondaryPages: plan.gmapSecondaryPages
    };
  });

  return {
    ok: true,
    dispatchReady: packets.length > 0 && queries.length > 0,
    resolvedInMs: Date.now() - t0,
    cached: target.cached,
    progressiveHydrating: target.progressiveHydrating,
    scope: target.scope,
    country: cc,
    locationName: target.locationName,
    stateName: target.stateName,
    districtName: target.districtName,
    query: catPlan.cleanQuery,
    specificity: {
      intentType: catPlan.specificity?.intentType || 'service',
      label: catPlan.specificity?.label || ''
    },
    queriesToRun: queries,
    categoriesCount: queries.length,
    totalZones: packets.length,
    center: target.center,
    bounds: target.bounds,
    zones,
    dispatchPackets: packets
  };
}

module.exports = {
  buildCategoryPlan,
  resolveTargetZones,
  prepareCategoryZoneDispatch
};
