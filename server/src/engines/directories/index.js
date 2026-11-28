'use strict';

/**
 * engines/directories/index.js
 * Sovereign Directory & POI Coordinator across all 11 Nations:
 * - IN: JustDial Mobile JSON API (prewarmed ncatid + early-stop)
 * - US / CA: YellowPages TLS Sidecar + Deep SERP + OSM POI
 * - GB / AU / DE / FR / AE / SG / NZ / IE: OSM Commercial POIs + Deep Web SERP
 */

const { scrapeJustdialTurbo, scrapeJustdialSingleZone } = require('../justdial');
const { scrapeYellowpagesTls, scrapeDirectoryTls } = require('../tlsSidecar');
const { scrapeOsmCommercialPois } = require('../osmPoi');
const { scrapeDeepWebSerp } = require('../serp');
const { scrapeSulekha } = require('../sulekha');

async function scrapeSovereignSingleZone({
  country = 'IN',
  category,
  city,
  zoneName,
  zone = null,
  zoneIndex = 0,
  intentType = 'service',
  subcategories = [],
  onLead,
  signal,
  log = () => {}
}) {
  const cc = String(country || 'IN').toUpperCase();
  const fullLoc = zoneName ? `${zoneName}, ${city}` : city;
  const tasks = [];

  if (cc === 'IN') {
    const subcatOffset = (zoneIndex * 2) % Math.max(1, (subcategories || []).length);
    const rotatingSubs = (subcategories || []).length > 0
      ? [
          subcategories[subcatOffset % subcategories.length],
          subcategories[(subcatOffset + 1) % subcategories.length],
          subcategories[(subcatOffset + 2) % subcategories.length]
        ].filter(Boolean)
      : [];
    const jdSubcats = Array.from(new Set([category, ...rotatingSubs].filter(Boolean)));
    tasks.push(scrapeJustdialSingleZone({ category, city, zoneName, zone, zoneIndex, subcategories: jdSubcats, onLead, signal }).catch(() => null));
    tasks.push(scrapeDeepWebSerp({ category, city: fullLoc, country: cc, maxPages: zoneIndex < 16 ? 2 : 1, onLead, signal }).catch(() => null));
  } else if (cc === 'US' || cc === 'CA') {
    const subcatOffset = (zoneIndex * 2) % Math.max(1, (subcategories || []).length);
    const rotatingSubs = (subcategories || []).length > 0
      ? [
          subcategories[subcatOffset % subcategories.length],
          subcategories[(subcatOffset + 1) % subcategories.length],
          subcategories[(subcatOffset + 2) % subcategories.length]
        ].filter(Boolean)
      : [];
    const queries = Array.from(new Set([category, ...rotatingSubs].filter(Boolean)));
    for (const q of queries) {
      tasks.push(scrapeYellowpagesTls({ category: q, city: fullLoc, country: cc, maxPages: 4, onLead, log }).catch(() => null));
    }
    tasks.push(scrapeDeepWebSerp({ category, city: fullLoc, country: cc, maxPages: zoneIndex < 16 ? 2 : 1, onLead, signal }).catch(() => null));
  } else {
    // Sovereign Directories & SERP across GB, AU, AE, DE, FR, SG, NZ, IE in every zone
    const subcatOffset = (zoneIndex * 2) % Math.max(1, (subcategories || []).length);
    const rotatingSubs = (subcategories || []).length > 0
      ? [
          subcategories[subcatOffset % subcategories.length],
          subcategories[(subcatOffset + 1) % subcategories.length]
        ].filter(Boolean)
      : [];
    const intlQueries = Array.from(new Set([category, ...rotatingSubs].filter(Boolean)));
    for (const q of intlQueries) {
      if (cc === 'GB' || cc === 'AU' || cc === 'AE') {
        tasks.push(scrapeDirectoryTls({ category: q, city: zoneName || city, country: cc, maxPages: 1, onLead, log }).catch(() => null));
      }
      tasks.push(scrapeDirectoryTls({ category: q, city: fullLoc, country: 'BING_LOCAL', maxPages: 1, onLead, log }).catch(() => null));
      tasks.push(scrapeDeepWebSerp({ category: q, city: fullLoc, country: cc, maxPages: 1, onLead, signal }).catch(() => null));
    }
  }

  // QLever OSM Commercial POIs active in every zone for high-density spatial POI harvest
  if (zone) {
    tasks.push(scrapeOsmCommercialPois({ category, city, country: cc, intentType, zone, onLead, signal }).catch(() => null));
  }

  await Promise.allSettled(tasks);
  return [];
}

async function scrapeSovereignDirectory({
  country = 'IN',
  category,
  subcategories = [],
  city,
  zones = [],
  bounds = null,
  intentType = 'service',
  onLead,
  signal,
  log = () => {}
}) {
  const cc = String(country || 'IN').toUpperCase();
  const topQueries = Array.from(new Set([category, ...(subcategories || [])].filter(Boolean)));

  // Always launch QLever OSM Commercial POIs immediately across all 11 nations (~500ms, $0)
  const poiPromise = scrapeOsmCommercialPois({ category, city, country: cc, intentType, bounds, onLead, signal }).catch(() => null);
  const serpBurst = topQueries.slice(0, 5).map((q) =>
    scrapeDeepWebSerp({ category: q, city, country: cc, maxPages: 3, onLead, signal }).catch(() => null)
  );

  if (cc === 'IN') {
    await Promise.allSettled([
      poiPromise,
      ...serpBurst,
      ...topQueries.slice(0, 3).map((q) =>
        scrapeSulekha({ category: q, city, maxPages: 5, onLead, signal }).catch(() => null)
      ),
      ...topQueries.slice(0, 10).map((q) =>
        scrapeJustdialTurbo({ category: q, city, zones: zones.slice(0, 24), onLead, signal }).catch(() => null)
      )
    ]);
    return { success: true };
  }

  if (cc === 'US' || cc === 'CA') {
    await Promise.allSettled([
      poiPromise,
      ...serpBurst,
      ...topQueries.slice(0, 6).map((q) =>
        scrapeYellowpagesTls({ category: q, city, country: cc, onLead, log }).catch(() => null)
      )
    ]);
    return { success: true };
  }

  if (cc === 'GB' || cc === 'AU' || cc === 'AE') {
    await Promise.allSettled([
      poiPromise,
      ...serpBurst,
      ...topQueries.slice(0, 4).map((q) =>
        scrapeDirectoryTls({ category: q, city, country: cc, maxPages: 2, onLead, log }).catch(() => null)
      ),
      ...topQueries.slice(0, 2).map((q) =>
        scrapeDirectoryTls({ category: q, city, country: 'BING_LOCAL', maxPages: 1, onLead, log }).catch(() => null)
      )
    ]);
    return { success: true };
  }

  await Promise.allSettled([poiPromise, ...serpBurst]);
  return { success: true };
}

module.exports = {
  scrapeSovereignDirectory,
  scrapeSovereignSingleZone
};
