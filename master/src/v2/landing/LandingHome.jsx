/**
 * master/src/v2/landing/LandingHome.jsx
 * Master Fleet Landing Page — matches the Client Aurora landing experience 1:1
 * while launching searches straight into the Master Territory Cockpit.
 */

import React, { useEffect } from 'react';
import SinglePageLanding from '@shared/landing/SinglePageLanding';
import MasterOmniSearchBar from '../components/MasterOmniSearchBar';
import { apiBase, suggestSearch } from '../api';
import { useExtension } from '../context/extensionState';
import {
  isMasterRuntime,
  openClientWorkspace,
  openMasterWorkspace,
  openPortalLogin
} from '../utils/editionSwitch';
import { requestEditionSwitch } from '@shared/utils/editionCompareHelpers';

function switchContext(path) {
  try {
    const params = new URL(path, window.location.origin).searchParams;
    return {
      country: params.get('country') || 'IN',
      query: params.get('q') || '',
      city: params.get('city') || ''
    };
  } catch (_) {
    return { country: 'IN' };
  }
}

export default function LandingHome() {
  const { ensureConnected } = useExtension() || {};
  const masterActive = isMasterRuntime();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('focus') !== 'search') return undefined;
    const timer = setTimeout(() => {
      if (window.innerWidth < 768) {
        document.getElementById('overview')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      window.dispatchEvent(new Event('scraper:focus-search'));
    }, 520);
    return () => clearTimeout(timer);
  }, []);

  const openEdition = (target, nav, path) => {
    const current = masterActive ? 'master' : 'client';
    if (target === current) {
      if (target === 'client') openClientWorkspace(nav, path, ensureConnected);
      else openMasterWorkspace(nav, path);
      return;
    }
    requestEditionSwitch(target, switchContext(path));
  };

  return (
    <SinglePageLanding
      apiBase={apiBase || '/api'}
      suggestFn={suggestSearch}
      isMaster={masterActive}
      customSearchBar={masterActive ? ({ query, setQuery, city, setCity, country, setCountry, launchCockpitSearch }) => (
        <MasterOmniSearchBar
          variant="hero"
          ctaLabel="Sweep territory"
          query={query}
          setQuery={setQuery}
          city={city}
          setCity={setCity}
          country={country}
          setCountry={setCountry}
          onStart={(subs, payload) => launchCockpitSearch(subs, payload)}
        />
      ) : null}
      onOpenClientWorkspace={(nav, path) => openEdition('client', nav, path)}
      onOpenMasterWorkspace={(nav, path) => openEdition('master', nav, path)}
      onOpenPortalLogin={(role, nav, mode) => openPortalLogin(role, nav, mode)}
    />
  );
}
