'use strict';

/**
 * server/src/services/siteConfigStore.js
 * Persistent, Railway-volume-safe Admin Site Control Store:
 *   - Popups & live push campaigns
 *   - 5-market Pricing plans, active offers/coupons & per-plan extension lane policies
 *   - Browser Extension live store URLs (Microsoft Edge, Firefox AMO, Chrome)
 *   - Developer API interest leads & hashed API keys with per-minute rate limiting
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STORAGE_DIR = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT)
  : path.resolve(__dirname, '../../data');
const CONFIG_FILE = path.join(STORAGE_DIR, 'site_config.json');

const OFFICIAL_EDGE_STORE_URL = 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm';

function buildDefaultConfig() {
  return {
    popups: [
      {
        id: 'pop_auto_extension_center',
        title: 'Install Scraper Browser Accelerator',
        message: 'Boost your scraping speed for free using your PC RAM with our official Microsoft Edge & Firefox extension — or skip extensions completely with Premium Server Access.',
        badgeText: 'AUTO-DETECTED BROWSER',
        ctaLabel: 'Install Extension Free',
        ctaUrl: 'auto-extension',
        secondaryCtaLabel: 'Skip Extension → Premium Server Access',
        secondaryCtaUrl: '/pricing',
        format: 'modal',
        theme: 'emerald',
        edition: 'all',
        targetPages: ['/', '/command'],
        delaySec: 1.5,
        frequency: 'session',
        active: true,
        priority: 10,
        createdAt: '2026-12-01T00:00:00.000Z'
      }
    ],
    pricing: {
      pricingVersion: 5,
      strictQuotaMode: true,
      paidPlansComingSoon: false,
      freeQuota: { clientScrapes: 5, masterScrapes: 1 },
      offerBanner: {
        enabled: true,
        headline: 'Save 20% across India, US, UK, AU & UAE with promo WELCOME20',
        discountPct: 20,
        couponCode: 'WELCOME20',
        expiresAt: '',
        ctaLabel: 'Apply Offer',
        ctaUrl: '/pricing'
      },
      promoCodes: [
        {
          id: 'prm_welcome20',
          code: 'WELCOME20',
          headline: '20% Off All Plans & Packs',
          country: 'ALL',
          discountPct: 20,
          bonusClientScrapes: 0,
          bonusMasterScrapes: 0,
          expiresAt: '',
          active: true,
          usedCount: 0,
          redeemedBy: []
        },
        {
          id: 'prm_boost1',
          code: 'BOOST1',
          headline: '+1 Bonus Client City Scrape Free',
          country: 'ALL',
          discountPct: 10,
          bonusClientScrapes: 1,
          bonusMasterScrapes: 0,
          expiresAt: '',
          active: true,
          usedCount: 0,
          redeemedBy: []
        }
      ],
      plans: [
        {
          id: 'starter',
          name: 'Free Starter',
          cadence: 'Free forever · 5 Client + 1 Master',
          blurb: 'Strictly 5 free Client city scrapes + 1 free Master scrape — no 15-day timer',
          active: true,
          popular: false,
          scrapesLabel: '5 Client + 1 Master scrape',
          points: ['5 free Client city scrapes (unlimited leads inside)', '1 free Master District/County scrape included', 'Upgrade anytime or redeem a 5-country promo code'],
          extensionPolicy: { maxLanes: 4, allowClient: true, allowMaster: true },
          prices: { IN: 0, US: 0, GB: 0, AU: 0, AE: 0 }
        },
        {
          id: 'pro',
          name: 'Pro Growth',
          cadence: '/ month',
          blurb: '40 Full Scrapes / mo — unlimited leads inside each scrape',
          active: true,
          popular: true,
          scrapesLabel: '40 Full Scrapes / mo',
          points: ['40 full city/territory scrapes (never per lead)', 'Client + Master unlocked simultaneously', 'Email + Phone + WhatsApp + 10 User-RAM lanes'],
          extensionPolicy: { maxLanes: 10, allowClient: true, allowMaster: true },
          prices: { IN: 3999, US: 69, GB: 55, AU: 105, AE: 249 }
        },
        {
          id: 'enterprise',
          name: 'Enterprise Master',
          cadence: '/ month',
          blurb: '150 Full Scrapes / mo — state-wide scale with zero per-lead tax',
          active: true,
          popular: false,
          scrapesLabel: '150 Full Scrapes / mo',
          points: ['150 full city/state scrapes (unlimited leads)', 'Client + Master simultaneously (5 Sovereign Countries)', 'Developer API v1 + up to 16 User-RAM lanes'],
          extensionPolicy: { maxLanes: 16, allowClient: true, allowMaster: true },
          prices: { IN: 9999, US: 179, GB: 139, AU: 269, AE: 649 }
        },
        {
          id: 'premium_server',
          name: 'Premium Server Access',
          cadence: '/ month',
          blurb: '500 Full Scrapes / mo — zero extension needed, Dedicated Server RAM',
          active: true,
          popular: false,
          noExtensionRequired: true,
          scrapesLabel: '500 Full Scrapes / mo',
          points: [
            '500 full scrapes/mo — zero browser extension required',
            'Client + Master simultaneously on Dedicated Server RAM',
            'Zero-queue priority multi-engine speed + 120 req/min API v1'
          ],
          extensionPolicy: { maxLanes: 24, allowClient: true, allowMaster: true, bypassExtensionGate: true },
          prices: { IN: 19999, US: 349, GB: 279, AU: 529, AE: 1299 }
        }
      ],
      pricingVersion: 4,
      timePasses: [
        {
          id: 'pass_1h',
          name: '1-Hour Power Pass',
          windowLabel: 'Valid for 1 hour',
          scrapes: 5,
          badge: 'INSTANT SPRINT',
          blurb: '5 full city/district scrapes — unlimited leads inside each',
          points: ['5 full scrapes (never charged per lead)', 'Client + Master unlocked simultaneously', 'All Phone + Email + WhatsApp + CSV exports'],
          prices: { IN: 399, US: 12, GB: 9, AU: 18, AE: 45 }
        },
        {
          id: 'pass_5h',
          name: '5-Hour Sprint Pass',
          windowLabel: 'Valid for 5 hours',
          scrapes: 20,
          badge: 'MOST POPULAR',
          popular: true,
          blurb: '20 full scrapes in a 5-hour power window — zero per-lead cap',
          points: ['20 full city/district scrapes (unlimited leads)', 'Client + Master unlocked simultaneously', 'Up to 16 User-RAM lanes + instant exports'],
          prices: { IN: 999, US: 29, GB: 23, AU: 44, AE: 109 }
        },
        {
          id: 'pass_1w',
          name: '1-Week Growth Pass',
          windowLabel: 'Valid for 7 days',
          scrapes: 80,
          badge: 'FULL WEEK',
          blurb: '80 full scrapes across 7 days for campaigns & agencies',
          points: ['80 full city/state scrapes (unlimited leads)', 'Client + Master unlocked simultaneously', 'Priority enrichment + full territory exports'],
          prices: { IN: 2499, US: 59, GB: 47, AU: 89, AE: 219 }
        }
      ],
      payPerScrapePacks: [
        {
          id: 'pack_5_scrapes',
          name: '5 Scrapes Pack',
          scrapes: 5,
          badge: 'NEVER EXPIRES',
          blurb: 'Pay per scrape, never per lead — Client + Master together',
          points: ['5 full city/territory scrapes (unlimited leads each)', 'Client + Master unlocked simultaneously', 'Phone + Email + WhatsApp included · Never expires'],
          prices: { IN: 1199, US: 29, GB: 23, AU: 44, AE: 109 }
        },
        {
          id: 'pack_20_scrapes',
          name: '20 Scrapes Pack',
          scrapes: 20,
          badge: 'BEST VALUE',
          popular: true,
          blurb: '20 full scrapes — save 90%+ vs per-lead competitors',
          points: ['20 full city/district scrapes (unlimited leads each)', 'Client + Master unlocked simultaneously', 'Priority enrichment + CSV/JSON exports · Never expires'],
          prices: { IN: 3499, US: 89, GB: 71, AU: 135, AE: 329 }
        },
        {
          id: 'pack_100_scrapes',
          name: '100 Agency Scrapes Pack',
          scrapes: 100,
          badge: 'AGENCY BULK',
          blurb: 'Lowest cost per scrape for outbound teams & agencies',
          points: ['100 full city/state scrapes (unlimited leads each)', 'Client + Master simultaneously + Developer API v1', 'Priority server compute lane · Never expires'],
          prices: { IN: 11999, US: 299, GB: 239, AU: 449, AE: 1099 }
        }
      ],
      apiPlans: [
        {
          id: 'api_builder',
          name: 'API Builder (Client)',
          cadence: '/ month',
          scrapes: 50,
          rateLimitPerMin: 30,
          concurrentJobs: 3,
          badge: 'CLIENT API',
          prices: { IN: 4999, US: 69, GB: 55, AU: 105, AE: 249 }
        },
        {
          id: 'api_scale',
          name: 'API Scale (Client + Master)',
          cadence: '/ month',
          scrapes: 150,
          rateLimitPerMin: 90,
          concurrentJobs: 8,
          badge: 'POPULAR',
          popular: true,
          prices: { IN: 14999, US: 199, GB: 159, AU: 299, AE: 729 }
        },
        {
          id: 'api_enterprise',
          name: 'API Enterprise Fleet',
          cadence: '/ month',
          scrapes: 620,
          rateLimitPerMin: 240,
          concurrentJobs: 20,
          badge: 'ENTERPRISE API',
          prices: { IN: 39999, US: 499, GB: 399, AU: 749, AE: 1849 }
        }
      ]
    },
    extensions: {
      directServerMode: false,
      latestVersion: '3.3.1',
      liveEdgeVersion: '1.3.0',
      reviewEdgeVersion: '3.0.1',
      edgeUrl: String(process.env.VITE_EXTENSION_STORE_URL_EDGE || OFFICIAL_EDGE_STORE_URL).trim(),
      edgeProductId: 'dfab289c-6f96-484c-814f-6c4be2d2ab93',
      edgeStoreId: '0RDCKFNCZHD2',
      edgeCrxId: 'gcmknikiliglejekhghkdplkjgkjjkdm',
      firefoxUrl: String(process.env.VITE_EXTENSION_STORE_URL_FIREFOX || '').trim(),
      chromeUrl: String(process.env.VITE_EXTENSION_STORE_URL_CHROME || '').trim(),
      releaseNotes: 'Cockpit hardware telemetry, zero-recon transport, and real-time server policy governance.'
    },
    apiProgram: {
      enabled: true,
      publicDocsEnabled: true,
      interestRequests: [],
      apiKeys: []
    },
    updatedAt: new Date().toISOString()
  };
}

let state = buildDefaultConfig();
const keyRateWindows = new Map(); // keyId -> { count, resetAt }

function mergeWithDefaults(parsed) {
  const def = buildDefaultConfig();
  if (!parsed || typeof parsed !== 'object') return def;
  const isV5 = Number(parsed.pricing?.pricingVersion || 0) >= 5;
  let plans = isV5 && Array.isArray(parsed.pricing?.plans) && parsed.pricing.plans.length
    ? [...parsed.pricing.plans]
    : [...def.pricing.plans];
  const defaultPremium = def.pricing.plans.find((p) => p.id === 'premium_server');
  if (defaultPremium && !plans.some((p) => p.id === 'premium_server')) {
    plans.push(defaultPremium);
  }
  const timePasses = isV5 && Array.isArray(parsed.pricing?.timePasses) && parsed.pricing.timePasses.length
    ? parsed.pricing.timePasses
    : def.pricing.timePasses;
  const payPerScrapePacks = isV5 && Array.isArray(parsed.pricing?.payPerScrapePacks) && parsed.pricing.payPerScrapePacks.length
    ? parsed.pricing.payPerScrapePacks
    : def.pricing.payPerScrapePacks;
  const apiPlans = isV5 && Array.isArray(parsed.pricing?.apiPlans) && parsed.pricing.apiPlans.length
    ? parsed.pricing.apiPlans
    : def.pricing.apiPlans;
  const promoCodes = Array.isArray(parsed.pricing?.promoCodes) && parsed.pricing.promoCodes.length
    ? parsed.pricing.promoCodes
    : def.pricing.promoCodes;
  const freeQuota = {
    clientScrapes: Math.max(0, Number(parsed.pricing?.freeQuota?.clientScrapes ?? def.pricing.freeQuota.clientScrapes)),
    masterScrapes: Math.max(0, Number(parsed.pricing?.freeQuota?.masterScrapes ?? def.pricing.freeQuota.masterScrapes))
  };
  const savedPopups = Array.isArray(parsed.popups) ? parsed.popups : [];
  const popups = savedPopups.length > 0 ? savedPopups : def.popups;
  return {
    popups,
    pricing: {
      pricingVersion: 5,
      strictQuotaMode: parsed.pricing?.strictQuotaMode !== undefined ? Boolean(parsed.pricing.strictQuotaMode) : true,
      paidPlansComingSoon: parsed.pricing?.paidPlansComingSoon !== undefined ? Boolean(parsed.pricing.paidPlansComingSoon) : true,
      freeQuota,
      offerBanner: { ...def.pricing.offerBanner, ...(parsed.pricing?.offerBanner || {}) },
      promoCodes,
      plans,
      timePasses,
      payPerScrapePacks,
      apiPlans
    },
    extensions: { ...def.extensions, ...(parsed.extensions || {}) },
    apiProgram: {
      enabled: parsed.apiProgram?.enabled !== false,
      publicDocsEnabled: parsed.apiProgram?.publicDocsEnabled !== false,
      interestRequests: Array.isArray(parsed.apiProgram?.interestRequests) ? parsed.apiProgram.interestRequests : [],
      apiKeys: Array.isArray(parsed.apiProgram?.apiKeys) ? parsed.apiProgram.apiKeys : []
    },
    updatedAt: parsed.updatedAt || def.updatedAt
  };
}

function loadFromDisk() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
      state = mergeWithDefaults(JSON.parse(raw));
    }
  } catch (err) {
    console.error('[siteConfigStore] Failed to load config, using defaults:', err.message);
    state = buildDefaultConfig();
  }
}

function persistToDisk() {
  state.updatedAt = new Date().toISOString();
  try {
    if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
    const tmp = `${CONFIG_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, CONFIG_FILE);
    } catch (_) {
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(state, null, 2), 'utf8');
      try { fs.unlinkSync(tmp); } catch (__) {}
    }
  } catch (err) {
    console.error('[siteConfigStore] Persist error:', err.message);
  }
}

loadFromDisk();

function sha256(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

function sanitizePopup(raw = {}) {
  const allowedFormats = new Set(['modal', 'sticky', 'slidein', 'widget', 'welcomemat']);
  const allowedThemes = new Set(['emerald', 'ocean', 'amber', 'midnight', 'clean']);
  const allowedTriggers = new Set(['immediate', 'delay', 'exit_intent', 'scroll']);
  const allowedFreq = new Set(['session', 'always', 'daily']);
  const allowedEditions = new Set(['all', 'client', 'master']);

  return {
    id: String(raw.id || `pop_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`),
    enabled: raw.enabled !== false,
    format: allowedFormats.has(raw.format) ? raw.format : 'modal',
    title: String(raw.title || '').trim().slice(0, 140),
    message: String(raw.message || '').trim().slice(0, 500),
    badgeText: String(raw.badgeText || '').trim().slice(0, 48),
    ctaLabel: String(raw.ctaLabel || '').trim().slice(0, 48),
    ctaUrl: String(raw.ctaUrl || '').trim().slice(0, 300),
    theme: allowedThemes.has(raw.theme) ? raw.theme : 'emerald',
    targetPages: Array.isArray(raw.targetPages) && raw.targetPages.length
      ? raw.targetPages.map((p) => String(p).trim()).filter(Boolean).slice(0, 12)
      : ['all'],
    edition: allowedEditions.has(raw.edition) ? raw.edition : 'all',
    trigger: allowedTriggers.has(raw.trigger) ? raw.trigger : 'delay',
    delaySec: Math.max(0, Math.min(120, Number(raw.delaySec) || 0)),
    frequency: allowedFreq.has(raw.frequency) ? raw.frequency : 'session',
    startsAt: raw.startsAt ? String(raw.startsAt) : '',
    endsAt: raw.endsAt ? String(raw.endsAt) : '',
    updatedAt: new Date().toISOString()
  };
}

function isPopupScheduledNow(popup, nowMs = Date.now()) {
  if (!popup || popup.enabled === false) return false;
  if (popup.startsAt) {
    const startMs = Date.parse(popup.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (popup.endsAt) {
    const endMs = Date.parse(popup.endsAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

function getSiteConfig() {
  return {
    ...state,
    apiProgram: {
      ...state.apiProgram,
      apiKeys: state.apiProgram.apiKeys.map(({ keyHash, ...safe }) => safe)
    }
  };
}

function getPublicSiteConfig() {
  const now = Date.now();
  return {
    popups: state.popups.filter((p) => isPopupScheduledNow(p, now)),
    pricing: state.pricing,
    extensions: state.extensions,
    apiProgram: {
      enabled: state.apiProgram.enabled,
      publicDocsEnabled: state.apiProgram.publicDocsEnabled
    },
    updatedAt: state.updatedAt
  };
}

function upsertPopup(raw) {
  const clean = sanitizePopup(raw);
  const idx = state.popups.findIndex((p) => p.id === clean.id);
  if (idx >= 0) state.popups[idx] = clean;
  else state.popups.unshift(clean);
  state.popups = state.popups.slice(0, 50);
  persistToDisk();
  return clean;
}

function deletePopup(id) {
  const before = state.popups.length;
  state.popups = state.popups.filter((p) => p.id !== String(id));
  if (state.popups.length !== before) persistToDisk();
  return before !== state.popups.length;
}

function resetPopups() {
  state.popups = [];
  persistToDisk();
}

function normalizePricesObj(prices = {}) {
  return {
    IN: Math.max(0, Number(prices?.IN ?? 0)),
    US: Math.max(0, Number(prices?.US ?? 0)),
    GB: Math.max(0, Number(prices?.GB ?? 0)),
    AU: Math.max(0, Number(prices?.AU ?? 0)),
    AE: Math.max(0, Number(prices?.AE ?? 0))
  };
}

function sanitizePromo(raw = {}) {
  const code = String(raw.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  const cc = String(raw.country || 'ALL').trim().toUpperCase();
  const allowedCc = new Set(['ALL', 'IN', 'US', 'GB', 'AU', 'AE']);
  return {
    id: String(raw.id || `prm_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`),
    code: code || `PROMO${Date.now().toString(36).slice(-4).toUpperCase()}`,
    headline: String(raw.headline || 'Special Promo Offer').trim().slice(0, 120),
    country: allowedCc.has(cc) ? cc : 'ALL',
    discountPct: Math.max(0, Math.min(95, Number(raw.discountPct) || 0)),
    bonusClientScrapes: Math.max(0, Math.min(500, Math.floor(Number(raw.bonusClientScrapes) || 0))),
    bonusMasterScrapes: Math.max(0, Math.min(100, Math.floor(Number(raw.bonusMasterScrapes) || 0))),
    expiresAt: String(raw.expiresAt || '').trim().slice(0, 64),
    active: raw.active !== false,
    usedCount: Math.max(0, Number(raw.usedCount || 0)),
    redeemedBy: Array.isArray(raw.redeemedBy) ? raw.redeemedBy.slice(0, 500) : []
  };
}

function updatePricing(patch = {}) {
  if (patch.strictQuotaMode !== undefined) {
    state.pricing.strictQuotaMode = Boolean(patch.strictQuotaMode);
  }
  if (patch.paidPlansComingSoon !== undefined) {
    state.pricing.paidPlansComingSoon = Boolean(patch.paidPlansComingSoon);
  }
  if (patch.freeQuota && typeof patch.freeQuota === 'object') {
    state.pricing.freeQuota = {
      clientScrapes: Math.max(0, Math.floor(Number(patch.freeQuota.clientScrapes ?? 5))),
      masterScrapes: Math.max(0, Math.floor(Number(patch.freeQuota.masterScrapes ?? 1)))
    };
  }
  if (patch.offerBanner && typeof patch.offerBanner === 'object') {
    state.pricing.offerBanner = {
      ...state.pricing.offerBanner,
      enabled: Boolean(patch.offerBanner.enabled),
      headline: String(patch.offerBanner.headline || '').trim().slice(0, 180),
      discountPct: Math.max(0, Math.min(90, Number(patch.offerBanner.discountPct) || 0)),
      couponCode: String(patch.offerBanner.couponCode || '').trim().toUpperCase().slice(0, 32),
      expiresAt: String(patch.offerBanner.expiresAt || '').trim().slice(0, 64),
      ctaLabel: String(patch.offerBanner.ctaLabel || 'View Pricing').trim().slice(0, 48),
      ctaUrl: String(patch.offerBanner.ctaUrl || '/pricing').trim().slice(0, 200)
    };
  }
  if (Array.isArray(patch.plans) && patch.plans.length) {
    state.pricing.plans = patch.plans.slice(0, 8).map((pl) => ({
      ...pl,
      id: String(pl.id || 'custom').trim().toLowerCase().slice(0, 32),
      name: String(pl.name || 'Plan').trim().slice(0, 48),
      cadence: String(pl.cadence || '/ month').trim().slice(0, 40),
      blurb: String(pl.blurb || '').trim().slice(0, 140),
      scrapesLabel: String(pl.scrapesLabel || '').trim().slice(0, 64),
      active: pl.active !== false,
      popular: Boolean(pl.popular),
      points: Array.isArray(pl.points) ? pl.points.map((x) => String(x).trim()).filter(Boolean).slice(0, 8) : [],
      extensionPolicy: {
        maxLanes: Math.max(0, Math.min(32, Number(pl.extensionPolicy?.maxLanes ?? 8))),
        allowClient: pl.extensionPolicy?.allowClient !== false,
        allowMaster: Boolean(pl.extensionPolicy?.allowMaster)
      },
      prices: normalizePricesObj(pl.prices)
    }));
  }
  if (Array.isArray(patch.timePasses) && patch.timePasses.length) {
    state.pricing.timePasses = patch.timePasses.slice(0, 8).map((tp) => ({
      ...tp,
      name: String(tp.name || 'Time Pass').trim().slice(0, 48),
      scrapes: Math.max(1, Math.floor(Number(tp.scrapes || 5))),
      prices: normalizePricesObj(tp.prices)
    }));
  }
  if (Array.isArray(patch.payPerScrapePacks) && patch.payPerScrapePacks.length) {
    state.pricing.payPerScrapePacks = patch.payPerScrapePacks.slice(0, 8).map((pk) => ({
      ...pk,
      name: String(pk.name || 'Scrape Pack').trim().slice(0, 48),
      scrapes: Math.max(1, Math.floor(Number(pk.scrapes || 5))),
      prices: normalizePricesObj(pk.prices)
    }));
  }
  if (Array.isArray(patch.apiPlans) && patch.apiPlans.length) {
    state.pricing.apiPlans = patch.apiPlans.slice(0, 8).map((ap) => ({
      ...ap,
      name: String(ap.name || 'API Plan').trim().slice(0, 48),
      scrapes: Math.max(1, Math.floor(Number(ap.scrapes || 50))),
      rateLimitPerMin: Math.max(5, Math.floor(Number(ap.rateLimitPerMin || 30))),
      prices: normalizePricesObj(ap.prices)
    }));
  }
  if (Array.isArray(patch.promoCodes)) {
    state.pricing.promoCodes = patch.promoCodes.slice(0, 30).map(sanitizePromo);
  }
  persistToDisk();
  return state.pricing;
}

function getPromosForCountry(countryCode = 'IN') {
  const cc = String(countryCode || 'IN').trim().toUpperCase();
  const now = Date.now();
  return (state.pricing?.promoCodes || [])
    .filter((p) => {
      if (!p || p.active === false) return false;
      if (p.country && p.country !== 'ALL' && p.country !== cc) return false;
      if (p.expiresAt) {
        const exp = Date.parse(p.expiresAt);
        if (Number.isFinite(exp) && exp <= now) return false;
      }
      return true;
    })
    .map(({ redeemedBy, ...safe }) => safe);
}

function upsertPromoCode(raw) {
  const clean = sanitizePromo(raw);
  const list = Array.isArray(state.pricing.promoCodes) ? [...state.pricing.promoCodes] : [];
  const idx = list.findIndex((p) => p.id === clean.id || p.code === clean.code);
  if (idx >= 0) list[idx] = { ...list[idx], ...clean, usedCount: list[idx].usedCount || 0, redeemedBy: list[idx].redeemedBy || [] };
  else list.unshift(clean);
  state.pricing.promoCodes = list.slice(0, 30);
  persistToDisk();
  return clean;
}

function deletePromoCode(idOrCode) {
  const target = String(idOrCode || '').trim().toUpperCase();
  const before = (state.pricing.promoCodes || []).length;
  state.pricing.promoCodes = (state.pricing.promoCodes || []).filter(
    (p) => String(p.id).toUpperCase() !== target && String(p.code).toUpperCase() !== target
  );
  if (state.pricing.promoCodes.length !== before) persistToDisk();
  return state.pricing.promoCodes.length !== before;
}

function redeemPromoCode({ code, country = 'IN', userId = '' } = {}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const cc = String(country || 'IN').trim().toUpperCase();
  if (!cleanCode) return { ok: false, statusCode: 400, error: 'Enter a promo code.' };
  const promo = (state.pricing?.promoCodes || []).find((p) => String(p.code).toUpperCase() === cleanCode);
  if (!promo || promo.active === false) {
    return { ok: false, statusCode: 404, error: `Promo code "${cleanCode}" is invalid or inactive.` };
  }
  if (promo.country && promo.country !== 'ALL' && promo.country !== cc) {
    return { ok: false, statusCode: 400, error: `Promo "${cleanCode}" is only valid for ${promo.country}.` };
  }
  if (promo.expiresAt && Number.isFinite(Date.parse(promo.expiresAt)) && Date.parse(promo.expiresAt) <= Date.now()) {
    return { ok: false, statusCode: 400, error: `Promo "${cleanCode}" has expired.` };
  }
  const uid = String(userId || '').trim();
  const alreadyRedeemed = Boolean(uid && Array.isArray(promo.redeemedBy) && promo.redeemedBy.includes(uid));
  const hasBonus = Number(promo.bonusClientScrapes || 0) > 0 || Number(promo.bonusMasterScrapes || 0) > 0;
  if (hasBonus && uid && !alreadyRedeemed) {
    promo.redeemedBy = [...(promo.redeemedBy || []), uid].slice(-500);
    promo.usedCount = Number(promo.usedCount || 0) + 1;
    persistToDisk();
  } else if (!hasBonus) {
    promo.usedCount = Number(promo.usedCount || 0) + 1;
    persistToDisk();
  }
  return {
    ok: true,
    code: promo.code,
    country: promo.country,
    headline: promo.headline,
    discountPct: Number(promo.discountPct || 0),
    bonusClientScrapes: alreadyRedeemed ? 0 : Number(promo.bonusClientScrapes || 0),
    bonusMasterScrapes: alreadyRedeemed ? 0 : Number(promo.bonusMasterScrapes || 0),
    alreadyRedeemed
  };
}

function updateExtensions(patch = {}) {
  const fields = ['latestVersion', 'liveEdgeVersion', 'reviewEdgeVersion', 'edgeUrl', 'edgeProductId', 'edgeStoreId', 'edgeCrxId', 'firefoxUrl', 'chromeUrl', 'releaseNotes'];
  for (const key of fields) {
    if (patch[key] !== undefined) {
      state.extensions[key] = String(patch[key] || '').trim().slice(0, 350);
    }
  }
  persistToDisk();
  return state.extensions;
}

function normalizeEditionScope(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'client' || s === 'master' || s === 'both') return s;
  return 'both';
}

function addApiInterest(raw = {}) {
  const name = String(raw.name || '').trim().slice(0, 80);
  const email = String(raw.email || '').trim().toLowerCase().slice(0, 120);
  if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error('Valid name and email are required.'), { statusCode: 400 });
  }
  const entry = {
    id: `apireq_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    email,
    company: String(raw.company || '').trim().slice(0, 100),
    useCase: String(raw.useCase || '').trim().slice(0, 400),
    expectedVolume: String(raw.expectedVolume || '').trim().slice(0, 64),
    editionScope: normalizeEditionScope(raw.editionScope || raw.edition),
    status: 'new',
    issuedKeyId: '',
    keyPrefix: '',
    approvedAt: '',
    createdAt: new Date().toISOString()
  };
  state.apiProgram.interestRequests.unshift(entry);
  state.apiProgram.interestRequests = state.apiProgram.interestRequests.slice(0, 300);
  persistToDisk();
  return entry;
}

function createApiKey({
  label = 'Developer Key',
  ownerEmail = '',
  ownerUserId = '',
  editionScope = 'both',
  requestId = '',
  createdBy = 'admin',
  rateLimitPerMin = 30,
  apiTier = '',
  scrapeCredits = null
} = {}) {
  const rawSecret = `sk_live_${crypto.randomBytes(24).toString('hex')}`;
  const resolvedTier = String(apiTier || (createdBy === 'self' ? 'sandbox' : 'enterprise')).toLowerCase();
  const resolvedCredits = scrapeCredits === null || scrapeCredits === undefined
    ? (createdBy === 'self' ? 2 : null)
    : Math.max(0, Number(scrapeCredits) || 0);
  const record = {
    id: `key_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    label: String(label || 'Developer Key').trim().slice(0, 64),
    ownerEmail: String(ownerEmail || '').trim().toLowerCase().slice(0, 120),
    ownerUserId: String(ownerUserId || '').trim().slice(0, 120),
    editionScope: normalizeEditionScope(editionScope),
    requestId: String(requestId || '').trim().slice(0, 80),
    createdBy: createdBy === 'self' ? 'self' : 'admin',
    apiTier: resolvedTier,
    scrapeCreditsTotal: resolvedCredits,
    scrapeCreditsRemaining: resolvedCredits,
    scrapesUsed: 0,
    keyPrefix: rawSecret.slice(0, 16),
    keyHash: sha256(rawSecret),
    rateLimitPerMin: Math.max(5, Math.min(600, Number(rateLimitPerMin) || 30)),
    active: true,
    usageCount: 0,
    createdAt: new Date().toISOString(),
    lastUsedAt: ''
  };
  state.apiProgram.apiKeys.unshift(record);
  state.apiProgram.apiKeys = state.apiProgram.apiKeys.slice(0, 200);
  persistToDisk();
  const { keyHash, ...safe } = record;
  return { rawKey: rawSecret, record: safe };
}

function reserveApiScrapeCredit(keyId, edition = 'client') {
  const record = state.apiProgram.apiKeys.find((k) => k.id === String(keyId || ''));
  if (!record || !record.active) {
    return { ok: false, statusCode: 401, error: 'Invalid or revoked API key.' };
  }
  const hasMeter = record.scrapeCreditsRemaining !== null && record.scrapeCreditsRemaining !== undefined;
  if (hasMeter) {
    const rem = Math.max(0, Number(record.scrapeCreditsRemaining) || 0);
    if (rem <= 0) {
      return {
        ok: false,
        statusCode: 402,
        reason: 'api_credits_exhausted',
        error: `Developer API scrape credits exhausted (${record.scrapesUsed || 0} used on "${record.label}"). Upgrade to API Builder / Scale or buy a Pay-As-You-Go API Pack at /pricing.`,
        remaining: 0
      };
    }
    if (record.apiTier === 'sandbox' && edition === 'master' && Number(record.scrapesUsed || 0) >= 1) {
      return {
        ok: false,
        statusCode: 402,
        reason: 'api_sandbox_master_limit',
        error: 'Sandbox keys include 1 Master Territory test scrape. Upgrade to API Scale or Enterprise at /pricing for District/State API sweeps.',
        remaining: rem
      };
    }
    record.scrapeCreditsRemaining = rem - 1;
  }
  record.scrapesUsed = (Number(record.scrapesUsed) || 0) + 1;
  persistToDisk();
  return {
    ok: true,
    metered: hasMeter,
    remaining: hasMeter ? record.scrapeCreditsRemaining : null,
    scrapesUsed: record.scrapesUsed
  };
}

function refundApiScrapeCredit(keyId) {
  const record = state.apiProgram.apiKeys.find((k) => k.id === String(keyId || ''));
  if (!record) return;
  if (record.scrapeCreditsRemaining !== null && record.scrapeCreditsRemaining !== undefined) {
    record.scrapeCreditsRemaining = Number(record.scrapeCreditsRemaining || 0) + 1;
  }
  record.scrapesUsed = Math.max(0, Number(record.scrapesUsed || 0) - 1);
  persistToDisk();
}

function approveApiInterest({ requestId, apiPlanId = '', rateLimitPerMin, editionScope } = {}) {
  const item = state.apiProgram.interestRequests.find((r) => r.id === String(requestId || ''));
  if (!item) {
    throw Object.assign(new Error('Developer API request not found.'), { statusCode: 404 });
  }
  if (item.status === 'claimed') {
    throw Object.assign(new Error('This request already has a claimed API key.'), { statusCode: 409 });
  }
  const plan = (state.pricing.apiPlans || []).find((candidate) => candidate.id === String(apiPlanId || ''));
  if (!plan) {
    throw Object.assign(new Error('Choose an API plan configured in Admin before approving this request.'), { statusCode: 400 });
  }
  const inferredLimit = rateLimitPerMin || plan.rateLimitPerMin;
  const resolvedScope = normalizeEditionScope(editionScope || item.editionScope || 'both');
  if (/builder.*client|client.*builder/i.test(`${plan.id} ${plan.name}`) && resolvedScope !== 'client') {
    throw Object.assign(new Error('The selected API Builder plan is limited to Client city sweeps. Choose API Scale or Enterprise for Master access.'), { statusCode: 400 });
  }
  item.status = 'approved';
  item.editionScope = resolvedScope;
  item.approvedApiPlanId = plan.id;
  item.approvedApiPlanName = plan.name;
  item.approvedScrapeCredits = Math.max(0, Math.floor(Number(plan.scrapes) || 0));
  item.approvedRateLimitPerMin = Math.max(5, Math.min(600, Number(inferredLimit) || 30));
  item.approvedAt = new Date().toISOString();
  item.rejectedAt = '';
  persistToDisk();
  return { ok: true, request: item };
}

function rejectApiInterest(requestId) {
  const item = state.apiProgram.interestRequests.find((r) => r.id === String(requestId || ''));
  if (!item) return false;
  if (item.status === 'claimed') return false;
  item.status = 'rejected';
  item.rejectedAt = new Date().toISOString();
  persistToDisk();
  return true;
}

function listWorkspaceApiInterests(ownerEmail = '') {
  const email = String(ownerEmail || '').trim().toLowerCase();
  if (!email) return [];
  return (state.apiProgram.interestRequests || [])
    .filter((item) => item.email === email)
    .map(({ id, company, expectedVolume, editionScope, status, keyPrefix, approvedAt, createdAt, claimedAt }) => ({
      id, company, expectedVolume, editionScope, status, keyPrefix, approvedAt, createdAt, claimedAt
    }));
}

function claimApprovedApiInterest({ requestId, ownerEmail = '', ownerUserId = '' } = {}) {
  const item = state.apiProgram.interestRequests.find((r) => r.id === String(requestId || ''));
  if (!item) throw Object.assign(new Error('Developer API request not found.'), { statusCode: 404 });
  if (item.email !== String(ownerEmail || '').trim().toLowerCase()) {
    throw Object.assign(new Error('Sign in with the email address used for this API request.'), { statusCode: 403 });
  }
  if (item.status !== 'approved') {
    throw Object.assign(new Error(item.status === 'claimed' ? 'This approved request already has a key.' : 'This request is not approved yet.'), { statusCode: item.status === 'claimed' ? 409 : 409 });
  }
  if (!item.approvedApiPlanId || !Number.isFinite(Number(item.approvedScrapeCredits))) {
    throw Object.assign(new Error('Admin must review this older request and assign a current API plan before it can be claimed.'), { statusCode: 409 });
  }
  const issued = createApiKey({
    label: item.company ? `${item.company} API (${item.name})` : `${item.name} API Key`,
    ownerEmail: item.email,
    ownerUserId,
    editionScope: item.editionScope,
    requestId: item.id,
    createdBy: 'admin',
    apiTier: item.approvedApiPlanId,
    scrapeCredits: item.approvedScrapeCredits,
    rateLimitPerMin: item.approvedRateLimitPerMin || 30
  });
  item.status = 'claimed';
  item.issuedKeyId = issued.record.id;
  item.keyPrefix = issued.record.keyPrefix;
  item.claimedAt = new Date().toISOString();
  persistToDisk();
  return issued;
}

function listWorkspaceApiKeys(ownerUserId = '', ownerEmail = '') {
  const uid = String(ownerUserId || '').trim();
  const email = String(ownerEmail || '').trim().toLowerCase();
  return (state.apiProgram.apiKeys || [])
    .filter((k) => {
      if (uid && k.ownerUserId && k.ownerUserId === uid) return true;
      if (email && k.ownerEmail && k.ownerEmail === email) return true;
      return false;
    })
    .map(({ keyHash, ...safe }) => safe);
}

function revokeWorkspaceApiKey(id, ownerUserId = '', ownerEmail = '', isAdmin = false) {
  const key = state.apiProgram.apiKeys.find((k) => k.id === String(id));
  if (!key) return { ok: false, statusCode: 404, error: 'API key not found.' };
  const uid = String(ownerUserId || '').trim();
  const email = String(ownerEmail || '').trim().toLowerCase();
  const owned = isAdmin || (uid && key.ownerUserId === uid) || (email && key.ownerEmail === email);
  if (!owned) return { ok: false, statusCode: 403, error: 'This API key belongs to another workspace.' };
  key.active = false;
  persistToDisk();
  return { ok: true, revoked: true };
}

function revokeApiKey(id) {
  const key = state.apiProgram.apiKeys.find((k) => k.id === String(id));
  if (!key) return false;
  key.active = false;
  persistToDisk();
  return true;
}

function verifyApiKey(rawKey) {
  const clean = String(rawKey || '').trim();
  if (!clean) return { ok: false, statusCode: 401, error: 'Missing API key (x-api-key header).' };
  const hash = sha256(clean);
  const record = state.apiProgram.apiKeys.find((k) => k.keyHash === hash);
  if (!record || !record.active) {
    return { ok: false, statusCode: 401, error: 'Invalid or revoked API key.' };
  }

  const now = Date.now();
  let win = keyRateWindows.get(record.id);
  if (!win || now > win.resetAt) {
    win = { count: 0, resetAt: now + 60_000 };
  }
  win.count += 1;
  keyRateWindows.set(record.id, win);

  const limit = Math.max(1, Number(record.rateLimitPerMin) || 30);
  const rateLimitRemaining = Math.max(0, limit - win.count);
  const rateLimitResetAt = Math.ceil(win.resetAt / 1000);
  if (win.count > limit) {
    return {
      ok: false,
      statusCode: 429,
      error: `Rate limit exceeded (${limit}/min).`,
      rateLimitLimit: limit,
      rateLimitRemaining,
      rateLimitResetAt
    };
  }

  record.usageCount = (Number(record.usageCount) || 0) + 1;
  record.lastUsedAt = new Date().toISOString();
  const { keyHash, ...safe } = record;
  return {
    ok: true,
    statusCode: 200,
    keyRecord: { ...safe, rateLimitRemaining, rateLimitResetAt }
  };
}

function getPlanExtensionPolicy(planId) {
  if (!planId) return null;
  const target = String(planId).trim().toLowerCase();
  const match = (state.pricing?.plans || []).find((p) => p.id === target || (target === 'professional' && p.id === 'pro'));
  if (!match || !match.extensionPolicy) return null;
  return {
    maxLanes: Number(match.extensionPolicy.maxLanes),
    allowClient: Boolean(match.extensionPolicy.allowClient),
    allowMaster: Boolean(match.extensionPolicy.allowMaster),
    mode: `plan_${match.id}`
  };
}

module.exports = {
  getSiteConfig,
  getPublicSiteConfig,
  upsertPopup,
  deletePopup,
  resetPopups,
  updatePricing,
  getPromosForCountry,
  upsertPromoCode,
  deletePromoCode,
  redeemPromoCode,
  updateExtensions,
  addApiInterest,
  approveApiInterest,
  rejectApiInterest,
  listWorkspaceApiInterests,
  claimApprovedApiInterest,
  createApiKey,
  reserveApiScrapeCredit,
  refundApiScrapeCredit,
  listWorkspaceApiKeys,
  revokeWorkspaceApiKey,
  revokeApiKey,
  verifyApiKey,
  getPlanExtensionPolicy,
  sanitizePopup,
  loadFromDisk
};
