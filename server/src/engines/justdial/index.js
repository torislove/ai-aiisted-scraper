'use strict';

/**
 * engines/justdial/index.js
 * Ultra-Fast Native HTTP JustDial Wave-1 + Wave-2 Directory Engine.
 * Direct mobile JSON API (m.justdial.com), zero Chromium overhead, ~0 MB extra RAM.
 * Extracts verified 10-digit mobile numbers, STD landlines, GPS coordinates, and ratings.
 */

const https = require('https');
const http = require('http');
const { normalizeLead } = require('../contract');
const { parsePhoneDetails } = require('../phoneUtils');
const { justdialSemaphore, sharedHttpsAgent, localHttpAgent } = require('../../services/concurrency');

const EMPTY_JD_CACHE = new Map(); // cacheKey -> expiresAt
const EMPTY_JD_TTL_MS = 90 * 1000;

// Regional towns and AP 2022 reorganized districts mapped to JustDial hub city slugs
const JD_PARENT_HUBS = {
  chilakaluripet: ['Palnadu', 'Narasaraopet', 'Guntur'],
  chilakaluripeta: ['Palnadu', 'Narasaraopet', 'Guntur'],
  sattenapalle: ['Palnadu', 'Narasaraopet', 'Guntur'],
  piduguralla: ['Palnadu', 'Narasaraopet', 'Guntur'],
  vinukonda: ['Palnadu', 'Narasaraopet', 'Guntur'],
  macherla: ['Palnadu', 'Narasaraopet', 'Guntur'],
  gurazala: ['Palnadu', 'Narasaraopet', 'Guntur'],
  narasaraopet: ['Palnadu', 'Guntur'],
  bapatla: ['Bapatla', 'Guntur'],
  chirala: ['Bapatla', 'Prakasam', 'Guntur'],
  repalle: ['Bapatla', 'Guntur'],
  addanki: ['Bapatla', 'Ongole'],
  tenali: ['Guntur'],
  mangalagiri: ['Guntur', 'Vijayawada'],
  ponnur: ['Guntur'],
  tadepalle: ['Vijayawada', 'Guntur'],
  gudivada: ['Krishna', 'Vijayawada'],
  machilipatnam: ['Krishna', 'Vijayawada'],
  nuzvid: ['Eluru', 'Vijayawada'],
  amalapuram: ['Konaseema', 'Rajahmundry', 'Kakinada'],
  bhimavaram: ['West Godavari', 'Eluru'],
  tanuku: ['West Godavari', 'Rajahmundry'],
  palakollu: ['West Godavari', 'Bhimavaram'],
  tadepalligudem: ['West Godavari', 'Eluru'],
  anakapalle: ['Anakapalli', 'Visakhapatnam'],
  narsipatnam: ['Anakapalli', 'Visakhapatnam'],
  srikalahasti: ['Tirupati', 'Chittoor'],
  gudur: ['Tirupati', 'Nellore'],
  madanapalle: ['Annamayya', 'Chittoor'],
  rayachoti: ['Annamayya', 'Kadapa'],
  proddatur: ['Kadapa'],
  nandyal: ['Nandyal', 'Kurnool'],
  hindupur: ['Sri Sathya Sai', 'Anantapur'],
  dharmavaram: ['Sri Sathya Sai', 'Anantapur'],
  parvathipuram: ['Parvathipuram Manyam', 'Vizianagaram'],
  bhadrachalam: ['Khammam'],
  palnadu: ['Narasaraopet', 'Guntur']
};

function resolveParentHubs(city, district = '') {
  const cleanCity = String(city || '').trim();
  const cityLow = cleanCity.toLowerCase();
  const cleanDistrict = String(district || '').replace(/\s+district$/i, '').trim();
  const hubs = [];
  if (cleanDistrict && cleanDistrict.toLowerCase() !== cityLow) hubs.push(cleanDistrict);
  for (const h of JD_PARENT_HUBS[cityLow] || []) {
    if (h && h.toLowerCase() !== cityLow && !hubs.some((x) => x.toLowerCase() === h.toLowerCase())) {
      hubs.push(h);
    }
  }
  return hubs.slice(0, 3);
}

const JD_KEYWORD_MODIFIERS = [
  [/\bpaint|enamel|distemper|waterproof|wall\s*putty/i, [
    'Paint Dealers', 'Paint Dealers-Asian Paints', 'Paint Dealers-Berger',
    'Paint Dealers-Nerolac', 'Paint Dealers-Shalimar', 'Paint Dealers-Dulux',
    'Paint Dealers-JSW', 'Paint Shops', 'Waterproofing Chemical Dealers'
  ]],
  [/\bhospital|medical\s*cent/i, [
    'Hospitals', 'Multi Speciality Hospitals', 'Private Hospitals', 'Clinics', 'Nursing Homes', 'Diagnostic Centres'
  ]],
  [/\bdentist|dental/i, ['Dentists', 'Dental Clinics', 'Dental Hospitals', 'Orthodontists']],
  [/\bpharmac|chemist/i, ['Chemists', 'Pharmacies', '24 Hours Chemists', 'Medical Stores']],
  [/\bhardware|plywood|timber|tile|sanitary/i, ['Hardware Shops', 'Plywood Dealers', 'Sanitaryware Dealers', 'Tile Dealers']],
  [/\belectrical|lighting/i, ['Electrical Shops', 'Electrical Goods Dealers', 'LED Light Dealers']],
  [/\brestaurant|dining|hotel/i, ['Restaurants', 'Family Restaurants', 'Pure Veg Restaurants', 'Biryani Restaurants']],
  [/\bsalon|beauty|parlou?r/i, ['Beauty Parlours', 'Unisex Salons', 'Hair Salons']]
];

function expandJdKeywords(category, subcategories = []) {
  const clean = String(category || '').trim();
  const low = clean.toLowerCase();
  const set = [clean];
  for (const sub of subcategories || []) {
    const s = String(sub || '').trim();
    if (s) set.push(s);
  }
  for (const [re, list] of JD_KEYWORD_MODIFIERS) {
    if (re.test(low)) set.push(...list);
  }
  return Array.from(new Set(set.filter(Boolean))).slice(0, 10);
}

const DEVICE_ID = '59e8afb06077a1793194377810Fgs4xk4vux6lnhiElsq4Bu33nFnp4E4wrACo';
const SUGGEST_URL = 'https://www.justdial.com/webmain/ftxt.php';
const RESULTS_URL = 'https://m.justdial.com/verticals/hotel/searchziva?source=2';

const BLOCKED_NUMBERS = new Set(['+919967462575', '+919925252525', '+918124222266', '+918888888888', '+919999999999', '+911141444444']);

function httpsPost(url, postBody, signal = null) {
  if (signal?.aborted) return Promise.resolve(null);
  return justdialSemaphore.run(() => new Promise((resolve) => {
    if (signal?.aborted) return resolve(null);
    let done = false;
    let onAbort = null;
    const finish = (val) => {
      if (done) return;
      done = true;
      if (signal && onAbort) {
        try { signal.removeEventListener('abort', onAbort); } catch (_) {}
      }
      resolve(val);
    };
    try {
      const u = new URL(url);
      const req = https.request({
        hostname: u.hostname,
        port: 443,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        agent: sharedHttpsAgent,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(postBody),
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
        },
        timeout: 6500
      }, (res) => {
        let d = '';
        res.on('data', chunk => { d += chunk; });
        res.on('end', () => {
          try {
            finish(JSON.parse(d));
          } catch (_) {
            finish(null);
          }
        });
      });
      onAbort = () => {
        try { req.destroy(); } catch (_) {}
        finish(null);
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      req.on('error', () => finish(null));
      req.on('timeout', () => { try { req.destroy(); } catch (_) {} finish(null); });
      req.write(postBody);
      req.end();
    } catch (_) {
      finish(null);
    }
  }));
}

function httpsGet(url) {
  return new Promise((resolve) => {
    try {
      const req = https.get(url, { agent: sharedHttpsAgent, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Referer': 'https://www.justdial.com/' }, timeout: 5500 }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        let d = '';
        res.on('data', chunk => { d += chunk; });
        res.on('end', () => { try { resolve(JSON.parse(d)); } catch (_) { resolve(null); } });
        res.on('error', () => resolve(null));
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
    } catch (_) { resolve(null); }
  });
}

const NCAT_CACHE = new Map();

async function lookupSingleNcatId(cleanCat, cleanCity) {
  const cacheKey = `${cleanCity.toLowerCase()}::${cleanCat.toLowerCase()}`;
  if (NCAT_CACHE.has(cacheKey)) return NCAT_CACHE.get(cacheKey);

  const params = new URLSearchParams({
    source: '77',
    wap: '77',
    version: '2.9',
    user: '1',
    search: cleanCat,
    city: cleanCity,
    deviceId: DEVICE_ID,
    freetext: '1',
    case: 'auto_search',
    format: '1'
  });

  const data = await httpsGet(`${SUGGEST_URL}?${params.toString()}`);
  if (!data || !Array.isArray(data.results)) {
    return null;
  }

  const valid = data.results.find(r => r && r.id && (r.type === 1 || r.ncatid));
  const resolved = valid ? Number(valid.id || valid.ncatid) : null;
  if (resolved) {
    if (NCAT_CACHE.size > 1500) NCAT_CACHE.clear();
    NCAT_CACHE.set(cacheKey, resolved);
  }
  return resolved;
}

async function lookupNcatId(category, city) {
  const cleanCat = String(category || '').replace(/\s+in\s+.*$/i, '').trim();
  const cleanCity = String(city || '').trim();
  if (!cleanCat || !cleanCity) return null;

  const direct = await lookupSingleNcatId(cleanCat, cleanCity);
  if (direct) return direct;

  // Compound phrase fallback ("Dentists & Dental Hospitals" -> "Dentists" / "Dental Hospitals", "Water Tank & Sump Cleaning" -> "Water Tank Cleaning")
  const parts = cleanCat.split(/\s*(?:&|\/|\band\b|,)\s*/i).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.toLowerCase() === cleanCat.toLowerCase()) continue;
    const hit = await lookupSingleNcatId(part, cleanCity);
    if (hit) return hit;
  }
  const headWords = cleanCat.split(/\s+/).filter((w) => w.length >= 4);
  if (headWords.length >= 2) {
    const shortHit = await lookupSingleNcatId(headWords.slice(0, 2).join(' '), cleanCity);
    if (shortHit) return shortHit;
  }
  return null;
}

async function prewarmNcatIds(categories = [], city = '') {
  const expanded = [];
  for (const c of categories) {
    const clean = String(c || '').trim();
    if (!clean) continue;
    expanded.push(clean);
    for (const part of clean.split(/\s*(?:&|\/|\band\b|,)\s*/i)) {
      if (part.trim()) expanded.push(part.trim());
    }
  }
  const unique = Array.from(new Set(expanded));
  await Promise.all(unique.map((cat) => lookupNcatId(cat, city).catch(() => null)));
}

function extractAllJdPhones(row) {
  const r23 = row[23] && typeof row[23] === 'object' ? row[23] : {};
  const r51 = row[51] && typeof row[51] === 'object' ? row[51] : {};
  const rawChunks = [row[15], r23.m, r23.t, r23.l, r51.contactdial, r51.contactdisplay]
    .filter(Boolean)
    .flatMap((v) => String(v).split(/[,\n;|/]+/));

  let mobile = '';
  let landline = '';
  let primary = '';
  let waLink = '';
  const allPhones = [];
  const seenDigits = new Set();

  for (const cand of rawChunks) {
    const clean = cand.replace(/^tel:/i, '').trim();
    if (!clean || clean.length < 7) continue;
    const info = parsePhoneDetails(clean, 'IN');
    if (BLOCKED_NUMBERS.has(info.mobile) || BLOCKED_NUMBERS.has(info.primary)) continue;
    const key = (info.mobile || info.primary || clean).replace(/\D/g, '').slice(-10);
    if (!key || seenDigits.has(key)) continue;
    seenDigits.add(key);

    if (info.primary) allPhones.push(info.primary);
    if (!primary && info.primary) primary = info.primary;
    if (info.isMobile && !mobile) {
      mobile = info.mobile || info.primary;
      primary = info.primary || info.mobile;
      waLink = info.whatsappLink;
    } else if (info.isLandline && !landline) {
      landline = info.landline || info.primary;
    }
  }
  return { primary, mobile, landline, waLink, allPhones };
}

function parseJustdialRow(row, city, category) {
  if (!Array.isArray(row) || row.length < 16) return null;
  const name = String(row[1] || '').trim();
  if (!name || name.length < 3 || /^(results|sponsored|top results)$/i.test(name)) return null;

  const { primary, mobile, landline, waLink, allPhones } = extractAllJdPhones(row);
  const address = String(row[3] || '').trim();
  const area = String(row[12] || '').trim();
  const pinMatch = (address + ' ' + area).match(/\b([1-9]\d{5})\b/);
  const pincode = pinMatch ? pinMatch[1] : '';

  const rawSite = [row[28], row[36], row[51]?.website, row[51]?.url].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/justdial\.com/i.test(u)) || '';

  return normalizeLead({
    name,
    phone: primary,
    mobilePhone: mobile,
    landlinePhone: landline,
    phones: allPhones,
    isMobile: Boolean(mobile),
    isLandline: Boolean(landline && !mobile),
    whatsappAvailable: Boolean(waLink || mobile),
    whatsappLink: waLink,
    website: rawSite,
    address: address ? `${address}, ${city}` : `${area}, ${city}`,
    locality: area || city,
    city: city,
    pincode,
    postalCode: pincode,
    country: 'IN',
    lat: Number(row[4]) || null,
    lng: Number(row[5]) || null,
    rating: Number(row[7]) || null,
    reviewsCount: Number(row[16] || row[20]) || null,
    photo: (typeof row[19] === 'string' && row[19].startsWith('http') ? row[19] : '')
      || (typeof row[18] === 'string' && row[18].startsWith('http') ? row[18] : '')
      || (row[51]?.thumbnail && typeof row[51].thumbnail === 'string' ? row[51].thumbnail : '') || '',
    logo: typeof row[19] === 'string' && row[19].startsWith('http') ? row[19] : '',
    photos: (typeof row[19] === 'string' && row[19].startsWith('http') ? [row[19]] : []),
    category: String(row[14] || '').trim(),
    matchedSubcategory: String(category || '').trim(),
    source: 'justdial_turbo',
    verified: Boolean(mobile || primary)
  }, 'justdial_turbo');
}

const JD_SIDECAR = new URL(process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003');
function fetchJustdialWebFallback({ category, city, maxPages = 3 }) {
  return new Promise((resolve) => {
    try {
      const data = JSON.stringify({ category, city, maxPages });
      const req = http.request({
        hostname: JD_SIDECAR.hostname,
        port: Number(JD_SIDECAR.port) || 5003,
        path: '/scrape/justdial',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
        timeout: 12000
      }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => { try { resolve(JSON.parse(body)?.leads || []); } catch (_) { resolve([]); } });
      });
      req.on('error', () => resolve([]));
      req.on('timeout', () => { req.destroy(); resolve([]); });
      req.write(data);
      req.end();
    } catch (_) { resolve([]); }
  });
}

async function lookupBusinessInJustdial(name, area = '', city = '') {
  if (!name || !city) return null;
  const cleanName = String(name).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const body = `action=result&ncatid=&ccode=in&searchcity=${encodeURIComponent(city)}&search=${encodeURIComponent(cleanName)}&source=2&pn=1`;
  const data = await httpsPost(RESULTS_URL, body);
  const rows = data?.getResultData?.results?.data || [];
  const normTarget = cleanName.toLowerCase();
  const firstWord = normTarget.split(/\s+/).find((w) => w.length >= 3) || normTarget;
  for (const row of rows.slice(0, 4)) {
    const rName = String(row?.[1] || '').toLowerCase();
    if (!rName.includes(firstWord)) continue;
    const { primary, mobile, landline, waLink } = extractAllJdPhones(row);
    if (mobile || landline || primary) {
      return {
        name: String(row?.[1] || '').trim(),
        phone: primary || mobile || landline,
        mobilePhone: mobile || '',
        landlinePhone: landline || '',
        whatsappLink: waLink || '',
        rating: Number(row[7]) || null,
        reviewsCount: Number(row[16] || row[20]) || null
      };
    }
  }
  return null;
}

function parseJustdialSsrHtml(html) {
  try {
    const m = String(html || '').match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return [];
    const nd = JSON.parse(m[1]);
    return nd?.props?.pageProps?.listData?.results?.data || [];
  } catch (_) {
    return [];
  }
}

async function fetchJustdialSsrViaExtension({ url, ownerUserId, zoneName = '' }) {
  const pilot = String(process.env.SCRAPER_EXT_RELAY_PILOT || '').toLowerCase();
  if (['0', 'false', 'off'].includes(pilot)) return [];
  if (!url || !ownerUserId) return [];
  try {
    const { dispatchBlindTicket } = require('../../routes/extensionRoutes');
    const result = await dispatchBlindTicket({
      targetUrl: url,
      mode: 'fetch',
      userId: ownerUserId,
      businessName: `JustDial ${zoneName || 'SSR'}`.slice(0, 80),
      timeoutMs: 6000,
      edition: 'client'
    });
    if (!result?.ok) return [];
    return parseJustdialSsrHtml(String(result.rawBody || ''));
  } catch (_) {
    return [];
  }
}

async function fetchJustdialDesktopSsrRows({ category, city, zoneName = '', ncatid, ownerUserId = '' }) {
  if (!ncatid || !city) return [];
  const toSlug = (s) => String(s || '').trim().replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const citySlug = toSlug(city);
  const catSlug = toSlug(category || 'Services');
  const areaSlug = toSlug(zoneName);
  const urlPath = areaSlug && areaSlug.toLowerCase() !== citySlug.toLowerCase()
    ? `https://www.justdial.com/${citySlug}/${catSlug}-in-${areaSlug}/nct-${ncatid}`
    : `https://www.justdial.com/${citySlug}/${catSlug}/nct-${ncatid}`;

  const rows = await justdialSemaphore.run(() => new Promise((resolve) => {
    try {
      const payload = JSON.stringify({ url: urlPath, timeout: 6 });
      const req = http.request({
        hostname: JD_SIDECAR.hostname,
        port: Number(JD_SIDECAR.port) || 5003,
        path: '/fetch',
        method: 'POST',
        agent: localHttpAgent,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        timeout: 7500
      }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            resolve(parseJustdialSsrHtml(parsed?.text || parsed?.html || ''));
          } catch (_) {
            resolve([]);
          }
        });
      });
      req.on('error', () => resolve([]));
      req.on('timeout', () => { req.destroy(); resolve([]); });
      req.write(payload);
      req.end();
    } catch (_) {
      resolve([]);
    }
  }));

  if (rows.length > 0) return rows;
  return fetchJustdialSsrViaExtension({ url: urlPath, ownerUserId, zoneName });
}

async function scrapeJustdialTurbo({ category, city, district = '', subcategories = [], zones = [], onLead, signal, ownerUserId = '' }) {
  if (signal?.aborted) return { success: false, leads: [] };

  const keywords = expandJdKeywords(category, subcategories);
  const hubs = resolveParentHubs(city, district);
  const ncatid = (await lookupNcatId(category, city)) || (hubs[0] ? await lookupNcatId(category, hubs[0]) : null);

  const seenKeys = new Set();
  const leads = [];

  const refZone = (Array.isArray(zones) && zones.find((z) => Number.isFinite(Number(z?.lat)) && Number.isFinite(Number(z?.lng)))) || null;
  const refLat = refZone ? Number(refZone.lat) : null;
  const refLng = refZone ? Number(refZone.lng) : null;
  const hasRefCoords = Number.isFinite(refLat) && Number.isFinite(refLng) && (refLat !== 0 || refLng !== 0);
  const geoSuffix = hasRefCoords ? `&lat=${refLat}&lng=${refLng}&long=${refLng}&median_latitude=${refLat}&median_longitude=${refLng}` : '';

  const withinRegionalRadius = (lat, lng) => {
    if (!hasRefCoords || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return true;
    const dLat = (lat - refLat) * 111;
    const dLng = (lng - refLng) * 111 * Math.cos((refLat * Math.PI) / 180);
    return Math.hypot(dLat, dLng) <= 95;
  };

  const ingestRows = (rows, catLabel = category) => {
    let added = 0;
    for (const row of rows || []) {
      if (signal?.aborted) break;
      const lead = parseJustdialRow(row, city, catLabel);
      if (!lead || !withinRegionalRadius(lead.lat, lead.lng)) continue;
      const key = `${lead.name.toLowerCase()}_${(lead.mobilePhone || lead.phone || '').replace(/\D/g, '')}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      added++;
      leads.push(lead);
      if (typeof onLead === 'function') onLead(lead);
    }
    return added;
  };

  const townAreaEnc = encodeURIComponent(city);

  // Wave 1: City-wide burst with ncatid (stops cleanly once JustDial starts repeating page 1)
  if (ncatid) {
    for (let pn = 1; pn <= 12; pn += 4) {
      if (signal?.aborted) break;
      let newInBatch = 0;
      await Promise.all([pn, pn + 1, pn + 2, pn + 3].map(async (pageNo) => {
        if (signal?.aborted || pageNo > 12) return;
        const body = `action=result&ncatid=${ncatid}&ccode=in&searchcity=${encodeURIComponent(city)}${geoSuffix}&source=2&pn=${pageNo}`;
        const data = await httpsPost(RESULTS_URL, body, signal);
        newInBatch += ingestRows(data?.getResultData?.results?.data || [], category);
      }));
      if (newInBatch === 0) break;
    }
  }

  // Wave 1a: Parent-district hub queries (e.g. Palnadu/Narasaraopet -> areaname=Chilakaluripet) + all free-text brand/niche variants
  if (hubs.length > 0 && ncatid && !signal?.aborted) {
    await Promise.all(hubs.slice(0, 2).map(async (pHub) => {
      const pBody = `action=result&ncatid=${ncatid}&ccode=in&searchcity=${encodeURIComponent(pHub)}&areaname=${townAreaEnc}&area=${townAreaEnc}${geoSuffix}&source=2&pn=1`;
      const pData = await httpsPost(RESULTS_URL, pBody, signal);
      ingestRows(pData?.getResultData?.results?.data || [], category);
    }));
  }

  // Free-text queries MUST pass ncatid='' so JustDial honors brand/sub-niche terms (e.g. Paint Dealers-Shalimar, Asian Paints, Berger, Nerolac)
  const ftPairs = [];
  for (const kw of keywords) {
    ftPairs.push({ searchCity: city, area: '', kw });
    if (hubs[0]) ftPairs.push({ searchCity: hubs[0], area: city, kw });
  }
  for (let i = 0; i < ftPairs.length; i += 4) {
    if (signal?.aborted) break;
    await Promise.all(ftPairs.slice(i, i + 4).map(async ({ searchCity, area, kw }) => {
      if (signal?.aborted) return;
      const areaPart = area ? `&areaname=${encodeURIComponent(area)}&area=${encodeURIComponent(area)}` : '';
      const ftBody = `action=result&ncatid=&ccode=in&searchcity=${encodeURIComponent(searchCity)}${areaPart}&search=${encodeURIComponent(kw)}${geoSuffix}&source=2&pn=1`;
      const ftData = await httpsPost(RESULTS_URL, ftBody, signal);
      ingestRows(ftData?.getResultData?.results?.data || [], kw);
    }));
  }

  // Wave 1a-Z: Top nook-and-corner zone area re-rankings (surfaces neighborhood shops outside city-center top 10)
  if (!signal?.aborted && Array.isArray(zones) && zones.length > 0) {
    const activeHub = hubs[0] || city;
    await Promise.all(zones.slice(0, 6).map(async (z) => {
      if (signal?.aborted || !z?.name) return;
      const zLat = Number(z.lat);
      const zLng = Number(z.lng);
      const zGeo = Number.isFinite(zLat) && Number.isFinite(zLng)
        ? `&lat=${zLat}&lng=${zLng}&long=${zLng}&median_latitude=${zLat}&median_longitude=${zLng}`
        : geoSuffix;
      const zEnc = encodeURIComponent(z.name);
      const body = ncatid
        ? `action=result&ncatid=${ncatid}&ccode=in&searchcity=${encodeURIComponent(activeHub)}&areaname=${zEnc}&area=${zEnc}${zGeo}&source=2&pn=1`
        : `action=result&ncatid=&ccode=in&searchcity=${encodeURIComponent(activeHub)}&areaname=${zEnc}&area=${zEnc}&search=${encodeURIComponent(keywords[0])}${zGeo}&source=2&pn=1`;
      const zData = await httpsPost(RESULTS_URL, body, signal);
      ingestRows(zData?.getResultData?.results?.data || [], keywords[0]);
    }));
  }

  // Wave 1b: Desktop SSR city page booster & TLS fallback
  if (!signal?.aborted) {
    if (ncatid) {
      const ssrRows = await fetchJustdialDesktopSsrRows({ category, city, ncatid, ownerUserId });
      ingestRows(ssrRows, category);
    }
    if (leads.length < 5) {
      const fallbackRows = await fetchJustdialWebFallback({ category, city, maxPages: 3 });
      for (const r of fallbackRows) {
        const l = normalizeLead(r, 'justdial_tls');
        if (!l || !withinRegionalRadius(l.lat, l.lng)) continue;
        const key = `${l.name.toLowerCase()}_${(l.mobilePhone || l.phone || '').replace(/\D/g, '')}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          leads.push(l);
          if (typeof onLead === 'function') onLead(l);
        }
      }
    }
  }

  return { success: leads.length > 0, count: leads.length, leads };
}

async function scrapeJustdialSingleZone({ category, city = '', district = '', zoneName = '', zone = null, zoneIndex = 0, subcategories = [], onLead, signal, ownerUserId = '' }) {
  if (signal?.aborted) return [];
  const baseKeywords = expandJdKeywords(category, subcategories);
  const queries = Array.from(new Set([category, ...baseKeywords].map((s) => String(s || '').trim()).filter(Boolean))).slice(0, 4);
  const hubs = resolveParentHubs(city, district);
  await prewarmNcatIds(queries.slice(0, 2), city);

  const lat = Number(zone?.lat);
  const lng = Number(zone?.lng);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
  const geoSuffix = hasCoords ? `&lat=${lat}&lng=${lng}&long=${lng}&median_latitude=${lat}&median_longitude=${lng}` : '';

  const withinZoneRadius = (rLat, rLng) => {
    if (!hasCoords || !Number.isFinite(rLat) || !Number.isFinite(rLng) || (rLat === 0 && rLng === 0)) return true;
    const dLat = (rLat - lat) * 111;
    const dLng = (rLng - lng) * 111 * Math.cos((lat * Math.PI) / 180);
    return Math.hypot(dLat, dLng) <= 95;
  };

  const leads = [];
  const seen = new Set();
  const seenNcats = new Set();
  const seenFt = new Set();

  const emitRow = (row, cat) => {
    const lead = parseJustdialRow(row, city, cat);
    if (!lead || !withinZoneRadius(lead.lat, lead.lng)) return false;
    const key = `${lead.name.toLowerCase()}_${(lead.mobilePhone || lead.phone || '').replace(/\D/g, '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    leads.push(lead);
    if (typeof onLead === 'function') onLead(lead);
    return true;
  };

  const zoneEnc = encodeURIComponent(zoneName);
  const cityEnc = encodeURIComponent(city);

  // Sweep lean per-zone queries (primary ncatid + top 3 free-text sub-queries) against town and primary district hub
  for (let i = 0; i < queries.length; i += 2) {
    if (signal?.aborted) break;
    const batch = queries.slice(i, i + 2);
    await Promise.all(
      batch.map(async (cat, bIdx) => {
        if (signal?.aborted) return;
        const resolvedNcat = (await lookupNcatId(cat, city)) || (hubs[0] ? await lookupNcatId(cat, hubs[0]) : null);
        const useNcat = resolvedNcat && !seenNcats.has(resolvedNcat) ? resolvedNcat : null;
        if (useNcat) seenNcats.add(useNcat);
        const ftKey = cat.toLowerCase();
        if (!useNcat && seenFt.has(ftKey)) return;
        if (!useNcat) seenFt.add(ftKey);

        const dedupeTag = useNcat ? `ncat:${useNcat}` : `ft:${ftKey}`;
        const emptyKey = `${city.toLowerCase()}::${zoneName.toLowerCase()}::${dedupeTag}`;
        if ((EMPTY_JD_CACHE.get(emptyKey) || 0) > Date.now()) return;

        if (i === 0 && bIdx === 0 && zoneIndex < 3 && useNcat && zoneName) {
          const ssrRows = await fetchJustdialDesktopSsrRows({ category: cat, city, zoneName, ncatid: useNcat, ownerUserId });
          for (const row of ssrRows) emitRow(row, cat);
        }

        const maxPages = useNcat ? 2 : 1;
        let totalCatRows = 0;
        let lastPageSig = '';
        for (let pn = 1; pn <= maxPages; pn++) {
          if (signal?.aborted) break;
          const body = useNcat
            ? `action=result&ncatid=${useNcat}&ccode=in&searchcity=${cityEnc}&areaname=${zoneEnc}&area=${zoneEnc}${geoSuffix}&source=2&pn=${pn}`
            : `action=result&ncatid=&ccode=in&searchcity=${cityEnc}&areaname=${zoneEnc}&area=${zoneEnc}&search=${encodeURIComponent(cat)}${geoSuffix}&source=2&pn=${pn}`;
          const data = await httpsPost(RESULTS_URL, body, signal);
          const rows = data?.getResultData?.results?.data || [];
          const pageSig = rows.slice(0, 3).map((r) => String(r?.[1] || '')).join('|');
          if (pn > 1 && pageSig && pageSig === lastPageSig) break;
          if (pn === 1 && pageSig) lastPageSig = pageSig;
          let addedThisPage = 0;
          for (const row of rows) {
            totalCatRows++;
            if (emitRow(row, cat)) addedThisPage++;
          }
          if (pn === 1 && hubs[0] && (rows.length === 0 || !useNcat)) {
            const pHub = hubs[0];
            const ar = zoneName || city;
            const arEnc = encodeURIComponent(ar);
            const pBody = useNcat && rows.length === 0
              ? `action=result&ncatid=${useNcat}&ccode=in&searchcity=${encodeURIComponent(pHub)}&areaname=${arEnc}&area=${arEnc}${geoSuffix}&source=2&pn=1`
              : `action=result&ncatid=&ccode=in&searchcity=${encodeURIComponent(pHub)}&areaname=${arEnc}&area=${arEnc}&search=${encodeURIComponent(cat)}${geoSuffix}&source=2&pn=1`;
            const pData = await httpsPost(RESULTS_URL, pBody, signal);
            for (const row of (pData?.getResultData?.results?.data || [])) {
              totalCatRows++;
              if (emitRow(row, cat)) addedThisPage++;
            }
          }
          if (rows.length === 0 || addedThisPage === 0) break;
        }
        if (totalCatRows === 0) EMPTY_JD_CACHE.set(emptyKey, Date.now() + EMPTY_JD_TTL_MS);
      })
    );
  }
  return leads;
}

module.exports = {
  scrapeJustdialTurbo,
  scrapeJustdialSingleZone,
  lookupNcatId,
  prewarmNcatIds,
  lookupBusinessInJustdial,
  parseJustdialRow,
  fetchJustdialDesktopSsrRows,
  expandJdKeywords,
  resolveParentHubs
};
