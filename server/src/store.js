'use strict';

/**
 * src/store.js
 * In-memory vendor database with multi-key deduplication (placeId, verified mobile,
 * normalized name+city) and atomic journal persistence + compaction.
 */

const fs = require('fs');
const path = require('path');
const { isUnsafeLeadOrUrl, isValidBusinessEmail, isSharedDirectoryHost, getRegistrableDomain, sanitizeSocialUrl } = require('./taxonomy/safetyFilter');
const { haversineKm } = require('./geo/osmPolygon');
const { isDummyPhoneDigits, isTollFreeNumber, isVirtualProxyInPhone, isCoordinateLikePhone, parsePhoneDetails, BLACKLISTED_PHONES } = require('./engines/phoneUtils');
const { trustRank, tokenSetRatio, extractBrandCore, computeQualityScore, computeRelevanceScore, dedupeByCompanyDomain, applyUniversalFilters } = require('./services/goldenMerger');
const { parseAddress } = require('./services/addressParser');
const { sanitizeCsvCell } = require('./middleware/security');
const { createAdminVaultSync } = require('./services/adminVaultSync');
const { createColdStore } = require('./coldStore');

const SANDBOX_SLUG = String(process.env.SANDBOX_USER_ID || '').replace(/[^a-zA-Z0-9_-]/g, '');
const DB_DIR = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, SANDBOX_SLUG || 'default', 'db')
  : path.resolve(__dirname, '../db');
const JOURNAL_FILE = path.join(DB_DIR, 'vendors_journal.jsonl');
const coldStore = createColdStore(DB_DIR);

const leadsById = new Map();       // LRU-ordered hot lead.id -> lead (overflow spills to SQLite coldStore)
const dedupeIndex = new Map();     // secondary dedupe key -> canonical lead.id
const geoBuckets = new Map();      // lat/lng spatial grid -> Set of lead.id (~550m cells)
const cityIndex = new Map();       // normalized city -> Set of canonical lead.id
const sessionLeadsMap = new Map(); // sessionId -> Set of canonical lead.id
const activeSessionIds = new Set();// live sweep sessionIds protected from premature LRU eviction
const changeListeners = new Set();

function getMaxHotLeads() {
  const envCap = Number(process.env.STORE_MAX_HOT_LEADS || 0);
  if (Number.isFinite(envCap) && envCap >= 20) return Math.floor(envCap);
  const memMb = Number(process.env.MEMORY_LIMIT_MB || 0);
  if (memMb > 0 && memMb <= 820) return 200;
  if (memMb > 0 && memMb <= 1600) return 800;
  if (process.env.LOCAL_TURBO_RAM === '1' && !process.env.RAILWAY_ENVIRONMENT && process.env.NODE_ENV !== 'production') {
    return Number(process.env.LOCAL_TURBO_HEAP_MB || 6144) >= 8192 ? 30000 : 10000;
  }
  return 1500;
}

function setHotLead(lead) {
  if (!lead || !lead.id) return;
  leadsById.delete(lead.id);
  leadsById.set(lead.id, lead);
}

function getLeadRaw(id, { promote = false } = {}) {
  if (!id) return null;
  const sid = String(id);
  const hot = leadsById.get(sid);
  if (hot) return hot;
  const cold = coldStore.getById(sid);
  if (cold && promote) setHotLead(cold);
  return cold || null;
}

function leadIsInActiveSession(lead) {
  if (!lead || activeSessionIds.size === 0) return false;
  if (lead.sessionId && activeSessionIds.has(lead.sessionId)) return true;
  if (Array.isArray(lead.sessionIds)) {
    for (const sid of lead.sessionIds) {
      if (activeSessionIds.has(sid)) return true;
    }
  }
  return false;
}

function evictOverflowLeads(targetCapOverride = null) {
  if (!coldStore.isAvailable()) return 0;
  const maxHot = targetCapOverride > 0 ? Math.min(getMaxHotLeads(), targetCapOverride) : getMaxHotLeads();
  if (leadsById.size <= maxHot) return 0;

  const targetEvict = targetCapOverride > 0
    ? (leadsById.size - maxHot)
    : Math.max(100, (leadsById.size - maxHot) + Math.min(200, Math.floor(maxHot * 0.15)));
  const candidates = [];

  // Pass 1: evict cold leads from inactive/completed sessions first (oldest MRU order)
  for (const [id, lead] of leadsById.entries()) {
    if (candidates.length >= targetEvict) break;
    if (!leadIsInActiveSession(lead)) candidates.push(lead);
  }
  // Pass 2: if a single giant sweep exceeds hardCeiling, spill oldest entries to SQLite too
  const memMb = Number(process.env.MEMORY_LIMIT_MB || 0);
  const hardCeiling = (memMb > 0 && memMb <= 820) ? maxHot : Math.ceil(maxHot * 1.15);
  if (leadsById.size - candidates.length > hardCeiling) {
    const extraNeed = (leadsById.size - candidates.length) - maxHot;
    let added = 0;
    for (const [id, lead] of leadsById.entries()) {
      if (added >= extraNeed) break;
      if (leadIsInActiveSession(lead)) {
        candidates.push(lead);
        added++;
      }
    }
  }

  if (candidates.length === 0) return 0;
  const saved = coldStore.upsertMany(candidates, getAllDedupeKeys);
  if (saved > 0) {
    for (const lead of candidates) {
      leadsById.delete(lead.id);
    }
  }
  return saved;
}

function markSessionActive(sessionId, active = true) {
  if (!sessionId) return;
  if (active) {
    activeSessionIds.add(sessionId);
  } else {
    activeSessionIds.delete(sessionId);
    evictOverflowLeads();
  }
}

function forEachLead(cb) {
  const seen = new Set();
  for (const lead of leadsById.values()) {
    if (!lead || !lead.id || seen.has(lead.id)) continue;
    seen.add(lead.id);
    cb(lead);
  }
  for (const cold of coldStore.iterateAll()) {
    if (!cold || !cold.id || seen.has(cold.id)) continue;
    seen.add(cold.id);
    cb(cold);
  }
}

function* iterateAllVendorsBatched(batchSize = 50) {
  const size = Math.max(1, Math.min(100, Number(batchSize) || 50));
  const seen = new Set();
  let batch = [];
  for (const lead of leadsById.values()) {
    if (!lead || !lead.id || seen.has(lead.id)) continue;
    seen.add(lead.id);
    batch.push(lead);
    if (batch.length >= size) {
      yield batch;
      batch = [];
    }
  }
  for (const cold of coldStore.iterateAll()) {
    if (!cold || !cold.id || seen.has(cold.id)) continue;
    seen.add(cold.id);
    batch.push(cold);
    if (batch.length >= size) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length > 0) yield batch;
}

const GENERIC_CATEGORY_NAMES = new Set([
  'plumber', 'plumbers', 'plumbing', 'hospital', 'hospitals', 'clinic', 'clinics',
  'doctor', 'doctors', 'dentist', 'dentists', 'dental clinic', 'pharmacy', 'chemist',
  'restaurant', 'hotel', 'lawyer', 'advocate', 'electrician', 'contractor', 'salon',
  'unknown business', 'business establishment'
]);

function registerChangeListener(fn) {
  if (typeof fn === 'function') changeListeners.add(fn);
}

function notifyChange(sessionIds = []) {
  for (const fn of changeListeners) {
    try { fn(sessionIds); } catch (_) { }
  }
}

function normalizeNameStem(name) {
  const clean = String(name || '')
    .toLowerCase()
    .replace(/\b(?:Opp\.?|Opposite|Near|Beside|Behind|In\s+Front\s+Of)\b[\s\S]*$/i, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
  if (clean.length > 4 && clean.endsWith('s') && !clean.endsWith('ss')) {
    return clean.slice(0, -1).slice(0, 36);
  }
  return clean.slice(0, 36);
}

function lastDigits(raw, minLen = 8) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length < minLen) return '';
  return d.slice(-10);
}

function geoBucketKey(lat, lng) {
  return `${Math.round(lat * 200)}_${Math.round(lng * 200)}`;
}

function indexGeoBucket(lead) {
  const lat = Number(lead?.lat);
  const lng = Number(lead?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
  const k = geoBucketKey(lat, lng);
  if (!geoBuckets.has(k)) geoBuckets.set(k, new Set());
  geoBuckets.get(k).add(lead.id);
}

function getAllDedupeKeys(lead) {
  if (!lead) return [];
  const keys = [];
  const pid = String(lead.placeId || lead.place_id || '').trim();
  if (pid) keys.push(`place:${pid}`);

  const mob10 = lastDigits(lead.mobilePhone, 10);
  if (mob10 && !isDummyPhoneDigits(mob10) && !isTollFreeNumber(mob10)) keys.push(`mob:${mob10}`);

  const ph10 = lastDigits(lead.phone, 8);
  const ll10 = lastDigits(lead.landlinePhone, 8);
  const nameStem = normalizeNameStem(lead.name || lead.title || '');
  if (nameStem && ph10) keys.push(`np:${nameStem}_${ph10}`);

  const allPh = new Set([mob10, ph10, ll10, ...(Array.isArray(lead.phones) ? lead.phones.map((p) => lastDigits(p, 8)) : [])].filter(Boolean));
  for (const d of allPh) keys.push(`ph:${d}`);

  // Pass 2b: Root domain dedupe ONLY for official websites (never Facebook/Justdial/Yell aggregators)
  const dom = lead.website && !isSharedDirectoryHost(lead.website) ? getRegistrableDomain(lead.website) : '';
  if (dom) keys.push(`dom:${dom}`);
  if (nameStem && dom) keys.push(`wn:${dom}_${nameStem}`);

  // Pass 2c: Non-generic Name Stem + City (enables merging coordinate-free directory leads)
  const city = String(lead.city || '').trim().toLowerCase();
  if (nameStem && nameStem.length >= 5 && city && !isGenericBusinessName(lead.name)) {
    keys.push(`nc:${nameStem}_${city}`);
  }

  // Pass 2d: Brand Core + City Entity Key
  const brandCore = extractBrandCore(lead.name || lead.title || '', city);
  if (brandCore && brandCore.length >= 3 && city && !isGenericBusinessName(lead.name)) {
    keys.push(`bc:${brandCore}_${city}`);
  }

  return keys;
}

function indexLeadKeys(lead) {
  if (!lead || !lead.id) return;
  for (const k of getAllDedupeKeys(lead)) {
    dedupeIndex.set(k, lead.id);
  }
  const cityKey = String(lead.city || '').trim().toLowerCase();
  if (cityKey) {
    if (!cityIndex.has(cityKey)) cityIndex.set(cityKey, new Set());
    cityIndex.get(cityKey).add(lead.id);
  }
  indexGeoBucket(lead);
  lead.qualityScore = computeQualityScore(lead);
  if (lead.query || lead.searchCategory) {
    lead.relevanceScore = computeRelevanceScore(lead);
  }
}

function findExistingLead(lead) {
  // Pass 1: Hard ID Match (placeId)
  const pid = String(lead.placeId || lead.place_id || '').trim();
  if (pid && dedupeIndex.has(`place:${pid}`)) {
    const found = getLeadRaw(dedupeIndex.get(`place:${pid}`), { promote: true });
    if (found) return found;
  }

  // Pass 2: Strong Contact Match (E.164 Phone/STD OR non-directory Root Domain across OSM + Maps)
  const mob10 = lastDigits(lead.mobilePhone, 10) || (lead.isMobile ? lastDigits(lead.phone, 10) : '');
  if (mob10 && !isDummyPhoneDigits(mob10) && !isTollFreeNumber(mob10) && dedupeIndex.has(`mob:${mob10}`)) {
    const found = getLeadRaw(dedupeIndex.get(`mob:${mob10}`), { promote: false });
    if (found) {
      const sim = tokenSetRatio(lead.name, found.name);
      if (sim >= 0.55 || !lead.name || !found.name) {
        setHotLead(found);
        return found;
      }
    }
  }
  const hasCoords = Number.isFinite(Number(lead.lat)) && Number.isFinite(Number(lead.lng)) && (Number(lead.lat) !== 0 || Number(lead.lng) !== 0);
  for (const k of getAllDedupeKeys(lead)) {
    const id = dedupeIndex.get(k);
    if (id) {
      const cand = getLeadRaw(id, { promote: false });
      if (!cand) continue;
      if (k.startsWith('dom:') || k.startsWith('ph:')) {
        const nameSim = tokenSetRatio(lead.name, cand.name);
        // If business names are completely different (< 0.50), never merge across distinct businesses
        if (nameSim < 0.50) continue;
        if (hasCoords && Number.isFinite(Number(cand.lat)) && Number.isFinite(Number(cand.lng))) {
          const km = haversineKm(Number(lead.lat), Number(lead.lng), Number(cand.lat), Number(cand.lng));
          // Campus tolerance 0.6km merges OSM & Google Maps pins while preserving multi-mile branches
          if (km > 0.6 && nameSim < 0.72) continue;
        }
      }
      setHotLead(cand);
      return cand;
    }
  }

  // Pass 3: Geo (<= 150m / neighboring spatial cell) + Token-Set Name Similarity >= 88%
  const lat = Number(lead.lat);
  const lng = Number(lead.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) && lead.name) {
    const gx = Math.round(lat * 200);
    const gy = Math.round(lng * 200);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = geoBuckets.get(`${gx + dx}_${gy + dy}`);
        if (!bucket) continue;
        for (const cid of bucket) {
          const cand = getLeadRaw(cid, { promote: false });
          if (!cand || !Number.isFinite(Number(cand.lat))) continue;
          const distKm = haversineKm(lat, lng, Number(cand.lat), Number(cand.lng));
          const nameSim = tokenSetRatio(lead.name, cand.name);
          if ((distKm <= 0.15 && nameSim >= 0.88) || (distKm <= 0.50 && nameSim >= 0.84)) {
            setHotLead(cand);
            return cand;
          }
        }
      }
    }
  }
  // Pass 4: Non-generic Name Stem + City (crucial for coordinate-free directory leads like JustDial & YellowPages)
  const nameStem = normalizeNameStem(lead.name);
  const city = String(lead.city || '').trim().toLowerCase();
  if (nameStem && nameStem.length >= 5 && city && !isGenericBusinessName(lead.name)) {
    const key = `nc:${nameStem}_${city}`;
    if (dedupeIndex.has(key)) {
      const cand = getLeadRaw(dedupeIndex.get(key), { promote: false });
      if (cand) {
        const sim = tokenSetRatio(lead.name, cand.name);
        if (sim >= 0.84) {
          setHotLead(cand);
          return cand;
        }
      }
    }
  }

  // Pass 5: Brand Core + Campus Spatial Fusion
  const brandCore = extractBrandCore(lead.name, city);
  if (brandCore && brandCore.length >= 3 && city && !isGenericBusinessName(lead.name)) {
    const key = `bc:${brandCore}_${city}`;
    if (dedupeIndex.has(key)) {
      const cand = getLeadRaw(dedupeIndex.get(key), { promote: false });
      if (cand) {
        const candHasCoords = Number.isFinite(Number(cand.lat)) && Number.isFinite(Number(cand.lng)) && (Number(cand.lat) !== 0 || Number(cand.lng) !== 0);
        const leadHasCoords = Number.isFinite(Number(lead.lat)) && Number.isFinite(Number(lead.lng)) && (Number(lead.lat) !== 0 || Number(lead.lng) !== 0);

        // If either lead has no coordinates (e.g. JustDial directory hit), merge by Brand Core + City
        if (!candHasCoords || !leadHasCoords) {
          setHotLead(cand);
          return cand;
        }

        // If both have coordinates, merge only if within campus/cluster radius (<= 1.2km)
        const km = haversineKm(Number(lead.lat), Number(lead.lng), Number(cand.lat), Number(cand.lng));
        if (km <= 1.2) {
          setHotLead(cand);
          return cand;
        }
      }
    }
  }

  return null;
}

function isGenericBusinessName(name) {
  const clean = String(name || '').trim().toLowerCase();
  return !clean || GENERIC_CATEGORY_NAMES.has(clean) || clean.length < 3;
}

const GENERIC_SUBCATEGORY_RE = /Centers|Companies|Services|Specialists|Agencies/i;
const SESSION_META_MAX = 25;

function extractSessionMeta(src = {}) {
  const meta = {};
  if (src.query) meta.query = src.query;
  if (src.searchCategory) meta.searchCategory = src.searchCategory;
  if (src.category) meta.category = src.category;
  if (src.businessModel) meta.businessModel = src.businessModel;
  if (src.intentType) meta.intentType = src.intentType;
  if (src.subcategory) meta.subcategory = src.subcategory;
  if (src.matchedSubcategory) meta.matchedSubcategory = src.matchedSubcategory;
  if (src.searchZone) meta.searchZone = src.searchZone;
  if (src.relevanceScore != null) meta.relevanceScore = src.relevanceScore;
  if (src.suppressed != null) meta.suppressed = Boolean(src.suppressed);
  return meta;
}

function recordSessionMeta(target, sessionId, src = {}, { higherTrust = false } = {}) {
  if (!target || !sessionId) return false;
  if (!target.sessionMeta || typeof target.sessionMeta !== 'object') target.sessionMeta = {};
  const prev = target.sessionMeta[sessionId];
  const incoming = extractSessionMeta(src);
  if (!prev) {
    target.sessionMeta[sessionId] = incoming;
    const keys = Object.keys(target.sessionMeta);
    if (keys.length > SESSION_META_MAX) {
      for (const oldKey of keys.slice(0, keys.length - SESSION_META_MAX)) {
        if (oldKey !== target.sessionId && oldKey !== sessionId) delete target.sessionMeta[oldKey];
      }
    }
    return true;
  }
  let changed = false;
  for (const field of ['query', 'searchCategory', 'category', 'businessModel', 'intentType', 'searchZone']) {
    if ((!prev[field] || higherTrust) && incoming[field] && prev[field] !== incoming[field]) {
      prev[field] = incoming[field];
      changed = true;
    }
  }
  if (incoming.subcategory && (!prev.subcategory || GENERIC_SUBCATEGORY_RE.test(prev.subcategory))) {
    if (prev.subcategory !== incoming.subcategory) {
      prev.subcategory = incoming.subcategory;
      changed = true;
    }
    const nextMatched = incoming.matchedSubcategory || incoming.subcategory;
    if (nextMatched && prev.matchedSubcategory !== nextMatched) {
      prev.matchedSubcategory = nextMatched;
      changed = true;
    }
  } else if (!prev.matchedSubcategory && incoming.matchedSubcategory) {
    prev.matchedSubcategory = incoming.matchedSubcategory;
    changed = true;
  }
  if (incoming.relevanceScore != null && (prev.relevanceScore == null || higherTrust) && prev.relevanceScore !== incoming.relevanceScore) {
    prev.relevanceScore = incoming.relevanceScore;
    changed = true;
  }
  if (incoming.suppressed != null && (prev.suppressed == null || higherTrust) && prev.suppressed !== incoming.suppressed) {
    prev.suppressed = incoming.suppressed;
    changed = true;
  }
  return changed;
}

function projectLeadForSession(lead, sessionId) {
  if (!lead || !sessionId) return lead;
  const meta = lead.sessionMeta && lead.sessionMeta[sessionId];
  if (!meta) return { ...lead, sessionId };
  const projected = { ...lead, sessionId };
  const queryChanged = Boolean(meta.query && lead.query && meta.query.toLowerCase() !== String(lead.query).toLowerCase());
  if (queryChanged && meta.subcategory === undefined) {
    projected.subcategory = '';
    projected.matchedSubcategory = '';
  }
  for (const field of ['query', 'searchCategory', 'category', 'businessModel', 'intentType', 'subcategory', 'matchedSubcategory', 'searchZone', 'relevanceScore', 'suppressed']) {
    if (meta[field] !== undefined) projected[field] = meta[field];
  }
  return projected;
}

function mergeIntoExisting(existing, incoming) {
  if (existing.sessionId && (!existing.sessionMeta || !existing.sessionMeta[existing.sessionId])) {
    recordSessionMeta(existing, existing.sessionId, existing);
  }
  const sameSession = !existing.sessionId || !incoming.sessionId || existing.sessionId === incoming.sessionId;
  const repaired = sanitizeStoredLead(existing);
  if (repaired) {
    for (const [key, id] of dedupeIndex) {
      if (id === existing.id) dedupeIndex.delete(key);
    }
  }
  let enriched = repaired;
  if (incoming.country && existing.country && existing.country !== incoming.country && existing.city && /london|manchester|dallas|austin|sydney|dubai/i.test(existing.city)) {
    existing.country = incoming.country;
    enriched = true;
  }
  if (incoming.name && isGenericBusinessName(existing.name) && !isGenericBusinessName(incoming.name)) {
    existing.name = incoming.name;
    enriched = true;
  }
  if (!existing.placeId && incoming.placeId) { existing.placeId = incoming.placeId; enriched = true; }

  // Non-destructive multi-phone merge across engines
  const cc = String(existing.country || incoming.country || 'IN').toUpperCase();
  const incomingCandidates = [
    incoming.phone, incoming.mobilePhone, incoming.landlinePhone,
    ...(Array.isArray(incoming.phones) ? incoming.phones : [])
  ].filter(Boolean).map(x => String(x).trim()).filter(x => !isCoordinateLikePhone(x));

  if (incomingCandidates.length > 0) {
    const existingList = [
      existing.phone, existing.mobilePhone, existing.landlinePhone,
      ...(Array.isArray(existing.phones) ? existing.phones : [])
    ].filter(Boolean).map(x => String(x).trim()).filter(x => !isCoordinateLikePhone(x));

    const phonesMap = new Map();
    for (const p of existingList) {
      const pInfo = parsePhoneDetails(p, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : p.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || p);
      }
    }

    const prevCount = phonesMap.size;
    for (const p of incomingCandidates) {
      const pInfo = parsePhoneDetails(p, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : p.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || p);
      }
    }
    if (phonesMap.size > prevCount) enriched = true;
    existing.phones = Array.from(phonesMap.values());
  }

  if (incoming.mobilePhone && (!existing.mobilePhone || existing.mobileVerified !== 'Yes')) {
    existing.mobilePhone = incoming.mobilePhone;
    existing.isMobile = true;
    const incomingVerified = incoming.mobileVerified === 'Yes';
    existing.mobileVerified = incomingVerified ? 'Yes' : (incoming.mobileVerified || existing.mobileVerified || 'Unverified');
    existing.verified = incomingVerified;
    existing.whatsappAvailable = Boolean(existing.whatsappLink || (incomingVerified && incoming.whatsappLink));
    if (incomingVerified && !existing.whatsappLink && incoming.whatsappLink) existing.whatsappLink = incoming.whatsappLink;
    enriched = true;
  }
  if (!existing.whatsappLink && incoming.whatsappLink) {
    existing.whatsappLink = incoming.whatsappLink;
    existing.whatsappAvailable = true;
    enriched = true;
  }
  if (!existing.landlinePhone && incoming.landlinePhone) {
    existing.landlinePhone = incoming.landlinePhone;
    existing.isLandline = true;
    enriched = true;
  }
  if (!existing.phone || (existing.mobilePhone && existing.phone !== existing.mobilePhone && !existing.landlinePhone)) {
    existing.phone = existing.mobilePhone || existing.landlinePhone || existing.phones?.[0] || existing.phone || incoming.phone || '';
  }
  if (incoming.email && (!existing.email || (!existing.emailVerified && incoming.emailVerified))) {
    existing.email = incoming.email;
    if (incoming.emailVerified) existing.emailVerified = true;
    enriched = true;
  }
  if (!existing.website && incoming.website) { existing.website = incoming.website; enriched = true; }
  if (!existing.photo && incoming.photo) { existing.photo = incoming.photo; enriched = true; }
  if (!existing.logo && incoming.logo) {
    existing.logo = incoming.logo;
    enriched = true;
  } else if (existing.logo && /google\.com\/s2\/favicons/i.test(existing.logo) && incoming.logo && !/google\.com\/s2\/favicons/i.test(incoming.logo)) {
    existing.logo = incoming.logo;
    enriched = true;
  }
  if (Array.isArray(incoming.photos) && incoming.photos.length > 0) {
    const combinedPhotos = Array.from(new Set([...(existing.photos || []), ...incoming.photos].filter(Boolean))).slice(0, 8);
    if (combinedPhotos.length > (existing.photos?.length || 0)) {
      existing.photos = combinedPhotos;
      enriched = true;
    }
  }
  if (!existing.instagram && incoming.instagram) { existing.instagram = incoming.instagram; enriched = true; }
  if (!existing.facebook && incoming.facebook) { existing.facebook = incoming.facebook; enriched = true; }
  if (!existing.linkedin && incoming.linkedin) { existing.linkedin = incoming.linkedin; enriched = true; }
  if (!existing.decisionMaker && incoming.decisionMaker) { existing.decisionMaker = incoming.decisionMaker; enriched = true; }
  if (!existing.youtube && incoming.youtube) { existing.youtube = incoming.youtube; enriched = true; }
  if (!existing.twitter && incoming.twitter) { existing.twitter = incoming.twitter; enriched = true; }
  const existingRank = trustRank(existing.source);
  const incomingRank = trustRank(incoming.source);
  const higherTrust = incomingRank > existingRank;

  if (!existing.mapsLink && incoming.mapsLink) {
    existing.mapsLink = incoming.mapsLink;
    existing.googleMapsUrl = incoming.mapsLink;
    enriched = true;
  }
  if ((!existing.lat || higherTrust) && incoming.lat && incoming.lng) {
    existing.lat = incoming.lat; existing.lng = incoming.lng; enriched = true;
  }
  if ((!existing.rating || higherTrust) && incoming.rating) { existing.rating = incoming.rating; enriched = true; }
  if ((!existing.reviewsCount || (higherTrust && Number(incoming.reviewsCount) > Number(existing.reviewsCount || 0))) && incoming.reviewsCount) {
    existing.reviewsCount = incoming.reviewsCount; enriched = true;
  }
  if (sameSession && (!existing.category || higherTrust) && incoming.category) { existing.category = incoming.category; enriched = true; }
  if ((!existing.address || higherTrust) && incoming.address && incoming.address.length > String(existing.address || '').length) {
    existing.address = incoming.address;
    if (incoming.state) existing.state = incoming.state;
    if (incoming.postalCode) { existing.postalCode = incoming.postalCode; existing.pincode = incoming.postalCode; }
    enriched = true;
  }
  if (incoming.zone && existing.zone !== incoming.zone) { existing.zone = incoming.zone; enriched = true; }
  if (incoming.locality && existing.locality !== incoming.locality) { existing.locality = incoming.locality; enriched = true; }
  if (incoming.area && existing.area !== incoming.area) { existing.area = incoming.area; enriched = true; }
  if (incoming.isVirtualProxy != null) {
    existing.isVirtualProxy = Boolean(incoming.isVirtualProxy);
    if (existing.isVirtualProxy) {
      existing.isMobile = false;
      existing.isLandline = true;
      existing.mobileVerified = 'Proxy';
      existing.whatsappLink = '';
      existing.whatsappAvailable = false;
      existing.mobilePhone = '';
      enriched = true;
    }
  }
  if (sameSession && incoming.subcategory) {
    if (!existing.subcategory || GENERIC_SUBCATEGORY_RE.test(existing.subcategory)) {
      existing.subcategory = incoming.subcategory;
      existing.matchedSubcategory = incoming.matchedSubcategory || incoming.subcategory;
      enriched = true;
    }
  }
  const targetMetaSid = incoming.sessionId || existing.sessionId;
  if (targetMetaSid && recordSessionMeta(existing, targetMetaSid, incoming, { higherTrust })) {
    enriched = true;
  }
  if (Array.isArray(incoming.emails) && incoming.emails.length) {
    const merged = Array.from(new Set([...(existing.emails || []), ...incoming.emails]));
    if (merged.length > (existing.emails?.length || 0)) { existing.emails = merged; enriched = true; }
  }
  if (incoming.source && !existing.sources?.includes(incoming.source)) {
    existing.sources = Array.from(new Set([...(existing.sources || [existing.source || 'polyglot']), incoming.source]));
    existing.sourceCount = existing.sources.length;
    enriched = true;
  } else if (!existing.sourceCount) {
    existing.sourceCount = Array.isArray(existing.sources) ? existing.sources.length : 1;
  }
  indexLeadKeys(existing);
  return enriched;
}

const pendingJournalLines = [];
let journalFlushTimer = null;
let isCompacting = false;
let journalWriteChain = Promise.resolve();
let journalWritesSinceCompact = 0;

function flushPendingJournal() {
  if (journalFlushTimer) { clearTimeout(journalFlushTimer); journalFlushTimer = null; }
  if (pendingJournalLines.length === 0) return;
  const lineCount = pendingJournalLines.length;
  const chunk = pendingJournalLines.splice(0, lineCount).join('');
  journalWriteChain = journalWriteChain.then(async () => {
    try {
      if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
      await fs.promises.appendFile(JOURNAL_FILE, chunk, 'utf8');
      journalWritesSinceCompact += lineCount;
      if (coldStore.hasDbFile?.() && journalWritesSinceCompact >= 1500 && !isCompacting) {
        journalWritesSinceCompact = 0;
        setImmediate(() => compactJournal());
      }
    } catch (_) { }
  });
}

function enqueueJournalWrite(lead) {
  if (!lead) return;
  try {
    pendingJournalLines.push(JSON.stringify(lead) + '\n');
    if (pendingJournalLines.length >= 40) {
      flushPendingJournal();
    } else if (!journalFlushTimer) {
      journalFlushTimer = setTimeout(flushPendingJournal, 400);
    }
  } catch (_) { }
}

function writeHotOrAllLeadsChunkedSync(targetPath) {
  let fd = fs.openSync(targetPath, 'w');
  try {
    let buf = [];
    const emit = (l) => {
      buf.push(JSON.stringify(l));
      if (buf.length >= 200) {
        fs.writeSync(fd, buf.join('\n') + '\n', null, 'utf8');
        buf = [];
      }
    };
    if (coldStore.hasDbFile?.()) {
      // Cold leads are durably stored in SQLite WAL; keep at most recent 200 hot leads in JSONL
      // so startup journal replay stays < 0.5 MB instead of rewriting 25+ MB.
      const hotArr = Array.from(leadsById.values());
      for (const l of hotArr.slice(-200)) emit(l);
    } else {
      forEachLead(emit);
    }
    if (buf.length > 0) {
      fs.writeSync(fd, buf.join('\n') + '\n', null, 'utf8');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function flushSync() {
  if (journalFlushTimer) { clearTimeout(journalFlushTimer); journalFlushTimer = null; }
  try {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
    pendingJournalLines.splice(0, pendingJournalLines.length);
    if (leadsById.size > 0 && (coldStore.hasDbFile?.() || leadsById.size > getMaxHotLeads())) {
      coldStore.upsertMany(Array.from(leadsById.values()), getAllDedupeKeys);
    }
    const tmp = `${JOURNAL_FILE}.${process.pid}.${Date.now()}.tmp`;
    writeHotOrAllLeadsChunkedSync(tmp);
    try {
      fs.renameSync(tmp, JOURNAL_FILE);
    } catch (_) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (__) { }
    }
  } catch (_) { }
}

function compactJournal() {
  if (isCompacting) return;
  isCompacting = true;
  flushPendingJournal();
  journalWriteChain = journalWriteChain.then(async () => {
    try {
      if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
      evictOverflowLeads();
      // Drain any lines queued while waiting on previous append
      pendingJournalLines.splice(0, pendingJournalLines.length);
      const tmp = `${JOURNAL_FILE}.${process.pid}.${Date.now()}.tmp`;
      writeHotOrAllLeadsChunkedSync(tmp);
      try {
        fs.renameSync(tmp, JOURNAL_FILE);
      } catch (_) {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (__) { }
      }
    } catch (_) {
    } finally {
      isCompacting = false;
    }
  });
}

function sanitizeStoredLead(lead) {
  if (!lead || typeof lead !== 'object') return false;
  let dirty = false;
  const cc = String(lead.country || 'IN').toUpperCase();
  const isBadStoredPhone = (val) => {
    if (!val) return false;
    if (isCoordinateLikePhone(val)) return true;
    const d = String(val).replace(/\D/g, '');
    if (!d) return false;
    if (/7384397$/.test(d) || /0{5,}/.test(d)) return true;
    return false;
  };
  const invalidPhone = isBadStoredPhone(lead.phone);
  const invalidMobile = isBadStoredPhone(lead.mobilePhone);
  const invalidLandline = isBadStoredPhone(lead.landlinePhone);
  if (invalidPhone || invalidMobile || invalidLandline || (Array.isArray(lead.phones) && lead.phones.some(isBadStoredPhone))) {
    if (invalidMobile) {
      lead.mobilePhone = '';
      lead.mobileVerified = 'No';
      lead.isMobile = false;
      lead.whatsappLink = '';
      lead.whatsappAvailable = false;
    }
    if (invalidLandline) {
      lead.landlinePhone = '';
      lead.isLandline = false;
    }
    if (Array.isArray(lead.phones)) lead.phones = lead.phones.filter((phone) => !isBadStoredPhone(phone));
    if (invalidPhone || !lead.phone) lead.phone = lead.mobilePhone || lead.landlinePhone || lead.phones?.[0] || '';
    if (invalidLandline && lead.phone) {
      lead.landlinePhone = parsePhoneDetails(lead.phone, cc).landline || '';
      lead.isLandline = Boolean(lead.landlinePhone);
    }
    if (invalidPhone || invalidMobile || invalidLandline) {
      lead.callUrl = lead.phone ? `tel:${lead.phone.replace(/\s+/g, '')}` : '';
    }
    dirty = true;
  }
  if (lead.email && !isValidBusinessEmail(lead.email)) {
    lead.email = '';
    dirty = true;
  }
  if (Array.isArray(lead.emails)) {
    const cleanEmails = lead.emails.filter(isValidBusinessEmail);
    if (cleanEmails.length !== lead.emails.length) {
      lead.emails = cleanEmails;
      if (!lead.email && cleanEmails[0]) lead.email = cleanEmails[0];
      dirty = true;
    }
  }
  for (const sk of ['instagram', 'facebook', 'linkedin', 'youtube', 'twitter']) {
    if (lead[sk]) {
      const cleaned = sanitizeSocialUrl(lead[sk], sk);
      if (cleaned !== lead[sk]) { lead[sk] = cleaned; dirty = true; }
    }
  }
  if (lead.city && /\blondon\s+colony\b/i.test(lead.city)) { lead.city = 'London'; dirty = true; }
  if (lead.subcategory && /Centers|Companies|Services|Specialists|Agencies/i.test(lead.subcategory)) {
    lead.subcategory = lead.subcategory.replace(/\s+(?:Centers?|Companies|Services|Specialists|Agencies)$/i, '').trim();
    if (lead.matchedSubcategory) {
      lead.matchedSubcategory = lead.matchedSubcategory.replace(/\s+(?:Centers?|Companies|Services|Specialists|Agencies)$/i, '').trim();
    }
    dirty = true;
  }
  if (cc === 'IN' && isVirtualProxyInPhone(lead.phone || lead.mobilePhone)) {
    lead.isVirtualProxy = true;
    lead.isMobile = false;
    lead.isLandline = true;
    lead.mobileVerified = 'Proxy';
    lead.whatsappLink = '';
    lead.whatsappAvailable = false;
    lead.mobilePhone = '';
    lead.landlinePhone = lead.phone || lead.landlinePhone;
    dirty = true;
  }
  if (lead.address) {
    const parsed = parseAddress(lead.address, cc, lead.city || '');
    if (parsed.area) {
      if (!lead.locality) { lead.locality = parsed.area; dirty = true; }
      if (!lead.area) { lead.area = parsed.area; dirty = true; }
      if (!lead.zone) { lead.zone = parsed.area; dirty = true; }
    }
    if ((!lead.postalCode || !lead.pincode) && parsed.postalCode) {
      lead.postalCode = parsed.postalCode;
      lead.pincode = parsed.postalCode;
      dirty = true;
    }
    if (!lead.state && parsed.state) {
      lead.state = parsed.state;
      dirty = true;
    }
    if (!lead.city && parsed.city) {
      lead.city = parsed.city;
      dirty = true;
    }
  }
  if (cc === 'GB') {
    if (!lead.state) {
      lead.state = /london/i.test(`${lead.city || ''} ${lead.address || ''}`) ? 'Greater London' : 'England';
      dirty = true;
    }
  }
  if (cc === 'IN') return dirty;
  const isLeakIn = (val) => {
    const compact = String(val || '').replace(/[^\d+]/g, '');
    return /^\+?91\d{8,}$/.test(compact);
  };
  if (isLeakIn(lead.mobilePhone)) {
    lead.mobilePhone = '';
    lead.isMobile = false;
    dirty = true;
  }
  if (isLeakIn(lead.phone)) {
    if (cc === 'GB' && /^\+?91800\d{7}$/.test(String(lead.phone).replace(/[^\d+]/g, ''))) {
      lead.phone = `0${String(lead.phone).replace(/\D/g, '').slice(2)}`;
      lead.landlinePhone = lead.landlinePhone || lead.phone;
    } else {
      lead.phone = lead.landlinePhone || '';
    }
    dirty = true;
  }
  if (Array.isArray(lead.phones)) {
    const nextPhones = lead.phones.filter((p) => !isLeakIn(p));
    if (nextPhones.length !== lead.phones.length) {
      lead.phones = nextPhones;
      dirty = true;
    }
  }
  if (!lead.mobilePhone && /^https?:\/\/wa\.me\/91\d+/i.test(String(lead.whatsappLink || ''))) {
    lead.whatsappLink = '';
    lead.whatsappAvailable = false;
    dirty = true;
  }
  return dirty;
}

function ingestBootLead(lead, state) {
  if (!lead || isUnsafeLeadOrUrl(lead)) { state.scrubbedAny = true; return; }
  state.parsedCount++;
  if (sanitizeStoredLead(lead)) state.scrubbedAny = true;
  if (!lead.id) lead.id = `vnd_${Math.random().toString(36).slice(2, 10)}`;
  const dupTarget = findExistingLead(lead);
  const byId = getLeadRaw(lead.id, { promote: true });
  const existing = byId || dupTarget;
  let target = existing || lead;
  if (existing) {
    mergeIntoExisting(existing, lead);
    if (byId && dupTarget && dupTarget.id !== byId.id) {
      mergeIntoExisting(dupTarget, byId);
      leadsById.delete(byId.id);
      coldStore.deleteByIds([byId.id]);
      for (const sSet of sessionLeadsMap.values()) {
        if (sSet.delete(byId.id)) sSet.add(dupTarget.id);
      }
      dupTarget.sessionIds = Array.from(new Set([...(dupTarget.sessionIds || []), ...(byId.sessionIds || [])]));
      target = dupTarget;
    }
    if (sanitizeStoredLead(target)) state.scrubbedAny = true;
  } else {
    setHotLead(lead);
    indexLeadKeys(lead);
  }
  const sids = Array.from(new Set([
    ...(Array.isArray(target.sessionIds) ? target.sessionIds : []),
    ...(Array.isArray(lead.sessionIds) ? lead.sessionIds : []),
    ...(target.sessionId ? [target.sessionId] : []),
    ...(lead.sessionId ? [lead.sessionId] : [])
  ].filter(Boolean)));
  if (sids.length) target.sessionIds = sids;
  for (const sid of sids) {
    if (!sessionLeadsMap.has(sid)) sessionLeadsMap.set(sid, new Set());
    sessionLeadsMap.get(sid).add(target.id);
  }
  if (leadsById.size > getMaxHotLeads() * 1.15) {
    evictOverflowLeads();
  }
}

function forEachJournalLineSync(filePath, onLine) {
  const CHUNK_BYTES = 128 * 1024;
  const buf = Buffer.allocUnsafe(CHUNK_BYTES);
  const fd = fs.openSync(filePath, 'r');
  let leftover = '';
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, CHUNK_BYTES, null)) > 0) {
      const chunk = leftover + buf.toString('utf8', 0, bytesRead);
      const lines = chunk.split('\n');
      leftover = lines.pop() || '';
      for (const line of lines) {
        if (line.trim()) onLine(line);
      }
    }
    if (leftover.trim()) onLine(leftover);
  } finally {
    fs.closeSync(fd);
  }
}

function cleanupStaleJournalTemps() {
  try {
    const cutoff = Date.now() - 5 * 60 * 1000;
    for (const name of fs.readdirSync(DB_DIR)) {
      if (!name.startsWith('vendors_journal.jsonl.') || !name.endsWith('.tmp')) continue;
      const full = path.join(DB_DIR, name);
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoff) fs.unlinkSync(full);
      } catch (_) { }
    }
  } catch (_) { }
}

function indexColdRowLightweight(row) {
  if (!row || !row.id) return false;
  let keys = null;
  let sids = [];
  try { keys = row.keys_json ? JSON.parse(row.keys_json) : null; } catch (_) { keys = null; }
  if (!Array.isArray(keys)) return false;
  try { sids = row.sids_json ? JSON.parse(row.sids_json) : []; } catch (_) { sids = []; }
  for (const k of keys) {
    dedupeIndex.set(k, row.id);
  }
  const cityKey = String(row.city || '').trim().toLowerCase();
  if (cityKey) {
    if (!cityIndex.has(cityKey)) cityIndex.set(cityKey, new Set());
    cityIndex.get(cityKey).add(row.id);
  }
  if (Number.isFinite(row.lat) && Number.isFinite(row.lng) && (row.lat !== 0 || row.lng !== 0)) {
    const k = geoBucketKey(row.lat, row.lng);
    if (!geoBuckets.has(k)) geoBuckets.set(k, new Set());
    geoBuckets.get(k).add(row.id);
  }
  for (const sid of sids) {
    if (!sid) continue;
    if (!sessionLeadsMap.has(sid)) sessionLeadsMap.set(sid, new Set());
    sessionLeadsMap.get(sid).add(row.id);
  }
  return true;
}

function initStore() {
  try {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
    cleanupStaleJournalTemps();
    const state = { parsedCount: 0, scrubbedAny: false };
    let legacyColdNeedsBackfill = false;

    // 1. Hydrate lightweight index structures directly from SQLite columns (< 20ms, zero full JSON bloat)
    if (coldStore.hasDbFile?.()) {
      for (const row of coldStore.iterateIndexRows()) {
        if (!indexColdRowLightweight(row)) {
          legacyColdNeedsBackfill = true;
          const full = coldStore.getById(row.id);
          if (full) ingestBootLead(full, state);
        }
      }
      const hotRecent = coldStore.getRecentHot(Math.min(250, getMaxHotLeads()));
      for (const hotLead of hotRecent) {
        if (hotLead?.id) setHotLead(hotLead);
      }
      if (legacyColdNeedsBackfill) {
        const allLegacy = [];
        for (const row of coldStore.iterateAll()) allLegacy.push(row);
        if (allLegacy.length > 0) coldStore.upsertMany(allLegacy, getAllDedupeKeys);
      }
    }

    // 2. Stream JSONL journal incrementally (no giant 26MB readFileSync string allocation)
    let journalSize = 0;
    if (fs.existsSync(JOURNAL_FILE)) {
      try { journalSize = fs.statSync(JOURNAL_FILE).size; } catch (_) { journalSize = 0; }
      forEachJournalLineSync(JOURNAL_FILE, (line) => {
        try {
          ingestBootLead(JSON.parse(line), state);
        } catch (_) { }
      });
    }
    if (coldStore.hasDbFile?.()) {
      evictOverflowLeads(250);
    } else {
      evictOverflowLeads();
    }
    const totalCount = sessionLeadsMap.size ? (() => {
      const uniq = new Set();
      for (const s of sessionLeadsMap.values()) for (const id of s) uniq.add(id);
      return Math.max(uniq.size, leadsById.size);
    })() : leadsById.size;
    if (journalSize > 1 * 1024 * 1024 || state.scrubbedAny || state.parsedCount > totalCount * 1.25) {
      flushSync();
    }
  } catch (_) { }
}

initStore();

const adminVaultSync = createAdminVaultSync({
  outboxFile: path.join(DB_DIR, 'admin_vault_outbox.jsonl'),
  syncUrl: process.env.ADMIN_VAULT_SYNC_URL,
  masterKey: process.env.MASTER_KEY,
  originId: process.env.SANDBOX_USER_ID || 'default',
  autoSync: process.env.ADMIN_VAULT_AUTO_SYNC === '1'
});
if (process.env.ADMIN_VAULT_AUTO_SYNC === '1' && process.env.ADMIN_VAULT_SYNC_URL && process.env.MASTER_KEY) {
  adminVaultSync.enqueueExisting(getAllVendors());
}

function saveVendor(arg1, arg2, arg3, arg4) {
  let lead = arg1;
  let sessionId = arg2;
  let options = arg3 && typeof arg3 === 'object' ? arg3 : {};
  if (typeof arg1 === 'string' && typeof arg2 === 'object' && arg2 !== null) {
    lead = arg2;
    sessionId = arg3;
    options = arg4 && typeof arg4 === 'object' ? arg4 : {};
  }
  if (!lead || (!lead.name && !lead.title) || isUnsafeLeadOrUrl(lead)) return null;
  sanitizeStoredLead(lead);

  if (lead.query || lead.searchCategory) {
    let scoreCtx = {};
    try {
      const { classifyQuery } = require('./taxonomy/classifier');
      const spec = options.specificity || classifyQuery(lead.query || lead.searchCategory, lead.country || 'IN');
      if (spec) scoreCtx = { strictFilterRe: spec.strictFilterRe, rejectRe: spec.rejectRe, rejectCategoryRe: spec.rejectCategoryRe };
    } catch (_) { }
    const relScore = computeRelevanceScore(lead, scoreCtx);
    lead.relevanceScore = relScore;
    // Persist everything that passed the domain purity gate; ranking happens at
    // read/stream time. Only clearly off-domain records (score < 20) are muted.
    lead.suppressed = relScore < 20;
  }

  if (sessionId) lead.sessionId = sessionId;
  if (!lead.id) lead.id = `vnd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const existing = getLeadRaw(lead.id, { promote: true }) || findExistingLead(lead);
  if (existing) {
    const enriched = mergeIntoExisting(existing, lead);
    let isNewForSession = false;
    if (sessionId) {
      if (!sessionLeadsMap.has(sessionId)) sessionLeadsMap.set(sessionId, new Set());
      const sessSet = sessionLeadsMap.get(sessionId);
      if (!sessSet.has(existing.id)) {
        sessSet.add(existing.id);
        isNewForSession = true;
      }
      existing.sessionIds = Array.from(new Set([...(existing.sessionIds || []), sessionId]));
    }
    if (enriched || isNewForSession) {
      notifyChange([sessionId, ...(existing.sessionIds || [])]);
      persistVendorUpdate(existing, { skipVaultSync: true });
      if (!options.skipVaultSync) adminVaultSync.enqueue(existing);
    }
    return {
      isNew: false,
      isNewForSession,
      lead: sessionId ? projectLeadForSession(existing, sessionId) : existing,
      enriched
    };
  }

  setHotLead(lead);
  indexLeadKeys(lead);
  if (lead.sessionId) {
    if (!sessionLeadsMap.has(lead.sessionId)) sessionLeadsMap.set(lead.sessionId, new Set());
    sessionLeadsMap.get(lead.sessionId).add(lead.id);
    lead.sessionIds = [lead.sessionId];
    recordSessionMeta(lead, lead.sessionId, lead);
  }
  notifyChange([lead.sessionId]);
  enqueueJournalWrite(lead);
  if (!options.skipVaultSync) adminVaultSync.enqueue(lead);
  if (leadsById.size > getMaxHotLeads()) {
    evictOverflowLeads();
  }

  return {
    isNew: true,
    isNewForSession: true,
    lead: lead.sessionId ? projectLeadForSession(lead, lead.sessionId) : lead
  };
}

function resolveBatchMap(ids) {
  const coldIds = [];
  for (const id of ids) {
    if (!leadsById.has(id)) coldIds.push(id);
  }
  return coldIds.length > 0 ? coldStore.getByIds(coldIds) : new Map();
}

function getVendorsBySession(sessionId) {
  if (!sessionId) {
    const out = [];
    forEachLead((l) => out.push(l));
    return out;
  }
  const ids = sessionLeadsMap.get(sessionId);
  if (!ids) return [];
  const coldMap = resolveBatchMap(ids);
  const results = [];
  for (const id of ids) {
    const lead = leadsById.get(id) || coldMap.get(id);
    if (lead) results.push(projectLeadForSession(lead, sessionId));
  }
  return results;
}

function getVendorsBySessionIds(sessionIds = []) {
  const list = Array.isArray(sessionIds) ? sessionIds.filter(Boolean) : [];
  if (list.length === 0) return [];
  const neededColdIds = [];
  for (const sid of list) {
    const ids = sessionLeadsMap.get(sid);
    if (!ids) continue;
    for (const id of ids) {
      if (!leadsById.has(id)) neededColdIds.push(id);
    }
  }
  const coldMap = neededColdIds.length > 0 ? coldStore.getByIds(Array.from(new Set(neededColdIds))) : new Map();
  const uniqueIds = new Set();
  const results = [];
  for (const sid of list) {
    const ids = sessionLeadsMap.get(sid);
    if (!ids) continue;
    for (const id of ids) {
      if (uniqueIds.has(id)) continue;
      uniqueIds.add(id);
      const lead = leadsById.get(id) || coldMap.get(id);
      if (lead) results.push(projectLeadForSession(lead, sid));
    }
  }
  return results;
}

function getVendorById(id) {
  if (!id) return null;
  const idStr = String(id);
  const direct = getLeadRaw(idStr, { promote: true });
  if (direct) return direct;
  const byPlace = dedupeIndex.get(`place:${idStr}`);
  if (byPlace) return getLeadRaw(byPlace, { promote: true });
  return null;
}

function getAllVendors(filters = {}) {
  const sid = filters.sessionId || filters.session;
  const base = sid ? getVendorsBySession(sid) : (() => {
    const out = [];
    forEachLead((l) => out.push(l));
    return out;
  })();
  return applyUniversalFilters(base, filters);
}

function buildCsvForLeads(leads = []) {
  const headers = [
    'Business Name', 'Search Group', 'Business Subcategory', 'Business Category', 'Primary Mobile', 'Mobile Verified',
    'WhatsApp Link', 'Secondary / STD Phone', 'Email', 'All Emails', 'Website', 'Instagram', 'Facebook', 'LinkedIn', 'YouTube',
    'Zone / Ward', 'Area', 'Address', 'City', 'State', 'Pincode', 'Country', 'Rating', 'Reviews', 'Google Maps Link',
    'Scrape Source', 'Search Folder', 'CRM Stage', 'Source Platform', 'Platform Link'
  ];
  const rows = [headers.join(',')];
  for (const l of leads) {
    const escape = sanitizeCsvCell;
    const sourcesList = Array.isArray(l.sources) && l.sources.length ? l.sources : [l.source || 'polyglot'];
    const primaryMobile = l.mobilePhone || (l.isMobile ? l.phone : '');
    const secondaryPhone = l.landlinePhone || (l.phone && l.phone !== primaryMobile ? l.phone : '');
    const emails = Array.isArray(l.emails) && l.emails.length ? l.emails : [l.email].filter(Boolean);
    const matched = l.matchedSubcategory || l.subcategory || '';
    const businessSubcategory = matched && String(matched).toLowerCase() !== String(l.query || '').toLowerCase() ? matched : '';
    rows.push([
      escape(l.name),
      escape(l.query),
      escape(businessSubcategory),
      escape(l.category || l.primary_type || 'General Business'),
      escape(primaryMobile),
      escape(l.mobileVerified || (l.isMobile ? 'Yes' : 'No')),
      escape(l.whatsappLink),
      escape(secondaryPhone),
      escape(l.email || emails[0] || ''),
      escape(emails.join('; ')),
      escape(l.website),
      escape(l.instagram),
      escape(l.facebook),
      escape(l.linkedin),
      escape(l.youtube),
      escape(l.searchZone || l.zone || l.zoneName || ''),
      escape(l.area || l.locality),
      escape(l.address),
      escape(l.city),
      escape(l.state),
      escape(l.postalCode || l.pincode),
      escape(l.country),
      escape(l.rating),
      escape(l.reviewsCount),
      escape(l.mapsLink || l.googleMapsUrl || (l.placeId
        ? `https://www.google.com/maps/place/?q=place_id:${l.placeId}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.name, l.locality || l.zone, l.city].filter(Boolean).join(', '))}`)),
      escape(sourcesList.join(' | ')),
      escape(l.sessionId || ''),
      escape(l.crmStage || 'new'),
      escape('Scraper'),
      escape('https://scraper.co.in')
    ].join(','));
  }
  return rows.join('\r\n');
}

function exportCsv(sessionId = null, filters = {}) {
  const base = sessionId ? getVendorsBySession(sessionId) : (() => {
    const out = [];
    forEachLead((l) => out.push(l));
    return out;
  })();
  const effectiveFilters = { filterRelevance: true, ...filters };
  const filtered = Object.keys(effectiveFilters || {}).length ? applyUniversalFilters(base, effectiveFilters) : base;
  return buildCsvForLeads(filtered);
}

function deleteSession(sessionId) {
  if (!sessionId) return false;
  const ids = sessionLeadsMap.get(sessionId);
  if (ids) {
    const coldMap = resolveBatchMap(ids);
    const coldUpdates = [];
    const now = Date.now();
    for (const id of ids) {
      const lead = leadsById.get(id) || coldMap.get(id);
      if (!lead) continue;
      // Hide from the user's session view, but persist and sync the immutable Admin copy.
      lead.userHidden = true;
      lead.archivedAt = now;
      if (!leadsById.has(id)) coldUpdates.push(lead);
      persistVendorUpdate(lead);
    }
    if (coldUpdates.length > 0) coldStore.upsertMany(coldUpdates, getAllDedupeKeys);
  }
  return true;
}

function rebuildAllIndexes() {
  dedupeIndex.clear();
  geoBuckets.clear();
  cityIndex.clear();
  sessionLeadsMap.clear();
  forEachLead((lead) => {
    indexLeadKeys(lead);
    const sids = Array.isArray(lead.sessionIds) && lead.sessionIds.length
      ? lead.sessionIds
      : (lead.sessionId ? [lead.sessionId] : []);
    for (const sid of sids) {
      if (!sid) continue;
      if (!sessionLeadsMap.has(sid)) sessionLeadsMap.set(sid, new Set());
      sessionLeadsMap.get(sid).add(lead.id);
    }
  });
}

function purgeLeadsByQuery(rawQuery, { forcePermanentDelete = false } = {}) {
  if (!forcePermanentDelete && process.env.ALLOW_DESTRUCTIVE_PURGE !== '1') {
    return { removedCount: 0, affectedSessions: [], skippedImmutable: true };
  }
  const qTarget = String(rawQuery || '').trim().toLowerCase();
  if (!qTarget) return { removedCount: 0, affectedSessions: [] };
  const affectedSessions = new Set();
  const toDelete = [];
  forEachLead((lead) => {
    const qLead = String(lead?.query || lead?.searchCategory || '').trim().toLowerCase();
    const subLead = String(lead?.matchedSubcategory || lead?.subcategory || '').trim().toLowerCase();
    if (qLead === qTarget || qLead.includes(qTarget) || subLead.includes(qTarget)) {
      toDelete.push(lead.id);
      if (lead.sessionId) affectedSessions.add(lead.sessionId);
      if (Array.isArray(lead.sessionIds)) {
        for (const s of lead.sessionIds) affectedSessions.add(s);
      }
    }
  });
  for (const id of toDelete) leadsById.delete(id);
  if (toDelete.length > 0) {
    coldStore.deleteByIds(toDelete);
    rebuildAllIndexes();
    flushSync();
    notifyChange(Array.from(affectedSessions));
  }
  return { removedCount: toDelete.length, affectedSessions: Array.from(affectedSessions) };
}

function resetLeads({ forcePermanentDelete = false } = {}) {
  if (!forcePermanentDelete && process.env.NODE_ENV === 'production') {
    return false;
  }
  leadsById.clear();
  dedupeIndex.clear();
  geoBuckets.clear();
  cityIndex.clear();
  sessionLeadsMap.clear();
  activeSessionIds.clear();
  coldStore.clear();
  try {
    if (fs.existsSync(JOURNAL_FILE)) fs.unlinkSync(JOURNAL_FILE);
  } catch (_) { }
  return true;
}

function getVaultSummary({ recentLimit = 30 } = {}) {
  let totalLeads = 0;
  let totalPhones = 0;
  let totalMobiles = 0;
  let whatsappCount = 0;
  let emailCount = 0;
  const countries = new Set();
  const categories = new Set();
  const recentBuf = [];

  forEachLead((l) => {
    totalLeads++;
    const hasMob = Boolean(l.mobilePhone || l.isMobile || l.mobileVerified === 'Yes');
    const hasAnyPh = Boolean(hasMob || l.phone || l.landlinePhone);
    if (hasAnyPh) totalPhones++;
    if (hasMob) totalMobiles++;
    if (hasMob || l.whatsappLink || l.whatsappAvailable) whatsappCount++;
    if (l.email || (Array.isArray(l.emails) && l.emails.length > 0)) emailCount++;
    if (l.country) countries.add(String(l.country).toUpperCase());
    if (l.category) categories.add(l.category);
    if (recentLimit > 0) {
      recentBuf.push(l);
      if (recentBuf.length > recentLimit) recentBuf.shift();
    }
  });

  return {
    totalLeads,
    totalPhones,
    totalMobiles,
    whatsappCount,
    emailCount,
    countriesCount: countries.size,
    categoriesCount: categories.size,
    phoneRate: totalLeads > 0 ? Math.round((totalPhones / totalLeads) * 100) : 0,
    recentLeads: recentBuf.reverse()
  };
}

function findExistingLeadsForSearch({ city, query = '', umbrellaKey = '', country = '' }) {
  const cleanCity = String(city || '').trim().toLowerCase();
  const cleanQ = String(query || '').trim().toLowerCase();
  const cleanU = String(umbrellaKey || '').trim().toLowerCase();
  if (!cleanCity) return [];

  let puritySpec = null;
  let purityGate = null;
  if (cleanQ || cleanU) {
    try {
      const { classifyQuery, passesUniversalPurityGate } = require('./taxonomy/classifier');
      puritySpec = classifyQuery(query || umbrellaKey, country || 'IN');
      purityGate = passesUniversalPurityGate;
    } catch (_) { }
  }

  // Use city inverted index to avoid scanning unrelated cities
  const candidateIds = new Set();
  for (const [cKey, idSet] of cityIndex.entries()) {
    if (cKey === cleanCity || cKey.includes(cleanCity) || cleanCity.includes(cKey)) {
      for (const id of idSet) candidateIds.add(id);
    }
  }

  const coldMap = resolveBatchMap(candidateIds);
  const results = [];
  const seenLeadIds = new Set();
  for (const id of candidateIds) {
    const lead = leadsById.get(id) || coldMap.get(id);
    if (!lead || !lead.id || seenLeadIds.has(lead.id)) continue;
    const leadCat = String(lead.category || '').toLowerCase();
    const leadName = String(lead.name || '').toLowerCase();

    if (purityGate && puritySpec) {
      if (!purityGate(lead, puritySpec)) continue;
    }

    // Never match historical leads by stale cached subcategory tags from earlier searches;
    // rely strictly on intrinsic business category/name + present query purity gate.
    const qHasModifier = cleanQ.includes(' ');
    let matched = false;
    if (cleanU && cleanU.length >= 3 && ((leadCat && leadCat.includes(cleanU)) || (leadName && leadName.includes(cleanU)))) {
      matched = true;
    } else if (cleanQ && cleanQ.length >= 3 && (
      (leadCat && leadCat.includes(cleanQ)) ||
      (leadName && leadName.includes(cleanQ)) ||
      (!qHasModifier && leadCat && leadCat.length >= 4 && cleanQ.includes(leadCat))
    )) {
      matched = true;
    } else if (purityGate && puritySpec) {
      matched = true;
    }
    if (matched) {
      seenLeadIds.add(lead.id);
      results.push(lead);
    }
  }
  return results;
}

function bindLeadsToSession(sessionId, leadIds = [], context = {}) {
  if (!sessionId || !Array.isArray(leadIds) || leadIds.length === 0) return 0;
  if (!sessionLeadsMap.has(sessionId)) sessionLeadsMap.set(sessionId, new Set());
  const set = sessionLeadsMap.get(sessionId);
  const hasContext = context && typeof context === 'object' && Object.keys(extractSessionMeta(context)).length > 0;
  const coldMap = resolveBatchMap(leadIds);
  const coldUpdates = [];
  let added = 0;
  for (const id of leadIds) {
    if (!set.has(id)) {
      set.add(id);
      added++;
      const lead = leadsById.get(id) || coldMap.get(id);
      if (lead) {
        if (!Array.isArray(lead.sessionIds)) lead.sessionIds = [lead.sessionId || sessionId];
        if (!lead.sessionIds.includes(sessionId)) lead.sessionIds.push(sessionId);
        recordSessionMeta(lead, sessionId, hasContext ? context : lead, { higherTrust: Boolean(hasContext) });
        if (!leadsById.has(id)) coldUpdates.push(lead);
      }
    }
  }
  if (coldUpdates.length > 0) coldStore.upsertMany(coldUpdates, getAllDedupeKeys);
  return added;
}

function persistVendorUpdate(lead, { skipVaultSync = false } = {}) {
  if (!lead) return;
  indexLeadKeys(lead);
  if (leadsById.has(lead.id)) {
    setHotLead(lead);
  } else if (coldStore.isAvailable()) {
    coldStore.upsertMany([lead], getAllDedupeKeys);
  }
  enqueueJournalWrite(lead);
  if (!skipVaultSync) adminVaultSync.enqueue(lead);
}

function getStoreStats() {
  return {
    hotLeads: leadsById.size,
    coldLeads: coldStore.count(),
    maxHotLeads: getMaxHotLeads(),
    sqliteEnabled: coldStore.isAvailable()
  };
}

function closeStore() {
  flushSync();
  coldStore.close();
}

module.exports = {
  saveVendor,
  upsertVendor: saveVendor,
  persistVendorUpdate,
  compactJournal,
  getVendorById,
  getVendorsBySession,
  getVendorsBySessionIds,
  findExistingLeadsForSearch,
  bindLeadsToSession,
  markSessionActive,
  getSessionLeadCount: (sid) => (sessionLeadsMap.get(sid)?.size || 0),
  getStoreStats,
  closeStore,
  getSessionIds: () => Array.from(sessionLeadsMap.keys()),
  getAllVendors,
  iterateAllVendorsBatched,
  evictOverflowLeads,
  getVaultSummary,
  buildCsvForLeads,
  exportCsv,
  deleteSession,
  purgeLeadsByQuery,
  resetLeads,
  registerChangeListener,
  mergeIntoExisting,
  sanitizeStoredLead,
  flushSync,
  enqueueAllLeadsToVaultSync: () => adminVaultSync.enqueueExisting(getAllVendors()),
  flushAdminVaultSync: () => adminVaultSync.flush(),
  getAdminVaultSyncStatus: () => adminVaultSync.status()
};
