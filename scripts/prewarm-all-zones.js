'use strict';

/**
 * scripts/prewarm-all-zones.js
 * Pre-resolves EVERY known City, District, and State across ALL 11 countries
 * (Client: KNOWN_CITIES + all major places5 cities; Master: all 106 states & all 3,195 districts)
 * into:
 *   1) server/data/atlas/<CC>_zones.json.gz (committed compressed offline atlas for cold deploys)
 *   2) STORAGE_ROOT/db/zones_topology.sqlite (or server/db/zones_topology.sqlite)
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const geo = require('../server/src/geo');
const { MASTER_ADMIN_PACK, getCountryAdminLabels } = require('../server/src/master/adminRegistry');
const { buildInstantStateWave0, resolveMasterTerritoryAsync } = require('../server/src/master/masterGeoEngine');
const { buildCityZonePlan } = require('../server/src/geo/coveragePlanner');
const { loadPlaces5, getPlacesInBbox5 } = require('../server/src/geo/places5Index');
const { queryNearbyPlaces } = require('../server/src/geo/geonamesIndex');
const { getIndiaSettlementsInBbox } = require('../server/src/geo/indiaExtrasIndex');
const zoneTopologyStore = require('../server/src/geo/zoneTopologyStore');
const { COUNTRY_CENTROIDS } = require('../server/src/geo/worldCountries');

const COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE', 'CA', 'DE', 'FR', 'IE', 'NZ', 'SG'];

function ensureAtlasMap(atlasByCountry, cc) {
  if (!atlasByCountry.has(cc)) atlasByCountry.set(cc, new Map());
  return atlasByCountry.get(cc);
}

function addAtlasEntry(atlasByCountry, entry, writeSqlite = true) {
  const cc = String(entry.country || 'IN').toUpperCase();
  const sc = String(entry.scope || 'city').toLowerCase();
  const key = zoneTopologyStore.makeTerritoryKey(sc, cc, entry.locationName);
  const map = ensureAtlasMap(atlasByCountry, cc);
  const existing = map.get(key);
  if (!existing || (entry.zones?.length || 0) >= (existing.zones?.length || 0)) {
    map.set(key, entry);
  }
  if (writeSqlite) {
    zoneTopologyStore.saveTerritory({
      scope: sc,
      country: cc,
      name: entry.locationName,
      stateName: entry.stateName || '',
      districtName: entry.districtName || '',
      hqCity: entry.hqCity || '',
      center: entry.center,
      bounds: entry.bounds,
      counts: entry.counts,
      districts: entry.districts || [],
      zones: entry.zones || [],
      smartZones: entry.smartZones || null,
      source: entry.source || 'atlas'
    });
  }
}

async function prewarmOfflineCities(atlasByCountry) {
  let count = 0;
  const doneCities = new Set();

  // 1. All 11-country curated KNOWN_CITIES hubs (with full wards + places5 + India extras)
  for (const [, conf] of Object.entries(geo.KNOWN_CITIES || {})) {
    if (!conf?.city || !conf?.country) continue;
    const cc = String(conf.country).toUpperCase();
    const center = conf.center || COUNTRY_CENTROIDS[cc] || { lat: 20.59, lng: 78.96 };
    const bounds = conf.bounds || {
      minLat: center.lat - 0.14,
      maxLat: center.lat + 0.14,
      minLng: center.lng - 0.14,
      maxLng: center.lng + 0.14
    };
    const curatedCandidates = Array.isArray(conf.zones)
      ? conf.zones.map((z) => ({ ...z, placeTag: 'suburb', source: 'curated', weight: 100 }))
      : [];
    const p5Bbox = getPlacesInBbox5(bounds, cc).map((p) => ({
      name: p.name, lat: p.lat, lng: p.lng,
      placeTag: (p.pop || 0) >= 25000 ? 'suburb' : 'neighbourhood',
      source: 'places5', weight: 86
    }));
    const inBbox = cc === 'IN' ? await getIndiaSettlementsInBbox(bounds).catch(() => []) : [];
    const gn = queryNearbyPlaces(center, bounds, conf.city, cc) || { wards: [], otherTowns: [] };

    const candidates = [...curatedCandidates, ...(gn.wards || []), ...p5Bbox, ...inBbox];
    const { allZones, smartZones } = buildCityZonePlan({
      cityName: conf.city, center, bounds, geojson: null, candidates, otherTowns: gn.otherTowns || []
    });
    const zones = allZones.length >= curatedCandidates.length ? allZones : curatedCandidates;
    const smart = smartZones.length > 0 ? smartZones : zones;
    if (zones.length === 0) continue;

    doneCities.add(`${cc}:${zoneTopologyStore.normToken(conf.city)}`);
    addAtlasEntry(atlasByCountry, {
      scope: 'city', country: cc, locationName: conf.city,
      stateName: conf.state || '', districtName: conf.district || '', hqCity: conf.city,
      center, bounds, counts: { total: zones.length, smart: smart.length },
      zones, smartZones: smart, source: 'bundled_atlas'
    });
    count += 1;
  }

  // 2. Every significant city/town in places5.json.gz (pop >= 20,000) across IN, US, GB, AU, AE
  const p5 = loadPlaces5();
  for (const [cc, cMap] of p5.byCountry.entries()) {
    for (const list of cMap.values()) {
      const top = list[0];
      if (!top || !top.name || (top.pop || 0) < 20000) continue;
      const ck = `${cc}:${zoneTopologyStore.normToken(top.name)}`;
      if (doneCities.has(ck)) continue;
      doneCities.add(ck);

      const center = { lat: top.lat, lng: top.lng };
      const delta = (top.pop || 0) >= 250000 ? 0.16 : 0.10;
      const bounds = { minLat: center.lat - delta, maxLat: center.lat + delta, minLng: center.lng - delta, maxLng: center.lng + delta };
      const nearby = getPlacesInBbox5(bounds, cc).slice(0, 35);
      const zones = [
        { name: `${top.name} Central`, lat: center.lat, lng: center.lng, radiusKm: 3.5, isSmart: true },
        ...nearby
          .filter((n) => zoneTopologyStore.normToken(n.name) !== zoneTopologyStore.normToken(top.name))
          .slice(0, 24)
          .map((n, idx) => ({
            name: n.name,
            lat: n.lat,
            lng: n.lng,
            radiusKm: 2.5,
            isSmart: idx < 10
          }))
      ];
      addAtlasEntry(atlasByCountry, {
        scope: 'city', country: cc, locationName: top.name,
        stateName: top.state || '', districtName: top.district || '', hqCity: top.name,
        center, bounds, counts: { total: zones.length, smart: zones.filter((z) => z.isSmart).length },
        zones, smartZones: zones.filter((z) => z.isSmart), source: 'places5_atlas'
      });
      count += 1;
    }
  }
  return count;
}

function prewarmMasterStatesAndDistricts(atlasByCountry) {
  let stateCount = 0;
  let distCount = 0;
  const p5 = loadPlaces5();
  const seenStates = new Set();
  const seenDists = new Set();

  const recordDistrict = (cc, dName, stateName, labels, centerHint = null, extraTowns = []) => {
    const dKey = zoneTopologyStore.makeTerritoryKey('district', cc, dName);
    if (seenDists.has(dKey)) return;
    seenDists.add(dKey);
    const single = buildInstantStateWave0({ stateName, districtNames: [dName], cc, labels });
    let dPlan = single.districts?.[0];
    if (!dPlan) return;
    const zMap = new Map((dPlan.zones || []).map((z) => [zoneTopologyStore.normToken(z.name), z]));
    for (const t of extraTowns.slice(0, 30)) {
      const tk = zoneTopologyStore.normToken(t.name);
      if (!tk || zMap.has(tk)) continue;
      zMap.set(tk, {
        name: `${t.name} (Town)`,
        rawUnitName: t.name,
        lat: t.lat,
        lng: t.lng,
        radiusKm: 4.0,
        stage: 'towns',
        stageLabel: labels.stageNames?.towns || 'Towns & Municipalities',
        districtName: dName,
        stateName,
        searchLocation: `${t.name}, ${dName}, ${stateName}`,
        priority: 2
      });
    }
    const zones = Array.from(zMap.values());
    if (zones.length === 0 && centerHint) {
      zones.push({
        name: `${dName} (HQ)`, rawUnitName: dName,
        lat: centerHint.lat, lng: centerHint.lng, radiusKm: 4.5,
        stage: 'hq_wards', districtName: dName, stateName,
        searchLocation: `${dName}, ${stateName}`, priority: 1
      });
    }
    if (zones.length === 0) return;

    addAtlasEntry(atlasByCountry, {
      scope: 'district', country: cc, locationName: dName,
      stateName, districtName: dName, hqCity: dPlan.hqCity || dName,
      center: dPlan.center || centerHint || { lat: zones[0].lat, lng: zones[0].lng },
      bounds: single.bounds,
      counts: {
        hqWards: zones.filter((z) => z.stage === 'hq_wards').length,
        towns: zones.filter((z) => z.stage === 'towns').length,
        mandals: zones.filter((z) => z.stage === 'mandals').length,
        villages: 0,
        total: zones.length
      },
      zones, smartZones: zones, source: 'bundled_atlas'
    });
    distCount += 1;
  };

  for (const cc of COUNTRIES) {
    const pack = MASTER_ADMIN_PACK[cc];
    const labels = getCountryAdminLabels(cc);

    // 1. Authoritative MASTER_ADMIN_PACK states & districts
    if (pack) {
      for (const st of pack.states || []) {
        const p5StateRec = p5.statesByCountry.get(cc)?.get(zoneTopologyStore.normToken(st.name));
        const p5Dists = p5StateRec ? Array.from(p5StateRec.districts || []) : [];
        const distNames = Array.from(new Set([...(st.districts || []), ...p5Dists].filter(Boolean)));
        if (distNames.length === 0) distNames.push(st.name);

        const wave0 = buildInstantStateWave0({ stateName: st.name, districtNames: distNames, cc, labels });
        const sKey = zoneTopologyStore.makeTerritoryKey('state', cc, st.name);
        seenStates.add(sKey);
        addAtlasEntry(atlasByCountry, {
          scope: 'state', country: cc, locationName: st.name,
          stateName: st.name, districtName: '', hqCity: wave0.hqCity,
          center: wave0.center, bounds: wave0.bounds, counts: wave0.counts,
          districts: wave0.districts.map((d) => ({ districtName: d.districtName, hqCity: d.hqCity, center: d.center, counts: d.counts })),
          zones: wave0.zones, smartZones: wave0.zones, source: 'bundled_atlas'
        });
        stateCount += 1;

        for (const dName of distNames) {
          recordDistrict(cc, dName, st.name, labels);
        }
      }
      for (const [rawKey, dInfo] of Object.entries(pack.districts || {})) {
        const dName = rawKey.replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\bOf\b/g, 'of');
        recordDistrict(cc, dName, dInfo.state || '', labels, dInfo.center || null);
      }
    }

    // 2. Every remaining State (all 106 states) & every District/County (all 3,195) in places5.json.gz
    const p5States = p5.statesByCountry.get(cc);
    if (p5States) {
      for (const stRec of p5States.values()) {
        const sKey = zoneTopologyStore.makeTerritoryKey('state', cc, stRec.name);
        if (seenStates.has(sKey)) continue;
        seenStates.add(sKey);
        const distList = Array.from(stRec.districts || []);
        const wave0 = buildInstantStateWave0({
          stateName: stRec.name,
          districtNames: distList.length > 0 ? distList : [stRec.name],
          cc,
          labels
        });
        addAtlasEntry(atlasByCountry, {
          scope: 'state', country: cc, locationName: stRec.name,
          stateName: stRec.name, districtName: '', hqCity: wave0.hqCity,
          center: wave0.center || stRec.center, bounds: wave0.bounds, counts: wave0.counts,
          districts: wave0.districts.map((d) => ({ districtName: d.districtName, hqCity: d.hqCity, center: d.center, counts: d.counts })),
          zones: wave0.zones, smartZones: wave0.zones, source: 'places5_atlas'
        });
        stateCount += 1;
      }
    }

    const p5Districts = p5.districtsByCountry.get(cc);
    if (p5Districts) {
      for (const dList of p5Districts.values()) {
        for (const dRec of dList) {
          if (!dRec?.district) continue;
          const dtKey = `${cc}|${String(dRec.state || '').toLowerCase()}|${String(dRec.district || '').toLowerCase()}`;
          const towns = p5.districtTowns.get(dtKey) || [];
          recordDistrict(cc, dRec.district, dRec.state || '', labels, dRec.center || null, towns);
        }
      }
    }
  }
  return { stateCount, distCount };
}

function writeGzipAtlases(atlasByCountry) {
  fs.mkdirSync(zoneTopologyStore.ATLAS_DIR, { recursive: true });
  const stats = {};
  for (const [cc, map] of atlasByCountry.entries()) {
    const entriesObj = {};
    for (const [k, v] of map.entries()) entriesObj[k] = v;
    const json = JSON.stringify({ version: 1, country: cc, generatedAt: new Date().toISOString(), entries: entriesObj });
    const gz = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 });
    const outPath = path.join(zoneTopologyStore.ATLAS_DIR, `${cc}_zones.json.gz`);
    fs.writeFileSync(outPath, gz);
    stats[cc] = { territories: map.size, kb: Math.round(gz.length / 1024) };
  }
  return stats;
}

async function runVerification() {
  const { prepareCategoryZoneDispatch } = require('../server/src/services/dispatchPlanner');
  const checks = [
    { label: 'State IN (Gujarat)', query: 'photographers', location: 'Gujarat', country: 'IN', scope: 'state' },
    { label: 'City IN (Surat - places5)', query: 'photographers', location: 'Surat', country: 'IN', scope: 'city' },
    { label: 'City IN (Ahmedabad)', query: 'photographers', location: 'Ahmedabad', country: 'IN', scope: 'city' },
    { label: 'State US (Texas)', query: 'plumbers', location: 'Texas', country: 'US', scope: 'state' },
    { label: 'District US (Travis County)', query: 'plumbers', location: 'Travis County, Texas', country: 'US', scope: 'district' },
    { label: 'State GB (England)', query: 'plumbers', location: 'England', country: 'GB', scope: 'state' },
    { label: 'State AU (New South Wales)', query: 'dentists', location: 'New South Wales', country: 'AU', scope: 'state' },
    { label: 'Emirate AE (Dubai)', query: 'interior design', location: 'Dubai', country: 'AE', scope: 'state' }
  ];
  for (const c of checks) {
    const t0 = Date.now();
    const out = await prepareCategoryZoneDispatch(c);
    const ms = Date.now() - t0;
    console.log(`[Verify] ${c.label}: ${out.totalZones} zones | ${out.categoriesCount} categories | ${ms} ms | dispatchReady=${out.dispatchReady}`);
    if (!out.dispatchReady || out.totalZones < 1) {
      throw new Error(`Verification failed for ${c.label}`);
    }
  }
  const tM = Date.now();
  const ap = await resolveMasterTerritoryAsync('Andhra Pradesh', 'IN', { instantStateFast: true });
  console.log(`[Verify] Master State resolve (Andhra Pradesh): ${ap.zones?.length} zones in ${Date.now() - tM} ms (cached=${ap.cached})`);
}

async function mergeRuntimeGeoCaches(atlasByCountry) {
  let merged = 0;
  const geoCacheFile = path.resolve(__dirname, '../server/db/geo_cache.json');
  if (fs.existsSync(geoCacheFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(geoCacheFile, 'utf8'));
      for (const v of Object.values(raw || {})) {
        if (!v || !v.cityName || !v.country || !Array.isArray(v.allZones) || v.allZones.length === 0) continue;
        addAtlasEntry(atlasByCountry, {
          scope: 'city',
          country: String(v.country).toUpperCase(),
          locationName: v.cityName,
          stateName: v.state || '',
          districtName: v.district || '',
          hqCity: v.cityName,
          center: v.center,
          bounds: v.bounds,
          counts: v.resolutionMeta?.counts || { total: v.allZones.length, smart: (v.smartZones || v.allZones).length },
          zones: v.allZones,
          smartZones: Array.isArray(v.smartZones) && v.smartZones.length > 0 ? v.smartZones : v.allZones,
          source: 'osm_runtime_atlas'
        });
        merged += 1;
      }
    } catch (_) {}
  }

  const masterCacheFile = path.resolve(__dirname, '../server/db/master_geo_cache.json');
  if (fs.existsSync(masterCacheFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(masterCacheFile, 'utf8'));
      for (const wrap of Object.values(raw?.entries || {})) {
        const d = wrap?.data;
        if (!d || !d.locationName || !d.country || !Array.isArray(d.zones) || d.zones.length === 0) continue;
        addAtlasEntry(atlasByCountry, {
          scope: d.scope === 'state' ? 'state' : 'district',
          country: String(d.country).toUpperCase(),
          locationName: d.locationName,
          stateName: d.stateName || '',
          districtName: d.scope === 'district' ? d.locationName : '',
          hqCity: d.hqCity || d.locationName,
          center: d.center,
          bounds: d.bounds,
          counts: d.counts || { total: d.zones.length },
          districts: Array.isArray(d.districts) ? d.districts.map((x) => ({ districtName: x.districtName, hqCity: x.hqCity, center: x.center, counts: x.counts })) : [],
          zones: d.zones,
          smartZones: d.zones,
          source: 'master_runtime_atlas'
        });
        merged += 1;
      }
    } catch (_) {}
  }
  return merged;
}

async function main() {
  const verify = process.argv.includes('--verify');
  const t0 = Date.now();
  const atlasByCountry = new Map();

  const citiesCount = await prewarmOfflineCities(atlasByCountry);
  const { stateCount, distCount } = prewarmMasterStatesAndDistricts(atlasByCountry);
  const runtimeMerged = await mergeRuntimeGeoCaches(atlasByCountry);
  const gzStats = writeGzipAtlases(atlasByCountry);

  console.log(`[Prewarm] Built ${citiesCount} cities + ${distCount} districts + ${stateCount} states + ${runtimeMerged} QLever/OSM runtime entries across ${Object.keys(gzStats).length} countries in ${Date.now() - t0} ms`);
  console.log('[Prewarm] Bundled Atlas sizes:', JSON.stringify(gzStats));

  if (verify) {
    await runVerification();
  }
  try { zoneTopologyStore.closeZoneTopologyStore(); } catch (_) {}
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[Prewarm] FAILED:', err);
    process.exit(1);
  });
}

module.exports = { prewarmOfflineCities, prewarmMasterStatesAndDistricts, writeGzipAtlases };
