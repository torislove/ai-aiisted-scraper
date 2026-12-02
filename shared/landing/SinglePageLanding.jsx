/**
 * shared/landing/SinglePageLanding.jsx
 * Cinematic search-first landing. The search bar is the hero; the value
 * sections explain outcomes without exposing internal zone/subcategory mechanics.
 */

import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCountryByCode } from '../data/countries';
import AuroraLandingHero from './AuroraLandingHero';
import LandingValueSections from './LandingValueSections';

export const PENDING_LAUNCH_KEY = 'lp_pending_launch';

export default function SinglePageLanding({
  suggestFn,
  isMaster = false,
  customSearchBar = null,
  onOpenClientWorkspace,
  onOpenMasterWorkspace,
  onOpenPortalLogin
}) {
  const navigate = useNavigate();
  const [country, setCountry] = useState('IN');
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');

  // A suggestion bubble is a complete, professional query — fill every field,
  // then hand focus back to the search pod so the user can press Enter.
  const pickSuggestion = useCallback((item) => {
    if (!item) return;
    if (item.code) setCountry(item.code);
    if (item.query) setQuery(item.query);
    if (item.city) setCity(item.city);
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('scraper:focus-search'));
    }, 40);
  }, []);

  const launchCockpitSearch = useCallback((subsOrOptions = {}, maybePayload = {}) => {
    const isSubsArray = Array.isArray(subsOrOptions);
    const subcategories = isSubsArray ? subsOrOptions : subsOrOptions?.subcategories;
    const payload = isSubsArray
      ? maybePayload
      : {
        query: subsOrOptions?.qOverride,
        city: subsOrOptions?.cityOverride,
        country: subsOrOptions?.countryOverride,
        locationMeta: subsOrOptions?.locationMeta
      };

    const cc = String(payload?.country || country || 'IN').toUpperCase();
    const qFinal = String(payload?.query ?? query ?? '').trim();
    const cFinal = String(payload?.city ?? city ?? '').trim();
    if (!qFinal || !cFinal) return;

    try {
      sessionStorage.setItem(PENDING_LAUNCH_KEY, JSON.stringify({
        query: qFinal,
        city: cFinal,
        country: cc,
        locationMeta: payload?.locationMeta && typeof payload.locationMeta === 'object' ? payload.locationMeta : undefined,
        subcategories: Array.isArray(subcategories) && subcategories.length ? subcategories : undefined
      }));
    } catch (_) { /* storage can be blocked */ }

    const params = new URLSearchParams();
    params.set('country', cc);
    params.set('q', qFinal);
    params.set('city', cFinal);
    params.set('zoneMode', 'smart');
    params.set('autoStart', '1');

    const path = `/command?${params.toString()}`;
    if (isMaster) onOpenMasterWorkspace?.(navigate, path);
    else onOpenClientWorkspace?.(navigate, path);
  }, [country, query, city, isMaster, navigate, onOpenClientWorkspace, onOpenMasterWorkspace]);

  const searchBar = typeof customSearchBar === 'function'
    ? customSearchBar({
      query,
      setQuery,
      city,
      setCity,
      country,
      setCountry,
      launchCockpitSearch
    })
    : customSearchBar;

  return (
    <div className="lp-landing-dark">
      <AuroraLandingHero
        edition={isMaster ? 'master' : 'client'}
        country={country}
        setCountry={setCountry}
        query={query}
        setQuery={setQuery}
        city={city}
        setCity={setCity}
        suggestFn={suggestFn}
        onSearch={launchCockpitSearch}
        onPickSuggestion={pickSuggestion}
        customSearchBar={searchBar}
      />

      <LandingValueSections
        country={country}
        freeTrialDays={7}
        onOpenClient={() => onOpenClientWorkspace?.(navigate, `/command?country=${country}`)}
        onOpenMaster={() => onOpenMasterWorkspace?.(navigate, `/command?country=${country}`)}
        onSignIn={(role) => onOpenPortalLogin?.(role, navigate, 'signin')}
      />
    </div>
  );
}
