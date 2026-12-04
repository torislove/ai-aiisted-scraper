'use strict';

/**
 * server/src/geo/zoneTopologyStore.js
 * Persistent SQLite + Bundled Gzip Atlas store for all resolved Cities, Districts, and States.
 * Guarantees <5ms zero-network lookups on both localhost and deployed Railway containers
 * while keeping RAM tiny (<= 10MB).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Database = require('better-sqlite3');

const ATLAS_DIR = path.resolve(__dirname, '../../data/atlas');

function resolveDbPath() {
  const dbDir = process.env.STORAGE_ROOT
    ? path.resolve(process.env.STORAGE_ROOT, 'db')
    : path.resolve(__dirname, '../../db');
  return { dbDir, dbPath: path.join(dbDir, 'zones_topology.sqlite') };
}

let _db = null;
let _dbPath = '';
const _atlasCountryCache = new Map();
const _atlasCacheOrder = [];

function getDb() {
  const { dbDir, dbPath } = resolveDbPath();
  if (_db && _dbPath === dbPath) return _db;
  if (_db) {
    try { _db.close(); } catch (_) {}
    _db = null;
  }
  fs.mkdirSync(dbDir, { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.exec(`
    CREATE TABLE IF NOT EXISTS resolved_territories (
      cache_key TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      country TEXT NOT NULL,
      location_name TEXT NOT NULL,
      state_name TEXT DEFAULT '',
      district_name TEXT DEFAULT '',
      hq_city TEXT DEFAULT '',
      tier_json TEXT DEFAULT '{}',
      center_json TEXT DEFAULT '{}',
      bounds_json TEXT DEFAULT 'null',
      counts_json TEXT DEFAULT '{}',
      resolution_meta_json TEXT DEFAULT '{}',
      districts_json TEXT DEFAULT '[]',
      smart_count INTEGER DEFAULT 0,
      total_zones INTEGER DEFAULT 0,
      source TEXT DEFAULT 'runtime',
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_territories_country_scope ON resolved_territories(country, scope, location_name);
    CREATE INDEX IF NOT EXISTS idx_territories_state ON resolved_territories(country, state_name);

    CREATE TABLE IF NOT EXISTS territory_zones (
      territory_key TEXT NOT NULL,
      zone_idx INTEGER NOT NULL,
      name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radius_km REAL DEFAULT 3.0,
      stage TEXT DEFAULT '',
      stage_label TEXT DEFAULT '',
      parent_town TEXT DEFAULT '',
      parent_mandal TEXT DEFAULT '',
      raw_unit_name TEXT DEFAULT '',
      district_name TEXT DEFAULT '',
      state_name TEXT DEFAULT '',
      search_location TEXT DEFAULT '',
      priority INTEGER DEFAULT 2,
      is_smart INTEGER DEFAULT 1,
      PRIMARY KEY (territory_key, zone_idx)
    );
  `);
  try {
    const ver = Number(db.pragma('user_version', { simple: true }) || 0);
    if (ver < 3) {
      db.exec(`
        DELETE FROM territory_zones WHERE territory_key IN (SELECT cache_key FROM resolved_territories WHERE source != 'bundled_atlas');
        DELETE FROM resolved_territories WHERE source != 'bundled_atlas';
        PRAGMA user_version = 3;
      `);
    }
  } catch (_) {}
  _db = db;
  _dbPath = dbPath;
  return _db;
}

function closeZoneTopologyStore() {
  if (_db) {
    try { _db.close(); } catch (_) {}
    _db = null;
    _dbPath = '';
  }
  _atlasCountryCache.clear();
  _atlasCacheOrder.length = 0;
}

function normToken(v) {
  return String(v || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function makeTerritoryKey(scope = 'city', country = 'IN', name = '') {
  const sc = String(scope || 'city').toLowerCase().trim() || 'city';
  const cc = String(country || 'IN').toUpperCase().trim() || 'IN';
  return `${cc}:${sc}:${normToken(name)}`;
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function loadBundledCountryAtlas(country = 'IN') {
  const cc = String(country || 'IN').toUpperCase();
  if (_atlasCountryCache.has(cc)) return _atlasCountryCache.get(cc);

  const gzPath = path.join(ATLAS_DIR, `${cc}_zones.json.gz`);
  const jsonPath = path.join(ATLAS_DIR, `${cc}_zones.json`);
  let map = null;
  try {
    let text = '';
    if (fs.existsSync(gzPath)) {
      text = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
    } else if (fs.existsSync(jsonPath)) {
      text = fs.readFileSync(jsonPath, 'utf8');
    }
    if (text) {
      const parsed = JSON.parse(text);
      const entries = parsed?.entries || parsed || {};
      map = new Map(Object.entries(entries));
    }
  } catch (_) {
    map = null;
  }
  const result = map || new Map();
  // Cap bundled atlas RAM cache to 4 countries (~4-8MB total)
  while (_atlasCacheOrder.length >= 4) {
    const oldest = _atlasCacheOrder.shift();
    _atlasCountryCache.delete(oldest);
  }
  _atlasCountryCache.set(cc, result);
  _atlasCacheOrder.push(cc);
  return result;
}

function normalizeZoneRecord(z, idx = 0, fallbackState = '', fallbackDistrict = '') {
  return {
    name: String(z?.name || `Zone ${idx + 1}`).trim(),
    lat: Number(z?.lat || 0),
    lng: Number(z?.lng || 0),
    radiusKm: Number(z?.radiusKm || z?.radius_km || 3.0),
    stage: z?.stage || undefined,
    stageLabel: z?.stageLabel || z?.stage_label || undefined,
    parentTown: z?.parentTown || z?.parent_town || undefined,
    parentMandal: z?.parentMandal || z?.parent_mandal || undefined,
    rawUnitName: z?.rawUnitName || z?.raw_unit_name || undefined,
    districtName: z?.districtName || z?.district_name || fallbackDistrict || undefined,
    stateName: z?.stateName || z?.state_name || fallbackState || undefined,
    searchLocation: z?.searchLocation || z?.search_location || undefined,
    priority: Number.isFinite(Number(z?.priority)) ? Number(z.priority) : 2,
    isSmart: z?.isSmart !== undefined ? Boolean(z.isSmart) : (z?.is_smart !== undefined ? Boolean(z.is_smart) : true)
  };
}

function saveTerritory({
  scope = 'city',
  country = 'IN',
  name,
  stateName = '',
  districtName = '',
  hqCity = '',
  tier = null,
  center = null,
  bounds = null,
  counts = null,
  resolutionMeta = null,
  districts = [],
  zones = [],
  smartZones = null,
  source = 'runtime'
} = {}) {
  if (!name || !Array.isArray(zones) || zones.length === 0) return false;
  const cc = String(country || 'IN').toUpperCase();
  const sc = String(scope || 'city').toLowerCase();
  const key = makeTerritoryKey(sc, cc, name);
  const db = getDb();

  const smartNameSet = Array.isArray(smartZones) && smartZones.length > 0
    ? new Set(smartZones.map((s) => normToken(s?.name)))
    : null;

  const normalizedZones = zones.map((z, idx) => {
    const rec = normalizeZoneRecord(z, idx, stateName, districtName);
    if (smartNameSet) rec.isSmart = smartNameSet.has(normToken(rec.name)) ? 1 : 0;
    else rec.isSmart = rec.isSmart ? 1 : 0;
    return rec;
  });

  const smartCount = smartZones?.length || normalizedZones.filter((z) => z.isSmart).length || normalizedZones.length;

  const upsertTerritory = db.prepare(`
    INSERT INTO resolved_territories (
      cache_key, scope, country, location_name, state_name, district_name, hq_city,
      tier_json, center_json, bounds_json, counts_json, resolution_meta_json, districts_json,
      smart_count, total_zones, source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      location_name=excluded.location_name,
      state_name=excluded.state_name,
      district_name=excluded.district_name,
      hq_city=excluded.hq_city,
      tier_json=excluded.tier_json,
      center_json=excluded.center_json,
      bounds_json=excluded.bounds_json,
      counts_json=excluded.counts_json,
      resolution_meta_json=excluded.resolution_meta_json,
      districts_json=excluded.districts_json,
      smart_count=excluded.smart_count,
      total_zones=excluded.total_zones,
      source=excluded.source,
      updated_at=excluded.updated_at
  `);
  const deleteOldZones = db.prepare('DELETE FROM territory_zones WHERE territory_key=?');
  const insertZone = db.prepare(`
    INSERT INTO territory_zones (
      territory_key, zone_idx, name, lat, lng, radius_km, stage, stage_label,
      parent_town, parent_mandal, raw_unit_name, district_name, state_name,
      search_location, priority, is_smart
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    upsertTerritory.run(
      key,
      sc,
      cc,
      String(name).trim(),
      String(stateName || '').trim(),
      String(districtName || '').trim(),
      String(hqCity || '').trim(),
      JSON.stringify(tier || {}),
      JSON.stringify(center || {}),
      JSON.stringify(bounds || null),
      JSON.stringify(counts || {}),
      JSON.stringify(resolutionMeta || {}),
      JSON.stringify(Array.isArray(districts) ? districts : []),
      smartCount,
      normalizedZones.length,
      String(source || 'runtime'),
      Date.now()
    );
    deleteOldZones.run(key);
    for (let i = 0; i < normalizedZones.length; i++) {
      const z = normalizedZones[i];
      insertZone.run(
        key,
        i,
        z.name,
        z.lat,
        z.lng,
        z.radiusKm,
        z.stage || '',
        z.stageLabel || '',
        z.parentTown || '',
        z.parentMandal || '',
        z.rawUnitName || '',
        z.districtName || '',
        z.stateName || '',
        z.searchLocation || '',
        z.priority,
        z.isSmart ? 1 : 0
      );
    }
  });
  tx();
  return key;
}

function readRowToEntry(row, zoneRows, fromAtlas = false) {
  const allZones = zoneRows.map((z, idx) => normalizeZoneRecord(z, idx, row.state_name, row.district_name));
  const smartZones = allZones.filter((z) => z.isSmart !== false);
  const center = safeParseJson(row.center_json, { lat: allZones[0]?.lat || 0, lng: allZones[0]?.lng || 0 });
  const bounds = safeParseJson(row.bounds_json, null);
  const tier = safeParseJson(row.tier_json, null);
  const counts = safeParseJson(row.counts_json, {});
  const resolutionMeta = safeParseJson(row.resolution_meta_json, {});
  const districts = safeParseJson(row.districts_json, []);
  return {
    cacheKey: row.cache_key,
    scope: row.scope,
    country: row.country,
    locationName: row.location_name,
    cityName: row.location_name,
    state: row.state_name || '',
    stateName: row.state_name || '',
    districtName: row.district_name || '',
    hqCity: row.hq_city || '',
    tier,
    center,
    bounds,
    counts,
    resolutionMeta: { ...resolutionMeta, storeSource: fromAtlas ? 'bundled_atlas' : 'sqlite_store' },
    districts,
    allZones,
    smartZones: smartZones.length > 0 ? smartZones : allZones,
    totalAllPlaces: allZones.length,
    smartCount: smartZones.length || allZones.length,
    updatedAt: row.updated_at || Date.now(),
    source: row.source || (fromAtlas ? 'atlas' : 'sqlite')
  };
}

function getTerritory({ scope = 'city', country = 'IN', name, maxAgeMs = 30 * 86400 * 1000 } = {}) {
  if (!name) return null;
  const cc = String(country || 'IN').toUpperCase();
  const sc = String(scope || 'city').toLowerCase();
  const key = makeTerritoryKey(sc, cc, name);

  try {
    const db = getDb();
    const row = db.prepare('SELECT * FROM resolved_territories WHERE cache_key=?').get(key);
    if (row && (!maxAgeMs || (Date.now() - Number(row.updated_at || 0)) <= maxAgeMs)) {
      const zoneRows = db.prepare('SELECT * FROM territory_zones WHERE territory_key=? ORDER BY zone_idx ASC').all(key);
      if (zoneRows.length > 0) {
        return readRowToEntry(row, zoneRows, false);
      }
    }
  } catch (_) {}

  // Fallback to compressed bundled static atlas (0-network instant hit on fresh Railway deploys)
  const atlasMap = loadBundledCountryAtlas(cc);
  const atlasHit = atlasMap.get(key);
  if (atlasHit && Array.isArray(atlasHit.zones) && atlasHit.zones.length > 0) {
    try {
      saveTerritory({
        scope: sc,
        country: cc,
        name: atlasHit.locationName || name,
        stateName: atlasHit.stateName || '',
        districtName: atlasHit.districtName || '',
        hqCity: atlasHit.hqCity || '',
        tier: atlasHit.tier || null,
        center: atlasHit.center || null,
        bounds: atlasHit.bounds || null,
        counts: atlasHit.counts || null,
        resolutionMeta: atlasHit.resolutionMeta || null,
        districts: atlasHit.districts || [],
        zones: atlasHit.zones,
        smartZones: atlasHit.smartZones || null,
        source: 'atlas'
      });
    } catch (_) {}
    const allZones = atlasHit.zones.map((z, i) => normalizeZoneRecord(z, i, atlasHit.stateName, atlasHit.districtName));
    const smartList = Array.isArray(atlasHit.smartZones) && atlasHit.smartZones.length > 0
      ? atlasHit.smartZones.map((z, i) => normalizeZoneRecord(z, i, atlasHit.stateName, atlasHit.districtName))
      : allZones.filter((z) => z.isSmart !== false);
    return {
      cacheKey: key,
      scope: sc,
      country: cc,
      locationName: atlasHit.locationName || name,
      cityName: atlasHit.locationName || name,
      state: atlasHit.stateName || '',
      stateName: atlasHit.stateName || '',
      districtName: atlasHit.districtName || '',
      hqCity: atlasHit.hqCity || '',
      tier: atlasHit.tier || null,
      center: atlasHit.center || { lat: allZones[0]?.lat || 0, lng: allZones[0]?.lng || 0 },
      bounds: atlasHit.bounds || null,
      counts: atlasHit.counts || {},
      resolutionMeta: { ...(atlasHit.resolutionMeta || {}), storeSource: 'bundled_atlas' },
      districts: atlasHit.districts || [],
      allZones,
      smartZones: smartList.length > 0 ? smartList : allZones,
      totalAllPlaces: allZones.length,
      smartCount: smartList.length || allZones.length,
      updatedAt: Date.now(),
      source: 'atlas'
    };
  }
  return null;
}

function listTerritoriesTree(country = '') {
  const db = getDb();
  const cc = country ? String(country).toUpperCase() : '';
  const rows = cc
    ? db.prepare('SELECT cache_key, scope, country, location_name, state_name, district_name, hq_city, smart_count, total_zones, source, updated_at FROM resolved_territories WHERE country=? ORDER BY scope, location_name').all(cc)
    : db.prepare('SELECT cache_key, scope, country, location_name, state_name, district_name, hq_city, smart_count, total_zones, source, updated_at FROM resolved_territories ORDER BY country, scope, location_name').all();

  const seenKeys = new Set(rows.map((r) => r.cache_key));
  const out = rows.map((r) => ({
    key: r.cache_key,
    scope: r.scope,
    country: r.country,
    name: r.location_name,
    stateName: r.state_name,
    districtName: r.district_name,
    hqCity: r.hq_city,
    smartCount: r.smart_count,
    totalZones: r.total_zones,
    source: r.source,
    cached: true
  }));

  if (cc) {
    const atlasMap = loadBundledCountryAtlas(cc);
    for (const [k, item] of atlasMap.entries()) {
      if (seenKeys.has(k)) continue;
      out.push({
        key: k,
        scope: item.scope || 'city',
        country: cc,
        name: item.locationName,
        stateName: item.stateName || '',
        districtName: item.districtName || '',
        hqCity: item.hqCity || '',
        smartCount: item.smartZones?.length || item.zones?.length || 0,
        totalZones: item.zones?.length || 0,
        source: 'atlas',
        cached: true
      });
    }
  }
  return out;
}

module.exports = {
  ATLAS_DIR,
  makeTerritoryKey,
  saveTerritory,
  getTerritory,
  listTerritoriesTree,
  loadBundledCountryAtlas,
  closeZoneTopologyStore,
  normToken
};
