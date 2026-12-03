/**
 * shared/search/suggestionGroups.js
 * Pure, testable grouping for the White Precision search panel.
 * No React, no fetch — input in, ordered groups out.
 */

import { strictParseSearchIntent } from '../data/searchNormalize.js';
import { formatPlaceDisplay, findSovereignPlace } from '../data/sovereignPlaces.js';
import { getCountryByCode } from '../data/countries.js';

const MAX_TOTAL = 10;
const MAX_CATEGORIES = 4;
const MAX_LOCATIONS = 7;
const MAX_RECENTS = 5;

function clean(value) {
  return String(value || '').trim();
}

function keyOf(item) {
  return `${clean(item.text).toLowerCase()}|${clean(item.city).toLowerCase()}|${clean(item.state).toLowerCase()}|${clean(item.country).toLowerCase()}`;
}

function isLocation(item) {
  if (!item) return false;
  if (['location', 'district', 'state', 'city'].includes(item.type)) return true;
  return !item.category && Boolean(item.city || item.coordinates || item.isDisambiguated);
}

function isCorrection(item) {
  return Boolean(item && (item.type === 'correction' || item.isCorrection));
}

function placeSubtitle(cityName, countryCode) {
  const city = clean(cityName);
  if (!city) return '';
  const meta = getCountryByCode(countryCode);
  const hit = findSovereignPlace(city);
  const base = hit ? `${hit.label || hit.name}, ${hit.state}` : formatPlaceDisplay(city, countryCode, false);
  return meta?.name ? `${base} · ${meta.name}` : base;
}

/**
 * @returns {{ groups: Array, flat: Array, typedQuery: string, parsed: object }}
 */
export function buildSuggestionGroups({
  typed = '',
  city = '',
  country = 'IN',
  effectiveCountry = '',
  backend = null,
  idleFix = null,
  recents = [],
  edition = 'client',
  limit = MAX_TOTAL
} = {}) {
  const isMaster = edition === 'master';
  const typedQuery = clean(typed);
  const cc = String(effectiveCountry || country || 'IN').toUpperCase();
  const parsed = strictParseSearchIntent(typedQuery, city);

  if (typedQuery.length < 2) {
    const recentItems = (Array.isArray(recents) ? recents : [])
      .slice(0, MAX_RECENTS)
      .map((r, i) => ({
        id: `recent-${i}`,
        type: 'recent',
        text: r.text || `${r.category || ''} in ${r.city || ''}`,
        category: r.category || '',
        city: r.city || '',
        country: cc
      }))
      .filter((r) => clean(r.text));

    return {
      groups: recentItems.length ? [{ id: 'recent', label: 'Recent searches', items: recentItems }] : [],
      flat: recentItems,
      typedQuery,
      parsed
    };
  }

  const groups = [];
  const seen = new Set();
  const push = (group, item) => {
    const k = keyOf(item);
    if (!k || seen.has(k)) return;
    if (group.items.length >= group.max) return;
    seen.add(k);
    group.items.push({ ...item, id: item.id || `${group.id}-${group.items.length}` });
  };

  // 1. Best match — the exact text the user typed.
  const best = {
    id: 'best',
    label: 'Best match',
    max: 1,
    items: []
  };
  best.items.push({
    id: 'best-0',
    type: 'best',
    text: typedQuery,
    category: parsed.q || typedQuery,
    city: isMaster ? '' : (parsed.c || clean(city)),
    country: cc,
    subtitle: parsed.c
      ? (isMaster ? `Territory target: ${parsed.c} (District/State validated on launch)` : `Sweep in ${parsed.c}`)
      : (isMaster ? 'Add a District, County, LGA, Emirate or State' : 'Add a city to sweep')
  });
  seen.add(keyOf(best.items[0]));
  groups.push(best);

  // 2. Spelling / canonical correction.
  const normalizedBackend = clean(backend?.query);
  const idleText = idleFix?.changed ? clean(idleFix.text) : '';
  const fixText = normalizedBackend && normalizedBackend.toLowerCase() !== typedQuery.toLowerCase()
    ? normalizedBackend
    : (idleText && idleText.toLowerCase() !== typedQuery.toLowerCase() ? idleText : '');

  const correction = { id: 'correction', label: 'Did you mean', max: 1, items: [] };
  if (fixText) {
    const fixParsed = strictParseSearchIntent(fixText, '');
    const fixCity = fixParsed.c || parsed.c || clean(city);
    push(correction, {
      type: 'correction',
      isCorrection: true,
      text: fixText,
      category: fixParsed.q || fixText,
      city: fixCity,
      country: cc,
      subtitle: placeSubtitle(fixCity, cc) || 'Corrected query'
    });
  }
  if (correction.items.length) groups.push(correction);

  // 3. Backend suggestions split into categories and locations.
  const categories = { id: 'categories', label: 'Categories', max: MAX_CATEGORIES, items: [] };
  const locations = { id: 'locations', label: 'Locations', max: MAX_LOCATIONS, items: [] };
  const list = Array.isArray(backend?.suggestions) ? backend.suggestions : [];

  for (const raw of list) {
    if (!raw) continue;
    const text = clean(raw.text) || [raw.category, raw.city].filter(Boolean).join(' in ');
    if (!text) continue;
    if (text.toLowerCase() === typedQuery.toLowerCase()) continue;
    if (isMaster && isLocation(raw) && !['district', 'state'].includes(raw.type) && !['district', 'state'].includes(raw.scope)) {
      continue;
    }

    const item = {
      ...raw,
      type: raw.type === 'typed' ? 'category' : (raw.type || (isLocation(raw) ? 'location' : 'category')),
      text,
      category: clean(raw.category),
      city: clean(raw.city),
      country: String(raw.country || cc).toUpperCase(),
      subtitle: raw.subtitle || (isLocation(raw) ? placeSubtitle(raw.city, raw.country || cc) : '')
    };

    if (isCorrection(item)) {
      if (!correction.items.length) push(correction, item);
      continue;
    }

    if (isLocation(item)) {
      if (!item.city && !item.text) continue;
      push(locations, item);
    } else {
      push(categories, item);
    }
  }

  // 4. A location row for the parsed city, if the backend did not return one (Client only; Master enforces District/State autocomplete).
  if (!isMaster && parsed.c && locations.items.length === 0) {
    push(locations, {
      type: 'location',
      text: parsed.c,
      city: parsed.c,
      country: cc,
      subtitle: placeSubtitle(parsed.c, cc)
    });
  }

  for (const group of [categories, locations]) {
    if (group.items.length) groups.push(group);
  }

  const disambigCount = locations.items.filter((i) => i.isDisambiguated).length;
  const effectiveMaxTotal = disambigCount > 3 ? Math.max(limit, 10) : Math.min(limit, MAX_TOTAL);

  // 5. Recents at the bottom when there is room.
  const flatCount = groups.reduce((n, g) => n + g.items.length, 0);
  if (flatCount < effectiveMaxTotal && Array.isArray(recents) && recents.length) {
    const recentGroup = { id: 'recent', label: 'Recent searches', max: MAX_RECENTS, items: [] };
    for (const r of recents) {
      if (flatCount + recentGroup.items.length >= effectiveMaxTotal) break;
      push(recentGroup, {
        type: 'recent',
        text: r.text || `${r.category || ''} in ${r.city || ''}`,
        category: r.category || '',
        city: r.city || '',
        country: cc
      });
    }
    if (recentGroup.items.length) groups.push(recentGroup);
  }

  const capped = [];
  let total = 0;
  for (const group of groups) {
    const room = Math.min(group.max, Math.max(0, effectiveMaxTotal - total));
    if (room <= 0) continue;
    const items = group.items.slice(0, room);
    total += items.length;
    if (items.length) capped.push({ id: group.id, label: group.label, items });
  }

  const flat = capped.flatMap((g) => g.items);
  return { groups: capped, flat, typedQuery, parsed };
}

export default buildSuggestionGroups;
