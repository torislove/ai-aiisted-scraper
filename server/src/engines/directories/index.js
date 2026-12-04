'use strict';

/**
 * engines/directories/index.js
 * Sovereign Directory & POI Coordinator across all 11 Nations:
 * - IN: JustDial Mobile JSON API (prewarmed ncatid + early-stop)
 * - US / CA: YellowPages TLS Sidecar + Deep SERP + OSM POI
 * - GB / AU / DE / FR / AE / SG / NZ / IE: OSM Commercial POIs + Deep Web SERP
 */

const { scrapeJustdialTurbo, scrapeJustdialSingleZone } = require('../justdial');
const { scrapeYellowpagesTls, scrapeDirectoryTls, scrapeDirectoryBatchTls } = require('../tlsSidecar');
const { scrapeOsmCommercialPois } = require('../osmPoi');
const { scrapeDeepWebSerp } = require('../serp');
const { scrapeSulekha } = require('../sulekha');
const { scrapeIndiaMartDirectory } = require('./indiaMart');

async function scrapeSovereignSingleZone({
  country = 'IN',
  category,
  city,
  district = '',
  zoneName,
  zone = null,
  zoneIndex = 0,
  intentType = 'service',
  subcategories = [],
  onLead,
  signal,
  ownerUserId = '',
  sessionSeenDocIds = null,
  log = () => {}
}) {
  const cc = String(country || 'IN').toUpperCase();
  const fullLoc = zoneName ? `${zoneName}, ${city}` : city;
  const tasks = [];

  if (cc === 'IN') {
    const jdSubcats = Array.from(new Set([category, ...(subcategories || [])].filter(Boolean)));
    tasks.push(scrapeJustdialSingleZone({ category, city, district, zoneName, zone, zoneIndex, subcategories: jdSubcats, onLead, signal, ownerUserId, sessionSeenDocIds }).catch(() => null));
    if (zoneIndex < 6) {
      tasks.push(scrapeSulekha({ category, city: fullLoc, maxPages: 2, onLead, signal }).catch(() => null));
    }
    if (zoneIndex < 8) {
      tasks.push(scrapeDeepWebSerp({ category, city: fullLoc, country: cc, maxPages: 1, onLead, signal }).catch(() => null));
    }
  } else if (cc === 'US' || cc === 'CA') {
    const queries = Array.from(new Set([category, ...(subcategories || [])].filter(Boolean))).slice(0, 4);
    for (const q of queries) {
      tasks.push(scrapeYellowpagesTls({ category: q, city: fullLoc, country: cc, maxPages: 2, signal, onLead, log }).catch(() => null));
    }
    tasks.push(scrapeDeepWebSerp({ category: queries[0] || category, city: fullLoc, country: cc, maxPages: 1, onLead, signal }).catch(() => null));
  } else {
    // Sovereign Directories across GB, AU, AE + secondary markets: batch into 1 sidecar IPC per zone
    const intlQueries = Array.from(new Set([category, ...(subcategories || [])].filter(Boolean))).slice(0, 4);
    const dirJobs = [];
    for (const q of intlQueries) {
      if (cc === 'GB' || cc === 'AU' || cc === 'AE' || cc === 'DE' || cc === 'FR' || cc === 'IE' || cc === 'NZ' || cc === 'SG') {
        dirJobs.push({ category: q, city: fullLoc, country: cc, maxPages: 2 });
      }
      dirJobs.push({ category: q, city: fullLoc, country: cc, engine: 'bing_local', maxPages: 1 });
    }
    if (dirJobs.length > 0) {
      tasks.push(scrapeDirectoryBatchTls({ jobs: dirJobs, signal, onLead }).catch(() => null));
    }
    tasks.push(scrapeDeepWebSerp({ category: intlQueries[0] || category, city: fullLoc, country: cc, maxPages: 1, onLead, signal }).catch(() => null));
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
  district = '',
  zones = [],
  bounds = null,
  intentType = 'service',
  onLead,
  signal,
  ownerUserId = '',
  log = () => {}
}) {
  const cc = String(country || 'IN').toUpperCase();
  const topQueries = Array.from(new Set([category, ...(subcategories || [])].filter(Boolean)));

  // Always launch QLever OSM Commercial POIs immediately across all 11 nations (~500ms, $0)
  const poiPromise = scrapeOsmCommercialPois({ category, city, country: cc, intentType, bounds, onLead, signal }).catch(() => null);
  const serpBurst = topQueries.slice(0, 3).map((q) =>
    scrapeDeepWebSerp({ category: q, city, country: cc, maxPages: 2, onLead, signal }).catch(() => null)
  );

  if (cc === 'IN') {
    await Promise.allSettled([
      poiPromise,
      ...serpBurst,
      scrapeIndiaMartDirectory({ category, subcategories: topQueries, city, district, onLead, signal }).catch(() => null),
      ...topQueries.slice(0, 3).map((q) =>
        scrapeSulekha({ category: q, city, maxPages: 5, onLead, signal }).catch(() => null)
      ),
      scrapeJustdialTurbo({ category, city, district, subcategories: topQueries, zones: zones.slice(0, 60), onLead, signal, ownerUserId }).catch(() => null)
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

  if (cc === 'GB' || cc === 'AU' || cc === 'AE' || cc === 'DE' || cc === 'FR' || cc === 'IE' || cc === 'NZ' || cc === 'SG') {
    await Promise.allSettled([
      poiPromise,
      ...serpBurst,
      ...topQueries.slice(0, 4).map((q) =>
        scrapeDirectoryTls({ category: q, city, country: cc, maxPages: 2, signal, onLead, log }).catch(() => null)
      ),
      ...topQueries.slice(0, 2).map((q) =>
        scrapeDirectoryTls({ category: q, city, country: cc, engine: 'bing_local', maxPages: 1, signal, onLead, log }).catch(() => null)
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
