/**
 * shared/landing/SinglePageLanding.jsx
 * Single-screen workspace launchpad with classic search hero and modal overview drawer.
 */

import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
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
  const [showOverview, setShowOverview] = useState(false);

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
    <div className="lp-landing-classic">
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
        onOpenOverview={() => setShowOverview(true)}
      />

      {showOverview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Platform overview"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(15, 23, 42, 0.52)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16
          }}
        >
          <div
            style={{
              width: 'min(1080px, 100%)',
              maxHeight: '88dvh',
              overflowY: 'auto',
              background: '#ffffff',
              borderRadius: 16,
              border: '1px solid #cbd5e1',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
              position: 'relative'
            }}
          >
            <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 18px', background: '#ffffff', borderBottom: '1px solid #e2e8f0' }}>
              <strong style={{ fontSize: 14, color: '#0b1220' }}>LocIntel Architecture &amp; Coverage</strong>
              <button
                type="button"
                onClick={() => setShowOverview(false)}
                aria-label="Close overview"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
              >
                <X size={14} /> Close
              </button>
            </div>
            <LandingValueSections
              country={country}
              freeTrialDays={7}
              onOpenClient={() => { setShowOverview(false); onOpenClientWorkspace?.(navigate, `/command?country=${country}`); }}
              onOpenMaster={() => { setShowOverview(false); onOpenMasterWorkspace?.(navigate, `/command?country=${country}`); }}
              onSignIn={(role) => { setShowOverview(false); onOpenPortalLogin?.(role, navigate, 'signin'); }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
