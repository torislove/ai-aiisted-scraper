/**
 * shared/data/pricingModels.js
 * Universal Dynamic Purchasing Power Parity (PPP) Pricing Model for all 195 countries.
 * Automatically adapts local currency, symbols, rates, and native payment rails.
 */

export const CURATED_COUNTRY_PRICING = {
  IN: {
    country: 'IN',
    currency: 'INR',
    symbol: '₹',
    clientProMonthly: 1999,
    masterFleetMonthly: 4999,
    clientProYearly: 19990,
    masterFleetYearly: 49990,
    rails: ['UPI / QR', 'Razorpay', 'NetBanking', 'RuPay / Cards'],
    highlightRail: 'UPI / Razorpay'
  },
  US: {
    country: 'US',
    currency: 'USD',
    symbol: '$',
    clientProMonthly: 29,
    masterFleetMonthly: 79,
    clientProYearly: 290,
    masterFleetYearly: 790,
    rails: ['Stripe', 'Apple Pay', 'Google Pay', 'Cards'],
    highlightRail: 'Apple Pay / Stripe'
  },
  GB: {
    country: 'GB',
    currency: 'GBP',
    symbol: '£',
    clientProMonthly: 24,
    masterFleetMonthly: 65,
    clientProYearly: 240,
    masterFleetYearly: 650,
    rails: ['Stripe', 'Apple Pay', 'BACS Direct Debit', 'Cards'],
    highlightRail: 'Apple Pay / Cards'
  },
  EU: {
    country: 'EU',
    currency: 'EUR',
    symbol: '€',
    clientProMonthly: 27,
    masterFleetMonthly: 74,
    clientProYearly: 270,
    masterFleetYearly: 740,
    rails: ['SEPA Direct', 'iDEAL', 'Apple Pay', 'Cards'],
    highlightRail: 'SEPA / iDEAL'
  },
  AU: {
    country: 'AU',
    currency: 'AUD',
    symbol: 'A$',
    clientProMonthly: 44,
    masterFleetMonthly: 119,
    clientProYearly: 440,
    masterFleetYearly: 1190,
    rails: ['Stripe', 'Apple Pay', 'Cards'],
    highlightRail: 'Apple Pay / Cards'
  },
  AE: {
    country: 'AE',
    currency: 'AED',
    symbol: 'AED ',
    clientProMonthly: 109,
    masterFleetMonthly: 299,
    clientProYearly: 1090,
    masterFleetYearly: 2990,
    rails: ['Stripe', 'Apple Pay', 'Cards'],
    highlightRail: 'Apple Pay / Cards'
  },
  CA: {
    country: 'CA',
    currency: 'CAD',
    symbol: 'C$',
    clientProMonthly: 39,
    masterFleetMonthly: 109,
    clientProYearly: 390,
    masterFleetYearly: 1090,
    rails: ['Interac', 'Stripe', 'Apple Pay', 'Cards'],
    highlightRail: 'Interac / Cards'
  },
  BR: {
    country: 'BR',
    currency: 'BRL',
    symbol: 'R$',
    clientProMonthly: 149,
    masterFleetMonthly: 399,
    clientProYearly: 1490,
    masterFleetYearly: 3990,
    rails: ['Pix', 'Boleto', 'Stripe / Cards'],
    highlightRail: 'Pix / Boleto'
  },
  ZA: {
    country: 'ZA',
    currency: 'ZAR',
    symbol: 'R',
    clientProMonthly: 499,
    masterFleetMonthly: 1299,
    clientProYearly: 4990,
    masterFleetYearly: 12990,
    rails: ['PayFast', 'Stripe', 'Cards'],
    highlightRail: 'PayFast / Cards'
  },
  SG: {
    country: 'SG',
    currency: 'SGD',
    symbol: 'S$',
    clientProMonthly: 39,
    masterFleetMonthly: 109,
    clientProYearly: 390,
    masterFleetYearly: 1090,
    rails: ['PayNow', 'Stripe', 'Apple Pay'],
    highlightRail: 'PayNow / Cards'
  },
  SA: {
    country: 'SA',
    currency: 'SAR',
    symbol: 'SAR ',
    clientProMonthly: 112,
    masterFleetMonthly: 305,
    clientProYearly: 1120,
    masterFleetYearly: 3050,
    rails: ['Mada', 'Stripe', 'Apple Pay'],
    highlightRail: 'Mada / Apple Pay'
  }
};

const EUROZONE_CODES = new Set(['DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'AT', 'PT', 'FI', 'IE', 'GR']);

/**
 * Returns localized PPP pricing model for any of the 195 ISO-3166 countries.
 */
export function getCountryPricing(countryCode = 'IN') {
  const cc = String(countryCode || 'IN').toUpperCase();
  if (CURATED_COUNTRY_PRICING[cc]) {
    return CURATED_COUNTRY_PRICING[cc];
  }
  if (EUROZONE_CODES.has(cc)) {
    return { ...CURATED_COUNTRY_PRICING.EU, country: cc };
  }

  // Worldwide adaptive default based on USD baseline
  return {
    country: cc,
    currency: 'USD',
    symbol: '$',
    clientProMonthly: 29,
    masterFleetMonthly: 79,
    clientProYearly: 290,
    masterFleetYearly: 790,
    rails: ['Stripe', 'Apple Pay', 'Google Pay', 'International Cards'],
    highlightRail: 'Apple Pay / Cards'
  };
}

export function formatPriceDisplay(amount, countryCode = 'IN') {
  const p = getCountryPricing(countryCode);
  return `${p.symbol}${Number(amount).toLocaleString()}`;
}

export const SUPPORTED_PRICING_MARKETS = ['IN', 'US', 'GB', 'AU', 'AE'];

export const PLAN_PRICE_TABLE = {
  IN: { currency: 'INR', symbol: '₹', locale: 'en-IN', hourly: 299, proMonthly: 3999, enterpriseMonthly: 9999, premiumServerMonthly: 19999 },
  US: { currency: 'USD', symbol: '$', locale: 'en-US', hourly: 9, proMonthly: 69, enterpriseMonthly: 179, premiumServerMonthly: 349 },
  GB: { currency: 'GBP', symbol: '£', locale: 'en-GB', hourly: 7, proMonthly: 55, enterpriseMonthly: 139, premiumServerMonthly: 279 },
  AU: { currency: 'AUD', symbol: 'A$', locale: 'en-AU', hourly: 14, proMonthly: 105, enterpriseMonthly: 269, premiumServerMonthly: 529 },
  AE: { currency: 'AED', symbol: 'AED ', locale: 'en-AE', hourly: 33, proMonthly: 249, enterpriseMonthly: 649, premiumServerMonthly: 1299 }
};

export const TIME_PASSES = [
  {
    id: 'pass_1h',
    name: '1-Hour Power Pass',
    windowLabel: 'Valid for 1 hour',
    scrapes: 5,
    badge: 'INSTANT SPRINT',
    blurb: '5 full city/district scrapes — unlimited leads inside each',
    points: ['5 full scrapes (never charged per lead)', 'Client + Master unlocked simultaneously', 'Phone + Email + WhatsApp + CSV exports'],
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
];

export const PAY_PER_SCRAPE_PACKS = [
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
];

export const CITY_SCRAPE_PROOFS = [
  {
    city: 'New York, US',
    query: 'Doctors & Clinics',
    estimatedCount: '22,400+',
    ourCost: { US: '$5.80', IN: '₹240', GB: '£4.60', AU: 'A$8.80', AE: 'AED 22' },
    competitorCost: { US: '$420+', IN: '₹35,000+', GB: '£330+', AU: 'A$640+', AE: 'AED 1,540+' }
  },
  {
    city: 'Hyderabad, IN',
    query: 'Doctors & Clinics',
    estimatedCount: '11,800+',
    ourCost: { US: '$5.80', IN: '₹240', GB: '£4.60', AU: 'A$8.80', AE: 'AED 22' },
    competitorCost: { US: '$215+', IN: '₹18,000+', GB: '£170+', AU: 'A$330+', AE: 'AED 790+' }
  }
];

export const API_PLANS = [
  {
    id: 'api_builder',
    name: 'API Builder',
    badge: 'CLIENT CITY API',
    cadence: '/ month',
    scrapesLabel: '50 Client City API Scrapes / mo',
    rateLimitPerMin: 30,
    concurrentJobs: 3,
    editionScope: 'client',
    blurb: 'Single-city micro-zone sweeps via REST API with CSV & Share Links',
    points: [
      '50 full City API scrapes / mo (unlimited leads per scrape)',
      'GET /api/v1/zones · POST /api/v1/search · CSV / vCard export',
      '30 req/min rate limit · 3 concurrent async jobs',
      'Includes branded contacts.scraper.co.in Share API'
    ],
    prices: { IN: 4999, US: 69, GB: 55, AU: 105, AE: 249 }
  },
  {
    id: 'api_scale',
    name: 'API Scale (Client + Master)',
    badge: 'MOST POPULAR',
    popular: true,
    cadence: '/ month',
    scrapesLabel: '120 City + 30 District/State Scrapes',
    rateLimitPerMin: 90,
    concurrentJobs: 8,
    editionScope: 'both',
    blurb: 'Full Client + Master territory automation with SSE & CRM webhooks',
    points: [
      '120 Client City + 30 Master District/County/State scrapes / mo',
      'Real-time SSE streams + HMAC-SHA256 signed webhooks',
      'Auto-push leads into HubSpot, Zoho, Salesforce, n8n & Sheets',
      '90 req/min rate limit · 8 concurrent jobs · Idempotency keys'
    ],
    prices: { IN: 14999, US: 199, GB: 159, AU: 299, AE: 729 }
  },
  {
    id: 'api_enterprise',
    name: 'API Enterprise Fleet',
    badge: 'DEDICATED SERVER RAM',
    cadence: '/ month',
    scrapesLabel: '500 City + 120 District/State Scrapes',
    rateLimitPerMin: 240,
    concurrentJobs: 20,
    editionScope: 'both',
    blurb: 'Dedicated headless Server RAM pool for high-volume SaaS & data platforms',
    points: [
      '500 Client + 120 Master State/District scrapes on Server RAM',
      '240 req/min throughput · 20 concurrent multi-engine jobs',
      'Multi-key sub-accounts across all enabled countries',
      'Priority queue SLA + Custom domain Contacts Portals'
    ],
    prices: { IN: 39999, US: 499, GB: 399, AU: 749, AE: 1849 }
  }
];

export const API_CREDIT_PACKS = [
  {
    id: 'api_pack_25',
    name: '25 API Scrapes Pack',
    scrapes: 25,
    badge: 'PAY AS YOU GO',
    rateLimitPerMin: 60,
    blurb: '25 full city or district API scrapes — valid 12 months',
    points: ['Client City + Master District/State enabled', 'Full REST, SSE streaming & CSV/vCard exports', '60 req/min · Top up anytime without subscription'],
    prices: { IN: 2499, US: 39, GB: 31, AU: 59, AE: 145 }
  },
  {
    id: 'api_pack_100',
    name: '100 API Agency Pack',
    scrapes: 100,
    badge: 'BEST API VALUE',
    popular: true,
    rateLimitPerMin: 120,
    blurb: '100 full scrapes with HMAC webhooks & CRM auto-sync',
    points: ['Client + Master Territory API enabled', '120 req/min + HMAC Webhooks + CRM Push API', 'Ideal for HubSpot/n8n/Zapier pipelines'],
    prices: { IN: 7999, US: 119, GB: 95, AU: 179, AE: 439 }
  }
];

export function getPlanPricing(countryCode = 'IN') {
  const raw = typeof countryCode === 'object' && countryCode !== null ? countryCode.country : countryCode;
  const cc = String(raw || 'IN').toUpperCase();
  if (PLAN_PRICE_TABLE[cc]) return { country: cc, ...PLAN_PRICE_TABLE[cc] };
  return { country: 'IN', ...PLAN_PRICE_TABLE.IN };
}

export function formatPlanPrice(amount, countryOrPricing = 'IN') {
  const pricing = getPlanPricing(countryOrPricing);
  const formatted = Number(amount || 0).toLocaleString(pricing.locale || 'en-US');
  return `${pricing.symbol}${formatted}`;
}
