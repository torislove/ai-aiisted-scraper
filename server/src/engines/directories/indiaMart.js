'use strict';

/**
 * server/src/engines/directories/indiaMart.js
 * Zero-CAPTCHA IndiaMART City-Category Directory Harvester (`dir.indiamart.com/<city>/<cat>.html`).
 * Recovers verified MSME dealers, wholesalers, paint shops, hospitals, hardware, and Tier-2/3
 * stores across India that are often unindexed on page 1 of Google Maps or JustDial.
 */

const { normalizeLead } = require('../contract');
const { isTlsSidecarHealthy } = require('../tlsSidecar');
const { classifyQuery, passesUniversalPurityGate } = require('../../taxonomy/classifier');

const IM_CAT_SLUGS = [
  [/\bpaint|enamel|emulsion|distemper|primer|wall\s*putty|waterproof/i, ['paints', 'wall-paint', 'decorative-paints', 'waterproofing-chemicals']],
  [/\bhospital|nursing\s*home|medical\s*cent/i, ['hospitals', 'private-hospitals']],
  [/\bclinic|dental|dentist|diagnostic|pathology/i, ['clinics', 'dental-clinic', 'diagnostic-centres']],
  [/\bpharmac|chemist|medicine/i, ['medicines', 'pharmaceutical-dealers']],
  [/\bhardware|tools|fastener/i, ['hardware-stores', 'hardware-items']],
  [/\belectrical|switchgear|wire|cable|lighting/i, ['electrical-goods', 'led-lights', 'electrical-cable']],
  [/\bplumb|sanitary|bathroom|tiles|marble|granite|cement|steel/i, ['sanitary-ware', 'ceramic-tiles', 'building-materials']],
  [/\bfurniture|plywood|timber|laminate/i, ['furniture', 'plywood', 'wooden-furniture']],
  [/\bjewell?er|gold|diamond/i, ['jewellery', 'gold-jewellery']],
  [/\bsolar|inverter|battery|generator/i, ['solar-panel', 'inverters', 'batteries']],
  [/\bprint|pack|box|label/i, ['packaging-boxes', 'printing-services']],
  [/\bac\s|air\s*condition|refrigerat/i, ['air-conditioners', 'air-conditioner-repair']],
  [/\bcar|auto|tyre|tire|spare/i, ['automobile-spare-parts', 'car-accessories']]
];

function decodeHtml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCitySlugs(city, district = '') {
  const toSlug = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const base = toSlug(city);
  const slugs = new Set([base].filter(Boolean));
  if (base === 'chilakaluripet') slugs.add('chilakalurupet');
  if (base === 'bengaluru') slugs.add('bangalore');
  if (base === 'mysuru') slugs.add('mysore');
  if (base === 'mangaluru') slugs.add('mangalore');
  if (base === 'gurugram') slugs.add('gurgaon');
  const distSlug = toSlug(String(district || '').replace(/\s+district$/i, ''));
  if (distSlug && distSlug !== base) slugs.add(distSlug);
  return Array.from(slugs).slice(0, 3);
}

function buildCategorySlugs(category, subcategories = []) {
  const out = new Set();
  const joined = `${category || ''} ${(subcategories || []).join(' ')}`;
  for (const [re, slugs] of IM_CAT_SLUGS) {
    if (re.test(joined)) {
      for (const s of slugs) out.add(s);
    }
  }
  const cleanCat = String(category || '').split('&')[0].trim().toLowerCase()
    .replace(/\b(stores?|shops?|dealers?|suppliers?|services?|centres?|centers?)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (cleanCat) {
    out.add(cleanCat);
    if (!cleanCat.endsWith('s')) out.add(`${cleanCat}s`);
  }
  return Array.from(out).slice(0, 4);
}

async function fetchSidecarPage(url) {
  const base = (process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, timeout: 7 }),
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) return '';
    const json = await res.json();
    return json?.status_code === 200 ? String(json.text || '') : '';
  } catch (_) {
    return '';
  }
}

function parseIndiaMartCards(html, city, category) {
  if (!html || !html.includes('indiamart.com/company/')) return [];
  const leads = [];
  const seen = new Set();
  const blocks = html.split(/<article\b/i);
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i].slice(0, 4500);
    const linkM = block.match(/<a[^>]*href="(https:\/\/www\.indiamart\.com\/company\/(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkM) continue;
    const companyUrl = linkM[1];
    const compId = linkM[2];
    const name = decodeHtml(linkM[3].replace(/<[^>]+>/g, ''));
    if (!name || name.length < 2 || seen.has(compId)) continue;
    seen.add(compId);

    const locM = block.match(/<span[^>]*itemProp=["']addressLocality["'][^>]*>([\s\S]*?)<\/span>/i);
    let locality = decodeHtml((locM?.[1] || '').replace(/<[^>]+>/g, ''));
    if (/^chilakalurupet$/i.test(locality)) locality = 'Chilakaluripet';

    const catM = block.match(/class="fs14[^"]*"[^>]*id="\d+"[^>]*>([\s\S]*?)<\/span>/i)
      || block.match(/class="nameonly-grid-header"[\s\S]{0,200}<(?:span|a)[^>]*>([\s\S]*?)<\/(?:span|a)>/i);
    const cardCat = decodeHtml((catM?.[1] || category || '').replace(/<[^>]+>/g, ''));

    const addrParts = [locality, city].filter(Boolean);
    const addr = Array.from(new Set(addrParts)).join(', ');

    leads.push(normalizeLead({
      name,
      category: cardCat || category,
      matchedSubcategory: category,
      locality: locality || city,
      city,
      address: addr,
      country: 'IN',
      website: '',
      mapsLink: companyUrl,
      source: 'indiamart_directory',
      verified: false
    }, 'indiamart_directory'));
  }
  return leads;
}

async function scrapeIndiaMartDirectory({
  category,
  subcategories = [],
  city,
  district = '',
  onLead,
  signal
}) {
  if (signal?.aborted || !category || !city || !(await isTlsSidecarHealthy())) return [];
  const citySlugs = buildCitySlugs(city, district);
  const catSlugs = buildCategorySlugs(category, subcategories);
  if (!citySlugs.length || !catSlugs.length) return [];

  const puritySpec = classifyQuery(category, 'IN');
  const targetTokens = [
    city.toLowerCase().slice(0, 6),
    String(district || '').replace(/\s+district$/i, '').trim().toLowerCase().slice(0, 6)
  ].filter((t) => t.length >= 4);

  const collected = [];
  const seenNames = new Set();

  // Probe the primary town slug first; try district slug only if town yields < 3 results
  for (let cIdx = 0; cIdx < citySlugs.length; cIdx++) {
    if (signal?.aborted) break;
    if (cIdx > 0 && collected.length >= 3) break;
    const cSlug = citySlugs[cIdx];
    const htmlPages = await Promise.all(
      catSlugs.map((catSlug) => fetchSidecarPage(`https://dir.indiamart.com/${cSlug}/${catSlug}.html`))
    );
    for (const html of htmlPages) {
      if (signal?.aborted || !html) continue;
      for (const lead of parseIndiaMartCards(html, city, category)) {
        const key = lead.name.toLowerCase();
        if (seenNames.has(key)) continue;
        const locHay = `${lead.locality || ''} ${lead.address || ''}`.toLowerCase();
        if (targetTokens.length > 0 && locHay && !targetTokens.some((t) => locHay.includes(t))) continue;
        if (!passesUniversalPurityGate(lead, puritySpec)) continue;
        seenNames.add(key);
        collected.push(lead);
        if (typeof onLead === 'function') await onLead(lead);
      }
    }
  }
  return collected;
}

module.exports = {
  scrapeIndiaMartDirectory,
  parseIndiaMartCards
};
