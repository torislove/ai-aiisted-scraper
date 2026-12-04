'use strict';

/**
 * server/src/routes/geoRoutes.js
 * REST endpoints for zero-cost OSM QLever + Nominatim Polygon zone resolution across all 11 nations.
 */

const geo = require('../geo');
const { getCachedCity } = require('../geo/dynamicZones');
const zoneTopologyStore = require('../geo/zoneTopologyStore');
const { resolveTargetZones, prepareCategoryZoneDispatch } = require('../services/dispatchPlanner');
const {
  PRIMARY_CODES,
  assertCountryEnabled,
  getEnabledCountryCodes,
  listAllManagedCountries
} = require('../countryRegistry');

const COUNTRY_CITIES = {
  IN: ['Guntur', 'Vijayawada', 'Hyderabad', 'Mumbai', 'Bengaluru', 'Delhi', 'Chennai', 'Pune'],
  US: ['Dallas', 'Houston', 'Austin', 'New York', 'Chicago', 'Miami', 'Los Angeles', 'Atlanta'],
  GB: ['London', 'Manchester', 'Birmingham', 'Leeds', 'Edinburgh', 'Glasgow', 'Bristol'],
  AU: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Canberra', 'Parramatta'],
  CA: ['Toronto', 'Vancouver', 'Montreal', 'Calgary', 'Ottawa', 'Mississauga', 'Edmonton'],
  DE: ['Berlin', 'Munich', 'Hamburg', 'Frankfurt', 'Cologne', 'Stuttgart', 'Düsseldorf'],
  FR: ['Paris', 'Lyon', 'Marseille', 'Nice', 'Toulouse', 'Bordeaux', 'Lille'],
  AE: ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Al Ain'],
  SG: ['Singapore'],
  NZ: ['Auckland', 'Wellington', 'Christchurch', 'Hamilton', 'Tauranga'],
  IE: ['Dublin', 'Cork', 'Galway', 'Limerick', 'Waterford']
};

function registerGeoRoutes(app) {
  app.get('/api/countries/active', (req, res) => {
    const activeCodes = getEnabledCountryCodes();
    const countries = listAllManagedCountries().filter((c) => c.enabled);
    res.json({ ok: true, primaryCodes: PRIMARY_CODES, activeCodes, countries });
  });

  app.get('/api/geo/resolve', async (req, res) => {
    try {
      const city = String(req.query.city || req.query.location || '').trim();
      const country = assertCountryEnabled(req.query.country || 'IN');
      const zoneMode = String(req.query.zoneMode || req.query.mode || 'all').toLowerCase() === 'smart' ? 'smart' : 'all';

      if (!city) {
        return res.status(400).json({ ok: false, error: 'City parameter required' });
      }

      const resolved = await geo.resolveZonesAsync(city, country, { zoneMode, lockCountry: true });
      if (req.query.onlyZones === '1' || req.query.onlyZones === 'true') {
        return res.json({
          ok: true,
          cityName: resolved.cityName,
          country: resolved.country,
          totalZones: resolved.zones.length,
          cached: Boolean(resolved.resolutionMeta?.cached),
          zones: resolved.zones
        });
      }
      res.json({
        ok: true,
        cityName: resolved.cityName,
        country: resolved.country,
        center: resolved.center,
        bounds: resolved.bounds,
        tier: resolved.tier,
        mode: resolved.mode,
        totalAllPlaces: resolved.totalAllPlaces || resolved.zones.length,
        smartCount: resolved.smartCount || resolved.zones.length,
        returnedCount: resolved.zones.length,
        zones: resolved.zones,
        resolutionMeta: resolved.resolutionMeta || {}
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/geo/countries-overview', (req, res) => {
    const overview = {};
    const enabled = new Set(getEnabledCountryCodes());
    for (const [cc, cityList] of Object.entries(COUNTRY_CITIES)) {
      if (!enabled.has(cc)) continue;
      overview[cc] = cityList.map((city) => {
        const cached = getCachedCity(city, cc, 'all');
        const sync = cached || geo.resolveZones(city, cc, 'all');
        return {
          city,
          country: cc,
          smartCount: sync.smartCount || sync.zones?.length || 1,
          allCount: sync.totalAllPlaces || sync.zones?.length || 1,
          cachedOsm: Boolean(cached)
        };
      });
    }
    res.json({ ok: true, countries: overview });
  });

  app.get('/api/locations/stats', (req, res) => {
    res.json({ ok: true, nations: 11, knownHubs: Object.keys(geo.KNOWN_CITIES).length });
  });

  app.get('/api/locations/hierarchy', async (req, res) => {
    const city = String(req.query.city || 'Guntur');
    const country = String(req.query.country || 'IN').toUpperCase();
    const resolved = await geo.resolveZonesAsync(city, country, { zoneMode: 'all' });
    res.json({ ok: true, ...resolved });
  });

  app.get('/api/zones/lookup', async (req, res) => {
    try {
      const t0 = Date.now();
      const location = String(req.query.q || req.query.location || req.query.city || '').trim();
      const country = assertCountryEnabled(req.query.country || 'IN');
      const scope = String(req.query.scope || 'auto').toLowerCase();
      const zoneMode = String(req.query.zoneMode || 'all').toLowerCase() === 'smart' ? 'smart' : 'all';
      const out = await resolveTargetZones({ location, country, scope, zoneMode });
      res.json({ ok: true, resolvedInMs: Date.now() - t0, totalZones: out.zones.length, ...out });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/zones/tree', (req, res) => {
    try {
      const cc = req.query.country ? assertCountryEnabled(req.query.country) : '';
      const items = zoneTopologyStore.listTerritoriesTree(cc);
      res.json({ ok: true, country: cc || 'ALL', count: items.length, territories: items });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  const handleDispatchPrepare = async (req, res) => {
    try {
      const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
      const subcats = Array.isArray(src.subcategories)
        ? src.subcategories
        : (typeof src.subcategories === 'string' && src.subcategories.trim()
          ? src.subcategories.split(',').map((s) => s.trim()).filter(Boolean)
          : []);
      const out = await prepareCategoryZoneDispatch({
        query: src.query || src.q || src.category || '',
        subcategories: subcats,
        location: src.location || src.city || '',
        country: src.country || 'IN',
        scope: src.scope || 'auto',
        zoneMode: src.zoneMode || 'all',
        maxZones: Number(src.maxZones || 0) || 0
      });
      res.json(out);
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  };
  app.get('/api/dispatch/prepare', handleDispatchPrepare);
  app.post('/api/dispatch/prepare', handleDispatchPrepare);
}

module.exports = { registerGeoRoutes, COUNTRY_CITIES };
