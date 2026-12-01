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
        title: 'Install Scraper.co.in Browser Accelerator',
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
      offerBanner: {
        enabled: false,
        headline: '',
        discountPct: 0,
        couponCode: '',
        expiresAt: '',
        ctaLabel: 'View Pricing',
        ctaUrl: '/pricing'
      },
      plans: [
        {
          id: 'starter',
          name: 'Starter',
          cadence: '15 days free',
          blurb: 'Try both Client and Master workflows',
          active: true,
          popular: false,
          points: ['5 Client searches', '2 bounded Master samples', 'Up to 4 User-RAM lanes'],
          extensionPolicy: { maxLanes: 4, allowClient: true, allowMaster: true },
          prices: { IN: 0, US: 0, GB: 0, AU: 0, AE: 0 }
        },
        {
          id: 'hourly',
          name: 'Hourly',
          cadence: 'one-hour pass',
          blurb: 'Occasional local research',
          active: true,
          popular: false,
          points: ['One-hour Client pass', 'Search and result caps apply', 'Up to 6 User-RAM lanes'],
          extensionPolicy: { maxLanes: 6, allowClient: true, allowMaster: false },
          prices: { IN: 299, US: 9, GB: 7, AU: 14, AE: 33 }
        },
        {
          id: 'pro',
          name: 'Pro Growth',
          cadence: '/ month',
          blurb: '30% less than Apollo Pro — live multi-engine leads',
          active: true,
          popular: true,
          points: ['Client workspace · Unlimited city sweeps', 'Email + Phone + WhatsApp enrichment included', 'Up to 10 User-RAM lanes'],
          extensionPolicy: { maxLanes: 10, allowClient: true, allowMaster: false },
          prices: { IN: 3999, US: 69, GB: 55, AU: 105, AE: 249 }
        },
        {
          id: 'enterprise',
          name: 'Enterprise Master',
          cadence: '/ month',
          blurb: '30% less than Apify Scale & Apollo Team',
          active: true,
          popular: false,
          points: ['Client + Master workspaces (5 Sovereign Countries)', 'State-wide parallel territory sweeps + API v1', 'Up to 16 User-RAM lanes'],
          extensionPolicy: { maxLanes: 16, allowClient: true, allowMaster: true },
          prices: { IN: 9999, US: 179, GB: 139, AU: 269, AE: 649 }
        },
        {
          id: 'premium_server',
          name: 'Premium Server Access',
          cadence: '/ month',
          blurb: 'Priority access — no browser extension needed, 100% server RAM speed',
          active: true,
          popular: false,
          noExtensionRequired: true,
          points: [
            'Zero browser extension required (works on any device or browser)',
            'Dedicated high-speed Server RAM & zero-queue priority compute',
            'Maximum Gosom + TLS + Multi-Engine parallel throughput + 120 req/min API v1'
          ],
          extensionPolicy: { maxLanes: 24, allowClient: true, allowMaster: true, bypassExtensionGate: true },
          prices: { IN: 19999, US: 349, GB: 279, AU: 529, AE: 1299 }
        }
      ],
      pricingVersion: 2,
      payPerScrapePacks: [
        {
          id: 'pack_1k',
          name: '1,000 Enriched Leads',
          leads: 1000,
          blurb: 'Instant pay-per-scrape — 30% below Outscraper all-in',
          badge: 'PAY AS YOU GO',
          points: ['1,000 verified business leads', 'Phones + Emails + Websites included', 'Credits never expire'],
          prices: { IN: 799, US: 15, GB: 12, AU: 23, AE: 55 }
        },
        {
          id: 'pack_5k',
          name: '5,000 Enriched Leads',
          leads: 5000,
          blurb: 'Most popular for agencies & outbound sales teams',
          badge: 'BEST VALUE',
          popular: true,
          points: ['5,000 verified business leads', 'Client + Master sweeps unlocked', 'Priority enrichment + CSV/JSON export'],
          prices: { IN: 2999, US: 59, GB: 49, AU: 89, AE: 219 }
        },
        {
          id: 'pack_25k',
          name: '25,000 Agency Bulk Pack',
          leads: 25000,
          blurb: 'Lowest cost per enriched lead for high-volume pipelines',
          badge: 'AGENCY BULK',
          points: ['25,000 verified business leads', 'Dedicated fast-lane server priority', 'API v1 access + bulk zone exports'],
          prices: { IN: 11999, US: 249, GB: 199, AU: 379, AE: 899 }
        }
      ]
    },
    extensions: {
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
  const isV3 = Number(parsed.pricing?.pricingVersion || 0) >= 3;
  let plans = isV3 && Array.isArray(parsed.pricing?.plans) && parsed.pricing.plans.length
    ? [...parsed.pricing.plans]
    : [...def.pricing.plans];
  const defaultPremium = def.pricing.plans.find((p) => p.id === 'premium_server');
  if (defaultPremium && !plans.some((p) => p.id === 'premium_server')) {
    plans.push(defaultPremium);
  }
  const payPerScrapePacks = isV3 && Array.isArray(parsed.pricing?.payPerScrapePacks) && parsed.pricing.payPerScrapePacks.length
    ? parsed.pricing.payPerScrapePacks
    : def.pricing.payPerScrapePacks;
  const savedPopups = Array.isArray(parsed.popups) ? parsed.popups : [];
  const popups = savedPopups.length > 0 ? savedPopups : def.popups;
  return {
    popups,
    pricing: {
      pricingVersion: 3,
      offerBanner: { ...def.pricing.offerBanner, ...(parsed.pricing?.offerBanner || {}) },
      plans,
      payPerScrapePacks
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

function updatePricing(patch = {}) {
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
      id: String(pl.id || 'custom').trim().toLowerCase().slice(0, 32),
      name: String(pl.name || 'Plan').trim().slice(0, 48),
      cadence: String(pl.cadence || '/ month').trim().slice(0, 40),
      blurb: String(pl.blurb || '').trim().slice(0, 140),
      active: pl.active !== false,
      popular: Boolean(pl.popular),
      points: Array.isArray(pl.points) ? pl.points.map((x) => String(x).trim()).filter(Boolean).slice(0, 8) : [],
      extensionPolicy: {
        maxLanes: Math.max(0, Math.min(32, Number(pl.extensionPolicy?.maxLanes ?? 8))),
        allowClient: pl.extensionPolicy?.allowClient !== false,
        allowMaster: Boolean(pl.extensionPolicy?.allowMaster)
      },
      prices: {
        IN: Math.max(0, Number(pl.prices?.IN ?? 0)),
        US: Math.max(0, Number(pl.prices?.US ?? 0)),
        GB: Math.max(0, Number(pl.prices?.GB ?? 0)),
        AU: Math.max(0, Number(pl.prices?.AU ?? 0)),
        AE: Math.max(0, Number(pl.prices?.AE ?? 0))
      }
    }));
  }
  persistToDisk();
  return state.pricing;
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
    status: 'new',
    createdAt: new Date().toISOString()
  };
  state.apiProgram.interestRequests.unshift(entry);
  state.apiProgram.interestRequests = state.apiProgram.interestRequests.slice(0, 300);
  persistToDisk();
  return entry;
}

function createApiKey({ label = 'Developer Key', ownerEmail = '', rateLimitPerMin = 30 } = {}) {
  const rawSecret = `sk_live_${crypto.randomBytes(24).toString('hex')}`;
  const record = {
    id: `key_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    label: String(label || 'Developer Key').trim().slice(0, 64),
    ownerEmail: String(ownerEmail || '').trim().toLowerCase().slice(0, 120),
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

  if (win.count > record.rateLimitPerMin) {
    return { ok: false, statusCode: 429, error: `Rate limit exceeded (${record.rateLimitPerMin}/min).` };
  }

  record.usageCount = (Number(record.usageCount) || 0) + 1;
  record.lastUsedAt = new Date().toISOString();
  const { keyHash, ...safe } = record;
  return { ok: true, statusCode: 200, keyRecord: safe };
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
  updateExtensions,
  addApiInterest,
  createApiKey,
  revokeApiKey,
  verifyApiKey,
  getPlanExtensionPolicy,
  sanitizePopup,
  loadFromDisk
};
