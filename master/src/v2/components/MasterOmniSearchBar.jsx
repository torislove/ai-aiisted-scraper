/**
 * master/src/v2/components/MasterOmniSearchBar.jsx
 * District & State ONLY Search Pod for Master Fleet across all 11 Countries.
 * Features `/` shortcut, per-country recent District/State searches, live /api/search/classify
 * sync, live Territory Scope preview, and strict District/State validation.
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search, MapPin, Play, Square, Download, X, Tag, ShieldCheck, Layers, AlertTriangle
} from 'lucide-react';
import { getCountryByCode } from '@shared/data/countries';
import { detectCountryForText, formatPlaceDisplay, findSovereignPlace } from '@shared/data/sovereignPlaces';
import { classifyClientQuery } from '@shared/data/taxonomyClient';
import { strictParseSearchIntent, autoCorrectTypedQuery } from '@shared/data/searchNormalize';
import { readRecentSearches, saveRecentSearch, clearRecentSearches } from '@shared/search/searchRecent';
import LiquidButton from '@shared/ui/LiquidButton';
import { IntentPill } from '@shared/ui/Primitives';
import { FlagSphere } from '@shared/ui/FlagChip';
import OmniCountryPicker from '@shared/search/OmniCountryPicker';
import OmniSearchDropdown from '@shared/search/OmniSearchDropdown';
import GoogleMobileSearchSheet from '@shared/search/GoogleMobileSearchSheet';
import useIsMobileViewport from '@shared/hooks/useIsMobileViewport';
import { suggestMasterLocationsApi, validateMasterLocationApi } from '../apiMaster';
import { getMasterLabels, localSuggestMasterLocations } from '../data/masterLocations';
import { API_URL } from '@shared/utils/apiConfig';

const MASTER_RECENT_KEY = 'lp_master_recent_v1';

export default function MasterOmniSearchBar({
  query = '', setQuery, city = '', setCity, country = 'IN', setCountry,
  scanning = false, onStart, onStop, onExport, leadCount = 0,
  territoryCounts = null, ctaLabel = 'Sweep Territory'
}) {
  const [rawInput, setRawInput] = useState(() => (query && city ? `${query} in ${city}` : query || ''));
  const [suggestions, setSuggestions] = useState([]);
  const [recentList, setRecentList] = useState(() => readRecentSearches(country, MASTER_RECENT_KEY));
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const [disabledSubs, setDisabledSubs] = useState(new Set());
  const [inputError, setInputError] = useState('');
  const [fixChips, setFixChips] = useState([]);
  const [validating, setValidating] = useState(false);
  const [autoSwitchNote, setAutoSwitchNote] = useState('');
  const [backendTax, setBackendTax] = useState(null);

  const debounceRef = useRef(null);
  const classifyRef = useRef(null);
  const inputRef = useRef(null);
  const mobileInputRef = useRef(null);
  const wrapRef = useRef(null);
  const selfEmitRef = useRef({ q: null, c: null });
  const isMobile = useIsMobileViewport(767);

  const activeCountry = useMemo(() => getCountryByCode(country), [country]);
  const adminLabels = useMemo(() => getMasterLabels(country), [country]);
  const localTax = useMemo(() => classifyClientQuery(query, country), [query, country]);
  const taxonomyInfo = useMemo(() => (
    backendTax && backendTax.query === query && backendTax.country === country && backendTax.subcategories?.length
      ? backendTax : localTax
  ), [backendTax, localTax, query, country]);

  useEffect(() => { setRecentList(readRecentSearches(country, MASTER_RECENT_KEY)); }, [country]);

  useEffect(() => {
    const self = selfEmitRef.current;
    if (self.q === query && self.c === city) return;
    if (query && city) setRawInput(`${query} in ${city}`);
    else if (!query && !city) setRawInput('');
    else if (query) setRawInput(query);
  }, [query, city]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onOutside = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setShowDropdown(false); };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    const onPickCat = (e) => {
      const picked = String(e?.detail?.query || '').trim();
      const pickedCountry = String(e?.detail?.country || '').trim().toUpperCase();
      if (!picked) return;
      if (pickedCountry && pickedCountry !== country) setCountry?.(pickedCountry);
      selfEmitRef.current = { q: picked, c: city };
      setQuery?.(picked);
      setRawInput(city ? `${picked} in ${city}` : picked);
      setTimeout(() => inputRef.current?.focus(), 40);
    };
    window.addEventListener('scraper:pick-category', onPickCat);
    return () => window.removeEventListener('scraper:pick-category', onPickCat);
  }, [city, country, setCountry, setQuery]);

  useEffect(() => {
    const qClean = String(query || '').trim();
    if (qClean.length < 3) { setBackendTax(null); return; }
    clearTimeout(classifyRef.current);
    classifyRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/search/classify?q=${encodeURIComponent(qClean)}&country=${encodeURIComponent(country || 'IN')}`);
        if (!res.ok) return;
        const data = await res.json();
        const cls = data?.classification;
        if (cls && (cls.subcategories?.length > 1 || cls.mode === 'direct_passthrough')) {
          setBackendTax({ query: qClean, country, mode: cls.mode === 'umbrella' ? 'umbrella' : (cls.mode === 'direct_passthrough' ? 'passthrough' : 'niche'), subcategories: cls.subcategories || [] });
        }
      } catch (_) { /* ignore */ }
    }, 320);
    return () => clearTimeout(classifyRef.current);
  }, [query, country]);

  const parseAndEmit = (val) => {
    const parsed = strictParseSearchIntent(val, city);
    selfEmitRef.current = { q: parsed.q, c: parsed.c };
    setQuery?.(parsed.q);
    setCity?.(parsed.c);
    return parsed;
  };

  const loadSuggestions = async (val, ccOverride = null) => {
    const parsed = strictParseSearchIntent(val, '');
    const det = detectCountryForText(parsed.c || val);
    const activeCc = ccOverride || det?.country || country;
    const locTerm = parsed.c || '';
    const qCat = parsed.q || 'Hospitals';
    const terrItems = await suggestMasterLocationsApi(locTerm || val, activeCc, 8);
    if (terrItems.length > 0 && terrItems[0].autoSwitchCountry && terrItems[0].country && terrItems[0].country !== country) {
      const nextCc = String(terrItems[0].country).toUpperCase();
      setCountry?.(nextCc);
      const targetMeta = getCountryByCode(nextCc);
      setAutoSwitchNote(`Auto-switched to ${targetMeta.flag} ${targetMeta.name} (${terrItems[0].displayName || terrItems[0].name})`);
    }
    const territoryItems = terrItems.map((t) => {
      const fullLocLabel = t.displayName || (t.stateName && t.stateName !== t.name ? `${t.name}, ${t.stateName}` : t.name);
      return {
        type: t.scope === 'state' ? 'state' : 'district',
        badge: t.badge,
        category: qCat,
        city: t.name,
        country: t.country || activeCc,
        autoSwitchCountry: Boolean((t.country || activeCc) !== country),
        text: `${qCat} in ${fullLocLabel}`,
        subtitle: t.subtitle
      };
    });

    const trimmed = String(val || '').trim();
    const typedItem = trimmed.length >= 2 ? [{
      type: 'typed',
      isTypedQuery: true,
      text: trimmed,
      category: parsed.q || trimmed,
      city: parsed.c || city,
      country: activeCc,
      badge: 'Search Typed',
      subtitle: `Search exact: "${trimmed}"`
    }] : [];

    const idleFix = autoCorrectTypedQuery(trimmed, { commitFinalToken: true });
    const normFix = idleFix.changed && idleFix.text && idleFix.text.trim().toLowerCase() !== trimmed.toLowerCase() ? idleFix.text.trim() : null;
    const correctionItem = normFix ? [{
      type: 'correction',
      isCorrection: true,
      text: normFix,
      category: strictParseSearchIntent(normFix, '').q || normFix,
      city: strictParseSearchIntent(normFix, '').c || parsed.c || city,
      country: activeCc,
      badge: 'Did you mean',
      subtitle: `Auto-corrected: "${normFix}"`
    }] : [];

    let catItems = [];
    if (trimmed.length >= 2) {
      try {
        const res = await fetch(`${API_URL}/search/suggest?q=${encodeURIComponent(val)}&country=${encodeURIComponent(activeCc)}`);
        if (res.ok) {
          const data = await res.json();
          catItems = (data?.suggestions || []).filter((s) => s.type !== 'location').slice(0, 4);
        }
      } catch (_) { /* ignore */ }
    }
    setSuggestions([...typedItem, ...correctionItem, ...territoryItems, ...catItems].slice(0, 10));
  };

  const handleInputChange = (val) => {
    setRawInput(val);
    setSelectedIdx(-1);
    setDisabledSubs(new Set());
    setInputError('');
    setAutoSwitchNote('');
    setFixChips([]);
    const parsed = parseAndEmit(val);
    const det = detectCountryForText(parsed.c || val);
    const effectiveCc = det?.country || country;
    if (det && det.country !== country) {
      setCountry?.(det.country);
      const targetMeta = getCountryByCode(det.country);
      setAutoSwitchNote(`Auto-switched to ${targetMeta.flag} ${targetMeta.name} (${det.place.district || det.place.label})`);
    }
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const idleFix = autoCorrectTypedQuery(val, { commitFinalToken: true });
      const activeText = idleFix.changed ? idleFix.text : val;
      if (idleFix.changed && idleFix.text !== val) {
        const p2 = parseAndEmit(idleFix.text);
        setAutoSwitchNote(`Did you mean "${idleFix.text}"?`);
        const d2 = detectCountryForText(p2.c || idleFix.text);
        if (d2 && d2.country !== country) setCountry?.(d2.country);
      }
      const nextCc = detectCountryForText(strictParseSearchIntent(activeText, '').c || activeText)?.country || effectiveCc;
      loadSuggestions(activeText, nextCc);
      setShowDropdown(true);
    }, 220);
  };

  const triggerSweep = async () => {
    setShowDropdown(false);
    const parsed = strictParseSearchIntent(rawInput, city);
    const finalQ = String(parsed.q || query || '').trim();
    const rawLoc = String(parsed.c || city || '').trim();
    const det = detectCountryForText(rawLoc);
    const effectiveCc = det?.country || country;
    if (det && det.country !== country) {
      setCountry?.(det.country);
      const targetMeta = getCountryByCode(det.country);
      setAutoSwitchNote(`Auto-switched to ${targetMeta.flag} ${targetMeta.name}`);
    }
    const mappedPlace = findSovereignPlace(rawLoc);
    const finalLoc = mappedPlace?.district && rawLoc.toLowerCase() === mappedPlace.name.toLowerCase()
      ? mappedPlace.district
      : rawLoc;
    const effLabels = getMasterLabels(effectiveCc);

    if (!finalQ || !finalLoc) {
      inputRef.current?.focus();
      setInputError(`Enter "<Category> in <${effLabels.level2} or ${effLabels.level1}>" (${effLabels.hint})`);
      setFixChips(localSuggestMasterLocations('', effectiveCc, 4).map((x) => x.name));
      return;
    }

    setValidating(true);
    setInputError('');
    setFixChips([]);
    try {
      const check = await validateMasterLocationApi(finalLoc, effectiveCc);
      if (!check?.ok) {
        setInputError(check?.error || `Master Fleet accepts only ${effLabels.level2} or ${effLabels.level1} names.`);
        setFixChips(Array.isArray(check?.suggestions) ? check.suggestions : []);
        return;
      }
      const canonicalLoc = check.canonicalName || finalLoc;
      selfEmitRef.current = { q: finalQ, c: canonicalLoc };
      setQuery?.(finalQ);
      setCity?.(canonicalLoc);
      setRawInput(`${finalQ} in ${canonicalLoc}`);
      saveRecentSearch(effectiveCc, finalQ, canonicalLoc, MASTER_RECENT_KEY);
      setRecentList(readRecentSearches(effectiveCc, MASTER_RECENT_KEY));

      const activeSubcategories = taxonomyInfo.mode === 'umbrella'
        ? taxonomyInfo.subcategories.filter((s) => !disabledSubs.has(s))
        : undefined;
      onStart?.(activeSubcategories, { query: finalQ, city: canonicalLoc, country: effectiveCc });
    } finally {
      setValidating(false);
    }
  };

  const applySuggestion = (item) => {
    const pickedCc = item.country ? String(item.country).toUpperCase() : country;
    if (pickedCc !== country) {
      setCountry?.(pickedCc);
      const targetMeta = getCountryByCode(pickedCc);
      setAutoSwitchNote(`Auto-switched to ${targetMeta.flag} ${targetMeta.name}`);
    }
    const cleanLoc = item.city || '';
    const fullText = (item.category || query || 'Hotels') + (cleanLoc ? ` in ${cleanLoc}` : '');
    selfEmitRef.current = { q: item.category || query, c: cleanLoc };
    setRawInput(fullText);
    if (item.category) setQuery?.(item.category);
    if (cleanLoc) setCity?.(cleanLoc);
    else parseAndEmit(fullText);
    setInputError('');
    setFixChips([]);
    setShowDropdown(false);
  };

  const showingRecents = rawInput.trim().length < 2 && recentList.length > 0;
  const dropdownItems = showingRecents ? recentList.map((r) => ({ ...r, type: 'recent', badge: 'Recent' })) : suggestions;

  return (
    <div ref={wrapRef} style={{ position: 'relative', zIndex: 55, marginBottom: 12 }}>
      <div className="lp-liquid-ring">
        <div className="lp-liquid-pod-surface">
          <div className="lp-search-row">
            <div className="lp-search-input-group">
              <OmniCountryPicker country={country} setCountry={setCountry} disabled={scanning} />
              <span className="lp-desktop-pill-tag" style={{ padding: '4px 9px', borderRadius: 10, fontSize: 11, fontWeight: 800, background: '#fffbeb', color: '#92400e', border: '1px solid rgba(217,119,6,0.28)', flexShrink: 0 }}>
                {adminLabels.level2} &amp; {adminLabels.level1} Only
              </span>

              <div style={{ position: 'relative', flex: '1 1 160px', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <Search size={16} color="#d97706" style={{ flexShrink: 0 }} />
                <input
                  ref={inputRef}
                  type="text"
                  value={rawInput}
                  onChange={(e) => handleInputChange(e.target.value)}
                  onFocus={() => {
                    loadSuggestions(rawInput);
                    setShowDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setShowDropdown(true); setSelectedIdx((p) => Math.min(dropdownItems.length - 1, p + 1)); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIdx((p) => Math.max(-1, p - 1)); }
                    else if (e.key === 'Enter') { e.preventDefault(); if (showDropdown && selectedIdx >= 0 && dropdownItems[selectedIdx]) applySuggestion(dropdownItems[selectedIdx]); else triggerSweep(); }
                    else if (e.key === 'Escape') setShowDropdown(false);
                  }}
                  placeholder={isMobile ? 'Search category & district…' : `e.g. Hotels in ${adminLabels.hint.replace(/^e\.g\.\s*/i, '')}`}
                  disabled={scanning}
                  className="lp-search-field-input"
                />
                {!rawInput && !scanning && <kbd className="lp-search-kbd" title="Press / to focus search" style={{ fontFamily: 'var(--lp-font-mono)', fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: '#f8fafc', border: '1px solid rgba(15,23,42,0.12)', color: '#64748b' }}>/</kbd>}
                {rawInput && !scanning && (
                  <button type="button" onClick={() => { selfEmitRef.current = { q: '', c: '' }; setRawInput(''); setQuery?.(''); setCity?.(''); setInputError(''); inputRef.current?.focus(); }} style={{ border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', padding: 4 }}>
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="lp-search-actions">
              {leadCount > 0 && onExport && <LiquidButton variant="glass-gold" size="sm" icon={Download} onClick={onExport} badge={leadCount} className="lp-search-cta">Export CSV</LiquidButton>}
              {scanning ? (
                <LiquidButton variant="rose" size="md" icon={Square} onClick={onStop} className="lp-search-cta">Halt Sweep</LiquidButton>
              ) : (
                <LiquidButton variant="gold" size="md" icon={Play} onClick={triggerSweep} disabled={validating} className="lp-search-cta">{validating ? 'Checking…' : ctaLabel}</LiquidButton>
              )}
            </div>
          </div>

          {(inputError || autoSwitchNote || query || city) && (
            <div className="no-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 6, borderTop: '1px solid rgba(15,23,42,0.06)', overflowX: 'auto', flexWrap: 'wrap' }}>
              {autoSwitchNote && <span style={{ fontSize: 11, fontWeight: 700, color: '#047857', padding: '2px 8px', borderRadius: 8, background: '#ecfdf5' }}>{autoSwitchNote}</span>}
              {inputError && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#be123c', padding: '3px 9px', borderRadius: 8, background: '#fff1f2' }}><AlertTriangle size={12} /> {inputError}</span>}
              {fixChips.map((chip) => (
                <button key={chip} type="button" onClick={() => applySuggestion({ category: query || 'Hotels', city: chip })} style={{ padding: '3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700, background: '#fffbeb', color: '#92400e', border: '1px dashed rgba(217,119,6,0.5)', cursor: 'pointer' }}>
                  Use: {chip}
                </button>
              ))}
              {query && <IntentPill icon={Tag} tone="gold">{query}</IntentPill>}
              {query && taxonomyInfo?.intentMeta?.badge && (
                <IntentPill tone={taxonomyInfo.intentMeta.tone || 'sapphire'}>
                  {taxonomyInfo.isProductQuery ? 'Product → Store' : taxonomyInfo.intentMeta.badge}
                </IntentPill>
              )}
              {city && (
                <IntentPill icon={MapPin} tone="sapphire">
                  {formatPlaceDisplay(city, country, true)}{territoryCounts ? ` · ${territoryCounts.hqWards} HQ → ${territoryCounts.towns} Towns → ${territoryCounts.mandals} Sub-Divs` : ''}
                </IntentPill>
              )}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 10, fontSize: 11, fontWeight: 700, background: '#f8fafc', color: '#334155', border: '1px solid rgba(15,23,42,0.1)' }}>
                <FlagSphere code={country} size={13} /> {activeCountry.name}
              </span>
              {taxonomyInfo.mode === 'niche' && query.length >= 2 && <IntentPill icon={ShieldCheck} tone="emerald">Strict category match</IntentPill>}
              {taxonomyInfo.mode === 'umbrella' && (
                <>
                  <IntentPill icon={Layers} tone="sapphire" onClick={disabledSubs.size > 0 ? () => setDisabledSubs(new Set()) : undefined}>
                    {taxonomyInfo.subcategories.length - disabledSubs.size}/{taxonomyInfo.subcategories.length} sub-categories in every unit
                  </IntentPill>
                  {taxonomyInfo.subcategories.map((sub) => {
                    const active = !disabledSubs.has(sub);
                    return (
                      <IntentPill key={sub} tone="gold" active={active} onClick={() => setDisabledSubs((p) => { const n = new Set(p); if (n.has(sub)) n.delete(sub); else if (n.size < taxonomyInfo.subcategories.length - 1) n.add(sub); return n; })}>
                        {active ? '✓ ' : '+ '}{sub}
                      </IntentPill>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {isMobile ? (
        <GoogleMobileSearchSheet
          isOpen={showDropdown}
          onClose={() => setShowDropdown(false)}
          country={country}
          setCountry={setCountry}
          rawInput={rawInput}
          onChangeInput={handleInputChange}
          onClear={() => {
            selfEmitRef.current = { q: '', c: '' };
            setRawInput('');
            setQuery?.('');
            setCity?.('');
            setInputError('');
            mobileInputRef.current?.focus();
          }}
          onSubmit={() => {
            setShowDropdown(false);
            triggerSweep();
          }}
          hasDropdownItems={dropdownItems.length > 0}
          onQuickPick={(item) => {
            setCountry?.(item.cc);
            selfEmitRef.current = { q: item.q, c: item.c };
            setQuery?.(item.q); setCity?.(item.c); setRawInput(`${item.q} in ${item.c}`);
            setShowDropdown(false);
          }}
          placeholder="Search category & district…"
          ctaLabel={validating ? 'Checking…' : ctaLabel}
          scanning={scanning}
          inputRef={mobileInputRef}
        >
          <OmniSearchDropdown
            items={dropdownItems}
            typedQuery={rawInput}
            selectedIdx={selectedIdx}
            isRecentMode={showingRecents}
            inlineSheet
            headerLabel={showingRecents ? `Recent (${activeCountry.name})` : `${adminLabels.level1} & ${adminLabels.level2}`}
            country={country}
            onSelect={applySuggestion}
            onPopulate={(item) => setRawInput(item.text || `${item.category || ''} in ${item.city || ''}`)}
            onClearRecents={() => { clearRecentSearches(country, MASTER_RECENT_KEY); setRecentList([]); }}
          />
        </GoogleMobileSearchSheet>
      ) : (
        showDropdown && dropdownItems.length > 0 && (
          <OmniSearchDropdown
            items={dropdownItems}
            typedQuery={rawInput}
            selectedIdx={selectedIdx}
            isRecentMode={showingRecents}
            headerLabel={showingRecents ? `Recent Master Sweeps (${activeCountry.name})` : `Master Fleet · ${adminLabels.level1} & ${adminLabels.level2} (${activeCountry.name})`}
            country={country}
            onSelect={applySuggestion}
            onPopulate={(item) => {
              setRawInput(item.text || `${item.category || ''} in ${item.city || ''}`);
              inputRef.current?.focus();
            }}
            onClearRecents={() => { clearRecentSearches(country, MASTER_RECENT_KEY); setRecentList([]); }}
          />
        )
      )}
    </div>
  );
}
