'use strict';

/**
 * server/src/master/masterOsmFetcher.js
 * Zero-cost Nominatim + QLever OSM helpers for Master District/State subdivision discovery.
 */

const { haversineKm } = require('../geo/osmPolygon');
const { nominatimSearch, qleverQuery } = require('../geo/geoFetch');

async function fetchNominatimAdmin(query, cc, featuretype = '') {
  try {
    const data = await nominatimSearch({
      format: 'jsonv2',
      addressdetails: 1,
      extratags: 1,
      limit: 5,
      countrycodes: String(cc || '').toLowerCase(),
      featuretype: featuretype || undefined,
      q: query
    }, { timeoutMs: 4500, tag: 'nominatim-admin' });
    return Array.isArray(data) ? data : [];
  } catch (_) {
    return [];
  }
}

async function fetchQleverSubdivisions(bbox, center, timeoutMs = 4500) {
  if (!bbox) return { towns: [], mandals: [] };
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = bbox;
  const sparql = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT DISTINCT ?name ?place ?geom WHERE {
  ?osm osmkey:place ?place .
  VALUES ?place { "city" "town" "village" "hamlet" "municipality" "suburb" "neighbourhood" "quarter" }
  ?osm osmkey:name ?name .
  ?osm geo:hasGeometry/geo:asWKT ?geom .
  BIND(geof:latitude(?geom) AS ?lat)
  BIND(geof:longitude(?geom) AS ?lon)
  FILTER(?lat >= ${s} && ?lat <= ${n} && ?lon >= ${w} && ?lon <= ${e})
} LIMIT 300`;
  try {
    const data = await qleverQuery(sparql, { timeoutMs, tag: 'qlever-master', quiet: true });
    const towns = [];
    const mandals = [];
    for (const row of data?.results?.bindings || []) {
      const name = String(row.name?.value || '').trim();
      const place = String(row.place?.value || '').toLowerCase();
      const m = String(row.geom?.value || '').match(/POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
      if (!name || !m || name.length > 42) continue;
      const item = { name, lat: Number(m[2]), lng: Number(m[1]), placeTag: place };
      if (place === 'city' || place === 'town' || place === 'municipality') towns.push(item);
      else mandals.push(item);
    }
    if (center) {
      const byDist = (a, b) => haversineKm(center.lat, center.lng, a.lat, a.lng) - haversineKm(center.lat, center.lng, b.lat, b.lng);
      towns.sort(byDist);
      mandals.sort(byDist);
    }
    return { towns: towns.slice(0, 40), mandals: mandals.slice(0, 80) };
  } catch (_) {
    return { towns: [], mandals: [] };
  }
}

async function resolveCoordsForPlaces(names, contextLabel, cc) {
  // Never invent golden-angle coordinates for an unresolved place. A fabricated
  // pin silently harvests the wrong neighbourhood and poisons local-zone dedupe.
  // Callers must drop an unresolved unit instead of pretending it was covered.
  const remaining = Array.from(new Set((names || []).map((n) => String(n || '').trim()).filter(Boolean)));
  if (remaining.length === 0) return [];
  const batchLimit = Math.min(remaining.length, 6);
  const settled = await Promise.all(remaining.slice(0, batchLimit).map(async (name) => {
    const hits = await fetchNominatimAdmin(`${name}, ${contextLabel}`, cc);
    const hit = hits.find((h) => h && h.lat && h.lon);
    return hit ? { name, lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  }));
  return settled.filter(Boolean);
}

module.exports = {
  fetchNominatimAdmin,
  fetchQleverSubdivisions,
  resolveCoordsForPlaces
};
