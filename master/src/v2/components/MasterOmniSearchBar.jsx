import React, { useCallback } from 'react';
import OmniSearchBar from '@shared/search/OmniSearchBar';
import { getCountryByCode } from '@shared/data/countries';
import { strictParseSearchIntent } from '@shared/data/searchNormalize';
import { suggestSearch } from '../api';
import { suggestMasterLocationsApi } from '../apiMaster';

/**
 * Master edition search: uses unified White/Aurora search UX with District/State-enriched suggestions.
 */
export default function MasterOmniSearchBar({
  ctaLabel = 'Find leads',
  variant = 'hero',
  ...props
}) {
  const suggestFn = useCallback(async ({ q, country: cc, signal }) => {
    const parsed = strictParseSearchIntent(q);
    const parsedCat = parsed.q || '';
    const locQuery = parsed.c || parsed.rawC || q;
    const [baseRes, territoryHits] = await Promise.allSettled([
      suggestSearch({ q, country: cc, isMaster: true, skipGeo: true, limit: 10 }, { signal }),
      suggestMasterLocationsApi(locQuery, cc, 8, signal)
    ]);
    const base = baseRes.status === 'fulfilled' && baseRes.value ? baseRes.value : { suggestions: [] };
    const extraLocs = territoryHits.status === 'fulfilled' && Array.isArray(territoryHits.value)
      ? territoryHits.value.map((loc) => {
          const targetLoc = loc.name || loc.city || '';
          const display = loc.displayName || targetLoc;
          const catLabel = parsedCat && loc.city ? parsedCat : (loc.category || parsedCat);
          return {
            type: loc.scope === 'state' ? 'state' : 'district',
            text: catLabel ? `${catLabel} in ${display}` : display,
            category: catLabel,
            city: targetLoc,
            state: loc.stateName || loc.state || '',
            district: loc.district || '',
            country: loc.country || cc,
            coordinates: loc.coordinates,
            isDisambiguated: Boolean(loc.isDisambiguated),
            autoSwitchCountry: Boolean(loc.autoSwitchCountry),
            subtitle: loc.subtitle || `${loc.stateName || loc.state || ''}`.trim()
          };
        })
      : [];
    const baseList = Array.isArray(base.suggestions) ? base.suggestions : [];
    const firstAuto = extraLocs.find((l) => l.autoSwitchCountry && l.country && l.country !== cc);
    const detectedCountryMismatch = base.detectedCountryMismatch || (firstAuto ? {
      detectedCountry: firstAuto.country,
      countryName: getCountryByCode(firstAuto.country)?.name || firstAuto.country,
      matchedPlace: firstAuto.city
    } : null);
    return {
      ...base,
      detectedCountryMismatch,
      suggestions: [...extraLocs, ...baseList]
    };
  }, []);

  return (
    <OmniSearchBar
      {...props}
      edition="master"
      suggestFn={suggestFn}
      ctaLabel={ctaLabel}
      variant={variant}
    />
  );
}
