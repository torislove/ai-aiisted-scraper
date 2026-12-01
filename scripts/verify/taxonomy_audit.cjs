'use strict';

/**
 * scripts/verify/taxonomy_audit.cjs
 * Audits every product family, umbrella, niche and commodity for:
 *  - cross-vertical subvector leakage (e.g. mobile shops inside a computer family)
 *  - missing rejectRe (sibling verticals can pass)
 *  - generic-only strictFilterRe ("store|shop|dealer" with no category term)
 *  - missing per-country subvector sets (IN/US/GB/AU/AE)
 *
 * Usage: node scripts/verify/taxonomy_audit.cjs [--json]
 */

const path = require('path');
const fs = require('fs');
const { PRODUCT_TO_STORE_REGISTRY } = require('../../server/src/taxonomy/intentDifferentiator');
const { UMBRELLA_REGISTRY } = require('../../server/src/taxonomy/umbrellas');
const { PARTICULAR_NICHE_REGISTRY } = require('../../server/src/taxonomy/classifier');
const { SPECIALIST_NICHES } = require('../../server/src/taxonomy/specialists');
const { COMMODITY_ENTITIES } = require('../../server/src/taxonomy/commodities');

const COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE'];

// Keyword groups that must never appear in a sibling family's subvectors.
const VERTICALS = {
  computer: /\b(computer|laptop|desktop|\bpc\b|it hardware|peripheral)\b/i,
  mobile: /\b(mobile\s*phone|smartphone|iphone|cell\s*phone|tablet)\b/i,
  tv_appliance: /\b(appliance|refrigerator|washing\s*machine|television|\btv\b|microwave|air\s*conditioner|whitegoods)\b/i,
  cctv: /\b(cctv|surveillance|security\s*camera|biometric|access\s*control)\b/i,
  furniture: /\b(furniture|sofa|mattress|wardrobe|home\s*decor)\b/i,
  auto: /\b(tyre|tire|auto\s*part|spare\s*part|car\s*accessor|battery)\b/i,
  jewelry: /\b(jewel|gold|diamond|silver|bangle|bullion)\b/i,
  clothing: /\b(saree|apparel|clothing|footwear|shoe|garment|boutique|menswear|womenswear|fashion)\b/i,
  bakery: /\b(baker|cake|pastry|confection|patisserie|boulangerie|backerei|b[aä]ckerei|konditorei|mithai)\b/i,
  florist: /\b(florist|flower|bouquet|floral|garland)\b/i,
  bookstore: /\b(book|bookstore|bookshop|stationer)\b/i,
  petshop: /\b(pet\s*(?:shop|store|food|suppl)|aquarium)\b/i,
  twowheeler: /\b(bike|bicycle|motorcycle|two\s*wheeler|scooter|cycle)\b/i,
  optical: /\b(optic|optician|eyewear|spectacle|sunglass)\b/i,
  grocery: /\b(supermarket|hypermarket|grocery|kirana|department\s*store|shopping\s*mall)\b/i,
  medical: /\b(pharmac|chemist|medical\s*store|surgical|hospital|clinic)\b/i,
  hardware: /\b(hardware|plywood|timber|cement|steel|power\s*tool)\b/i,
  paint: /\b(paint|coating|waterproof|putty)\b/i,
  tiles: /\b(tile|marble|granite|stone|quartz)\b/i,
  electrical: /\b(electrical|cable|wire|switchgear|lighting|inverter|solar|generator)\b/i,
  plumbing: /\b(plumbing|sanitary|pipe|bathroom|faucet|tap)\b/i
};

const FAMILY_VERTICAL = {
  computer_it_products: 'computer',
  mobile_phone_products: 'mobile',
  tv_appliance_products: 'tv_appliance',
  security_cctv_products: 'cctv',
  consumer_electronics_products: 'tv_appliance',
  home_furniture_products: 'furniture',
  auto_tyre_products: 'auto',
  jewellery_stores: 'jewelry',
  clothing_apparel_stores: 'clothing',
  bakery_cake_products: 'bakery',
  florist_flower_products: 'florist',
  bookstore_stationery_products: 'bookstore',
  pet_shop_products: 'petshop',
  two_wheeler_bike_products: 'twowheeler',
  optical_eyewear_products: 'optical',
  shopping_malls: 'grocery',
  medical_pharma_products: 'medical',
  plywood_laminates_hardware: 'hardware',
  paint_coatings: 'paint',
  tiles_marble_granite: 'tiles',
  electrical_lighting_products: 'electrical',
  plumbing_sanitary_products: 'plumbing'
};

const GENERIC = /(store|stores|shop|shops|showroom|showrooms|dealer|dealers|mart|outlet|retail|centre|center|supplier|suppliers)/gi;

function regexWords(re) {
  if (!re) return '';
  return String(re.source || '').replace(/\\b|\\s\*|\\s\+|\\\(|\\\)|\[\^?|\\d|\./g, ' ');
}

function strictIsGenericOnly(re) {
  if (!re) return true;
  const stripped = String(re.source || '').replace(GENERIC, ' ').replace(/[|()\\[\]^$.*+?{}]/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped.length < 3;
}

function auditProductFamilies() {
  const issues = [];
  for (const fam of PRODUCT_TO_STORE_REGISTRY) {
    const ownKey = FAMILY_VERTICAL[fam.key];
    const ownRe = ownKey ? VERTICALS[ownKey] : null;
    const countryMissing = COUNTRIES.filter((cc) => !fam.byCountry || !Array.isArray(fam.byCountry[cc]) || fam.byCountry[cc].length === 0);

    if (!fam.rejectRe) issues.push({ key: fam.key, type: 'NO_REJECT_RE', detail: 'sibling verticals can pass' });
    if (strictIsGenericOnly(fam.strictFilterRe)) issues.push({ key: fam.key, type: 'GENERIC_STRICT', detail: String(fam.strictFilterRe || '') });
    if (countryMissing.length) issues.push({ key: fam.key, type: 'COUNTRY_FALLBACK', detail: countryMissing.join(',') });

    if (ownKey) {
      for (const [vKey, vRe] of Object.entries(VERTICALS)) {
        if (vKey === ownKey) continue;
        for (const [cc, subs] of Object.entries(fam.byCountry || {})) {
          const leaked = (subs || []).filter((s) => vRe.test(s) && !(ownRe && ownRe.test(s)));
          if (leaked.length) {
            issues.push({ key: fam.key, type: 'CROSS_VERTICAL_SUB', detail: `${cc}: ${leaked.join(' | ')}` });
          }
        }
      }
    }
  }
  return issues;
}

function auditUmbrellas() {
  const issues = [];
  for (const u of UMBRELLA_REGISTRY) {
    if (!u.rejectRe) issues.push({ key: u.key, type: 'UMBRELLA_NO_REJECT' });
  }
  return issues;
}

function auditNiches() {
  const issues = [];
  for (const n of [...SPECIALIST_NICHES, ...PARTICULAR_NICHE_REGISTRY]) {
    if (!n.rejectRe) issues.push({ key: n.key, type: 'NICHE_NO_REJECT' });
    if (!n.strictFilterRe) issues.push({ key: n.key, type: 'NICHE_NO_STRICT' });
  }
  return issues;
}

const productFamilies = PRODUCT_TO_STORE_REGISTRY.map((f) => ({
  key: f.key,
  label: f.label,
  strict: String(f.strictFilterRe || ''),
  reject: String(f.rejectRe || ''),
  countries: Object.keys(f.byCountry || {})
}));

const report = {
  generatedAt: new Date().toISOString(),
  counts: {
    productFamilies: PRODUCT_TO_STORE_REGISTRY.length,
    umbrellas: UMBRELLA_REGISTRY.length,
    niches: SPECIALIST_NICHES.length + PARTICULAR_NICHE_REGISTRY.length,
    commodities: COMMODITY_ENTITIES.length
  },
  issues: {
    productFamilies: auditProductFamilies(),
    umbrellas: auditUmbrellas(),
    niches: auditNiches()
  },
  productFamilies
};

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'taxonomy-audit.json'), JSON.stringify(report, null, 2));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const all = [...report.issues.productFamilies, ...report.issues.umbrellas, ...report.issues.niches];
  console.log(`Audited: ${report.counts.productFamilies} product families, ${report.counts.umbrellas} umbrellas, ${report.counts.niches} niches, ${report.counts.commodities} commodities`);
  console.log(`Issues: ${all.length}`);
  for (const issue of all) console.log(`  - [${issue.type}] ${issue.key}${issue.detail ? ' — ' + issue.detail : ''}`);
  console.log('\nReport: scripts/verify/out/taxonomy-audit.json');
}

process.exitCode = 0;
