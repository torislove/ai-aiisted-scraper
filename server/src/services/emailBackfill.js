'use strict';

/**
 * emailBackfill.js — idempotent contact backfill for existing leads.
 *
 * Finds every lead with a website but no usable email, crawls the site once per
 * domain (shared-domain cache in contactExtractor), and writes back email,
 * phones, socials, decision maker, logo/photo. Works for every category and
 * every enabled country because it filters only on "has website, missing email".
 *
 * Safe to re-run: leads that already have a valid email are skipped.
 */

const store = require('../store');
const { extractDeepBusinessContacts } = require('../engines/contactExtractor');
const { rescueEmailAndWebsiteViaSerp } = require('./leadEnricher');
const { isValidBusinessEmail, getRegistrableDomain, isSharedDirectoryHost } = require('../taxonomy/safetyFilter');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Directories and social profiles never publish the business's own email.
const SKIP_HOSTS = /(^|\.)(localsearch\.com|healthgrades\.com|zocdoc\.com|doximity\.com|practo\.com|yelp\.[a-z.]+|yellowpages\.[a-z.]+|mapquest\.com|facebook\.com|linkedin\.com|instagram\.com|twitter\.com|x\.com|google\.[a-z.]+|npi\.net|zomato\.com|zoma\.to|zomato\.onelink\.me|swiggy\.com|swiggy\.in|magicpin\.in|magicpin\.com|eazydiner\.com|dineout\.co\.in|justdial\.com|sulekha\.com|linktr\.ee|wa\.me|bit\.ly)$/i;

function domainOf(lead) {
  try {
    const raw = String(lead.website || '').trim();
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return getRegistrableDomain(withProto) || new URL(withProto).hostname.replace(/^www\./i, '');
  } catch (_) {
    return '';
  }
}

async function backfillEmails({
  country = '',
  query = '',
  city = '',
  ownerUserId = '',
  limit = 500,
  concurrency = 8,
  dryRun = false,
  emailsOnly = true,
  discoverMissingWebsites = false,
  onProgress = () => {}
} = {}) {
  const startedAt = Date.now();
  const filters = { country: country || undefined, city: city || undefined };
  if (ownerUserId) filters.ownerUserId = ownerUserId;

  const all = store.getAllVendors(filters);
  const q = String(query || '').trim().toLowerCase();
  const scoped = q
    ? all.filter((l) => `${l.query || ''} ${l.category || ''} ${l.matchedSubcategory || ''}`.toLowerCase().includes(q))
    : all;

  const missing = scoped.filter((l) => l.website && !isValidBusinessEmail(l.email));
  const skippedDirectories = missing.filter((l) => SKIP_HOSTS.test(domainOf(l))).length;
  const enrichable = missing.filter((l) => !SKIP_HOSTS.test(domainOf(l)));
  const cap = limit > 0 ? Math.min(Number(limit) || 0, enrichable.length) : enrichable.length;
  const targets = enrichable.slice(0, cap);

  // Group by domain so 40 doctors on one hospital site cost one crawl.
  const byDomain = new Map();
  for (const lead of targets) {
    const d = domainOf(lead);
    if (!d) continue;
    if (!byDomain.has(d)) byDomain.set(d, []);
    byDomain.get(d).push(lead);
  }

  let scanned = 0;
  let found = 0;
  let updated = 0;
  const samples = [];
  const domains = [...byDomain.keys()];

  let cursor = 0;
  const worker = async () => {
    while (cursor < domains.length) {
      const domain = domains[cursor++];
      const leads = byDomain.get(domain) || [];
      for (const lead of leads) {
        scanned += 1;
        const before = lead.email || '';
        try {
          await extractDeepBusinessContacts(lead, String(lead.country || country || 'IN').toUpperCase(), { emailOnly: emailsOnly });
        } catch (_) { /* one bad site must not stop the batch */ }
        if (isValidBusinessEmail(lead.email) && lead.email !== before) {
          found += 1;
          if (samples.length < 8) samples.push(`${lead.name} → ${lead.email}`);
          if (!dryRun) {
            try {
              store.saveVendor(lead, lead.sessionId || (Array.isArray(lead.sessionIds) ? lead.sessionIds[0] : '') || '');
              updated += 1;
            } catch (_) { /* keep going */ }
          }
        }
        if (scanned % 25 === 0) {
          onProgress({ scanned, total: targets.length, found, updated, domains: domains.length });
          await sleep(0);
        }
      }
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, Math.min(Number(concurrency) || 8, 16)) }, worker));

  const remaining = enrichable.length - found;
  if (discoverMissingWebsites) {
    const noWebsiteTargets = scoped
      .filter((l) => (!l.website || SKIP_HOSTS.test(domainOf(l))) && !isValidBusinessEmail(l.email))
      .slice(0, cap || 200);
    for (const lead of noWebsiteTargets) {
      scanned += 1;
      const before = lead.email || '';
      try {
        const cc = String(lead.country || country || 'IN').toUpperCase();
        const serpHit = await rescueEmailAndWebsiteViaSerp(lead, cc);
        if (serpHit?.website && !SKIP_HOSTS.test(domainOf({ website: serpHit.website })) && !isSharedDirectoryHost(serpHit.website)) {
          lead.website = serpHit.website;
        }
        if (serpHit?.email && isValidBusinessEmail(serpHit.email) && !isValidBusinessEmail(lead.email)) {
          lead.email = serpHit.email.toLowerCase();
          lead.emails = Array.from(new Set([...(lead.emails || []).filter(isValidBusinessEmail), lead.email]));
        }
        if (lead.website && !SKIP_HOSTS.test(domainOf(lead)) && !isValidBusinessEmail(lead.email)) {
          await extractDeepBusinessContacts(lead, cc, { emailOnly: emailsOnly });
        }
      } catch (_) {}
      if (isValidBusinessEmail(lead.email) && lead.email !== before) {
        found += 1;
        if (samples.length < 8) samples.push(`${lead.name} → ${lead.email}`);
        if (!dryRun) {
          try {
            store.saveVendor(lead, lead.sessionId || (Array.isArray(lead.sessionIds) ? lead.sessionIds[0] : '') || '');
            updated += 1;
          } catch (_) {}
        }
      }
    }
  }
  return {
    ok: true,
    dryRun,
    country: country || 'ALL',
    query: query || '',
    scanned,
    candidates: missing.length,
    processed: targets.length,
    domains: domains.length,
    found,
    updated,
    remaining: Math.max(0, remaining),
    skippedDirectories,
    ms: Date.now() - startedAt,
    samples
  };
}

module.exports = { backfillEmails };
