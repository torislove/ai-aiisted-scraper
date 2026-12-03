'use strict';

/**
 * server/src/geo/geoFetch.js
 * Single control point for every geocoding / administrative-zone endpoint.
 *
 * The app must run just as well against a self-hosted Nominatim / Photon /
 * Overpass as it does against the public services, so every URL is an env
 * override and the public rate policy is enforced here instead of being
 * assumed at each call site.
 *
 * Env:
 *   NOMINATIM_URL         default http://127.0.0.1:8089
 *   PHOTON_URL            default off (disabled)
 *   OVERPASS_URLS         comma separated mirrors, default the public ones
 *   QLEVER_URL            'off' disables the public QLever SPARQL fallback
 *   GEO_COUNTRIES         default IN,US,GB,AU,AE (data scope, not a gate)
 *   GEO_CONTACT_EMAIL     appended to the User-Agent (Nominatim policy)
 *   GEO_MAX_CONCURRENCY   parallel requests against a self-hosted endpoint
 *   NOMINATIM_PUBLIC_GAP_MS  default 1100 (public policy is 1 request/second)
 */

const DEFAULT_NOMINATIM = 'http://127.0.0.1:8089';
const DEFAULT_PHOTON = '';
const DEFAULT_QLEVER = '';
const DEFAULT_OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
const DEFAULT_COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE'];

const PUBLIC_HOSTS = new Set([
  'nominatim.openstreetmap.org',
  'photon.komoot.io',
  'overpass-api.de',
  'overpass.kumi.systems',
  'maps.mail.ru',
  'qlever.cs.uni-freiburg.de'
]);

function trimUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function parseCountries(value) {
  const list = String(value || '')
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_COUNTRIES.slice();
}

function overpassList() {
  const raw = String(process.env.OVERPASS_URLS || '').trim();
  if (!raw) return DEFAULT_OVERPASS.slice();
  const list = raw.split(',').map(trimUrl).filter(Boolean);
  return list.length > 0 ? list : DEFAULT_OVERPASS.slice();
}

function isSelfHostedUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (PUBLIC_HOSTS.has(host)) return false;
  if (host === 'localhost' || host === '::1') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  // Docker service names such as 'nominatim' have no dot and never resolve publicly.
  if (!host.includes('.')) return true;
  return false;
}

function geoConfig() {
  const nominatim = trimUrl(process.env.NOMINATIM_URL) || DEFAULT_NOMINATIM;
  const photonRaw = String(process.env.PHOTON_URL || '').trim();
  const photonExplicitOff = /^(off|none|disabled|false|0)$/i.test(photonRaw);
  const photon = photonExplicitOff ? '' : (trimUrl(photonRaw) || DEFAULT_PHOTON);
  const photonOff = !photon;
  const qleverRaw = String(process.env.QLEVER_URL || '').trim();
  const qleverExplicitOff = /^(off|none|disabled|false|0)$/i.test(qleverRaw);
  const qlever = qleverExplicitOff ? '' : (trimUrl(qleverRaw) || DEFAULT_QLEVER);
  const qleverOff = !qlever;
  const selfHostedNominatim = isSelfHostedUrl(nominatim);
  const selfHostedPhoton = isSelfHostedUrl(photon);
  return {
    nominatim,
    photon,
    photonOff,
    qlever,
    qleverOff,
    overpass: overpassList(),
    countries: parseCountries(process.env.GEO_COUNTRIES),
    contact: String(process.env.GEO_CONTACT_EMAIL || '').trim(),
    selfHostedNominatim,
    selfHostedPhoton,
    mode: selfHostedNominatim ? 'self-hosted' : 'public'
  };
}

const gate = { active: 0, waiting: [], next: { nominatim: 0, photon: 0 } };
const warnSeen = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function warn(tag, message) {
  const key = tag + '|' + message;
  const now = Date.now();
  const last = warnSeen.get(key) || 0;
  if (now - last < 30000) return;
  warnSeen.set(key, now);
  if (warnSeen.size > 200) warnSeen.clear();
  console.warn('[geo:' + tag + '] ' + message);
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (_) {
    return String(url || 'unknown');
  }
}

function concurrencyLimit(cfg) {
  const raw = Number(process.env.GEO_MAX_CONCURRENCY || 0);
  if (Number.isFinite(raw) && raw > 0) return Math.min(64, Math.floor(raw));
  return cfg.mode === 'self-hosted' ? 8 : 2;
}

function reservePublicSlot(kind, gapMs) {
  const now = Date.now();
  const at = Math.max(now, gate.next[kind] || 0);
  gate.next[kind] = at + gapMs;
  return at - now;
}

async function withPermit(limit, fn) {
  if (gate.active >= limit) {
    await new Promise((resolve) => gate.waiting.push(resolve));
  }
  gate.active += 1;
  try {
    return await fn();
  } finally {
    gate.active -= 1;
    const next = gate.waiting.shift();
    if (next) next();
  }
}

const LOCAL_CIRCUIT_OPEN_MS = 120 * 1000;
const HOST_CIRCUIT_OPEN_MS = 5 * 60 * 1000;
const PUBLIC_NOMINATIM = 'https://nominatim.openstreetmap.org';
const PUBLIC_PHOTON = 'https://photon.komoot.io';
const PUBLIC_QLEVER = 'https://qlever.cs.uni-freiburg.de/api/osm-planet';
const hostCircuitUntil = new Map();
const localCircuitUntil = new Map();
const localOfflineNotified = new Set();

function isHostCircuitOpen(host) {
  const until = hostCircuitUntil.get(host) || 0;
  if (until > Date.now()) return true;
  if (until) hostCircuitUntil.delete(host);
  return false;
}

function tripHostCircuit(host) {
  if (!host || isSelfHostedUrl(`http://${host}`)) return;
  hostCircuitUntil.set(host, Date.now() + HOST_CIRCUIT_OPEN_MS);
}

function isLocalCircuitOpen(host) {
  const until = localCircuitUntil.get(host) || 0;
  if (until > Date.now()) return true;
  if (until) localCircuitUntil.delete(host);
  return false;
}

function tripLocalCircuit(host) {
  if (!host) return;
  localCircuitUntil.set(host, Date.now() + LOCAL_CIRCUIT_OPEN_MS);
}

function notifyLocalOfflineOnce(host) {
  if (!host || localOfflineNotified.has(host)) return;
  localOfflineNotified.add(host);
  if (localOfflineNotified.size > 50) localOfflineNotified.clear();
  console.info(`[geo] Local Nominatim (${host}) not running — using offline gazetteer + public failover`);
}

async function geoFetch(url, options = {}) {
  const cfg = geoConfig();
  const kind = options.kind || 'generic';
  const isExternalPublic = !isSelfHostedUrl(url);
  let gapMs = 0;
  if (kind === 'nominatim' && (isExternalPublic || !cfg.selfHostedNominatim)) {
    gapMs = Math.max(1000, Number(process.env.NOMINATIM_PUBLIC_GAP_MS || 1100));
  } else if (kind === 'photon' && (isExternalPublic || !cfg.selfHostedPhoton)) {
    gapMs = 250;
  }
  if (gapMs > 0) {
    const wait = reservePublicSlot(kind, gapMs);
    if (wait > 0) await sleep(wait);
  }

  return withPermit(concurrencyLimit(cfg), async () => {
    const host = hostOf(url);
    const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
    const allowPublicSlowGeo = process.env.GEO_ALLOW_PUBLIC_FALLBACK === '1';
    if (isExternalPublic && (localOnly || (!allowPublicSlowGeo && !options.publicFallback))) {
      const skipped = new Error(`External geo host skipped in local-first mode (${host})`);
      skipped.code = 'GEO_LOCAL_FIRST_SKIP';
      throw skipped;
    }
    if (!isExternalPublic && isLocalCircuitOpen(host)) {
      const offline = new Error(`Local geo host unavailable (${host})`);
      offline.code = 'GEO_LOCAL_UNAVAILABLE';
      throw offline;
    }
    if (isExternalPublic && isHostCircuitOpen(host)) {
      const tripped = new Error(`External geo host circuit open (${host})`);
      tripped.code = 'GEO_CIRCUIT_OPEN';
      throw tripped;
    }
    const defaultTimeout = !isExternalPublic ? 2500 : 6000;
    const timeoutMs = Number(options.timeoutMs || defaultTimeout);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const external = options.signal;
    const onAbort = () => controller.abort();
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onAbort, { once: true });
    }
    const tag = options.tag || kind;
    try {
      const response = await fetch(url, {
        method: options.method || 'GET',
        body: options.body,
        headers: Object.assign({ 'User-Agent': geoUserAgent(cfg), Accept: 'application/json' }, options.headers || {}),
        signal: controller.signal
      });
      if (!response.ok) {
        if (isExternalPublic && (response.status === 429 || response.status >= 500)) {
          tripHostCircuit(host);
        }
        if (!options.quiet) warn(tag, 'HTTP ' + response.status + ' from ' + host);
        const err = new Error('HTTP ' + response.status + ' from ' + host);
        err.status = response.status;
        throw err;
      }
      return response;
    } catch (err) {
      if (isExternalPublic) {
        if (err && err.name === 'AbortError') {
          tripHostCircuit(host);
          if (!options.quiet) warn(tag, 'timeout after ' + timeoutMs + 'ms (' + host + ')');
        } else if (!err || !err.status) {
          tripHostCircuit(host);
          if (!options.quiet) warn(tag, ((err && err.message) || 'network failure') + ' (' + host + ')');
        }
      } else if (!err || !err.status) {
        tripLocalCircuit(host);
        err.code = err.code || 'GEO_LOCAL_UNAVAILABLE';
        if (host === '127.0.0.1:8089' || host === 'localhost:8089') {
          notifyLocalOfflineOnce(host);
        } else if (!options.quiet) {
          warn(tag, ((err && err.message) || 'network failure') + ' (' + host + ')');
        }
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (external) external.removeEventListener('abort', onAbort);
    }
  });
}

async function geoFetchJson(url, options = {}) {
  const response = await geoFetch(url, options);
  return response.json();
}

function geoUserAgent(cfg) {
  const base = 'LeadHarvestGeoEngine/3.0';
  const config = cfg || geoConfig();
  return config.contact ? base + ' (' + config.contact + ')' : base;
}

function buildSearchUrl(baseUrl, params) {
  const url = new URL(baseUrl + '/search');
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function nominatimSearchUrl(params) {
  const cfg = geoConfig();
  return buildSearchUrl(cfg.nominatim, params);
}

function photonFeaturesToNominatim(features, ccFilter = '') {
  const allowed = ccFilter
    ? new Set(String(ccFilter).split(',').map((c) => c.trim().toLowerCase()).filter(Boolean))
    : null;
  const rows = [];
  for (const f of Array.isArray(features) ? features : []) {
    const props = f.properties || {};
    const coords = f.geometry?.coordinates || [];
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const countryCode = String(props.countrycode || '').toLowerCase();
    if (allowed && allowed.size > 0 && countryCode && !allowed.has(countryCode)) continue;
    const ext = Array.isArray(props.extent) && props.extent.length === 4 ? props.extent.map(Number) : null;
    // Photon extent is [minLng, maxLat, maxLng, minLat]
    const boundingbox = ext && ext.every(Number.isFinite)
      ? [String(Math.min(ext[1], ext[3])), String(Math.max(ext[1], ext[3])), String(Math.min(ext[0], ext[2])), String(Math.max(ext[0], ext[2]))]
      : [String(lat - 0.045), String(lat + 0.045), String(lng - 0.045), String(lng + 0.045)];
    rows.push({
      osm_type: props.osm_type === 'R' ? 'relation' : props.osm_type === 'W' ? 'way' : 'node',
      osm_id: Number(props.osm_id || 0),
      type: props.osm_value || props.type || 'city',
      addresstype: props.type || props.osm_value || 'city',
      class: props.osm_key || 'place',
      name: props.name || props.city || '',
      lat: String(lat),
      lon: String(lng),
      importance: 0.55,
      boundingbox,
      address: {
        suburb: props.district || props.locality || '',
        city: props.city || '',
        town: props.type === 'town' ? props.name : '',
        village: props.type === 'village' ? props.name : '',
        county: props.county || props.district || '',
        state_district: props.county || props.district || '',
        state: props.state || '',
        country_code: countryCode
      }
    });
  }
  return rows;
}

async function nominatimSearch(params, options = {}) {
  const cfg = geoConfig();
  if (!cfg.nominatim) throw new Error('Nominatim endpoint disabled');
  const localTimeout = cfg.selfHostedNominatim ? Math.min(Number(options.timeoutMs || 2500), 2500) : (options.timeoutMs || 5000);
  try {
    const response = await geoFetch(buildSearchUrl(cfg.nominatim, params), {
      timeoutMs: localTimeout,
      kind: 'nominatim',
      tag: options.tag || 'nominatim',
      signal: options.signal,
      quiet: options.quiet
    });
    return response.json();
  } catch (err) {
    const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
    const canFailover = cfg.selfHostedNominatim && !localOnly && !options.disablePublicFallback &&
      (err?.code === 'GEO_LOCAL_UNAVAILABLE' || !err?.status);
    if (!canFailover) {
      if (err?.code === 'GEO_LOCAL_UNAVAILABLE' || err?.code === 'GEO_CIRCUIT_OPEN' || err?.code === 'GEO_LOCAL_FIRST_SKIP') {
        return [];
      }
      throw err;
    }

    // Failover 1: Public Photon (fast ~300ms, great for localities/towns across all countries)
    if (!options.requirePolygon && params?.q) {
      try {
        const pUrl = new URL(PUBLIC_PHOTON + '/api/');
        pUrl.searchParams.set('q', String(params.q));
        pUrl.searchParams.set('limit', String(params.limit || 6));
        const res = await geoFetch(pUrl.toString(), {
          timeoutMs: 2600,
          kind: 'photon',
          tag: 'photon-failover',
          signal: options.signal,
          publicFallback: true,
          quiet: true
        });
        const data = await res.json();
        const converted = photonFeaturesToNominatim(data?.features, params.countrycodes);
        if (converted.length > 0) return converted;
      } catch (_) {}
    }

    // Failover 2: Polite public Nominatim (1 req/s rate limit + 5m host circuit breaker)
    try {
      const response = await geoFetch(buildSearchUrl(PUBLIC_NOMINATIM, params), {
        timeoutMs: Math.max(4500, options.timeoutMs || 5000),
        kind: 'nominatim',
        tag: options.tag || 'nominatim-public',
        signal: options.signal,
        publicFallback: true,
        quiet: true
      });
      return await response.json();
    } catch (_) {
      // Failover 3: For boundary callers, Photon extent still beats empty when Nominatim public is busy
      if (options.requirePolygon && params?.q) {
        try {
          const pUrl = new URL(PUBLIC_PHOTON + '/api/');
          pUrl.searchParams.set('q', String(params.q));
          pUrl.searchParams.set('limit', String(params.limit || 6));
          const res = await geoFetch(pUrl.toString(), {
            timeoutMs: 2600,
            kind: 'photon',
            tag: 'photon-boundary',
            signal: options.signal,
            publicFallback: true,
            quiet: true
          });
          const data = await res.json();
          const converted = photonFeaturesToNominatim(data?.features, params.countrycodes);
          if (converted.length > 0) return converted;
        } catch (_) {}
      }
      return [];
    }
  }
}

function photonSearchUrl(query, limit = 6) {
  const cfg = geoConfig();
  if (!cfg.photon) return '';
  const url = new URL(cfg.photon + '/api/');
  url.searchParams.set('q', String(query || ''));
  url.searchParams.set('limit', String(limit));
  return url.toString();
}

async function photonSearch(query, options = {}) {
  const cfg = geoConfig();
  const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
  const endpoint = cfg.photon || (!localOnly ? PUBLIC_PHOTON : '');
  if (!endpoint) return { features: [] };
  const url = new URL(endpoint + '/api/');
  url.searchParams.set('q', String(query || ''));
  url.searchParams.set('limit', String(options.limit || 6));
  try {
    return await geoFetchJson(url.toString(), {
      timeoutMs: options.timeoutMs || 2500,
      kind: 'photon',
      tag: options.tag || 'photon',
      signal: options.signal,
      publicFallback: !localOnly,
      quiet: true
    });
  } catch (_) {
    return { features: [] };
  }
}

async function qleverQuery(sparql, options = {}) {
  const cfg = geoConfig();
  const rawEnv = String(process.env.QLEVER_URL || '').trim();
  const explicitOff = /^(off|none|disabled|false|0)$/i.test(rawEnv);
  const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
  const target = cfg.qlever || (!explicitOff && !localOnly && options.allowPublicDefault !== false ? PUBLIC_QLEVER : '');
  if (!target) throw new Error('QLever disabled (QLEVER_URL=off)');
  return geoFetchJson(target + '?query=' + encodeURIComponent(sparql), {
    timeoutMs: options.timeoutMs || 9000,
    kind: 'qlever',
    tag: options.tag || 'qlever',
    headers: { Accept: 'application/sparql-results+json' },
    signal: options.signal,
    publicFallback: !localOnly,
    quiet: options.quiet
  });
}

async function overpassQuery(ql, options = {}) {
  const cfg = geoConfig();
  const localOnly = process.env.GEO_LOCAL_ONLY === '1' || process.env.GEO_EXTERNAL_DISABLED === '1';
  let lastError = null;
  for (const base of cfg.overpass) {
    const url = base.includes('/api/interpreter') ? base : base + '/api/interpreter';
    try {
      const response = await geoFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(ql),
        timeoutMs: options.timeoutMs || 14000,
        kind: 'overpass',
        tag: options.tag || 'overpass',
        signal: options.signal,
        publicFallback: !localOnly,
        quiet: options.quiet
      });
      return await response.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('No Overpass endpoint configured');
}

function geoStatus() {
  const cfg = geoConfig();
  return {
    mode: cfg.mode,
    countries: cfg.countries,
    nominatim: { url: cfg.nominatim, selfHosted: cfg.selfHostedNominatim },
    photon: { url: cfg.photon || 'disabled', selfHosted: cfg.selfHostedPhoton, disabled: cfg.photonOff },
    qlever: { url: cfg.qlever || 'disabled', disabled: cfg.qleverOff },
    overpass: cfg.overpass,
    concurrency: concurrencyLimit(cfg)
  };
}

module.exports = {
  geoConfig,
  geoStatus,
  geoUserAgent,
  geoFetch,
  geoFetchJson,
  nominatimSearchUrl,
  nominatimSearch,
  photonSearchUrl,
  photonSearch,
  qleverQuery,
  overpassQuery,
  isSelfHostedUrl,
  parseCountries
};
