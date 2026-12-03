/**
 * shared/search/useOmniSearch.js
 * One state machine for the White Precision search: input sync, debounce,
 * abortable suggestions, cache, recents, keyboard index, selection and sweep.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { strictParseSearchIntent, autoCorrectTypedQuery } from '../data/searchNormalize';
import { detectCountryForText } from '../data/sovereignPlaces';
import { getCountryByCode } from '../data/countries';
import { buildSuggestionGroups } from './suggestionGroups';
import { readRecentSearches, saveRecentSearch, clearRecentSearches } from './searchRecent';

const RECENT_KEY_CLIENT = 'lp_recent_searches_v1';
const RECENT_KEY_MASTER = 'lp_recent_searches_master_v1';
const DEBOUNCE_MS = 90;
const CACHE_TTL_MS = 60 * 1000;
const CACHE_MAX = 80;

function inputFor(query, city) {
  const q = String(query || '').trim();
  const c = String(city || '').trim();
  if (q && c) return `${q} in ${c}`;
  return q || '';
}

function cityMatches(meta, cityName) {
  const a = String(meta?.city || meta?.name || '').toLowerCase().trim();
  const b = String(cityName || '').toLowerCase().trim();
  if (!a || !b) return false;
  const aBase = a.split(',')[0].trim();
  const bBase = b.split(',')[0].trim();
  return aBase === bBase || a.includes(bBase) || b.includes(aBase);
}

export default function useOmniSearch({
  edition = 'client',
  query = '',
  city = '',
  country = 'IN',
  setQuery,
  setCity,
  setCountry,
  suggestFn,
  disabled = false
} = {}) {
  const isMaster = edition === 'master';
  const recentStorageKey = isMaster ? RECENT_KEY_MASTER : RECENT_KEY_CLIENT;
  const [input, setInput] = useState(() => inputFor(query, city));
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeCountry, setNoticeCountry] = useState('');
  const [recents, setRecents] = useState(() => readRecentSearches(country, recentStorageKey));

  const lastEmitRef = useRef({ q: query, c: city });
  const abortRef = useRef(null);
  const debounceRef = useRef(null);
  const requestIdRef = useRef(0);
  const cacheRef = useRef(new Map());
  const loadingTimerRef = useRef(null);
  const locationMetaRef = useRef(null);
  const pickedCountryRef = useRef(null);
  const detectedMismatchRef = useRef(null);
  const suggestRef = useRef(suggestFn);
  const recentsRef = useRef(recents);

  useEffect(() => { suggestRef.current = suggestFn; }, [suggestFn]);
  useEffect(() => { recentsRef.current = recents; }, [recents]);

  // Prop -> input sync. Never overwrite the user's own in-flight text.
  useEffect(() => {
    const last = lastEmitRef.current;
    if (last.q === query && last.c === city) return;
    setInput(inputFor(query, city));
  }, [query, city]);

  useEffect(() => {
    setRecents(readRecentSearches(country, recentStorageKey));
  }, [country, recentStorageKey]);

  const recentGroups = useCallback(() => (
    buildSuggestionGroups({
      typed: '',
      city,
      country,
      edition,
      recents: recentsRef.current
    }).groups
  ), [city, country, edition]);

  const runSuggest = useCallback(async (rawValue, cc) => {
    const value = String(rawValue || '').trim();
    if (value.length < 2) {
      abortRef.current?.abort();
      setGroups(recentGroups());
      setLoading(false);
      setError('');
      return;
    }

    const cacheKey = `${cc}:${value.toLowerCase()}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setGroups(cached.groups);
      setError('');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;

    clearTimeout(loadingTimerRef.current);
    loadingTimerRef.current = setTimeout(() => {
      if (requestId === requestIdRef.current) setLoading(true);
    }, 150);

    try {
      const data = await suggestRef.current?.({ q: value, country: cc, signal: controller.signal });
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;

      let effectiveCountry = cc;
      const mismatch = data?.detectedCountryMismatch;
      if (mismatch?.detectedCountry && mismatch.detectedCountry !== cc) {
        effectiveCountry = mismatch.detectedCountry;
        detectedMismatchRef.current = {
          text: value.toLowerCase(),
          place: String(mismatch.matchedPlace || '').toLowerCase(),
          country: effectiveCountry
        };
        setNoticeCountry(effectiveCountry);
        setNotice(isMaster
          ? `Matches in ${mismatch.countryName || effectiveCountry} — pick a District or State to switch`
          : `Matches in ${mismatch.countryName || effectiveCountry} — pick a city to switch`);
      } else {
        detectedMismatchRef.current = null;
        setNotice('');
        setNoticeCountry('');
      }

      const built = buildSuggestionGroups({
        typed: value,
        city,
        country: cc,
        effectiveCountry,
        backend: data,
        idleFix: autoCorrectTypedQuery(value, { commitFinalToken: true }),
        recents: recentsRef.current,
        edition
      });

      setGroups(built.groups);
      setError('');
      setActiveIndex(-1);

      if (cacheRef.current.size > CACHE_MAX) {
        const now = Date.now();
        for (const [k, v] of cacheRef.current.entries()) {
          if (now - v.at > CACHE_TTL_MS) cacheRef.current.delete(k);
        }
      }
      cacheRef.current.set(cacheKey, { groups: built.groups, at: Date.now() });
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      if (requestId !== requestIdRef.current) return;
      setError('Suggestions unavailable. Press Enter to sweep anyway.');
    } finally {
      clearTimeout(loadingTimerRef.current);
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [city, recentGroups, setCountry]);

  // Debounced fetch on typing / country / city changes.
  useEffect(() => {
    if (disabled) return undefined;
    const value = input;
    clearTimeout(debounceRef.current);

    if (value.trim().length < 2) {
      abortRef.current?.abort();
      setGroups(recentGroups());
      setLoading(false);
      setError('');
      return undefined;
    }

    const cacheKey = `${country}:${value.trim().toLowerCase()}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setGroups(cached.groups);
      setError('');
      return undefined;
    }

    // 0ms optimistic local suggestions while backend suggestions load in background
    const localPreview = buildSuggestionGroups({
      typed: value,
      city,
      country,
      effectiveCountry: country,
      backend: null,
      idleFix: autoCorrectTypedQuery(value, { commitFinalToken: true }),
      recents: recentsRef.current,
      edition
    });
    if (localPreview.groups.length) setGroups(localPreview.groups);

    debounceRef.current = setTimeout(() => {
      void runSuggest(value, country);
    }, DEBOUNCE_MS);

    return () => clearTimeout(debounceRef.current);
  }, [input, country, city, disabled, runSuggest, recentGroups]);

  useEffect(() => () => {
    abortRef.current?.abort();
    clearTimeout(debounceRef.current);
    clearTimeout(loadingTimerRef.current);
  }, []);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const onInputChange = useCallback((value) => {
    setInput(value);
    setOpen(true);
    setActiveIndex(-1);
    setNotice('');
    setNoticeCountry('');
    setError('');
  }, []);

  const openPanel = useCallback(() => {
    if (disabled) return;
    setOpen(true);
    if (String(input).trim().length < 2) setGroups(recentGroups());
  }, [disabled, input, recentGroups]);

  const closePanel = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  const moveActive = useCallback((delta) => {
    setActiveIndex((prev) => {
      const count = flatItems.length;
      if (!count) return -1;
      if (prev < 0) return delta > 0 ? 0 : count - 1;
      const next = prev + delta;
      if (next < 0) return count - 1;
      if (next >= count) return 0;
      return next;
    });
  }, [flatItems.length]);

  const setActive = useCallback((index) => {
    setActiveIndex(Number.isInteger(index) ? index : -1);
  }, []);

  const select = useCallback((item) => {
    if (!item) return null;
    const pickedCc = item.country ? String(item.country).toUpperCase() : country;
    if (pickedCc !== country) setCountry?.(pickedCc);

    const rawCity = String(item.city || '').trim();
    const stateName = String(item.state || '').trim();
    const baseCity = item.isDisambiguated && item.parentCity && item.parentCity !== rawCity
      ? `${rawCity}, ${item.parentCity}`
      : (item.isDisambiguated && stateName && rawCity && !rawCity.toLowerCase().includes(stateName.toLowerCase()) && !item.mandal)
        ? `${rawCity}, ${stateName}`
        : (rawCity.includes(',') && (stateName || item.type === 'district') ? rawCity : rawCity.split(',')[0].trim());
    const cleanCity = baseCity || rawCity;

    pickedCountryRef.current = { city: cleanCity, country: pickedCc };
    locationMetaRef.current = item.coordinates && Number.isFinite(item.coordinates.lat)
      ? {
        lat: item.coordinates.lat,
        lng: item.coordinates.lng,
        name: rawCity || item.text,
        city: cleanCity || rawCity || '',
        state: stateName || '',
        country: pickedCc,
        radiusKm: 4.0
      }
      : {
        name: rawCity || item.text,
        city: cleanCity || rawCity || '',
        state: stateName || '',
        country: pickedCc
      };

    const parsedNow = strictParseSearchIntent(input, city);
    const category = item.category || ((item.type === 'location' || item.type === 'district' || item.type === 'state') ? (parsedNow.q || query) : '');
    const fullText = category && cleanCity ? `${category} in ${cleanCity}` : (item.text || '');

    if (category && cleanCity) {
      lastEmitRef.current = { q: category, c: cleanCity };
      setInput(fullText);
      setQuery?.(category);
      setCity?.(cleanCity);
    } else {
      const parsed = strictParseSearchIntent(fullText, city);
      lastEmitRef.current = { q: parsed.q, c: parsed.c };
      setInput(fullText);
      setQuery?.(parsed.q);
      setCity?.(parsed.c);
    }

    const meta = getCountryByCode(pickedCc);
    if (pickedCc !== country) {
      setNoticeCountry(pickedCc);
      setNotice(`Switched to ${meta.name}`);
    }
    setOpen(false);
    setActiveIndex(-1);
    setError('');
    return { country: pickedCc, fullText };
  }, [city, country, input, query, setCity, setCountry, setQuery]);

  const sweep = useCallback(() => {
    const parsed = strictParseSearchIntent(input, city);
    const finalQ = String(parsed.q || query || '').trim();
    const finalC = String(parsed.c || city || '').trim();

    if (!finalQ || !finalC) {
      return { ok: false, reason: !finalQ ? 'missing-query' : 'missing-city' };
    }

    const pickedMatch = pickedCountryRef.current && cityMatches({ city: pickedCountryRef.current.city }, finalC)
      ? pickedCountryRef.current
      : null;
    const mismatchMatch = detectedMismatchRef.current &&
      (detectedMismatchRef.current.place && finalC.toLowerCase().includes(detectedMismatchRef.current.place))
      ? detectedMismatchRef.current
      : null;
    const det = detectCountryForText(finalC);
    const effectiveCountry = pickedMatch?.country || det?.country || mismatchMatch?.country || country;
    if (effectiveCountry !== country) setCountry?.(effectiveCountry);

    lastEmitRef.current = { q: finalQ, c: finalC };
    setInput(`${finalQ} in ${finalC}`);
    setQuery?.(finalQ);
    setCity?.(finalC);
    saveRecentSearch(effectiveCountry, finalQ, finalC, recentStorageKey);
    setRecents(readRecentSearches(effectiveCountry, recentStorageKey));

    const meta = locationMetaRef.current;
    if (meta && !cityMatches(meta, finalC)) locationMetaRef.current = null;
    if (meta && cityMatches(meta, finalC) && !meta.country) meta.country = effectiveCountry;

    setOpen(false);
    setActiveIndex(-1);
    setError('');
    setNotice('');
    setNoticeCountry('');
    return {
      ok: true,
      query: finalQ,
      city: finalC,
      country: effectiveCountry,
      locationMeta: locationMetaRef.current || undefined,
      didCorrect: Boolean(parsed.didCorrect)
    };
  }, [city, country, input, query, setCity, setCountry, setQuery]);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    lastEmitRef.current = { q: '', c: '' };
    pickedCountryRef.current = null;
    detectedMismatchRef.current = null;
    locationMetaRef.current = null;
    setInput('');
    setQuery?.('');
    setCity?.('');
    setGroups(recentGroups());
    setActiveIndex(-1);
    setOpen(false);
    setError('');
    setNotice('');
    setNoticeCountry('');
  }, [recentGroups, setCity, setQuery]);

  const clearRecents = useCallback(() => {
    clearRecentSearches(country, recentStorageKey);
    setRecents([]);
    setGroups([]);
  }, [country, recentStorageKey]);

  const activeItem = activeIndex >= 0 ? flatItems[activeIndex] : null;

  return {
    input,
    setInput,
    onInputChange,
    open,
    openPanel,
    closePanel,
    activeIndex,
    setActiveIndex: setActive,
    activeItem,
    moveActive,
    flatItems,
    groups,
    loading,
    error,
    notice,
    noticeCountry,
    setNotice,
    recents,
    clearRecents,
    select,
    sweep,
    clear,
    parsed: useMemo(() => strictParseSearchIntent(input, city), [input, city])
  };
}
