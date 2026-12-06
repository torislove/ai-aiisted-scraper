/**
 * Lead source helpers — one place that answers "which scrape produced this
 * lead?" and exports the visible rows as a CSV spreadsheet.
 *
 * The engine stamps every row with `source` (human label) and `sourceEngine`
 * (stable key). Older rows may only carry one of them, so both are normalised
 * to the same key before anything is displayed or filtered.
 */

import { getAllDisplayPhones, resolveLeadCountry } from '../../utils/phoneClassify.js';
import {
  BRAND_NAME,
  BRAND_URL,
  csvToBrandedTsv,
  getAutoOpenGoogleSheets,
  launchCsvInGoogleSheets
} from '@shared/utils/googleSheetsLauncher';
import { sanitizeCsvFormulaCell } from '@shared/utils/sheetHtmlBuilder';
import { getLeadDisplayTaxonomy } from '@shared/data/leadDisplayTaxonomy';

const SOURCE_MAP = {
  'google-places': { key: 'google', label: 'Google Maps', short: 'Google Maps', tone: 'google' },
  'google maps': { key: 'google', label: 'Google Maps', short: 'Google Maps', tone: 'google' },
  'gosom google maps fast': { key: 'google', label: 'Google Maps', short: 'Google Maps', tone: 'google' },
  'gmap direct rpc': { key: 'gmap-direct', label: 'Direct Maps RPC', short: 'Direct Maps', tone: 'google' },
  google: { key: 'google', label: 'Google Maps', short: 'Google Maps', tone: 'google' },
  'google-local-finder': { key: 'google-local-finder', label: 'Google More Places', short: 'More Places', tone: 'google' },
  'google search local finder': { key: 'google-local-finder', label: 'Google More Places', short: 'More Places', tone: 'google' },
  'google local finder': { key: 'google-local-finder', label: 'Google More Places', short: 'More Places', tone: 'google' },
  'overture-maps': { key: 'overture-maps', label: 'Overture 55M', short: 'Overture 55M', tone: 'cyan' },
  'overture maps': { key: 'overture-maps', label: 'Overture 55M', short: 'Overture 55M', tone: 'cyan' },
  overture: { key: 'overture-maps', label: 'Overture 55M', short: 'Overture 55M', tone: 'cyan' },
  'google-serp': { key: 'google-serp', label: 'Google Search', short: 'Google Web', tone: 'google' },
  'deep web serp': { key: 'web-discovery', label: 'Web Discovery', short: 'Web', tone: 'osm' },
  justdial: { key: 'justdial', label: 'JustDial', short: 'JustDial', tone: 'justdial' },
  'justdial turbo': { key: 'justdial', label: 'JustDial', short: 'JustDial', tone: 'justdial' },
  'justdial tls': { key: 'justdial', label: 'JustDial', short: 'JustDial', tone: 'justdial' },
  openstreetmap: { key: 'osm', label: 'OpenStreetMap', short: 'OSM', tone: 'osm' },
  'openstreetmap poi': { key: 'osm', label: 'OpenStreetMap', short: 'OSM', tone: 'osm' },
  osm: { key: 'osm', label: 'OpenStreetMap', short: 'OSM', tone: 'osm' },
  'web discovery': { key: 'web-discovery', label: 'Web Discovery', short: 'Web', tone: 'osm' },
  'web-discovery': { key: 'web-discovery', label: 'Web Discovery', short: 'Web', tone: 'osm' },
  'web contact': { key: 'web-contact', label: 'Official Website', short: 'Site', tone: 'osm' },
  indiamart: { key: 'indiamart', label: 'IndiaMART', short: 'IndiaMART', tone: 'indiamart' },
  sulekha: { key: 'sulekha', label: 'Sulekha', short: 'Sulekha', tone: 'sulekha' },
  practo: { key: 'practo', label: 'Practo', short: 'Practo', tone: 'practo' },
  bing: { key: 'bing', label: 'Bing', short: 'Bing', tone: 'bing' },
  brave: { key: 'brave', label: 'Brave Search', short: 'Brave', tone: 'bing' },
  instagram: { key: 'social', label: 'Social (Instagram)', short: 'Social', tone: 'social' },
  facebook: { key: 'social', label: 'Social (Facebook)', short: 'Social', tone: 'social' },
  linkedin: { key: 'social', label: 'Social (LinkedIn)', short: 'Social', tone: 'social' },
  youtube: { key: 'social', label: 'Social (YouTube)', short: 'Social', tone: 'social' },
  'social dork (instagram)': { key: 'social', label: 'Social (Instagram)', short: 'Social', tone: 'social' },
  'social dork': { key: 'social', label: 'Social Search', short: 'Social', tone: 'social' },
  'json-ld': { key: 'web-contact', label: 'Official Website', short: 'Site', tone: 'osm' },
  'page-text': { key: 'web-contact', label: 'Official Website', short: 'Site', tone: 'osm' },
  yelp: { key: 'yelp', label: 'Yelp', short: 'Yelp', tone: 'red' },
  'bing-places': { key: 'bing-places', label: 'Bing Places', short: 'Bing Places', tone: 'cyan' },
  'bing places': { key: 'bing-places', label: 'Bing Places', short: 'Bing Places', tone: 'cyan' },
  tripadvisor: { key: 'tripadvisor', label: 'TripAdvisor', short: 'TripAdvisor', tone: 'lime' },
  'trip advisor': { key: 'tripadvisor', label: 'TripAdvisor', short: 'TripAdvisor', tone: 'lime' },
  wikidata: { key: 'wikidata', label: 'Wikidata', short: 'Wikidata', tone: 'blue' },
  'wikidata-businesses': { key: 'wikidata', label: 'Wikidata', short: 'Wikidata', tone: 'blue' },
  yellowpages: { key: 'yellowpages', label: 'YellowPages', short: 'YellowPages', tone: 'amber' },
  'yellow pages': { key: 'yellowpages', label: 'YellowPages', short: 'YellowPages', tone: 'amber' },
  yell: { key: 'yellowpages', label: 'Yell (UK)', short: 'Yell', tone: 'amber' },
  'freeindex-uk': { key: 'freeindex', label: 'FreeIndex (UK)', short: 'FreeIndex', tone: 'blue' },
  freeindex: { key: 'freeindex', label: 'FreeIndex (UK)', short: 'FreeIndex', tone: 'blue' },
  'goldenpages-ie': { key: 'goldenpages', label: 'GoldenPages (IE)', short: 'GoldenPages', tone: 'amber' },
  goldenpages: { key: 'goldenpages', label: 'GoldenPages (IE)', short: 'GoldenPages', tone: 'amber' },
  cylex: { key: 'cylex', label: 'Cylex', short: 'Cylex', tone: 'cyan' },
  trustpilot: { key: 'trustpilot', label: 'Trustpilot', short: 'Trustpilot', tone: 'lime' },
  'social-dork-intl': { key: 'social-dork-intl', label: 'Social Dork', short: 'Social Dork', tone: 'social' },
  'social dork intl': { key: 'social-dork-intl', label: 'Social Dork', short: 'Social Dork', tone: 'social' },
  nppes: { key: 'nppes', label: 'NPPES Registry', short: 'NPPES', tone: 'blue' },
  angel: { key: 'angel', label: 'Official Registry', short: 'Registry', tone: 'blue' },
  doctify: { key: 'practo', label: 'Doctify Registry', short: 'Doctify', tone: 'practo' },
  topdoctors: { key: 'practo', label: 'TopDoctors Registry', short: 'TopDoctors', tone: 'practo' },
  healthengine: { key: 'practo', label: 'HealthEngine (AU)', short: 'HealthEngine', tone: 'practo' },
  hotdoc: { key: 'practo', label: 'HotDoc (AU)', short: 'HotDoc', tone: 'practo' },
  okadoc: { key: 'practo', label: 'Okadoc (UAE)', short: 'Okadoc', tone: 'practo' },
  medarabia: { key: 'practo', label: 'MedArabia (UAE)', short: 'MedArabia', tone: 'practo' },
  ratemds: { key: 'practo', label: 'RateMDs', short: 'RateMDs', tone: 'practo' },
  jameda: { key: 'practo', label: 'Jameda (DE)', short: 'Jameda', tone: 'practo' },
  doctolib: { key: 'practo', label: 'Doctolib (FR)', short: 'Doctolib', tone: 'practo' },
  whatclinic: { key: 'practo', label: 'WhatClinic', short: 'WhatClinic', tone: 'practo' },
  healthpoint: { key: 'practo', label: 'HealthPoint (NZ)', short: 'HealthPoint', tone: 'practo' },
  healthhub: { key: 'practo', label: 'HealthHub (SG)', short: 'HealthHub', tone: 'practo' },
  'yp au': { key: 'yellowpages', label: 'YellowPages (AU)', short: 'YellowPages', tone: 'amber' },
  'yp ae': { key: 'yellowpages', label: 'YellowPages (UAE)', short: 'YellowPages', tone: 'amber' },
  'yell uk': { key: 'yellowpages', label: 'Yell (UK)', short: 'Yell', tone: 'amber' },
  directories: { key: 'yellowpages', label: 'Directory Listing', short: 'Directory', tone: 'amber' }
};

const UNKNOWN = { key: 'unknown', label: 'Unknown source', short: 'Unknown', tone: 'other' };

function normalise(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, ' ')
    .replace(/\s*\((.*?)\)\s*/g, ' $1 ')
    .trim();
}

export function leadSourceKey(lead) {
  if (!lead) return UNKNOWN.key;
  const candidates = [
    lead.sourceEngine,
    lead.engine,
    lead.provider,
    lead.source,
    Array.isArray(lead.sources) ? lead.sources[0] : '',
    Array.isArray(lead.sourceProvenance) ? lead.sourceProvenance[0]?.engine : ''
  ];
  for (const raw of candidates) {
    const key = normalise(raw);
    if (!key) continue;
    if (SOURCE_MAP[key]) return SOURCE_MAP[key].key;
    // Tolerate "social dork (instagram)" & other variants.
    for (const [needle, meta] of Object.entries(SOURCE_MAP)) {
      if (key.includes(needle)) return meta.key;
    }
  }
  return UNKNOWN.key;
}

export function leadSourceMeta(leadOrKey) {
  const key = typeof leadOrKey === 'string' && leadOrKey
    ? leadOrKey
    : leadSourceKey(leadOrKey);
  if (SOURCE_MAP[key]) return SOURCE_MAP[key];
  for (const meta of Object.values(SOURCE_MAP)) {
    if (meta.key === key) return meta;
  }
  return UNKNOWN;
}

/** Every distinct scrape source present in a list, with live counts. */
export function listLeadSources(leads) {
  const counts = new Map();
  for (const lead of Array.isArray(leads) ? leads : []) {
    const meta = leadSourceMeta(lead);
    const entry = counts.get(meta.key) || { ...meta, count: 0 };
    entry.count += 1;
    counts.set(meta.key, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function csvCell(value) {
  const text = sanitizeCsvFormulaCell(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Split a lead's numbers into the export rule:
 *   Primary Phone   = the first parser-validated mobile (never a landline)
 *   Secondary Phone = every other number (extra mobiles + landlines)
 *
 * A lead whose only number is a landline therefore exports with an empty
 * Primary Phone and the landline in Secondary Phone — the dialer column never
 * silently mixes in a number that cannot receive WhatsApp.
 */
export function exportPhones(lead) {
  const ccHint = resolveLeadCountry(lead, 'IN');
  const dual = getAllDisplayPhones(lead, ccHint);
  if (dual.primary || dual.all.length > 0) {
    const mobile = dual.mobile;
    const rest = dual.all.filter(n => n !== mobile);
    const waUrl = mobile
      ? (mobile.whatsappUrl || `https://wa.me/${(mobile.e164 || mobile.digits || '').replace(/\D/g, '')}`)
      : '';
    return {
      primary: mobile ? mobile.display || mobile.raw : '',
      secondary: rest.map(n => n.display || n.raw).filter(Boolean).join(', '),
      whatsapp: waUrl,
      isMobile: Boolean(mobile)
    };
  }
  return { primary: '', secondary: '', whatsapp: '', isMobile: false };
}

/**
 * Build a spreadsheet-ready CSV containing every extracted contact, social,
 * geo, and provenance column for Excel/Sheets/CRM import.
 */
const IGNORE_FB_SEG = new Set(['2008', 'profile.php', 'people', 'p', 'sharer.php', 'sharer', 'share.php', 'share', 'wordpresscom', 'tr', 'plugins', 'dialog', 'groups', 'events', 'help', 'pages', 'login', 'recover', 'watch', 'pg', 'settings', 'rsrc.php', 'privacy', 'policies', 'directory', 'hashtag', 'business.php', 'zomato', 'swiggy.in', 'swiggy', 'mymagicpin', 'magicpin', 'justdial', 'eazydiner', 'wedmegood']);
const IGNORE_IG_SEG = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'about', 'legal', 'o1', 'popular', 'search', 'settings', 'privacy', 'zomato', 'zomatoin', 'swiggyindia', 'swiggy', 'mymagicpindelhi', 'magicpin.official', 'magicpin', 'justdial', 'eazydiner', 'wedmegood', 'wix']);
const AGGREGATOR_EMAIL_EXPORT_RE = /(?:@(?:zomato\.com|zomato\.in|zoma\.to|swiggy\.in|swiggy\.com|magicpin\.in|magicpin\.com|eazydiner\.com|dineout\.co\.in|justdial\.com|sulekha\.com|linktr\.ee|google\.com|mysite\.com|example\.com|wedmegood\.com|weddingwire\.in|shaadisaga\.com|weddingbazaar\.com|godaddy\.com|squarespace\.com|wix\.com|wixpress\.com|facebook\.com|instagram\.com)|sentry|^z0{5,}@)/i;

function cleanEmailCell(val) {
  const e = String(val || '').trim();
  if (!e || AGGREGATOR_EMAIL_EXPORT_RE.test(e)) return '';
  return e;
}

function cleanSocialCell(val, kind = '') {
  const s = String(val || '').trim();
  if (!s || /bing\.com\/ck\/a|xnxx|xvideos|xhamster|pornhub|eporner|rat\.xxx|rsrc\.php|wixstatic\.com|wixsite\.com|wedmegood\.com|linktr\.ee/i.test(s)) return '';
  if (kind === 'fb') {
    const m = s.match(/facebook\.com\/([^/?#]+)/i);
    const h = m ? m[1] : '';
    if (!h || h.length < 3 || IGNORE_FB_SEG.has(h.toLowerCase())) return '';
  } else if (kind === 'ig') {
    const m = s.match(/instagram\.com\/([^/?#]+)/i);
    const h = m ? m[1] : '';
    if (!h || h.length < 3 || IGNORE_IG_SEG.has(h.toLowerCase())) return '';
  } else if (kind === 'li') {
    if (/linkedin\.com\/company\/(?:zomato|swiggy-in|swiggy|10072367|magicpin|justdial|eazydiner)(?:\/|\?|$)/i.test(s)) return '';
  } else if (kind === 'yt') {
    const m = s.match(/youtube\.com\/(?:@|channel\/|c\/)?([^/?#]+)/i);
    const h = m ? m[1] : '';
    if (!h || h.length < 3 || /^(?:UC2k3Ynsz9imCRtASKUGCxew|zomato|swiggyindia|magicpin)$/i.test(h)) return '';
    if (/^UC[a-zA-Z0-9_-]{20,}$/.test(h)) return `https://youtube.com/channel/${h}`;
  }
  return s;
}

export function buildLeadCsv(leads, { city = '', query = '', country = '' } = {}) {
  const headers = [
    'Business Name', 'Search Group', 'Business Subcategory', 'Business Category', 'Primary Mobile', 'Mobile Verified',
    'WhatsApp Link', 'Secondary / STD Phone', 'Email', 'All Emails', 'Website',
    'Instagram', 'Facebook', 'LinkedIn', 'YouTube',
    'Zone / Ward', 'Area', 'Address', 'City', 'State', 'Pincode', 'Country',
    'Rating', 'Reviews', 'Google Maps Link', 'Scrape Source', 'Search Folder', 'CRM Stage',
    'Source Platform', 'Platform Link'
  ];
  const seenExport = new Set();
  const deduped = [];
  for (const lead of (Array.isArray(leads) ? leads : [])) {
    if (!lead) continue;
    const phones = exportPhones(lead);
    const pid = String(lead.placeId || lead.place_id || '').trim();
    const lid = String(lead.id || '').trim();
    const nameKey = String(lead.name || lead.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const addressKey = String(lead.address || lead.formattedAddress || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const mobileKey = (phones.primary || '').replace(/\D/g, '').slice(-10);
    const identity = pid ? `p:${pid}` : lid ? `id:${lid}` : nameKey && addressKey
      ? `na:${nameKey}|${addressKey}` : mobileKey.length === 10 ? `m:${mobileKey}` : '';
    if (identity && seenExport.has(identity)) continue;
    if (identity) seenExport.add(identity);
    deduped.push({ lead, phones });
  }
  const rows = deduped.map(({ lead, phones }) => {
    const source = leadSourceMeta(lead);
    const displayTaxonomy = getLeadDisplayTaxonomy(lead, query, country || lead.country);
    const zoneName = lead.locality || lead.area || lead.zone || lead.searchZone || '';
    const area = lead.area || lead.locality || zoneName;
    const rawCity = String(lead.city || lead.village || city || '').trim();
    const cityVal = /\blondon\s+colony\b/i.test(rawCity) ? 'London' : rawCity;
    const addr = String(lead.address || '');
    const cc = String(lead.country || country || '').toUpperCase();
    let pinVal = String(lead.postalCode || lead.pincode || '').trim();
    if (!pinVal && addr) {
      if (cc === 'GB') {
        const m = addr.match(/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i);
        if (m) {
          const c = m[1].toUpperCase().replace(/\s+/g, '');
          pinVal = c.length > 4 ? `${c.slice(0, -3)} ${c.slice(-3)}` : c;
        }
      } else if (cc === 'US' || cc === 'CA') {
        const m = addr.match(/\b(\d{5})(?:-\d{4})?\b/) || addr.match(/\b([A-Z]\d[A-Z]\s?\d[A-Z]\d)\b/i);
        if (m) pinVal = m[1].toUpperCase();
      } else if (cc === 'IN') {
        const m = addr.match(/\b([1-8]\d{5})\b/);
        if (m) pinVal = m[1];
        else if (/guntur/i.test(`${cityVal} ${addr}`)) {
          if (/brodipet|arundelpet|arundalpet/i.test(`${addr} ${area}`)) pinVal = '522002';
          else if (/koritepadu/i.test(`${addr} ${area}`)) pinVal = '522007';
          else if (/gorantla/i.test(`${addr} ${area}`)) pinVal = '522034';
          else if (/old\s*guntur|kothapet|main\s*road/i.test(`${addr} ${area}`)) pinVal = '522001';
          else if (/chuttugunta|at\s*agraharam/i.test(`${addr} ${area}`)) pinVal = '522004';
          else if (/krishna\s*nagar|pattabhipuram|gujjanagundla|vidya\s*nagar/i.test(`${addr} ${area}`)) pinVal = '522006';
        }
      } else if (cc === 'AU') {
        const m = addr.match(/\b(\d{4})\b/);
        if (m) pinVal = m[1];
      }
    }
    let stateVal = String(lead.state || '').trim();
    if (!stateVal) {
      if (cc === 'IN') {
        if (/guntur|vijayawada|visakhapatnam|vizag|tirupati|nellore|kakinada|rajahmundry/i.test(`${cityVal} ${addr}`)) stateVal = 'Andhra Pradesh';
        else if (/hyderabad|secunderabad|warangal/i.test(`${cityVal} ${addr}`)) stateVal = 'Telangana';
        else if (/bangalore|bengaluru|mysore/i.test(`${cityVal} ${addr}`)) stateVal = 'Karnataka';
        else if (/chennai|coimbatore/i.test(`${cityVal} ${addr}`)) stateVal = 'Tamil Nadu';
        else if (/mumbai|pune/i.test(`${cityVal} ${addr}`)) stateVal = 'Maharashtra';
        else if (/delhi/i.test(`${cityVal} ${addr}`)) stateVal = 'Delhi';
      } else if (cc === 'GB') {
        stateVal = /london/i.test(`${cityVal} ${addr}`) ? 'Greater London' : 'England';
      } else if (cc === 'US') {
        const m = addr.match(/\b([A-Z]{2})\s+\d{5}\b/);
        if (m) stateVal = m[1];
        else if (/austin|dallas|houston|san\s*antonio/i.test(`${cityVal} ${addr}`)) stateVal = 'TX';
        else if (/los\s*angeles|san\s*francisco|san\s*diego/i.test(`${cityVal} ${addr}`)) stateVal = 'CA';
        else if (/miami|orlando|tampa/i.test(`${cityVal} ${addr}`)) stateVal = 'FL';
        else if (/chicago/i.test(`${cityVal} ${addr}`)) stateVal = 'IL';
        else if (/new\s*york/i.test(`${cityVal} ${addr}`)) stateVal = 'NY';
      } else if (cc === 'AU') {
        const m = addr.match(/\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b/i);
        if (m) stateVal = m[1].toUpperCase();
        else if (/sydney/i.test(`${cityVal} ${addr}`)) stateVal = 'NSW';
        else if (/melbourne/i.test(`${cityVal} ${addr}`)) stateVal = 'VIC';
        else if (/brisbane/i.test(`${cityVal} ${addr}`)) stateVal = 'QLD';
        else if (/perth/i.test(`${cityVal} ${addr}`)) stateVal = 'WA';
      } else if (cc === 'AE') {
        const m = addr.match(/\b(Dubai|Abu Dhabi|Sharjah|Ajman|Ras Al Khaimah|Fujairah|Umm Al Quwain)\b/i);
        if (m) stateVal = m[1];
        else if (/dubai/i.test(`${cityVal} ${addr}`)) stateVal = 'Dubai';
        else if (/abu\s*dhabi/i.test(`${cityVal} ${addr}`)) stateVal = 'Abu Dhabi';
      }
    }
    const isProxy = Boolean(lead.isVirtualProxy || lead.mobileVerified === 'Proxy' || phones.mobile?.isVirtualProxy);
    const verifiedLabel = isProxy ? 'Proxy' : (phones.isMobile ? 'Yes' : 'No');
    const waLink = isProxy ? '' : phones.whatsapp;
    const filteredEmails = Array.isArray(lead.emails)
      ? lead.emails.map(cleanEmailCell).filter(Boolean)
      : [];
    const primaryEmail = cleanEmailCell(lead.email) || filteredEmails[0] || '';
    const allEmails = filteredEmails.length ? filteredEmails.join('; ') : primaryEmail;
    return [
      lead.name || 'Unknown Business',
      displayTaxonomy.umbrellaLabel || displayTaxonomy.businessIntent,
      displayTaxonomy.subcategory,
      displayTaxonomy.category,
      phones.primary,
      verifiedLabel,
      waLink,
      phones.secondary,
      primaryEmail,
      allEmails,
      cleanSocialCell(lead.website || lead.url),
      cleanSocialCell(lead.instagram, 'ig'),
      cleanSocialCell(lead.facebook, 'fb'),
      cleanSocialCell(lead.linkedin, 'li'),
      cleanSocialCell(lead.youtube, 'yt'),
      zoneName,
      area,
      addr,
      cityVal,
      stateVal,
      pinVal,
      lead.country || '',
      lead.rating != null ? lead.rating : '',
      lead.reviewsCount != null ? lead.reviewsCount : '',
      lead.googleMapsUrl || lead.mapsLink || (lead.placeId
        ? `https://www.google.com/maps/place/?q=place_id:${lead.placeId}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([lead.name, area, cityVal].filter(Boolean).join(', '))}`),
      source.label,
      lead.sessionId || '',
      lead.crmStage || 'new',
      BRAND_NAME,
      BRAND_URL
    ].map(csvCell).join(',');
  });
  return [headers.map(csvCell).join(','), ...rows].join('\r\n');
}

/** Trigger a browser download of the CSV built above + optional Google Sheets auto-open. */
export function downloadLeadCsv(leads, filename = `leads_${Date.now()}.csv`, options = {}) {
  const list = Array.isArray(leads) ? leads : [];
  if (!list.length) return false;
  const csv = buildLeadCsv(list, options);
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const finalName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);

  const shouldOpenSheets = options.openSheets === true
    || (options.skipAutoSheets !== true && getAutoOpenGoogleSheets());
  if (shouldOpenSheets && typeof window !== 'undefined') {
    if (navigator.clipboard?.writeText) {
      try { void navigator.clipboard.writeText(csvToBrandedTsv(csv).tsv); } catch (_) { /* ignore */ }
    }
    const win = options.targetWindow || window.open('about:blank', '_blank');
    void launchCsvInGoogleSheets({
      csvText: csv,
      title: finalName.replace(/\.csv$/i, ''),
      authToken: options.authToken || '',
      targetWindow: win
    });
  }
  return true;
}
