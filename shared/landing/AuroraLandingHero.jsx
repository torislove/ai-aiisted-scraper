import React from 'react';
import OmniSearchBar from '../search/OmniSearchBar';
import HeroBrandLockup from '../ui/HeroBrandLockup';
import AuroraMarketRail from './AuroraMarketRail';
import QueryBubbles3D from './QueryBubbles3D';
import LandingWorkspaceActions from './LandingWorkspaceActions';
import './auroraLanding.css';

export default function AuroraLandingHero({
  edition = 'client',
  country = 'IN',
  setCountry,
  query = '',
  setQuery,
  city = '',
  setCity,
  suggestFn,
  onSearch,
  onPickSuggestion,
  customSearchBar = null,
  onOpenOverview
}) {
  return (
    <section id="overview" className="aurora aurora--classic">
      <div className="aurora__bg" aria-hidden="true">
        <span className="aurora__grid" />
        <span className="scraper-coverage-field" />
      </div>

      <div className="aurora__content scraper-landing-content">
        <div className="aurora__brand" style={{ marginBottom: 2 }}>
          <HeroBrandLockup theme="light" />
        </div>

        <div className="aurora__eyebrow">
          <span className="aurora__pulse" />
          Local business search · 5 countries
        </div>

        <h1 className="aurora__title">
          Find businesses.
          <span>Keep the useful contacts.</span>
        </h1>

        <p className="aurora__sub">
          Search a category and location. Watch coverage zone by zone, save the results, and share or connect them when you are ready.
        </p>

        <div className="aurora__search">
          {customSearchBar || (
            <OmniSearchBar
              edition={edition}
              variant="hero"
              query={query}
              setQuery={setQuery}
              city={city}
              setCity={setCity}
              country={country}
              setCountry={setCountry}
              suggestFn={suggestFn}
              onStart={(subs, payload) => onSearch?.(subs, payload)}
              ctaLabel={edition === 'master' ? 'Sweep territory' : 'Find leads'}
            />
          )}
        </div>

        <QueryBubbles3D variant="rail" activeCountry={country} edition={edition} onPick={onPickSuggestion} />

        <p className="landing-search-hint">{edition === 'master' ? 'Enter a trade and district, county, LGA, emirate, or state.' : 'Enter a trade and a city or town.'} The search opens in the Command Center and keeps running if you leave it.</p>

        <div className="aurora__proof">
          <AuroraMarketRail country={country} setCountry={setCountry} />
        </div>

        <LandingWorkspaceActions onOpenOverview={onOpenOverview} />
      </div>
    </section>
  );
}
