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

async function fetchDistrictBoundary(distName, stateName, cc) {
  try {
    const q = stateName ? `${distName}, ${stateName}` : distName;
    const data = await nominatimSearch({
      format: 'jsonv2',
      addressdetails: 1,
      polygon_geojson: 1,
      limit: 3,
      countrycodes: String(cc || '').toLowerCase(),
      q
    }, { timeoutMs: 5500, tag: 'nominatim-boundary' });
    const hits = Array.isArray(data) ? data : [];
    const hit = hits.find((h) => Array.isArray(h?.boundingbox) && h.boundingbox.length === 4);
    if (!hit) return null;
    const [s, n, w, e] = hit.boundingbox.map(Number);
    if (![s, n, w, e].every(Number.isFinite)) return null;
    return {
      bbox: { minLat: s, maxLat: n, minLng: w, maxLng: e },
      geojson: hit.geojson || null,
      center: Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lon))
        ? { lat: Number(hit.lat), lng: Number(hit.lon) }
        : null
    };
  } catch (_) {
    return null;
  }
}

function parseQleverRows(data) {
  const out = [];
  const seen = new Set();
  for (const row of data?.results?.bindings || []) {
    const name = String(row.name?.value || '').trim();
    const place = String(row.place?.value || '').toLowerCase();
    const m = String(row.geom?.value || '').match(/POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
    if (!name || !m || name.length > 48) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, lat: Number(m[2]), lng: Number(m[1]), placeTag: place });
  }
  return out;
}

async function fetchQleverSubdivisions(bbox, center, timeoutMs = 6000) {
  if (!bbox) return { towns: [], mandals: [], villages: [] };
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = bbox;
  const prefix = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>`;
  const filter = `  ?osm osmkey:name ?name .
  ?osm geo:hasGeometry/geo:asWKT ?geom .
  BIND(geof:latitude(?geom) AS ?lat)
  BIND(geof:longitude(?geom) AS ?lon)
  FILTER(?lat >= ${s} && ?lat <= ${n} && ?lon >= ${w} && ?lon <= ${e})`;

  const townsSparql = `${prefix}
SELECT DISTINCT ?name ?place ?geom WHERE {
  ?osm osmkey:place ?place .
  VALUES ?place { "city" "town" "municipality" }
${filter}
} LIMIT 250`;

  const mandalsSparql = `${prefix}
SELECT DISTINCT ?name ?place ?geom WHERE {
  {
    ?osm osmkey:place ?place .
    VALUES ?place { "subdistrict" "county" "borough" "district" }
  } UNION {
    ?osm osmkey:boundary "administrative" .
    ?osm osmkey:admin_level ?place .
    VALUES ?place { "6" "7" "8" }
  }
${filter}
} LIMIT 250`;

  const villagesSparql = `${prefix}
SELECT DISTINCT ?name ?place ?geom WHERE {
  ?osm osmkey:place ?place .
  VALUES ?place { "village" "hamlet" "suburb" "neighbourhood" "quarter" "locality" }
${filter}
} LIMIT 2500`;

  const sortDist = (arr) => {
    if (!center) return arr;
    return arr.sort((a, b) => haversineKm(center.lat, center.lng, a.lat, a.lng) - haversineKm(center.lat, center.lng, b.lat, b.lng));
  };

  try {
    const [tRes, mRes, vRes] = await Promise.all([
      qleverQuery(townsSparql, { timeoutMs, tag: 'qlever-towns', quiet: true }).catch(() => null),
      qleverQuery(mandalsSparql, { timeoutMs, tag: 'qlever-mandals', quiet: true }).catch(() => null),
      qleverQuery(villagesSparql, { timeoutMs, tag: 'qlever-villages', quiet: true }).catch(() => null)
    ]);
    return {
      towns: sortDist(parseQleverRows(tRes)),
      mandals: sortDist(parseQleverRows(mRes)),
      villages: sortDist(parseQleverRows(vRes))
    };
  } catch (_) {
    return { towns: [], mandals: [], villages: [] };
  }
}

async function resolveCoordsForPlaces(names, contextLabel, cc) {
  // Never invent golden-angle coordinates for an unresolved place. A fabricated
  // pin silently harvests the wrong neighbourhood and poisons local-zone dedupe.
  // Callers must drop an unresolved unit instead of pretending it was covered.
  const remaining = Array.from(new Set((names || []).map((n) => String(n || '').trim()).filter(Boolean)));
  if (remaining.length === 0) return [];
  const out = [];
  const chunkSize = 6;
  const deadline = Date.now() + 12000;
  for (let i = 0; i < remaining.length; i += chunkSize) {
    if (Date.now() >= deadline) break;
    const chunk = remaining.slice(i, i + chunkSize);
    const settled = await Promise.all(chunk.map(async (name) => {
      const hits = await fetchNominatimAdmin(`${name}, ${contextLabel}`, cc);
      const hit = hits.find((h) => h && h.lat && h.lon);
      return hit ? { name, lat: Number(hit.lat), lng: Number(hit.lon) } : null;
    }));
    for (const item of settled) {
      if (item) out.push(item);
    }
  }
  return out;
}

module.exports = {
  fetchNominatimAdmin,
  fetchDistrictBoundary,
  fetchQleverSubdivisions,
  resolveCoordsForPlaces
};
