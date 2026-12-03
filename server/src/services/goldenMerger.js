'use strict';

/**
 * server/src/services/goldenMerger.js
 * Cross-Engine GoldenRecord Deduplication (3-Pass Cascade),
 * Token-Set Similarity (>= 88%), Source Trust Hierarchy, & Quality Scoring (0-100).
 */

const { isSharedDirectoryHost, getRegistrableDomain } = require('../taxonomy/safetyFilter');

const SOURCE_TRUST_RANK = {
  gmap_direct_rpc: 5,
  gosom_google_maps_fast: 5,
  bing_local: 4,
  openstreetmap_poi: 3,
  justdial_turbo: 3,
  justdial_tls: 3,
  sulekha_directory: 3,
  yellowpages_tls: 3,
  yell_directory: 3,
  yp_au_directory: 3,
  uae_directory: 3,
  extension_offline_tab: 2,
  directory: 2,
  deep_web_serp: 1,
  social_instagram: 1,
  social_facebook: 1,
  social_linkedin: 1,
  polyglot: 1
};

function trustRank(source = '') {
  return SOURCE_TRUST_RANK[String(source || '').toLowerCase()] || 1;
}

const TOKEN_IGNORE = new Set(['the', 'and', 'of', 'in', 'at', 'by', 'ltd', 'inc', 'llc', 'pvt', 'limited', 'corp', 'co']);

const BRAND_STRIP_WORDS = new Set([
  'hospital', 'hospitals', 'hosp', 'multi', 'multispeciality', 'multispecialty',
  'super', 'superspeciality', 'superspecialty', 'speciality', 'specialty',
  'clinic', 'clinics', 'center', 'centre', 'medical', 'healthcare', 'health',
  'care', 'nursing', 'home', 'pvt', 'ltd', 'limited', 'private', 'dr', 'doctor',
  'doctors', 'in', 'and', 'the', 'of', 'for', 'institute', 'research',
  'diagnostic', 'diagnostics', 'dental', 'eye', 'children', 'childrens',
  'maternity', 'ortho', 'orthopedic', 'orthopaedic', 'neuro', 'cardiac',
  'heart', 'trauma', 'emergency', 'ent', 'skin', 'kidney', 'cancer',
  'fertility', 'ivf', 'general', 'govt', 'government', 'nabh', 'accredited',
  'best', 'group', 'unit', 'department'
]);

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractBrandCore(name = '', city = '') {
  let s = String(name || '').toLowerCase();
  s = s.replace(/\|.*$/g, '');
  s = s.replace(/\s*[-–—]\s*(?:best|top|near|opp|in|behind|beside).*$/gi, '');
  s = s.replace(/\b(?:department|dept|unit|division|wing)\s+(?:of|for)\b[\s\S]*$/gi, '');
  s = s.replace(/^.*?\b(?:at\s+birthright\s+by|by)\s+/i, '');
  if (city) {
    const escapedCity = escapeRegex(city.toLowerCase().trim());
    if (escapedCity) s = s.replace(new RegExp(`\\b${escapedCity}\\b`, 'g'), '');
  }
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  const tokens = s.split(/\s+/).map(stemToken).filter((t) => t.length >= 2 && !BRAND_STRIP_WORDS.has(t));
  return tokens.slice(0, 3).join('');
}

function cleanBusinessNameForDedupe(name = '', city = '') {
  let s = String(name || '').trim();
  s = s.replace(/['’`]/g, '');
  if (city) {
    const escapedCity = escapeRegex(city.trim());
    if (escapedCity) {
      const cRe = new RegExp(`\\s*[-–—|,]?\\s*\\b${escapedCity}\\b\\s*$`, 'i');
      s = s.replace(cRe, '');
    }
  }
  s = s.replace(/\s*[-–—|,]\s*[A-Za-z\s]+$/g, '');
  s = s.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.toLowerCase();
}

function stemToken(w) {
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) {
    return w.slice(0, -1);
  }
  return w;
}

function normalizeTokens(name = '') {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(?:opp\.?|opposite|near|beside|behind|in\s+front\s+of)\b[\s\S]*$/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map(stemToken)
    .filter((w) => w.length >= 2 && !TOKEN_IGNORE.has(w));
}

function tokenSetRatio(a, b) {
  const ta = new Set(normalizeTokens(a));
  const tb = new Set(normalizeTokens(b));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  const union = new Set([...ta, ...tb]).size;
  const maxSet = Math.max(ta.size, tb.size);
  const dice = (2 * inter) / (ta.size + tb.size);
  const subset = inter / Math.min(ta.size, tb.size);
  if (inter === Math.min(ta.size, tb.size) && Math.min(ta.size, tb.size) >= 2 && maxSet <= 4) {
    return 0.90;
  }
  return Math.max(dice, inter / union, subset >= 1.0 && ta.size === tb.size ? 1.0 : 0);
}

function computeQualityScore(lead = {}) {
  let score = 0;
  if (lead.category || lead.matchedSubcategory) score += 20;
  const sc = Number(lead.sourceCount || (Array.isArray(lead.sources) ? lead.sources.length : 1));
  score += sc >= 3 ? 20 : sc === 2 ? 14 : 6;
  if (lead.mobilePhone || lead.isMobile) score += 20;
  else if (lead.phone || lead.landlinePhone) score += 12;
  if (lead.emailVerified) score += 15;
  else if (lead.email) score += 8;
  if (lead.website && !isSharedDirectoryHost(lead.website)) score += 10;
  const socials = [lead.instagram, lead.facebook, lead.linkedin, lead.youtube, lead.twitter].filter(Boolean).length;
  score += Math.min(5, socials * 2);
  const reviews = Number(lead.reviewsCount || 0);
  if (reviews >= 20) score += 10;
  else if (reviews >= 3) score += 5;
  return Math.max(0, Math.min(100, Math.round(score)));
}

const UNIVERSAL_MISMATCH_RE = /\b(?:computer\s*(?:repair)|electronics\s*(?:repair)|saw\s*mill|timber|public\s*bathroom|public\s*toilet|restroom)\b/i;
const RETAIL_NOISE_RE = /\b(?:book\s*store|stationery|computer\s*(?:store|shop)|electronics\s*(?:store)|electrical\s*(?:supply\s*)?(?:store|shop)|cell\s*phone\s*store|mobile\s*(?:phone\s*)?store|sporting\s*goods|seed\s*store|fertilizer\s*shop|shoe\s*store|clothing\s*store|apparel|supermarket|shopping\s*mall|general\s*store|bakery|beauty\s*salon|beauty\s*supply|dental\s*lab|veterinary)\b/i;
const STOP_QUERY_WORDS = new Set(['stores', 'store', 'shops', 'shop', 'dealers', 'dealer', 'suppliers', 'supplier', 'services', 'service', 'contractors', 'contractor', 'center', 'centre', 'companies', 'company', 'agency', 'agencies', 'in', 'at', 'near', 'around', 'the', 'and', 'for', 'best', 'top', 'all']);

const COMMODITY_QUERY_RE = /\b(?:turmeric|chilli|cotton|grain|flour|dall|spice|spices|agro|oil|rice|seed|seeds|pulses|paddy|tobacco|copra|coffee|tea|wheat|corn|maize)\b/i;
const COMMODITY_CONTAINER_CAT_RE = /\b(?:flour\s*mill|oil\s*mill|rice\s*mill|dall\s*mill|grain\s*mill|spice|mandi|wholesaler|wholesalers|trader|traders|agro|food\s*processing|processing\s*plant|commodity|produce)\b/i;
const GENERIC_CONTAINER_TOKENS = new Set([
  'school', 'schools', 'college', 'colleges', 'institute', 'institutes', 'academy', 'academies',
  'hotel', 'hotels', 'lab', 'labs', 'clinic', 'clinics', 'hospital', 'hospitals', 'club', 'clubs',
  'center', 'centre', 'centers', 'centres', 'store', 'stores', 'shop', 'shops', 'service', 'services',
  'company', 'companies', 'agency', 'agencies', 'studio', 'studios', 'kitchen', 'kitchens', 'mill', 'mills',
  'contractor', 'contractors', 'dealer', 'dealers', 'supplier', 'suppliers', 'park', 'parks'
]);

function computeRelevanceScore(lead = {}, queryContext = {}) {
  const query = String(queryContext.query || lead.query || lead.searchCategory || '').trim().toLowerCase();
  const targetCity = String(queryContext.city || lead.searchCity || lead.targetCity || '').trim().toLowerCase();
  if (!query) return 100;

  let score = 0;
  const leadCat = String(lead.category || lead.matchedSubcategory || lead.subcategory || '').toLowerCase();
  const leadName = String(lead.name || lead.title || '').toLowerCase();
  const leadCity = String(lead.city || lead.locality || lead.address || '').toLowerCase();

  const queryTokens = query
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => (t.length >= 3 || /^(?:it|ac|ca|pg|tv|ev|hr|ai|ux|ui|pr)$/i.test(t)) && !STOP_QUERY_WORDS.has(t));

  const qualifierTokens = queryTokens.filter((t) => !GENERIC_CONTAINER_TOKENS.has(t));
  const containerTokens = queryTokens.filter((t) => GENERIC_CONTAINER_TOKENS.has(t));
  const isCompoundOr = /(?:&|\/|\band\b|,)/i.test(query);
  const enforceQualifier = !isCompoundOr && qualifierTokens.length >= 1 && containerTokens.length >= 1 && !COMMODITY_QUERY_RE.test(query);
  const combinedLeadText = `${leadName} ${leadCat}`;
  const hasBizSchoolSyn = /\bbusiness\b/i.test(query) && /\bschools?\b/i.test(query) && /\b(business|mba|pgdm|b[\s-]*school|management|iim|isb|commerce)\b/i.test(combinedLeadText);
  const qualifierMatched = !enforceQualifier || hasBizSchoolSyn || qualifierTokens.some((tok) =>
    combinedLeadText.includes(tok) || (tok.length >= 4 && combinedLeadText.includes(tok.slice(0, 4)))
  );

  const isNoiseCat = UNIVERSAL_MISMATCH_RE.test(leadCat) || (RETAIL_NOISE_RE.test(leadCat) && !RETAIL_NOISE_RE.test(query) && !/\b(?:salon|hair|parlou?r|spa|beauty|bake\w*|cake|sweet|pastr\w*|patisser\w*|pet|animal|vet\w*|book|stationer|dental|lab|diagnost|kirana|grocer\w*|provision|mall|plaza|department|supermarket|store|shop|dealer|paint|tile|hardware|cloth\w*|garment|saree|shoe|footwear)\b/i.test(query));
  const queryWantsNoise = UNIVERSAL_MISMATCH_RE.test(query) || queryTokens.some((tok) => leadCat.includes(tok) || leadName.includes(tok));

  let hasMismatchedCat = false;
  if (isNoiseCat && !queryWantsNoise) {
    hasMismatchedCat = true;
  } else if (queryContext.rejectRe && queryContext.rejectRe instanceof RegExp && queryContext.rejectRe.test(combinedLeadText)) {
    hasMismatchedCat = true;
  } else if (enforceQualifier && !qualifierMatched) {
    hasMismatchedCat = true;
  }

  // 1. Category alignment (+45 or -65)
  if (hasMismatchedCat) {
    score -= 65;
  } else if (leadCat) {
    const matchPool = enforceQualifier ? qualifierTokens : queryTokens;
    const catMatchesQuery = hasBizSchoolSyn
      || (queryContext.strictFilterRe instanceof RegExp && (queryContext.strictFilterRe.test(leadCat) || queryContext.strictFilterRe.test(leadName)))
      || matchPool.some((tok) => leadCat.includes(tok) || (tok.length >= 4 && leadCat.includes(tok.slice(0, 4))));
    if (catMatchesQuery) {
      score += 45;
    } else if (lead.matchedSubcategory && matchPool.some((tok) => String(lead.matchedSubcategory).toLowerCase().includes(tok))) {
      score += 25;
    } else {
      score += 10;
    }
  }

  // 1.5. Commodity / Agribusiness Container Category Boost (+25)
  if (COMMODITY_QUERY_RE.test(query) && (COMMODITY_CONTAINER_CAT_RE.test(leadCat) || COMMODITY_CONTAINER_CAT_RE.test(leadName))) {
    score += 25;
  }

  // 2. Core query keyword in business name (+35)
  const namePool = enforceQualifier ? qualifierTokens : queryTokens;
  const nameMatchesQuery = !hasMismatchedCat && (hasBizSchoolSyn || namePool.some((tok) => leadName.includes(tok) || (tok.length >= 4 && leadName.includes(tok.slice(0, 4)))));
  if (nameMatchesQuery) {
    score += 35;
  }

  // 3. Within target city/geo boundary (+20)
  if (targetCity) {
    if (leadCity.includes(targetCity)) {
      score += 20;
    } else if (lead.lat && lead.lng) {
      score += 15;
    }
  } else if (lead.city || (lead.lat && lead.lng)) {
    score += 20;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

function dedupeByCompanyDomain(leads = []) {
  const out = [];
  const byDom = new Map();
  for (const lead of leads) {
    const dom = lead.website && !isSharedDirectoryHost(lead.website) ? getRegistrableDomain(lead.website) : '';
    const key = dom ? `dom:${dom}` : `brand:${normalizeTokens(lead.name).join('_')}_${String(lead.country || '').toLowerCase()}`;
    const prev = byDom.get(key);
    if (!prev) {
      byDom.set(key, lead);
      out.push(lead);
    } else if (computeQualityScore(lead) > computeQualityScore(prev)) {
      const idx = out.indexOf(prev);
      if (idx !== -1) out[idx] = lead;
      byDom.set(key, lead);
    }
  }
  return out;
}

const truthy = (v) => v === true || v === 'true' || v === '1' || v === 1;
const toArr = (v) => (Array.isArray(v) ? v : (v ? String(v).split(',') : [])).map((x) => String(x).trim().toLowerCase()).filter(Boolean);

function applyUniversalFilters(leads = [], filters = {}) {
  let list = Array.isArray(leads) ? leads : [];
  const f = filters || {};

  // Tenant boundary: callers that are not admin must pass their user id here.
  // Leads without an owner are legacy/vault records and are admin-only.
  if (f.ownerUserId) {
    const owner = String(f.ownerUserId);
    list = list.filter((l) => String(l.ownerUserId || '') === owner);
  }

  if (f.country) {
    const c = String(f.country).toUpperCase();
    list = list.filter((l) => l.country && l.country.toUpperCase() === c);
  }
  if (f.state) {
    const st = String(f.state).toLowerCase();
    list = list.filter((l) => String(l.state || '').toLowerCase() === st || String(l.address || '').toLowerCase().includes(st));
  }
  if (f.city) {
    const c = String(f.city).toLowerCase();
    list = list.filter((l) => l.city && l.city.toLowerCase().includes(c));
  }
  if (f.area) {
    const ar = String(f.area).toLowerCase();
    list = list.filter((l) => `${l.area || ''} ${l.locality || ''} ${l.address || ''}`.toLowerCase().includes(ar));
  }
  const pc = f.postalCode || f.postal_code || f.pincode;
  if (pc) {
    const cleanPc = String(pc).replace(/\s+/g, '').toUpperCase();
    list = list.filter((l) => String(l.postalCode || l.pincode || '').replace(/\s+/g, '').toUpperCase() === cleanPc);
  }
  if (f.search) {
    const q = String(f.search).toLowerCase();
    list = list.filter((l) => (l.name && l.name.toLowerCase().includes(q)) || (l.phone && l.phone.includes(q)));
  }

  const bs = String(f.businessStatus || f.business_status || '').toUpperCase();
  if (bs) {
    list = list.filter((l) => String(l.businessStatus || 'OPERATIONAL').toUpperCase() === bs);
  } else {
    list = list.filter((l) => String(l.businessStatus || 'OPERATIONAL').toUpperCase() !== 'CLOSED_PERMANENTLY');
  }

  const incCats = toArr(f.googleCategoryInclude || f.google_category_include);
  if (incCats.length) list = list.filter((l) => incCats.some((c) => `${l.category || ''} ${l.matchedSubcategory || ''}`.toLowerCase().includes(c)));
  const excCats = toArr(f.googleCategoryExclude || f.google_category_exclude);
  if (excCats.length) list = list.filter((l) => !excCats.some((c) => String(l.category || '').toLowerCase().includes(c)));

  if (truthy(f.hasMobile || f.has_mobile)) list = list.filter((l) => Boolean(l.mobilePhone || l.isMobile));
  if (truthy(f.hasWhatsApp || f.has_whatsapp)) list = list.filter((l) => Boolean(l.whatsappLink || l.whatsappAvailable));
  if (truthy(f.hasLandline || f.has_landline)) list = list.filter((l) => Boolean(l.landlinePhone || l.isLandline));
  if (truthy(f.hasEmail || f.has_email)) list = list.filter((l) => Boolean(l.email));
  if (truthy(f.hasVerifiedEmail || f.has_verified_email)) list = list.filter((l) => Boolean(l.emailVerified && l.email));
  if (truthy(f.hasWebsite || f.has_website)) list = list.filter((l) => Boolean(l.website));
  if (truthy(f.hasInstagram || f.has_instagram)) list = list.filter((l) => Boolean(l.instagram));
  if (truthy(f.hasFacebook || f.has_facebook)) list = list.filter((l) => Boolean(l.facebook));
  if (truthy(f.hasLinkedin || f.has_linkedin)) list = list.filter((l) => Boolean(l.linkedin));
  if (truthy(f.hasYoutube || f.has_youtube)) list = list.filter((l) => Boolean(l.youtube));

  const minR = Number(f.minRating ?? f.min_rating);
  if (Number.isFinite(minR) && minR > 0) list = list.filter((l) => Number(l.rating || 0) >= minR);
  const maxR = Number(f.maxRating ?? f.max_rating);
  if (Number.isFinite(maxR) && maxR > 0) list = list.filter((l) => Number(l.rating || 0) <= maxR);
  const minRev = Number(f.minReviews ?? f.min_reviews);
  if (Number.isFinite(minRev) && minRev > 0) list = list.filter((l) => Number(l.reviewsCount || 0) >= minRev);
  const maxRev = Number(f.maxReviews ?? f.max_reviews);
  if (Number.isFinite(maxRev) && maxRev > 0) list = list.filter((l) => Number(l.reviewsCount || 0) <= maxRev);
  const minQ = Number(f.minQualityScore ?? f.min_quality_score);
  if (Number.isFinite(minQ) && minQ > 0) list = list.filter((l) => computeQualityScore(l) >= minQ);
  const minRel = Number(f.minRelevanceScore ?? f.min_relevance_score);
  if (Number.isFinite(minRel) && minRel > 0) {
    list = list.filter((l) => computeRelevanceScore(l, f) >= minRel);
  } else if (f.filterRelevance !== false && (f.query || f.searchCategory)) {
    list = list.filter((l) => computeRelevanceScore(l, f) >= 40);
  }
  const minS = Number(f.minSourcesCount ?? f.min_sources_count);
  if (Number.isFinite(minS) && minS > 1) list = list.filter((l) => Number(l.sourceCount || (Array.isArray(l.sources) ? l.sources.length : 1)) >= minS);

  const dedupMode = String(f.dedupMode || f.dedup_mode || 'strict_branch').toLowerCase();
  if (dedupMode === 'strict_company') {
    list = dedupeByCompanyDomain(list);
  }
  return list;
}

module.exports = {
  SOURCE_TRUST_RANK,
  trustRank,
  tokenSetRatio,
  extractBrandCore,
  cleanBusinessNameForDedupe,
  computeQualityScore,
  computeRelevanceScore,
  dedupeByCompanyDomain,
  applyUniversalFilters
};
