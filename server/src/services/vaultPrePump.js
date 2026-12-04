'use strict';

/**
 * server/src/services/vaultPrePump.js
 * Non-Blocking Wave-0 Hierarchical Vault Pre-Pump.
 *
 * Queries the permanent Admin Master Vault (including user-archived leads) for
 * verified businesses matching the target City/Country + exact Category OR its
 * full Umbrella/Subcategory Tree (strictly filtered by passesUniversalPurityGate).
 *
 * CRITICAL CONTRACT:
 * - ZERO zone caching and ZERO zone skipping: this ONLY pre-pumps existing
 *   verified leads at t=0ms so users get instant results while 100% of live
 *   zone-to-zone scraping & contact enrichment executes uninterrupted.
 */

const crypto = require('crypto');
const store = require('../store');
const sse = require('../sse');
const { resolveUmbrella } = require('../taxonomy/umbrellas');
const { classifyQuery, passesUniversalPurityGate } = require('../taxonomy/classifier');

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cityMatches(lead, targetCity, targetCountry, extraCities = []) {
  const cc = String(targetCountry || '').toUpperCase().trim();
  const leadCc = String(lead.country || '').toUpperCase().trim();
  if (cc && leadCc && cc !== leadCc) return false;

  const target = norm(targetCity);
  if (!target) return false;
  const hay = norm(`${lead.city || ''} ${lead.district || ''} ${lead.state || ''} ${lead.address || ''} ${lead.area || ''} ${lead.ward || ''}`);
  if (!hay) return false;
  if (hay.includes(target)) return true;
  const cleanTarget = target.replace(/\b(district|county|region|emirate|parish|borough|shire|lga)\b/g, '').trim();
  if (cleanTarget && cleanTarget.length >= 3 && hay.includes(cleanTarget)) return true;
  for (const alt of extraCities || []) {
    const na = norm(alt);
    if (na && na.length >= 3 && hay.includes(na)) return true;
  }
  // Handle common city aliases (e.g. Bengaluru / Bangalore, New York / NYC)
  if ((target === 'bengaluru' && hay.includes('bangalore')) || (target === 'bangalore' && hay.includes('bengaluru'))) return true;
  if ((target === 'new york' && /\b(nyc|manhattan|brooklyn|queens|bronx)\b/.test(hay))) return true;
  return false;
}

const GENERIC_PUMP_TOKENS = new Set([
  'near', 'best', 'center', 'centre', 'centers', 'centres', 'india',
  'service', 'services', 'store', 'stores', 'shop', 'shops', 'showroom', 'showrooms',
  'dealer', 'dealers', 'supplier', 'suppliers', 'company', 'companies', 'firm', 'firms',
  'enterprise', 'enterprises', 'agency', 'agencies', 'product', 'products', 'equipment',
  'world', 'point', 'house', 'mart', 'solution', 'solutions'
]);

function buildCategoryMatchTokens(query, queriesToRun = []) {
  const qNorm = norm(query);
  const queryWantsHardware = /\bhardware\b/.test(qNorm);
  const tokens = new Set();
  const addTokens = (text) => {
    const clean = norm(text);
    if (clean.length >= 3 && !GENERIC_PUMP_TOKENS.has(clean)) tokens.add(clean);
    for (const w of clean.split(' ')) {
      if (w.length < 4) continue;
      if (GENERIC_PUMP_TOKENS.has(w)) continue;
      if (w === 'hardware' && !queryWantsHardware) continue;
      tokens.add(w);
    }
  };
  addTokens(query);
  for (const q of (queriesToRun || [])) addTokens(q);
  const umbrella = resolveUmbrella(query);
  if (umbrella?.subcategories) {
    for (const sub of umbrella.subcategories.slice(0, 24)) addTokens(sub);
  }
  return Array.from(tokens);
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesCategoryTree(lead, specificity, tokens) {
  if (specificity) {
    try {
      if (!passesUniversalPurityGate(lead, specificity)) return false;
    } catch (_) {
      return false;
    }
    const wantsHealthcare = specificity.intentType === 'healthcare' || specificity.sector === 'medical';
    if (!wantsHealthcare && /healthcare\s*&\s*medical/i.test(String(lead?.businessModel || ''))) {
      return false;
    }
  }
  // Never trust historical echoed searchQuery or old cached subcategory tags to re-pump wrongly categorized old leads
  const leadText = norm(`${lead.name || ''} ${lead.category || ''}`);
  if (!leadText) return false;
  return tokens.some((t) => new RegExp(`\\b${escapeRegExp(t)}`, 'i').test(leadText));
}

function pumpMatchingVaultLeads({
  query,
  city,
  country = 'IN',
  queriesToRun = [],
  sessionId,
  ownerUserId = 'default',
  isAdmin = false,
  searchSandboxId = '',
  sseAudience = {},
  maxPump = 2500,
  withinBoundsFn = null,
  onLeadPumped = null
} = {}) {
  if (!query || !city || !sessionId) return { pumpedCount: 0, pumpedLeads: [] };
  const cleanOwner = String(ownerUserId || '').trim();
  if (!isAdmin && (!cleanOwner || cleanOwner === 'default')) {
    return { pumpedCount: 0, pumpedLeads: [] };
  }

  const allVaultLeads = store.getAllVendors({ includeHidden: Boolean(isAdmin) });
  if (!Array.isArray(allVaultLeads) || allVaultLeads.length === 0) {
    return { pumpedCount: 0, pumpedLeads: [] };
  }

  const tokens = buildCategoryMatchTokens(query, queriesToRun);
  const specificity = typeof classifyQuery === 'function' ? classifyQuery(query, country) : null;
  const seen = new Set();
  const pumpedLeads = [];

  // Iterate newest-first; non-admin tenants only ever see their own previously scraped leads
  for (let i = allVaultLeads.length - 1; i >= 0; i--) {
    const candidate = allVaultLeads[i];
    if (pumpedLeads.length >= maxPump) break;
    if (!candidate || !candidate.name) continue;
    if (!isAdmin && (candidate.userHidden || String(candidate.ownerUserId || '') !== cleanOwner)) continue;
    if (!cityMatches(candidate, city, country)) continue;
    if (typeof withinBoundsFn === 'function' && !withinBoundsFn(candidate)) continue;
    if (!matchesCategoryTree(candidate, specificity, tokens)) continue;

    const dedupeKey = `${norm(candidate.name)}|${String(candidate.phone || '').replace(/\D/g, '').slice(-8) || norm(candidate.website || candidate.address || '')}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const presentSubcategory = Array.isArray(queriesToRun) && queriesToRun[0] ? queriesToRun[0] : query;
    const clonedId = `vlt_${crypto.createHash('sha1').update(`${sessionId}|${candidate.id || dedupeKey}`).digest('hex').slice(0, 14)}`;
    const cloned = {
      ...candidate,
      id: clonedId,
      sessionId,
      ownerUserId,
      searchSandboxId: searchSandboxId || candidate.searchSandboxId || '',
      searchQuery: query,
      query,
      subcategory: presentSubcategory,
      matchedSubcategory: presentSubcategory,
      userHidden: false,
      vaultPumped: true,
      scrapedAt: new Date().toISOString()
    };

    try {
      const saved = store.saveVendor(cloned, sessionId);
      const baseLead = (saved && saved.lead) ? saved.lead : cloned;
      if (baseLead && baseLead.userHidden) {
        baseLead.userHidden = false;
      }
      const out = {
        ...baseLead,
        sessionId,
        ownerUserId,
        searchSandboxId: searchSandboxId || baseLead.searchSandboxId || '',
        searchQuery: query,
        userHidden: false,
        vaultPumped: true
      };
      sse.broadcastVendor(out, sessionId, sseAudience);
      if (typeof onLeadPumped === 'function') onLeadPumped(out);
      pumpedLeads.push(out);
    } catch (_) {
      // Never disturb the live sweep if a single vault row fails to clone
    }
  }

  return { pumpedCount: pumpedLeads.length, pumpedLeads };
}

function collectMatchingVaultLeads({
  query,
  city,
  country = 'IN',
  queriesToRun = [],
  extraCities = [],
  ownerUserId = 'default',
  isAdmin = false,
  maxPump = 2500,
  withinBoundsFn = null
} = {}) {
  if (!query || !city) return [];
  const cleanOwner = String(ownerUserId || '').trim();
  if (!isAdmin && (!cleanOwner || cleanOwner === 'default')) return [];
  const allVaultLeads = store.getAllVendors({ includeHidden: Boolean(isAdmin) });
  if (!Array.isArray(allVaultLeads) || allVaultLeads.length === 0) return [];
  const tokens = buildCategoryMatchTokens(query, queriesToRun);
  const specificity = typeof classifyQuery === 'function' ? classifyQuery(query, country) : null;
  const seen = new Set();
  const matched = [];
  for (let i = allVaultLeads.length - 1; i >= 0; i--) {
    const candidate = allVaultLeads[i];
    if (matched.length >= maxPump) break;
    if (!candidate || !candidate.name) continue;
    if (!isAdmin && (candidate.userHidden || String(candidate.ownerUserId || '') !== cleanOwner)) continue;
    const okCity = cityMatches(candidate, city, country, extraCities);
    if (!okCity && !(typeof withinBoundsFn === 'function' && withinBoundsFn(candidate))) continue;
    if (!matchesCategoryTree(candidate, specificity, tokens)) continue;
    const dedupeKey = `${norm(candidate.name)}|${String(candidate.phone || '').replace(/\D/g, '').slice(-8) || norm(candidate.website || candidate.address || '')}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    matched.push({ candidate, dedupeKey });
  }
  return matched;
}

async function pumpMatchingVaultLeadsOrganic({
  query,
  city,
  country = 'IN',
  queriesToRun = [],
  extraCities = [],
  sessionId,
  ownerUserId = 'default',
  isAdmin = false,
  searchSandboxId = '',
  sseAudience = {},
  maxPump = 2500,
  batchSize = 20,
  intervalMs = 450,
  signal = null,
  withinBoundsFn = null,
  onLeadPumped = null
} = {}) {
  if (!query || !city || !sessionId) return { pumpedCount: 0, pumpedLeads: [] };
  const matched = collectMatchingVaultLeads({ query, city, country, queriesToRun, extraCities, ownerUserId, isAdmin, maxPump, withinBoundsFn });
  if (matched.length === 0) return { pumpedCount: 0, pumpedLeads: [] };

  const presentSubcategory = Array.isArray(queriesToRun) && queriesToRun[0] ? queriesToRun[0] : query;
  const pumpedLeads = [];
  for (let i = 0; i < matched.length; i += batchSize) {
    if (signal?.aborted) break;
    const chunk = matched.slice(i, i + batchSize);
    for (const { candidate, dedupeKey } of chunk) {
      if (signal?.aborted) break;
      const clonedId = `vlt_${crypto.createHash('sha1').update(`${sessionId}|${candidate.id || dedupeKey}`).digest('hex').slice(0, 14)}`;
      const cloned = {
        ...candidate,
        id: clonedId,
        sessionId,
        ownerUserId,
        searchSandboxId: searchSandboxId || candidate.searchSandboxId || '',
        searchQuery: query,
        query,
        subcategory: presentSubcategory,
        matchedSubcategory: presentSubcategory,
        userHidden: false,
        vaultPumped: true,
        organicServerSync: true,
        scrapedAt: new Date().toISOString()
      };
      try {
        const saved = store.saveVendor(cloned, sessionId);
        const baseLead = (saved && saved.lead) ? saved.lead : cloned;
        if (baseLead && baseLead.userHidden) baseLead.userHidden = false;
        const out = {
          ...baseLead,
          sessionId,
          ownerUserId,
          searchSandboxId: searchSandboxId || baseLead.searchSandboxId || '',
          searchQuery: query,
          userHidden: false,
          vaultPumped: true,
          organicServerSync: true
        };
        sse.broadcastVendor(out, sessionId, sseAudience);
        if (typeof onLeadPumped === 'function') onLeadPumped(out);
        pumpedLeads.push(out);
      } catch (_) {}
    }
    if (i + batchSize < matched.length && !signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
  return { pumpedCount: pumpedLeads.length, pumpedLeads };
}

module.exports = {
  pumpMatchingVaultLeads,
  pumpMatchingVaultLeadsOrganic,
  collectMatchingVaultLeads,
  buildCategoryMatchTokens,
  cityMatches
};
