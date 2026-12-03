import React, { useCallback } from 'react';
import OmniSearchBar from '@shared/search/OmniSearchBar';
import { getCountryByCode } from '@shared/data/countries';
import { strictParseSearchIntent } from '@shared/data/searchNormalize';
import { suggestSearch } from '../api';
import { suggestMasterLocationsApi, validateMasterLocationApi } from '../apiMaster';

/**
 * Master edition search: uses unified White/Aurora search UX with District/State-enriched suggestions.
 */
export default function MasterOmniSearchBar({
  ctaLabel = 'Sweep territory',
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
      ? territoryHits.value
        .filter((loc) => loc && (loc.scope === 'state' || loc.scope === 'district'))
        .map((loc) => {
          const targetLoc = loc.displayName || loc.name || '';
          const catLabel = loc.category || parsedCat || '';
          return {
            type: loc.scope === 'state' ? 'state' : 'district',
            scope: loc.scope,
            text: catLabel ? `${catLabel} in ${targetLoc}` : targetLoc,
            category: catLabel,
            city: targetLoc,
            state: loc.stateName || loc.state || '',
            district: loc.district || (loc.scope === 'district' ? loc.name : ''),
            country: loc.country || cc,
            coordinates: loc.coordinates,
            isDisambiguated: Boolean(loc.isDisambiguated),
            autoSwitchCountry: Boolean(loc.autoSwitchCountry),
            badge: loc.badge || (loc.scope === 'state' ? 'State / UT' : 'District'),
            subtitle: loc.subtitle || `${loc.stateName || loc.state || ''}`.trim()
          };
        })
      : [];
    const baseList = (Array.isArray(base.suggestions) ? base.suggestions : []).filter(
      (item) => !item?.city || item.type === 'district' || item.type === 'state' || item.scope === 'district' || item.scope === 'state'
    );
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
      validateLocation={validateMasterLocationApi}
      ctaLabel={ctaLabel}
      variant={variant}
    />
  );
}
