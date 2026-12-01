import React, { useCallback } from 'react';
import OmniSearchBar from '@shared/search/OmniSearchBar';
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
    const [baseRes, territoryHits] = await Promise.allSettled([
      suggestSearch({ q, country: cc, isMaster: true, limit: 8 }, { signal }),
      suggestMasterLocationsApi(q, cc, 6)
    ]);
    const base = baseRes.status === 'fulfilled' && baseRes.value ? baseRes.value : { suggestions: [] };
    const extraLocs = territoryHits.status === 'fulfilled' && Array.isArray(territoryHits.value)
      ? territoryHits.value.map((loc) => ({
          type: loc.scope === 'state' ? 'state' : 'district',
          text: loc.name || loc.city,
          city: loc.name || loc.city,
          country: loc.country || cc,
          subtitle: loc.subtitle || `${loc.stateName || loc.state || ''}`.trim()
        }))
      : [];
    return {
      ...base,
      suggestions: [...(Array.isArray(base.suggestions) ? base.suggestions : []), ...extraLocs]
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
