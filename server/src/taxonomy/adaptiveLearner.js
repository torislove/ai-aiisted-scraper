'use strict';

/**
 * server/src/taxonomy/adaptiveLearner.js
 * 100% Proprietary In-Process Adaptive Dynamic Category Learner.
 * Automatically classifies unfamiliar or novel categories, deduces commercial intent,
 * generates semantic subcategories, and persists learned categories locally in server/db/learned_categories.json.
 * Zero external paid AI API costs, zero cloud overages, ~0 ms execution latency.
 */

const fs = require('fs');
const path = require('path');

const DB_DIR = path.resolve(__dirname, '../../db');
const LEARNED_FILE = path.join(DB_DIR, 'learned_categories.json');

// In-memory cache for sub-millisecond lookups
let learnedMap = null;
let saveTimer = null;

function loadLearnedCategories() {
  if (learnedMap) return learnedMap;
  learnedMap = new Map();
  try {
    if (fs.existsSync(LEARNED_FILE)) {
      const raw = fs.readFileSync(LEARNED_FILE, 'utf8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item && item.key) learnedMap.set(item.key.toLowerCase(), item);
        }
      }
    }
  } catch (_) { }
  return learnedMap;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
      const list = Array.from(learnedMap.values());
      fs.writeFileSync(LEARNED_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (_) { }
  }, 1000);
}

function toTitleCase(str = '') {
  return String(str || '')
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Deduces commercial intent type from query keywords.
 */
function deduceIntentType(cleanQuery = '') {
  const low = cleanQuery.toLowerCase();

  if (/\b(hospital|hospitals|clinic|clinics|doctor|doctors|physician|dentist|dentists|diagnostic|diagnostics)\b/.test(low)) {
    return 'healthcare';
  }
  if (/\b(repair|service|services|installation|maintenance|cleaning|contractor|contractors|consultant|consultants|designer|designers|agency|agencies|care|grooming|trainer|training|studio|photography|lawyer|advocate)\b/.test(low)) {
    return 'service';
  }
  if (/\b(wholesale|wholesaler|wholesalers|trader|traders|supplier|suppliers|distributor|distributors|exporter|exporters|importer|importers|mill|mills|factory|factories|manufacturer|manufacturers|producer|producers|bulk|stockist|stockists|tooling|equipment|equipamento\w*|min(?:ing|era\w*)|machin\w*|cnc|industrial|cold\s*chain)\b/.test(low)) {
    return 'b2b';
  }
  if (/\b(store|stores|shop|shops|dealer|dealers|mart|marts|boutique|boutiques|retail|retailer|retailers|outlet|outlets|showroom|showrooms|sales|supermarket)\b/.test(low)) {
    return 'store';
  }
  if (/\b(hall|halls|resort|resorts|court|courts|ground|grounds|turf|turfs|center|centers|centre|centres|arena|arenas|club|clubs|lounge|lounges|farm|farms)\b/.test(low)) {
    return 'venue';
  }
  if (/\b(school|schools|college|colleges|university|universities|institute|institutes|academy|academies)\b/.test(low)) {
    return 'institution';
  }

  // Fallback heuristic: single/multi-word goods vs activities
  return 'service';
}

/**
 * Deduces commercial industry sector.
 */
function deduceSector(cleanQuery = '', intentType = 'service') {
  const low = cleanQuery.toLowerCase();
  if (/\b(farm|farming|hydroponic|organic|dairy|crop|agriculture|seed|fertilizer|poultry|turmeric|spices?)\b/.test(low)) return 'agriculture';
  if (/\b(pet|hydrotherapy|dog|cat|vet|veterinary|animal)\b/.test(low)) return 'pets';
  if (/\b(drone|battery|ev|solar|tech|software|hardware|electronic|electronics|cctv|robot|ai)\b/.test(low)) return 'technology';
  if (/\b(health|medical|clinic|doctor|therapy|spa|fitness|wellness|bath|plunge|yoga|dental)\b/.test(low)) return 'healthcare';
  if (/\b(build|construction|interior|plumber|electric|paint|roof|tile|wood|steel)\b/.test(low)) return 'construction';
  if (/\b(food|restaurant|catering|bakery|cafe|sweet|hotel|dhaba|tiffin)\b/.test(low)) return 'hospitality';
  if (/\b(car|auto|bike|vehicle|mechanic|smash|tyre|tire)\b/.test(low)) return 'automotive';
  return 'commercial_services';
}

/**
 * Generates 4-6 semantic subcategories tailored to the query and deduced intent.
 */
function generateSemanticSubcategories(cleanQuery = '', intentType = 'service') {
  const title = toTitleCase(cleanQuery);

  switch (intentType) {
    case 'service':
      return [
        `${title} Services & Specialists`,
        `${title} Repair & Maintenance Centers`,
        `Authorized ${title} Specialists`,
        `${title} Consultants & Providers`,
        `Commercial & Residential ${title}`
      ];
    case 'store':
      return [
        `${title} Stores & Showrooms`,
        `Authorized ${title} Dealers`,
        `Retail & Commercial ${title}`,
        `${title} Accessories & Equipment`,
        `${title} Shops`
      ];
    case 'wholesale':
      return [
        `${title} Wholesalers & Distributors`,
        `${title} Manufacturers & Suppliers`,
        `Bulk ${title} Traders & Stockists`,
        `${title} Commercial Dealers`,
        `${title} Processing & Packing Units`
      ];
    case 'venue':
      return [
        `${title} Venues & Centers`,
        `${title} Facilities & Bookings`,
        `Premium ${title} Clubs & Arenas`,
        `${title} Grounds & Complexes`
      ];
    case 'institution':
      return [
        `${title} Institutes & Academies`,
        `${title} Centers & Programs`,
        `Recognized ${title} Organizations`,
        `${title} Training & Research Centers`
      ];
    default:
      return [
        `${title} Services & Centers`,
        `${title} Specialists & Providers`,
        `${title} Dealers & Stores`,
        `Commercial ${title}`
      ];
  }
}

/**
 * Main adaptive learner entry point:
 * Checks local persistent cache or generates a new dynamic taxonomy entry.
 */
function isLikelyBrandOrFranchise(cleanQuery = '') {
  const s = String(cleanQuery || '').trim();
  if (!s) return true;
  if (/^(?:starbucks|lenskart|apollo|medplus|domino'?s|pizza\s*hut|mcdonald'?s|kfc|subway|walmart|target|costco|tesco|boots|specsavers|carrefour|lulu)$/i.test(s)) {
    return true;
  }
  const hasCommercialNoun = /\b(?:store|stores|shop|shops|clinic|clinics|hospital|hospitals|doctor|doctors|dentist|dentists|service|services|contractor|contractors|dealer|dealers|agency|agencies|center|centre|mills?|studio|company|companies|firm|firms|lab|labs|institute|college|school|hotel|restaurant|salon)\b/i.test(s);
  const words = s.split(/\s+/).filter(Boolean);
  // Proper-noun phrase with no generic category noun is likely a specific business/brand name
  if (words.length <= 2 && !hasCommercialNoun && /^[A-Z]/.test(s)) return true;
  return false;
}

function buildLearnedFilterPatterns(cleanQuery = '') {
  const tokens = String(cleanQuery || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ''))
    .filter((w) => w.length >= 3 && !/^(?:near|best|top|service|services|center|centre|company|store|stores|shop|shops|farm|unit)$/i.test(w));
  const stems = Array.from(new Set(tokens.map((w) => w.replace(/(?:ing|ers?|ies|ed|s)$/i, '')).filter((w) => w.length >= 3)));
  if (stems.length === 0) return { strictPattern: null, rejectPattern: null };
  return {
    strictPattern: `(?:${stems.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    rejectPattern: '\\b(shopping\\s*mall|general\\s*store|kirana|beauty\\s*salon|barber)\\b'
  };
}

function compilePattern(pat) {
  if (!pat) return null;
  if (pat instanceof RegExp) return pat;
  if (typeof pat === 'string') {
    try { return new RegExp(pat, 'i'); } catch (_) { return null; }
  }
  return null;
}

function getOrLearnCategory(rawQuery = '', countryCode = 'IN') {
  const clean = String(rawQuery || '').trim();
  if (!clean || clean.length < 2 || isLikelyBrandOrFranchise(clean)) return null;

  loadLearnedCategories();
  const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

  if (learnedMap.has(slug)) {
    const existing = learnedMap.get(slug);
    existing.hits = (existing.hits || 1) + 1;
    existing.lastUsed = new Date().toISOString();
    if (!existing.strictPattern) {
      const pats = buildLearnedFilterPatterns(clean);
      existing.strictPattern = pats.strictPattern;
      existing.rejectPattern = pats.rejectPattern;
    }
    scheduleSave();
    return {
      ...existing,
      strictFilterRe: compilePattern(existing.strictFilterRe || existing.strictPattern),
      rejectRe: compilePattern(existing.rejectRe || existing.rejectPattern)
    };
  }

  const intentType = deduceIntentType(clean);
  const sector = deduceSector(clean, intentType);
  const subvectors = generateSemanticSubcategories(clean, intentType);
  const title = toTitleCase(clean);
  const { strictPattern, rejectPattern } = buildLearnedFilterPatterns(clean);

  const newEntry = {
    key: slug,
    label: title,
    sector,
    intentType,
    isGeneric: false,
    isParticular: true,
    isLearned: true,
    mode: 'particular',
    countryCode: String(countryCode || 'IN').toUpperCase(),
    subvectors,
    strictPattern,
    rejectPattern,
    hits: 1,
    createdAt: new Date().toISOString(),
    lastUsed: new Date().toISOString()
  };

  learnedMap.set(slug, newEntry);
  scheduleSave();
  return {
    ...newEntry,
    strictFilterRe: compilePattern(strictPattern),
    rejectRe: compilePattern(rejectPattern)
  };
}

function clearLearnedCategories() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  learnedMap = new Map();
  try {
    if (fs.existsSync(LEARNED_FILE)) fs.unlinkSync(LEARNED_FILE);
  } catch (_) {}
}

module.exports = {
  getOrLearnCategory,
  deduceIntentType,
  deduceSector,
  generateSemanticSubcategories,
  loadLearnedCategories,
  clearLearnedCategories
};
