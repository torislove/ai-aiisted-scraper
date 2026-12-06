import { UMBRELLA_TAXONOMY, SECTOR_INTENT_MAP } from './taxonomyClient.js';

const DISPLAY_LABELS = { restaurants: 'Restaurants & Dining' };

function normalizeLabel(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanCategoryQuery(value) {
  return String(value || '')
    .trim()
    .replace(/\s*[—–]\s*.+$/, '')
    .replace(/\s+\([A-Z]{2}\)$/i, '')
    .replace(/\s+(?:in|near|at|around)\s+.+$/i, '')
    .trim();
}

function baseUmbrellaLabel(item) {
  return DISPLAY_LABELS[item.key]
    || String(item.label || item.key).replace(/\s+\([^()]*\)\s*$/, '').trim();
}

export function resolveDisplayUmbrella(query = '') {
  const candidate = cleanCategoryQuery(query);
  const normalized = normalizeLabel(candidate);
  if (!normalized) return null;

  return UMBRELLA_TAXONOMY.find((item) => {
    const label = baseUmbrellaLabel(item);
    const aliases = [item.key, label, item.label];
    if (aliases.some((alias) => normalizeLabel(alias) === normalized)) return true;
    if (item.key === 'restaurants' && normalized === 'restaurants and mining') return true;
    return Boolean(item.matchRe?.test(candidate));
  }) || null;
}

export function getLeadDisplayTaxonomy(lead = {}, query = '', country = 'IN') {
  const umbrella = resolveDisplayUmbrella(query) || resolveDisplayUmbrella(lead.query || '');
  const actualCategory = String(lead.category || lead.primary_type || '').split('·')[0].trim();
  const matched = String(lead.matchedSubcategory || lead.subcategory || '').trim();
  const queryLabel = umbrella ? baseUmbrellaLabel(umbrella) : '';
  const isBadRestaurantEcho = umbrella?.key === 'restaurants' && /\bmining\b/i.test(matched);
  const isQueryEcho = matched && (
    normalizeLabel(matched) === normalizeLabel(query)
    || normalizeLabel(matched) === normalizeLabel(queryLabel)
    || isBadRestaurantEcho
  );
  const subcategory = actualCategory || (!isQueryEcho ? matched : '');

  return {
    umbrellaKey: umbrella?.key || '',
    umbrellaLabel: queryLabel,
    businessIntent: queryLabel || String(lead.businessModel || lead.intentType || 'Service'),
    intentType: umbrella ? (SECTOR_INTENT_MAP[umbrella.key] || lead.intentType || 'service') : (lead.intentType || 'service'),
    subcategory,
    category: actualCategory || subcategory || (umbrella ? queryLabel : String(lead.query || 'General Business')),
    country: String(country || lead.country || 'IN').toUpperCase()
  };
}

export function formatDisplayFolderTitle(title = '') {
  const raw = String(title || '').trim();
  const match = raw.match(/^(.+?)\s+—\s+(.+)$/);
  const categoryPart = match ? match[1] : raw;
  const umbrella = resolveDisplayUmbrella(categoryPart);
  if (!umbrella) return raw;
  return match ? `${baseUmbrellaLabel(umbrella)} — ${match[2]}` : baseUmbrellaLabel(umbrella);
}
