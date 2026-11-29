/**
 * shared/search/suggestionBuilder.js
 * Builds the prioritized search suggestion list across all 11 countries:
 * 1. Exact typed query what the user typed (always top slot)
 * 2. Auto-correction / Did-you-mean (if spelling error or canonical fix detected)
 * 3. Verified taxonomy niches, locations, and subcategories
 */

import { strictParseSearchIntent } from '../data/searchNormalize.js';
import { formatPlaceDisplay, findSovereignPlace } from '../data/sovereignPlaces.js';
import { getCountryByCode } from '../data/countries.js';

export function buildPrioritizedSuggestions({
  rawInput = '',
  city = '',
  country = 'IN',
  effectiveCountry = 'IN',
  backendData = null,
  idleFix = null,
  limit = 8
} = {}) {
  const trimmed = String(rawInput || '').trim();
  if (trimmed.length < 2) return [];

  const built = [];
  const parsedTyped = strictParseSearchIntent(trimmed, city);
  const targetCc = (effectiveCountry || country || 'IN').toUpperCase();
  const cMeta = getCountryByCode(targetCc);

  // 1. Slot 1 (Always on Top): Exact query what the user typed
  built.push({
    type: 'typed',
    isTypedQuery: true,
    text: trimmed,
    category: parsedTyped.q || trimmed,
    city: parsedTyped.c || city,
    country: targetCc,
    badge: 'Search Typed',
    subtitle: `Search exact: "${trimmed}"`
  });

  // 2. Slot 2: Auto-correction / Did You Mean (if typo detected)
  const normFix = backendData?.query && String(backendData.query).trim().toLowerCase() !== trimmed.toLowerCase()
    ? String(backendData.query).trim()
    : (idleFix?.changed && idleFix.text && idleFix.text.trim().toLowerCase() !== trimmed.toLowerCase() ? idleFix.text.trim() : null);

  if (normFix) {
    const parsedFix = strictParseSearchIntent(normFix, '');
    const fixCity = parsedFix.c || parsedTyped.c || city;
    const hitPlace = fixCity ? findSovereignPlace(fixCity) : null;
    const dispLoc = hitPlace
      ? `${hitPlace.label || hitPlace.name}, ${hitPlace.state} · ${cMeta.flag || ''} ${cMeta.name || targetCc}`
      : (fixCity ? `${formatPlaceDisplay(fixCity, targetCc, false)} · ${cMeta.flag || ''} ${cMeta.name || targetCc}` : '');
    const placeContext = dispLoc ? ` · ${dispLoc}` : '';

    built.push({
      type: 'correction',
      isCorrection: true,
      text: normFix,
      category: parsedFix.q || normFix,
      city: fixCity,
      country: targetCc,
      badge: 'Did you mean',
      subtitle: `Did you mean: "${normFix}"${placeContext}`
    });
  }

  // 3. Slots 3+: Backend suggestions, locations, and subcategories
  const backendList = Array.isArray(backendData?.suggestions) ? backendData.suggestions : [];
  for (const s of backendList) {
    const sText = String(s.text || `${s.category || ''} in ${s.city || ''}`).trim();
    if (!sText) continue;
    // Prevent duplicate entries of typed or correction text
    if (!built.some((b) => b.text.toLowerCase() === sText.toLowerCase())) {
      built.push({
        ...s,
        country: s.country || effectiveCountry || country
      });
    }
    if (built.length >= limit) break;
  }

  return built;
}
