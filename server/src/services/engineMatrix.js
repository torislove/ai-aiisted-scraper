'use strict';

/**
 * services/engineMatrix.js
 * Single source of truth for which harvest engines serve which sovereign market.
 *
 * The sweep coordinator still orchestrates each engine directly; this module
 * records the contract (market coverage, layer, transport, whether the Python
 * TLS sidecar is required) so that:
 *   - tests can prove every one of the 5 markets has a real engine stack,
 *   - diagnostics can explain an empty run ("sidecar down" vs "no leads"),
 *   - adding/removing a market cannot silently leave a country orphaned.
 */

const MARKETS = Object.freeze(['IN', 'US', 'GB', 'AU', 'AE']);

const LAYERS = Object.freeze(['zone', 'city', 'enrichment']);

const ENGINES = Object.freeze({
  gosom: {
    label: 'Google Maps (gosom binary)',
    markets: MARKETS,
    layer: 'zone',
    transport: 'binary',
    needsSidecar: false,
    leads: true
  },
  gmap_direct: {
    label: 'Google Maps RPC (TLS sidecar)',
    markets: MARKETS,
    layer: 'zone',
    transport: 'sidecar',
    needsSidecar: true,
    leads: true
  },
  justdial: {
    label: 'JustDial',
    markets: Object.freeze(['IN']),
    layer: 'zone',
    transport: 'https',
    needsSidecar: false,
    leads: true
  },
  sulekha: {
    label: 'Sulekha',
    markets: Object.freeze(['IN']),
    layer: 'city',
    transport: 'sidecar',
    needsSidecar: true,
    leads: true,
    degraded: 'Sulekha now hides most numbers behind WhatsApp/lead buttons; expect few phone-bearing cards'
  },
  yellowpages: {
    label: 'YellowPages (US)',
    markets: Object.freeze(['US']),
    layer: 'zone',
    transport: 'sidecar',
    needsSidecar: true,
    leads: true
  },
  directory: {
    label: 'Country directory (Yell / YP.com.au / YP.ae)',
    markets: Object.freeze(['GB', 'AU', 'AE']),
    layer: 'zone',
    transport: 'sidecar',
    needsSidecar: true,
    leads: true,
    marketNotes: Object.freeze({
      GB: 'Yell.com returns HTTP 403 to datacenter IPs; GB recall comes from Google Maps + SERP until a residential proxy is configured',
      AU: 'YellowPages.com.au returns HTTP 403 to datacenter IPs; AU recall comes from Google Maps + SERP'
    })
  },
  bing_local: {
    label: 'Bing Local pack',
    markets: MARKETS,
    layer: 'zone',
    transport: 'sidecar',
    needsSidecar: true,
    leads: true,
    degraded: 'Bing Maps is a JS shell with no embedded result JSON; local-pack cards are not present in server HTML'
  },
  serp: {
    label: 'Deep web SERP',
    markets: MARKETS,
    layer: 'zone',
    transport: 'https',
    needsSidecar: false,
    leads: true
  },
  osm_poi: {
    label: 'OSM commercial POIs (QLever / Overpass)',
    markets: MARKETS,
    layer: 'zone',
    transport: 'https',
    needsSidecar: false,
    leads: true
  },
  social_dork: {
    label: 'Social dorks (IG / FB / LinkedIn)',
    markets: MARKETS,
    layer: 'zone',
    transport: 'https',
    needsSidecar: false,
    leads: true,
    degraded: 'Bing returns decoy cards for site: queries from this IP and DuckDuckGo rate-limits its HTML endpoint; profile discovery falls back to lead enrichment'
  },
  registries: {
    label: 'Public practitioner / investor registries',
    markets: MARKETS,
    layer: 'city',
    transport: 'https',
    needsSidecar: false,
    leads: true,
    marketNotes: Object.freeze({
      GB: 'Intl council registries are discovered through Bing site: queries, which this IP cannot use reliably',
      AU: 'Intl council registries are discovered through Bing site: queries, which this IP cannot use reliably',
      AE: 'Intl council registries are discovered through Bing site: queries, which this IP cannot use reliably'
    })
  },
  contact_extractor: {
    label: 'Website contact extractor',
    markets: MARKETS,
    layer: 'enrichment',
    transport: 'sidecar',
    needsSidecar: true,
    leads: false
  }
});

const REQUIRED_BY_MARKET = Object.freeze({
  IN: Object.freeze(['gosom', 'gmap_direct', 'justdial', 'serp', 'osm_poi', 'social_dork', 'registries']),
  US: Object.freeze(['gosom', 'gmap_direct', 'yellowpages', 'serp', 'osm_poi', 'social_dork', 'registries']),
  GB: Object.freeze(['gosom', 'gmap_direct', 'directory', 'serp', 'osm_poi', 'social_dork', 'registries']),
  AU: Object.freeze(['gosom', 'gmap_direct', 'directory', 'serp', 'osm_poi', 'social_dork', 'registries']),
  AE: Object.freeze(['gosom', 'gmap_direct', 'directory', 'serp', 'osm_poi', 'social_dork', 'registries'])
});

// Engines kept wired for recall but temporarily unable to return data from every
// source. Reported as DEGRADED by the live probe instead of silently "empty".
const DEGRADED_REASONS = Object.freeze(
  Object.fromEntries(Object.entries(ENGINES).filter(([, s]) => s.degraded).map(([k, s]) => [k, s.degraded]))
);

function normalizeMarket(countryCode) {
  return String(countryCode || '').trim().toUpperCase();
}

function enginesForCountry(countryCode, { layer = '', leadsOnly = false } = {}) {
  const cc = normalizeMarket(countryCode);
  if (!MARKETS.includes(cc)) return [];
  return Object.entries(ENGINES)
    .filter(([, spec]) => spec.markets.includes(cc))
    .filter(([, spec]) => (layer ? spec.layer === layer : true))
    .filter(([, spec]) => (leadsOnly ? spec.leads : true))
    .map(([key, spec]) => ({ key, ...spec }));
}

function marketsForEngine(engineKey) {
  const spec = ENGINES[engineKey];
  return spec ? [...spec.markets] : [];
}

function coverageReport() {
  const markets = {};
  for (const cc of MARKETS) {
    const zoneLayer = enginesForCountry(cc, { layer: 'zone', leadsOnly: true }).map((e) => e.key);
    const cityLayer = enginesForCountry(cc, { layer: 'city', leadsOnly: true }).map((e) => e.key);
    const required = [...REQUIRED_BY_MARKET[cc]];
    const present = new Set([...zoneLayer, ...cityLayer]);
    const missing = required.filter((k) => !present.has(k));
    markets[cc] = {
      zoneLayer,
      cityLayer,
      zoneEngineCount: zoneLayer.length,
      cityEngineCount: cityLayer.length,
      missing,
      covered: missing.length === 0
    };
  }
  const broken = MARKETS.filter((cc) => !markets[cc].covered);
  return { markets, ok: broken.length === 0, brokenMarkets: broken };
}

/** Throws when the matrix itself is malformed (unknown market, empty engine set). */
function validateMatrix() {
  for (const [key, spec] of Object.entries(ENGINES)) {
    if (!spec.markets.length) throw new Error(`Engine ${key} serves no market`);
    for (const cc of spec.markets) {
      if (!MARKETS.includes(cc)) throw new Error(`Engine ${key} lists unknown market ${cc}`);
    }
    if (!LAYERS.includes(spec.layer)) throw new Error(`Engine ${key} has invalid layer ${spec.layer}`);
    if (!spec.label) throw new Error(`Engine ${key} is missing a label`);
  }
  for (const cc of MARKETS) {
    if (enginesForCountry(cc, { leadsOnly: true }).length < 5) {
      throw new Error(`Market ${cc} has fewer than 5 lead engines`);
    }
  }
  const report = coverageReport();
  if (!report.ok) {
    throw new Error(`Markets without full engine coverage: ${report.brokenMarkets.join(', ')}`);
  }
  return report;
}

const SECONDARY_MARKETS = Object.freeze(['CA', 'DE', 'FR', 'IE', 'NZ', 'SG']);
const ALL_11_MARKETS = Object.freeze([...MARKETS, ...SECONDARY_MARKETS]);

module.exports = {
  MARKETS,
  SECONDARY_MARKETS,
  ALL_11_MARKETS,
  LAYERS,
  ENGINES,
  REQUIRED_BY_MARKET,
  DEGRADED_REASONS,
  normalizeMarket,
  enginesForCountry,
  marketsForEngine,
  coverageReport,
  validateMatrix
};
