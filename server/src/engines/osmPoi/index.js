'use strict';

/**
 * server/src/engines/osmPoi/index.js
 * Zero-Cost Multi-Mirror OSM Commercial POI Harvester across Sovereign Countries.
 * Coalesces concurrent zone requests, enforces concurrency semaphore + 10-min cache,
 * and fails over seamlessly between QLever SPARQL and Overpass QL mirrors.
 */

const { normalizeLead } = require('../contract');
const { parsePhoneDetails } = require('../phoneUtils');
const { osmSemaphore } = require('../../services/concurrency');

const QLEVER_URL = 'https://qlever.cs.uni-freiburg.de/api/osm-planet';
const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];
const USER_AGENT = 'LeadHarvestPoiEngine/2.2 (local-workspace)';

const OSM_CACHE = new Map();
const IN_FLIGHT_OSM = new Map();
const OSM_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

let _qleverFailures = 0;
let _qleverCooldownUntil = 0;
let _overpassMirrorIdx = 0;

const SPECIALIZED_NON_K12_SCHOOL_RE = /\b(business|driving|culinary|acting|music|dance|art|flight|aviation|language|swim\w*|martial|karate|coding|law|medical|nursing|fashion|film|hotel\s*management)\s*(?:schools?|academ\w*|institutes?)\b/i;

const OSM_TAG_GROUPS = [
  { re: /plumb|pipe|sanit|bath|drain|borewell|water\s*tank|geyser|sewer|plombier|klempner/i, serviceClauses: [{ key: 'craft', tags: ['"plumber"', '"hvac"', '"heating_engineer"'] }], storeClauses: [{ key: 'shop', tags: ['"bathroom_furnishing"', '"hardware"', '"trade"', '"doityourself"'] }] },
  { re: /electr|wiring|inverter|switchboard|elektro|led\s*light|cable/i, serviceClauses: [{ key: 'craft', tags: ['"electrician"', '"electronics_repair"'] }], storeClauses: [{ key: 'shop', tags: ['"electrical"', '"lighting"', '"electronics"'] }] },
  { re: /hvac|air\s*cond|aircon|cooling|heating|solar|roof|waterproof|paint|carpent|mason|weld|contractor|builder|handwerk|couvreur|dachdecker/i, serviceClauses: [{ key: 'craft', tags: ['"hvac"', '"roofer"', '"carpenter"', '"painter"', '"builder"', '"metal_construction"', '"welder"', '"tiler"', '"floorer"'] }, { key: 'office', tags: ['"construction_company"', '"architect"'] }], storeClauses: [{ key: 'shop', tags: ['"doityourself"', '"hardware"', '"paint"', '"tiles"'] }] },
  { re: /invest|venture|capital|equity|fund|angel|seed|wealth|private\s*equity|asset\s*management/i, clauses: [{ key: 'office', tags: ['"financial"', '"financial_advisor"', '"investment"', '"company"'] }] },
  { re: /dental|dentist|orthodont|endodont|teeth|implant/i, clauses: [{ key: 'amenity', tags: ['"dentist"', '"clinic"'] }] },
  { re: /pharmac|chemist|medical\s*store|drugstore|apothek|medicine|surgical/i, clauses: [{ key: 'amenity', tags: ['"pharmacy"', '"chemist"'] }] },
  { re: /veterinar|\bvet\b|pet\s*clinic|pet\s*hospital|animal/i, clauses: [{ key: 'amenity', tags: ['"veterinary"'] }] },
  { re: /hospital|medical|clinic|health|cardiac|ortho|maternity|\beye\b|ophthalm|oncology|neuro|\bent\b|gastro|urology|trauma|pediatr|diagnostic|patholog|physio/i, clauses: [{ key: 'amenity', tags: ['"hospital"', '"clinic"', '"doctors"'] }] },
  { re: /school|college|universit|preschool|coach|academ/i, clauses: [{ key: 'amenity', tags: ['"school"', '"college"', '"university"', '"kindergarten"'] }] },
  { re: /hotel|resort|lodge|inn\b|hostel|motel|hospitality/i, clauses: [{ key: 'tourism', tags: ['"hotel"', '"guest_house"', '"motel"', '"hostel"', '"apartment"'] }] },
  { re: /restaurant|cafe|bakery|food|biryani|cater|sweet/i, clauses: [{ key: 'amenity', tags: ['"restaurant"', '"cafe"', '"fast_food"', '"bakery"'] }] },
  { re: /salon|spa|beauty|barber/i, clauses: [{ key: 'shop', tags: ['"hairdresser"', '"beauty"'] }] },
  { re: /auto|car|garage|repair|motor|tyre|tire|spare\s*part/i, serviceClauses: [{ key: 'shop', tags: ['"car_repair"'] }], storeClauses: [{ key: 'shop', tags: ['"car"', '"tyres"', '"car_parts"'] }] },
  { re: /gym|fitness|yoga|pilates|crossfit|sport/i, clauses: [{ key: 'leisure', tags: ['"fitness_centre"', '"sports_centre"'] }] },
  { re: /supermarket|retail|jewel|furniture|electronics|clothing|boutique|store|shop|mall|tile|marble|laptop|mobile\s*phone|mattress/i, clauses: [{ key: 'shop', tags: ['"supermarket"', '"department_store"', '"mall"', '"jewelry"', '"furniture"', '"electronics"', '"mobile_phone"', '"computer"', '"clothes"', '"hardware"'] }] },
  { re: /manufactur|factory|factories|industrial|wholesal|distribut|trader|steel|packaging/i, clauses: [{ key: 'shop', tags: ['"wholesale"', '"trade"'] }, { key: 'craft', tags: ['"metal_construction"'] }, { key: 'office', tags: ['"company"'] }] },
  { re: /lawyer|legal|attorney|advocate|accountant|tax|cpa|real\s*estate|property|software|it\s*service|logistics|packers|clean|pest/i, clauses: [{ key: 'office', tags: ['"lawyer"', '"accountant"', '"estate_agent"', '"it"', '"logistics"', '"company"'] }] },
  { re: /event|wedding|photo|banquet|florist/i, clauses: [{ key: 'amenity', tags: ['"events_venue"', '"conference_centre"'] }, { key: 'craft', tags: ['"photographer"', '"caterer"'] }, { key: 'shop', tags: ['"florist"'] }] }
];

function resolveOsmTagFilter(category, intentType = 'service') {
  const clean = String(category || '').toLowerCase();
  if (SPECIALIZED_NON_K12_SCHOOL_RE.test(clean)) {
    return /\b(business|law|medical|nursing|engineering|hotel\s*management)\b/i.test(clean)
      ? [{ key: 'amenity', tags: ['"college"', '"university"'] }]
      : [];
  }
  for (const grp of OSM_TAG_GROUPS) {
    if (grp.re.test(clean)) {
      if (grp.serviceClauses || grp.storeClauses) {
        return intentType === 'store'
          ? (grp.storeClauses || grp.serviceClauses)
          : (grp.serviceClauses || grp.storeClauses);
      }
      return grp.clauses;
    }
  }
  return intentType === 'store'
    ? [{ key: 'shop', tags: ['"supermarket"', '"department_store"', '"hardware"', '"electronics"', '"furniture"', '"trade"'] }]
    : [];
}

function parseWktPoint(wkt) {
  const m = String(wkt || '').match(/POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/i);
  return m ? { lng: Number(m[1]), lat: Number(m[2]) } : null;
}

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of OSM_CACHE.entries()) {
    if (now > v.expiresAt) OSM_CACHE.delete(k);
  }
  while (OSM_CACHE.size > MAX_CACHE_ENTRIES) {
    const oldestKey = OSM_CACHE.keys().next().value;
    if (!oldestKey) break;
    OSM_CACHE.delete(oldestKey);
  }
}

function shapeOsmRow({ name, lat, lng, rawPhoneField, street, website, email, tagVal, osmPhoto, city, country, zoneName, category }) {
  const rawPhone = String(rawPhoneField || '').split(/[;,]/)[0].trim();
  const phoneInfo = parsePhoneDetails(rawPhone, country);
  return normalizeLead({
    name,
    phone: phoneInfo.primary || rawPhone,
    mobilePhone: phoneInfo.mobile,
    landlinePhone: phoneInfo.landline,
    isMobile: phoneInfo.isMobile,
    isLandline: phoneInfo.isLandline,
    whatsappAvailable: Boolean(phoneInfo.whatsappLink),
    whatsappLink: phoneInfo.whatsappLink,
    email: String(email || '').trim().toLowerCase(),
    emails: email ? [String(email).trim().toLowerCase()] : [],
    website: String(website || '').trim(),
    photo: osmPhoto,
    photos: osmPhoto ? [osmPhoto] : [],
    address: street ? `${street}, ${city}` : `${zoneName || city}, ${city}`,
    locality: zoneName || city,
    city,
    country,
    lat,
    lng,
    category: String(tagVal || '').replace(/_/g, ' ').trim(),
    matchedSubcategory: String(category || '').trim(),
    source: 'openstreetmap_poi',
    verified: Boolean(phoneInfo.primary || website)
  }, 'openstreetmap_poi');
}

async function fetchQleverRows(clauses, box, signal) {
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = box;
  const unionBlock = clauses.map((c) => `{ ?osm osmkey:${c.key} ?tagVal . VALUES ?tagVal { ${c.tags.join(' ')} } }`).join(' UNION ');
  const sparql = `PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT DISTINCT ?name ?tagVal ?phone ?cphone ?cmobile ?website ?cwebsite ?email ?cemail ?street ?image ?wikimedia ?geom WHERE {
  ${unionBlock}
  ?osm osmkey:name ?name .
  ?osm geo:hasGeometry/geo:asWKT ?geom .
  OPTIONAL { ?osm osmkey:phone ?phone . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:phone> ?cphone . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:mobile> ?cmobile . }
  OPTIONAL { ?osm osmkey:website ?website . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:website> ?cwebsite . }
  OPTIONAL { ?osm osmkey:email ?email . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:contact:email> ?cemail . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:addr:street> ?street . }
  OPTIONAL { ?osm osmkey:image ?image . }
  OPTIONAL { ?osm <https://www.openstreetmap.org/wiki/Key:wikimedia_commons> ?wikimedia . }
  FILTER(geof:sfIntersects(?geom, "POLYGON((${w} ${s}, ${e} ${s}, ${e} ${n}, ${w} ${n}, ${w} ${s}))"^^geo:wktLiteral))
} LIMIT 800`;

  const timeoutSig = AbortSignal.timeout(15000);
  const res = await fetch(`${QLEVER_URL}?query=${encodeURIComponent(sparql)}`, {
    headers: { Accept: 'application/sparql-results+json', 'User-Agent': USER_AGENT },
    signal: signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig
  });
  if (!res.ok) throw new Error(`QLever HTTP ${res.status}`);
  const json = await res.json();
  return (json?.results?.bindings || []).map((row) => {
    const pt = parseWktPoint(row.geom?.value);
    let osmPhoto = String(row.image?.value || '').trim();
    const wikimedia = String(row.wikimedia?.value || '').trim();
    if (!osmPhoto && wikimedia) {
      const cleanWiki = wikimedia.replace(/^File:/i, '').trim();
      if (cleanWiki) osmPhoto = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(cleanWiki)}`;
    }
    return {
      name: String(row.name?.value || '').trim(),
      pt,
      rawPhoneField: row.cmobile?.value || row.phone?.value || row.cphone?.value || '',
      street: row.street?.value || '',
      website: row.website?.value || row.cwebsite?.value || '',
      email: row.email?.value || row.cemail?.value || '',
      tagVal: row.tagVal?.value || '',
      osmPhoto
    };
  });
}

async function fetchOverpassRows(clauses, box, signal) {
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = box;
  const parts = [];
  for (const c of clauses) {
    const cleanTags = c.tags.map((t) => t.replace(/^"|"$/g, '')).join('|');
    parts.push(`nwr["${c.key}"~"^(${cleanTags})$"]["name"](${s},${w},${n},${e});`);
  }
  const ql = `[out:json][timeout:14];(${parts.join('')});out center 600;`;
  for (let i = 0; i < OVERPASS_MIRRORS.length; i++) {
    if (signal?.aborted) return [];
    const mirrorUrl = OVERPASS_MIRRORS[(_overpassMirrorIdx + i) % OVERPASS_MIRRORS.length];
    try {
      const timeoutSig = AbortSignal.timeout(14000);
      const res = await fetch(mirrorUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': USER_AGENT },
        body: `data=${encodeURIComponent(ql)}`,
        signal: signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig
      });
      if (!res.ok) continue;
      const json = await res.json();
      _overpassMirrorIdx = (_overpassMirrorIdx + i + 1) % OVERPASS_MIRRORS.length;
      return (json?.elements || []).map((el) => {
        const tags = el.tags || {};
        const lat = Number(el.lat ?? el.center?.lat);
        const lng = Number(el.lon ?? el.center?.lon);
        return {
          name: String(tags.name || '').trim(),
          pt: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
          rawPhoneField: tags['contact:mobile'] || tags.phone || tags['contact:phone'] || '',
          street: tags['addr:street'] || '',
          website: tags.website || tags['contact:website'] || '',
          email: tags.email || tags['contact:email'] || '',
          tagVal: tags.amenity || tags.shop || tags.craft || tags.office || tags.tourism || tags.leisure || '',
          osmPhoto: String(tags.image || '').trim()
        };
      });
    } catch (_) {
      /* rotate to next Overpass mirror cleanly */
    }
  }
  return [];
}

async function queryOsmWithMirrors(clauses, box, city, signal) {
  return osmSemaphore.run(async () => {
    if (signal?.aborted) return [];
    const now = Date.now();
    if (now >= _qleverCooldownUntil) {
      try {
        const rows = await fetchQleverRows(clauses, box, signal);
        _qleverFailures = 0;
        return rows;
      } catch (err) {
        if (signal?.aborted) return [];
        _qleverFailures += 1;
        if (_qleverFailures >= 2) {
          _qleverCooldownUntil = Date.now() + 60 * 1000;
          console.warn(`[OSM POI] QLever paused 60s for ${city} (${err?.name || 'error'}) — failing over to Overpass mirrors.`);
        }
      }
    }
    return fetchOverpassRows(clauses, box, signal);
  });
}

async function scrapeOsmCommercialPois({
  category,
  city,
  country = 'IN',
  intentType = 'service',
  bounds,
  zone = null,
  onLead,
  signal
}) {
  if (signal?.aborted) return [];
  const clauses = resolveOsmTagFilter(category, intentType);
  const deltaDeg = Math.max(0.045, Math.min(0.09, (Number(zone?.radiusKm) || 4) / 111));
  const box = bounds || (zone ? {
    minLat: zone.lat - deltaDeg,
    maxLat: zone.lat + deltaDeg,
    minLng: zone.lng - deltaDeg,
    maxLng: zone.lng + deltaDeg
  } : null);
  if (!clauses?.length || !box) return [];

  // Snap bounding box to a ~11km grid cell so adjacent zone workers coalesce into a single query
  const gridBox = {
    minLat: Math.floor(box.minLat * 10) / 10,
    maxLat: Math.ceil(box.maxLat * 10) / 10,
    minLng: Math.floor(box.minLng * 10) / 10,
    maxLng: Math.ceil(box.maxLng * 10) / 10
  };
  const clauseSig = clauses.map((c) => `${c.key}:${c.tags.join(',')}`).join('|');
  const cacheKey = `${country}|${String(city || '').toLowerCase()}|${clauseSig}|${gridBox.minLat},${gridBox.minLng}`;

  pruneCache();
  let rawRows = OSM_CACHE.get(cacheKey)?.rows || null;
  if (!rawRows) {
    let flight = IN_FLIGHT_OSM.get(cacheKey);
    if (!flight) {
      flight = queryOsmWithMirrors(clauses, gridBox, city, signal).finally(() => IN_FLIGHT_OSM.delete(cacheKey));
      IN_FLIGHT_OSM.set(cacheKey, flight);
    }
    rawRows = await flight;
    if (Array.isArray(rawRows) && rawRows.length > 0) {
      OSM_CACHE.set(cacheKey, { rows: rawRows, expiresAt: Date.now() + OSM_CACHE_TTL_MS });
    }
  }

  const leads = [];
  for (const row of rawRows || []) {
    if (signal?.aborted) break;
    if (!row.name || !row.pt) continue;
    if (row.pt.lat < box.minLat || row.pt.lat > box.maxLat || row.pt.lng < box.minLng || row.pt.lng > box.maxLng) continue;

    const lead = shapeOsmRow({
      ...row,
      city,
      country,
      zoneName: zone?.name || city,
      category
    });
    leads.push(lead);
    if (typeof onLead === 'function') onLead(lead);
  }
  return leads;
}

function clearOsmCache() {
  OSM_CACHE.clear();
  IN_FLIGHT_OSM.clear();
  _qleverFailures = 0;
  _qleverCooldownUntil = 0;
}

module.exports = { scrapeOsmCommercialPois, resolveOsmTagFilter, clearOsmCache };
