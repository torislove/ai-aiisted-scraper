import React, { useCallback, useEffect, useRef, useState } from 'react';
import OmniSearchBar from '../search/OmniSearchBar';
import HeroBrandLockup from '../ui/HeroBrandLockup';
import AuroraMarketRail from './AuroraMarketRail';
import QueryBubbles3D from './QueryBubbles3D';
import './auroraLanding.css';

const LandingGlobe = React.lazy(() => import('../three/LandingGlobe'));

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
  customSearchBar = null
}) {
  const heroRef = useRef(null);
  const rafRef = useRef(0);
  const [showGlobe, setShowGlobe] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const w = window;
    let id;
    if (typeof w.requestIdleCallback === 'function') {
      id = w.requestIdleCallback(() => setShowGlobe(true), { timeout: 350 });
      return () => w.cancelIdleCallback?.(id);
    }
    id = window.setTimeout(() => setShowGlobe(true), 120);
    return () => window.clearTimeout(id);
  }, []);

  const onPointerMove = useCallback((event) => {
    if (event.pointerType === 'touch') return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const x = event.clientX;
    const y = event.clientY;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const el = heroRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = (x - rect.left) / Math.max(1, rect.width);
      const py = (y - rect.top) / Math.max(1, rect.height);
      el.style.setProperty('--mx', `${(px * 100).toFixed(2)}%`);
      el.style.setProperty('--my', `${(py * 100).toFixed(2)}%`);
      el.style.setProperty('--tilt-x', `${((0.5 - py) * 2.6).toFixed(2)}deg`);
      el.style.setProperty('--tilt-y', `${((px - 0.5) * 2.6).toFixed(2)}deg`);
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const el = heroRef.current;
    if (!el) return;
    el.style.setProperty('--mx', '50%');
    el.style.setProperty('--my', '38%');
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
  }, []);

  return (
    <section
      ref={heroRef}
      id="overview"
      className="aurora"
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <div className="aurora__bg" aria-hidden="true">
        {showGlobe && (
          <div style={{ position: 'absolute', inset: 0, opacity: 0.75, pointerEvents: 'none' }}>
            <React.Suspense fallback={null}>
              <LandingGlobe country={country} />
            </React.Suspense>
          </div>
        )}
        <span className="aurora__spotlight" />
        <span className="aurora__blob aurora__blob--a" />
        <span className="aurora__blob aurora__blob--b" />
        <span className="aurora__blob aurora__blob--c" />
        <span className="aurora__beam" />
        <span className="aurora__grid" />
        <span className="aurora__dust" />
        <span className="aurora__noise" />
        <span className="aurora__orb aurora__orb--one" />
        <span className="aurora__orb aurora__orb--two" />
        <span className="aurora__orb aurora__orb--three" />
      </div>

      <QueryBubbles3D variant="stage" activeCountry={country} onPick={onPickSuggestion} />

      <div className="aurora__content">
        <div className="aurora__brand">
          <HeroBrandLockup theme="dark" />
        </div>

        <div className="aurora__eyebrow">
          <span className="aurora__pulse" />
          Sovereign lead intelligence
        </div>

        <h1 className="aurora__title">
          One search.
          <span>Every market.</span>
        </h1>

        <p className="aurora__sub">
          Find a business, a category or a market — and get the verified contacts behind it.
        </p>

        <p className="aurora__mobile-caption">Sovereign lead intelligence · 5 markets</p>

        <div className="aurora__mobile-label">Search 5 sovereign markets</div>

        <div className="aurora__search">
          {customSearchBar || (
            <OmniSearchBar
              edition={edition}
              variant="aurora"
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

        <QueryBubbles3D variant="rail" activeCountry={country} onPick={onPickSuggestion} />

        <div className="aurora__proof">
          <AuroraMarketRail country={country} setCountry={setCountry} />
        </div>
      </div>
    </section>
  );
}
