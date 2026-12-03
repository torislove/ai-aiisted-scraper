import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, MapPin, Play, Square, Download, X, Tag, ShieldCheck, Sparkles, Laptop, Server
} from 'lucide-react';
import { getCountryByCode } from '../data/countries';
import { detectCountryForText, formatPlaceDisplay } from '../data/sovereignPlaces';
import { classifyClientQuery } from '../data/taxonomyClient';
import { strictParseSearchIntent } from '../data/searchNormalize';
import LiquidButton from '../ui/LiquidButton';
import { IntentPill } from '../ui/Primitives';
import { FlagSphere } from '../ui/FlagChip';
import OmniCountryPicker from './OmniCountryPicker';
import SearchPanel from './SearchPanel';
import MobileSearchSheet from './MobileSearchSheet';
import useIsMobileViewport from '../hooks/useIsMobileViewport';
import useOmniSearch from './useOmniSearch';
import { popularFor } from './popularSearches';
import { API_URL } from '../utils/apiConfig';
import './search.css';
import './searchDark.css';

function defaultSuggest({ q, country: cc, signal, isMaster = false }) {
  const m = isMaster ? '&isMaster=1' : '';
  return fetch(`${API_URL}/search/suggest?q=${encodeURIComponent(q)}&country=${encodeURIComponent(cc || 'IN')}${m}`, { signal })
    .then((res) => (res.ok ? res.json() : { suggestions: [] }))
    .catch(() => ({ suggestions: [] }));
}

const MASTER_SCOPE = {
  IN: 'State / UT · District',
  US: 'State · County / Parish / Borough',
  GB: 'Nation / Region · County / Metro Borough',
  AU: 'State / Territory · Region / LGA',
  AE: 'Emirate · Administrative Region'
};
const CLIENT_SCOPE = {
  IN: 'City · Mandal · Ward',
  US: 'City · County · ZIP',
  GB: 'City · Borough · Postcode',
  AU: 'City · Suburb · Postcode',
  AE: 'City · District · Community'
};

export default function OmniSearchBar({
  edition = '',
  query = '', setQuery, city = '', setCity, country = 'IN', setCountry,
  scanning = false, onStart, onStop, onExport, leadCount = 0,
  suggestFn, validateLocation, ctaLabel = 'Sweep leads', variant = 'inline', className = ''
}) {
  const isMobile = useIsMobileViewport(767);
  const isAurora = variant === 'aurora';
  const isPearl = variant === 'pearl';
  const isMasterEdition = edition === 'master';
  const [backendTax, setBackendTax] = useState(null);
  const [inputHint, setInputHint] = useState('');
  const [fixLocations, setFixLocations] = useState([]);
  const [autoFixedNote, setAutoFixedNote] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const inputRef = useRef(null);
  const anchorRef = useRef(null);
  const podRef = useRef(null);
  const mobileInputRef = useRef(null);
  const classifyRef = useRef(null);

  const activeSuggest = useMemo(() => {
    if (typeof suggestFn === 'function') return suggestFn;
    return (args) => defaultSuggest({ ...args, isMaster: isMasterEdition });
  }, [suggestFn, isMasterEdition]);

  const search = useOmniSearch({
    edition: isMasterEdition ? 'master' : 'client',
    query, city, country, setQuery, setCity, setCountry,
    suggestFn: activeSuggest,
    disabled: scanning
  });

  const {
    input, open, groups, flatItems, activeIndex, activeItem,
    loading, error, notice, noticeCountry, clearRecents,
    onInputChange, openPanel, closePanel, moveActive, setActiveIndex,
    select, sweep, clear
  } = search;

  const activeCountry = getCountryByCode(country);
  const scopeText = `${activeCountry?.name || country} · ${
    isMasterEdition
      ? MASTER_SCOPE[country] || 'District · County · State'
      : CLIENT_SCOPE[country] || 'City · Locality'
  }`;
  const sweepModeLabel = isMasterEdition ? 'Territory sweep' : 'City sweep';

  // Global "/" focuses the field on desktop or opens the sheet on mobile.
  useEffect(() => {
    const onGlobalKey = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      e.preventDefault();
      if (isMobile) {
        setMobileOpen(true);
        openPanel();
      } else {
        inputRef.current?.focus();
        openPanel();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [isMobile, openPanel]);

  // Header "Search" action focuses the pod instead of navigating away.
  useEffect(() => {
    const onFocusSearch = () => {
      if (isMobile) {
        setMobileOpen(true);
        openPanel();
      } else {
        inputRef.current?.focus();
        openPanel();
      }
    };
    window.addEventListener('scraper:focus-search', onFocusSearch);
    return () => window.removeEventListener('scraper:focus-search', onFocusSearch);
  }, [isMobile, openPanel]);

  // Live backend taxonomy for niche/umbrella chips.
  useEffect(() => {
    const qClean = String(query || '').trim();
    if (qClean.length < 3) { setBackendTax(null); return undefined; }
    clearTimeout(classifyRef.current);
    classifyRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/search/classify?q=${encodeURIComponent(qClean)}&country=${encodeURIComponent(country || 'IN')}`);
        if (!res.ok) return;
        const data = await res.json();
        const cls = data?.classification;
        if (cls && (cls.subcategories?.length > 1 || cls.mode === 'direct_passthrough')) {
          setBackendTax({
            query: qClean,
            country,
            mode: cls.mode === 'umbrella' ? 'umbrella' : (cls.mode === 'direct_passthrough' ? 'passthrough' : 'niche'),
            subcategories: cls.subcategories || []
          });
        }
      } catch (_) { /* offline is fine */ }
    }, 320);
    return () => clearTimeout(classifyRef.current);
  }, [query, country]);

  const liveParsed = useMemo(() => strictParseSearchIntent(input, city), [input, city]);
  const typoSuggestion = liveParsed.didCorrect
    ? (liveParsed.c ? `${liveParsed.q} in ${liveParsed.c}` : liveParsed.q)
    : null;

  const localTax = useMemo(() => classifyClientQuery(query, country), [query, country]);
  const taxonomyInfo = useMemo(() => {
    if (backendTax && backendTax.query === query && backendTax.country === country && backendTax.subcategories?.length) {
      return backendTax;
    }
    return localTax;
  }, [backendTax, localTax, query, country]);

  const handleInput = (value) => {
    setInputHint('');
    setFixLocations([]);
    setAutoFixedNote('');
    onInputChange(value);
  };

  const triggerSweep = async () => {
    const result = sweep();
    if (!result.ok) {
      setFixLocations([]);
      setInputHint(result.reason === 'missing-city'
        ? (isMasterEdition
          ? 'Add a District, County, LGA, Emirate or State, e.g. "Hospitals in Guntur District".'
          : 'Add a city, e.g. "Hospitals in Hyderabad".')
        : (isMasterEdition
          ? 'Enter a business category and a District/County/State.'
          : 'Enter a business category and city.'));
      inputRef.current?.focus();
      return;
    }

    const effective = result.country;
    if (isMasterEdition) {
      try {
        const check = typeof validateLocation === 'function'
          ? await validateLocation(result.city, effective)
          : await fetch(`${API_URL}/master/geo/validate?location=${encodeURIComponent(result.city)}&country=${encodeURIComponent(effective)}`)
              .then((r) => r.json())
              .catch(() => ({ ok: true }));
        if (check && check.ok === false) {
          setInputHint(check.error || 'Master sweeps Districts, Counties & States only (not individual cities).');
          setFixLocations(Array.isArray(check.suggestions) ? check.suggestions.slice(0, 4) : (check.suggestedLocation ? [check.suggestedLocation] : []));
          inputRef.current?.focus();
          return;
        }
        if (check?.canonicalName) result.city = check.canonicalName;
      } catch (_) { /* fallback safely to server validation */ }
    }

    setInputHint('');
    setFixLocations([]);
    setAutoFixedNote(result.didCorrect ? `Corrected to "${result.query} in ${result.city}"` : '');
    const resolvedTax = (taxonomyInfo?.query === result.query && taxonomyInfo?.country === effective && taxonomyInfo?.subcategories?.length)
      ? taxonomyInfo
      : classifyClientQuery(result.query, effective);
    // Taxonomy still drives the sweep internally, but the interface never exposes
    // sub-category chips: a user searches one intent and the engine resolves the rest.
    const activeSubs = resolvedTax.subcategories?.length > 1 ? resolvedTax.subcategories : undefined;

    onStart?.(activeSubs, {
      query: result.query,
      city: result.city,
      country: effective,
      locationMeta: result.locationMeta
    });
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openPanel();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End' && open) {
      e.preventDefault();
      setActiveIndex(flatItems.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if ((e.metaKey || e.ctrlKey)) triggerSweep();
      else if (open && activeItem) select(activeItem);
      else triggerSweep();
    } else if (e.key === 'Escape') {
      closePanel();
    } else if (e.key === 'Tab') {
      closePanel();
    }
  };

  const onSelect = (item) => {
    select(item);
    setInputHint('');
    setMobileOpen(false);
  };

  const onPickPopular = (p) => {
    const text = `${p.q} in ${p.c}`;
    handleInput(text);
    closePanel();
    if (isMobile) setMobileOpen(true);
    setTimeout(() => (isMobile ? mobileInputRef.current : inputRef.current)?.focus(), 60);
  };

  const applyTypoFix = () => {
    if (!typoSuggestion) return;
    const parsed = strictParseSearchIntent(typoSuggestion, city);
    setQuery?.(parsed.q);
    if (parsed.c) setCity?.(parsed.c);
    search.setInput(typoSuggestion);
    setAutoFixedNote(`Corrected to "${typoSuggestion}"`);
    inputRef.current?.focus();
  };

  const hasIntent = Boolean(inputHint || autoFixedNote || notice || query || city || typoSuggestion);

  const pod = (
    <div
      ref={podRef}
      className={`os-pod ${variant === 'hero' ? 'os-pod--hero' : ''}${isAurora ? ' os-pod--aurora ui-surface-dark' : isPearl ? ' os-pod--pearl ui-surface-light' : ' ui-surface-light'}`}
    >
      <div className="os-row1">
        <OmniCountryPicker country={country} setCountry={setCountry} disabled={scanning} />
        <span className="os-divider" aria-hidden="true" />

        {isMobile ? (
          <button
            type="button"
            className="os-mobile-field"
            onClick={() => { openPanel(); setMobileOpen(true); }}
            disabled={scanning}
            aria-haspopup="dialog"
          >
            <Search size={16} aria-hidden="true" />
            <span className={input ? 'os-mobile-field__text' : 'os-mobile-field__text is-placeholder'}>
              {input || (isMasterEdition ? 'Category, district or state' : 'Category, city or mandal')}
            </span>
          </button>
        ) : (
          <div className="os-inputwrap" ref={anchorRef}>
            <Search size={17} className="os-input__icon" aria-hidden="true" />
            <input
              id="os-search-input"
              name="searchQuery"
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => handleInput(e.target.value)}
              onFocus={() => openPanel()}
              onKeyDown={handleKeyDown}
              placeholder={
                isMasterEdition
                  ? 'Category + District, County or State (no city-only)…'
                  : country === 'IN'
                    ? 'Category, city or mandal…'
                    : 'Search category, city or county…'
              }
              disabled={scanning}
              className="os-input"
              aria-label={isMasterEdition ? 'Search category and district or state' : 'Search category and city'}
              role="combobox"
              aria-expanded={open}
              aria-controls="os-listbox"
              aria-autocomplete="list"
              aria-activedescendant={open && activeIndex >= 0 ? `os-opt-${activeIndex}` : undefined}
              autoComplete="off"
              spellCheck="false"
            />
            {!input && !scanning && <kbd className="os-kbd" title="Press / to focus">/</kbd>}
            {input && !scanning && (
              <button
                type="button"
                className="os-clear"
                aria-label="Clear search"
                onClick={() => { clear(); inputRef.current?.focus(); }}
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}

        <div className="os-actions">
          {leadCount > 0 && onExport && (
            <LiquidButton
              variant="outline"
              size="sm"
              icon={Download}
              onClick={onExport}
              badge={leadCount}
              className="os-export"
            >
              Export
            </LiquidButton>
          )}
          {scanning ? (
            <LiquidButton variant="danger" size="md" icon={Square} onClick={onStop}>
              Halt
            </LiquidButton>
          ) : (
            <LiquidButton variant="primary" size="md" icon={Play} onClick={triggerSweep}>
              {ctaLabel}
            </LiquidButton>
          )}
        </div>
      </div>

      {hasIntent && (
        <div className="os-intent no-scrollbar">
          {inputHint && <span className="os-note os-note--error">{inputHint}</span>}
          {fixLocations.map((locFix) => (
            <button
              key={locFix}
              type="button"
              className="os-typo"
              onClick={() => {
                const head = liveParsed.q || query || 'Businesses';
                const fixedText = `${head} in ${locFix}`;
                handleInput(fixedText);
                setQuery?.(head);
                setCity?.(locFix);
                setAutoFixedNote(`Switched to ${locFix}`);
                inputRef.current?.focus();
              }}
            >
              <MapPin size={11} />
              <span>Use {locFix}</span>
            </button>
          ))}
          {notice && (
            <span className="os-note os-note--ok">
              {noticeCountry && <FlagSphere code={noticeCountry} size={13} />}
              <span>{notice}</span>
            </span>
          )}
          {autoFixedNote && !typoSuggestion && <span className="os-note os-note--ok">{autoFixedNote}</span>}
          {typoSuggestion && (
            <button type="button" className="os-typo" onClick={applyTypoFix}>
              <Sparkles size={12} />
              <span>Did you mean</span>
              <u>{typoSuggestion}</u>
            </button>
          )}

          {query && <IntentPill icon={Tag} tone="gold">{query}</IntentPill>}
          {query && taxonomyInfo?.intentMeta?.badge && (
            <IntentPill tone={taxonomyInfo.intentMeta.tone || 'sapphire'}>
              {taxonomyInfo.isProductQuery ? 'Product → Store' : taxonomyInfo.intentMeta.badge}
            </IntentPill>
          )}
          {city && (
            <IntentPill icon={MapPin} tone="sapphire">
              {formatPlaceDisplay(city, country, false)}
            </IntentPill>
          )}
          <span className="os-countrytag">
            <FlagSphere code={country} size={13} />
            {activeCountry?.name || country}
          </span>

          {taxonomyInfo?.mode === 'niche' && query.length >= 2 && (
            <IntentPill icon={ShieldCheck} tone="emerald">Strict match</IntentPill>
          )}

          {taxonomyInfo?.mode === 'umbrella' && (
            <IntentPill icon={ShieldCheck} tone="emerald">Broad category · all services included</IntentPill>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className={`os-bar ${className}`}>
      {edition && (
        <div className={`os-edition-scope is-${edition}`} aria-live="polite">
          <span className="os-edition-scope__chip">
            {isMasterEdition ? <Server size={12} /> : <Laptop size={12} />}
            {isMasterEdition ? 'Master selected' : 'Client selected'}
          </span>
          <span className="os-edition-scope__mode">{sweepModeLabel}</span>
          <span className="os-edition-scope__text">{scopeText}</span>
        </div>
      )}
      {pod}

      <SearchPanel
        open={open && !isMobile}
        dark={isAurora}
        anchorRef={podRef}
        groups={groups}
        flatItems={flatItems}
        activeIndex={activeIndex}
        typedQuery={input}
        loading={loading}
        error={error}
        isRecentMode={input.trim().length < 2}
        popular={popularFor(country, isMasterEdition ? 'master' : 'client')}
        onSelect={onSelect}
        onHover={setActiveIndex}
        onClose={closePanel}
        onClearRecents={clearRecents}
        onPickPopular={onPickPopular}
      />

      <MobileSearchSheet
        edition={isMasterEdition ? 'master' : 'client'}
        open={isMobile && mobileOpen}
        dark={isAurora}
        onClose={() => { setMobileOpen(false); closePanel(); }}
        country={country}
        setCountry={setCountry}
        value={input}
        onChange={handleInput}
        onClear={() => { clear(); mobileInputRef.current?.focus(); }}
        onSubmit={() => { setMobileOpen(false); triggerSweep(); }}
        groups={groups}
        flatItems={flatItems}
        activeIndex={activeIndex}
        onSelect={onSelect}
        onHover={setActiveIndex}
        onMove={moveActive}
        loading={loading}
        error={error}
        notice={notice}
        noticeCountry={noticeCountry}
        scanning={scanning}
        ctaLabel={ctaLabel}
        inputRef={mobileInputRef}
        isRecentMode={input.trim().length < 2}
        onClearRecents={clearRecents}
      />
    </div>
  );
}
