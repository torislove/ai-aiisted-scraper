'use strict';

/**
 * server/src/geo/geoCanonical.js
 * Single source of truth for NFD diacritic folding, Indian 36-State/UT resolution,
 * district/mandal suffix stripping, and cross-country state abbreviation handling.
 */

const IN_STATES_LIST = [
  { name: 'Andhra Pradesh', abbrs: ['ap'] },
  { name: 'Arunachal Pradesh', abbrs: ['ar'] },
  { name: 'Assam', abbrs: ['as'] },
  { name: 'Bihar', abbrs: ['br'] },
  { name: 'Chhattisgarh', abbrs: ['cg', 'ct'] },
  { name: 'Goa', abbrs: ['ga'] },
  { name: 'Gujarat', abbrs: ['gj'] },
  { name: 'Haryana', abbrs: ['hr'] },
  { name: 'Himachal Pradesh', abbrs: ['hp'] },
  { name: 'Jharkhand', abbrs: ['jh'] },
  { name: 'Karnataka', abbrs: ['ka', 'kar'] },
  { name: 'Kerala', abbrs: ['kl', 'ker'] },
  { name: 'Madhya Pradesh', abbrs: ['mp'] },
  { name: 'Maharashtra', abbrs: ['mh', 'mah'] },
  { name: 'Manipur', abbrs: ['mn'] },
  { name: 'Meghalaya', abbrs: ['ml'] },
  { name: 'Mizoram', abbrs: ['mz'] },
  { name: 'Nagaland', abbrs: ['nl'] },
  { name: 'Odisha', abbrs: ['od', 'or', 'orissa'] },
  { name: 'Punjab', abbrs: ['pb'] },
  { name: 'Rajasthan', abbrs: ['rj', 'raj'] },
  { name: 'Sikkim', abbrs: ['sk'] },
  { name: 'Tamil Nadu', abbrs: ['tn', 'tn_in', 'tamilnadu'] },
  { name: 'Telangana', abbrs: ['ts', 'tg'] },
  { name: 'Tripura', abbrs: ['tr'] },
  { name: 'Uttar Pradesh', abbrs: ['up'] },
  { name: 'Uttarakhand', abbrs: ['uk', 'ut', 'ua', 'uttaranchal'] },
  { name: 'West Bengal', abbrs: ['wb'] },
  { name: 'Delhi', abbrs: ['dl', 'ncr', 'new delhi', 'delhi ncr'] },
  { name: 'Jammu and Kashmir', abbrs: ['jk', 'j&k'] },
  { name: 'Ladakh', abbrs: ['la'] },
  { name: 'Chandigarh', abbrs: ['ch'] },
  { name: 'Puducherry', abbrs: ['py', 'pondicherry'] },
  { name: 'Andaman and Nicobar Islands', abbrs: ['an', 'andaman'] },
  { name: 'Dadra and Nagar Haveli and Daman and Diu', abbrs: ['dn', 'dd', 'dnhdd'] },
  { name: 'Lakshadweep', abbrs: ['ld'] }
];

const IN_STATE_NAMES = IN_STATES_LIST.map((s) => s.name);

const IN_STATE_ABBR_MAP = new Map();
for (const st of IN_STATES_LIST) {
  const canonicalLow = st.name.toLowerCase();
  IN_STATE_ABBR_MAP.set(canonicalLow, canonicalLow);
  for (const ab of st.abbrs) {
    IN_STATE_ABBR_MAP.set(ab.toLowerCase(), canonicalLow);
  }
}

const US_STATE_ABBR_MAP = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california',
  co: 'colorado', ct: 'connecticut', de: 'delaware', dc: 'district of columbia',
  fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois',
  in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana',
  me: 'maine', md: 'maryland', ma: 'massachusetts', mi: 'michigan', mn: 'minnesota',
  ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada',
  nh: 'new hampshire', nj: 'new jersey', nm: 'new mexico', ny: 'new york',
  nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma',
  or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
  sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont',
  va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming'
};

const AU_STATE_ABBR_MAP = {
  nsw: 'new south wales', vic: 'victoria', qld: 'queensland',
  wa: 'western australia', sa: 'south australia', tas: 'tasmania',
  act: 'australian capital territory', nt: 'northern territory'
};

const STATE_ABBR_BY_COUNTRY = {
  IN: Object.fromEntries(IN_STATE_ABBR_MAP.entries()),
  US: US_STATE_ABBR_MAP,
  AU: AU_STATE_ABBR_MAP,
  GB: {
    uk: 'england', eng: 'england', scot: 'scotland', ldn: 'greater london'
  },
  AE: {
    dxb: 'dubai', auh: 'abu dhabi', shj: 'sharjah'
  }
};

// Flat default qualifier lookup used when country isn't explicitly constrained.
// Notice 'tn' stays available contextually per country via resolveStateQualifier().
const STATE_ABBR_DEFAULT = {
  ...AU_STATE_ABBR_MAP,
  ...US_STATE_ABBR_MAP,
  ...Object.fromEntries(IN_STATE_ABBR_MAP.entries()),
  tn_in: 'tamil nadu'
};

function foldDiacritics(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function foldGeoKey(str) {
  return foldDiacritics(str).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function foldGeoWords(str) {
  return foldDiacritics(str).trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeAdminNameKey(str) {
  return foldGeoWords(str)
    .replace(/\b(?:district|mandal|tehsil|taluk|taluka|block|division|subdistrict|county|borough|emirate|parish|state)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function resolveStateQualifier(token, preferredCountry = '') {
  const raw = foldGeoWords(token);
  if (!raw) return '';
  const cc = String(preferredCountry || '').toUpperCase();
  if (cc && STATE_ABBR_BY_COUNTRY[cc]) {
    const hit = STATE_ABBR_BY_COUNTRY[cc][raw];
    if (hit) return hit;
  }
  if (raw === 'tn') {
    if (cc === 'IN') return 'tamil nadu';
    if (cc === 'US') return 'tennessee';
  }
  return STATE_ABBR_DEFAULT[raw] || raw;
}

module.exports = {
  IN_STATES_LIST,
  IN_STATE_NAMES,
  IN_STATE_ABBR_MAP,
  US_STATE_ABBR_MAP,
  AU_STATE_ABBR_MAP,
  STATE_ABBR_BY_COUNTRY,
  STATE_ABBR_DEFAULT,
  foldDiacritics,
  foldGeoKey,
  foldGeoWords,
  normalizeAdminNameKey,
  resolveStateQualifier
};
