'use strict';

/**
 * services/searchSuggest.js
 * In-memory sub-15ms keystroke suggestion engine.
 * Provides real-time query parsing, NAICS sector trust badges,
 * geo gazetteer completion, and sovereign country mismatch auto-detection.
 */

const { resolveNaics, resolveCommodity, resolveNiche, getSubvectorsForQuery } = require('../taxonomy');
const { classifyQuery } = require('../taxonomy/classifier');
const { resolveUmbrella } = require('../taxonomy/umbrellas');
const { resolveQuerySync } = require('../taxonomy/universalBrain');
const { normalizeScrapeIntent, normalizeLocation, disambiguateEntity } = require('./queryNormalizer');
const { KNOWN_CITIES } = require('../geo');
const { disambiguateLocation } = require('../geo/locationDisambiguator');
const { isCountryEnabled } = require('../countryRegistry');
const { suggestMasterLocations } = require('../master/masterGeoEngine');
const { getCountryAdminLabels } = require('../master/adminRegistry');
const store = require('../store');

const COUNTRY_FLAGS = {
  IN: { name: 'India', flag: '🇮🇳' },
  US: { name: 'United States', flag: '🇺🇸' },
  GB: { name: 'United Kingdom', flag: '🇬🇧' },
  AU: { name: 'Australia', flag: '🇦🇺' },
  AE: { name: 'United Arab Emirates', flag: '🇦🇪' },
  CA: { name: 'Canada', flag: '🇨🇦' },
  DE: { name: 'Germany', flag: '🇩🇪' },
  FR: { name: 'France', flag: '🇫🇷' },
  IE: { name: 'Ireland', flag: '🇮🇪' },
  NZ: { name: 'New Zealand', flag: '🇳🇿' },
  SG: { name: 'Singapore', flag: '🇸🇬' }
};

// Authoritative 11-country places for instant country auto-switch + full disambiguated City/State labels
const SOVEREIGN_PLACES = [
  { name: 'Guntur', label: 'Guntur City', country: 'IN', state: 'Andhra Pradesh', district: 'Guntur District' },
  { name: 'Tenali', label: 'Tenali', country: 'IN', state: 'Andhra Pradesh', district: 'Guntur District' },
  { name: 'Chilakaluripet', label: 'Chilakaluripet', country: 'IN', state: 'Andhra Pradesh', district: 'Palnadu District' },
  { name: 'Palnadu District', label: 'Palnadu District', country: 'IN', state: 'Andhra Pradesh', district: 'Palnadu District' },
  { name: 'Narasaraopet', label: 'Narasaraopet', country: 'IN', state: 'Andhra Pradesh', district: 'Palnadu District' },
  { name: 'Sattenapalle', label: 'Sattenapalle', country: 'IN', state: 'Andhra Pradesh', district: 'Palnadu District' },
  { name: 'Bapatla', label: 'Bapatla', country: 'IN', state: 'Andhra Pradesh', district: 'Bapatla District' },
  { name: 'Vijayawada', label: 'Vijayawada City', country: 'IN', state: 'Andhra Pradesh', district: 'NTR District' },
  { name: 'Visakhapatnam', label: 'Visakhapatnam City', country: 'IN', state: 'Andhra Pradesh', district: 'Visakhapatnam District' },
  { name: 'Tirupati', label: 'Tirupati City', country: 'IN', state: 'Andhra Pradesh', district: 'Tirupati District' },
  { name: 'Hyderabad', label: 'Hyderabad City', country: 'IN', state: 'Telangana', district: 'Hyderabad District' },
  { name: 'Warangal', label: 'Warangal City', country: 'IN', state: 'Telangana', district: 'Warangal District' },
  { name: 'Bangalore', label: 'Bengaluru City', country: 'IN', state: 'Karnataka', district: 'Bengaluru Urban District' },
  { name: 'Bengaluru', label: 'Bengaluru City', country: 'IN', state: 'Karnataka', district: 'Bengaluru Urban District' },
  { name: 'Mumbai', label: 'Mumbai City', country: 'IN', state: 'Maharashtra', district: 'Mumbai Suburban District' },
  { name: 'Pune', label: 'Pune City', country: 'IN', state: 'Maharashtra', district: 'Pune District' },
  { name: 'Delhi', label: 'New Delhi / NCR', country: 'IN', state: 'Delhi NCR', district: 'Central Delhi District' },
  { name: 'Chennai', label: 'Chennai City', country: 'IN', state: 'Tamil Nadu', district: 'Chennai District' },
  { name: 'Kolkata', label: 'Kolkata City', country: 'IN', state: 'West Bengal', district: 'Kolkata District' },
  { name: 'Ahmedabad', label: 'Ahmedabad City', country: 'IN', state: 'Gujarat', district: 'Ahmedabad District' },
  { name: 'Surat', label: 'Surat City', country: 'IN', state: 'Gujarat', district: 'Surat District' },
  { name: 'Jaipur', label: 'Jaipur City', country: 'IN', state: 'Rajasthan', district: 'Jaipur District' },
  { name: 'Kochi', label: 'Kochi City', country: 'IN', state: 'Kerala', district: 'Ernakulam District' },

  { name: 'Dallas', label: 'Dallas City', country: 'US', state: 'Texas', district: 'Dallas County' },
  { name: 'Austin', label: 'Austin City', country: 'US', state: 'Texas', district: 'Travis County' },
  { name: 'Houston', label: 'Houston City', country: 'US', state: 'Texas', district: 'Harris County' },
  { name: 'Texas', label: 'Texas (Dallas, Houston, Austin)', country: 'US', state: 'Texas', district: 'Statewide Texas' },
  { name: 'California', label: 'California (Los Angeles, San Francisco)', country: 'US', state: 'California', district: 'Statewide California' },
  { name: 'Florida', label: 'Florida (Miami, Orlando, Tampa)', country: 'US', state: 'Florida', district: 'Statewide Florida' },
  { name: 'New York', label: 'New York City', country: 'US', state: 'New York', district: 'New York County' },
  { name: 'Los Angeles', label: 'Los Angeles City', country: 'US', state: 'California', district: 'Los Angeles County' },
  { name: 'San Francisco', label: 'San Francisco', country: 'US', state: 'California', district: 'San Francisco County' },
  { name: 'Chicago', label: 'Chicago City', country: 'US', state: 'Illinois', district: 'Cook County' },
  { name: 'Miami', label: 'Miami City', country: 'US', state: 'Florida', district: 'Miami-Dade County' },
  { name: 'Atlanta', label: 'Atlanta City', country: 'US', state: 'Georgia', district: 'Fulton County' },
  { name: 'Seattle', label: 'Seattle City', country: 'US', state: 'Washington', district: 'King County' },
  { name: 'Boston', label: 'Boston City', country: 'US', state: 'Massachusetts', district: 'Suffolk County' },
  { name: 'Phoenix', label: 'Phoenix City', country: 'US', state: 'Arizona', district: 'Maricopa County' },

  { name: 'London', label: 'London', country: 'GB', state: 'Greater London', district: 'Greater London' },
  { name: 'Manchester', label: 'Manchester City', country: 'GB', state: 'Greater Manchester', district: 'Greater Manchester' },
  { name: 'Birmingham', label: 'Birmingham City', country: 'GB', state: 'West Midlands', district: 'West Midlands' },
  { name: 'Leeds', label: 'Leeds City', country: 'GB', state: 'West Yorkshire', district: 'West Yorkshire' },
  { name: 'Edinburgh', label: 'Edinburgh City', country: 'GB', state: 'Scotland', district: 'City of Edinburgh' },
  { name: 'Glasgow', label: 'Glasgow City', country: 'GB', state: 'Scotland', district: 'Glasgow City' },
  { name: 'Bristol', label: 'Bristol City', country: 'GB', state: 'South West England', district: 'Bristol' },
  { name: 'Liverpool', label: 'Liverpool City', country: 'GB', state: 'Merseyside', district: 'Merseyside' },

  { name: 'Sydney', label: 'Sydney', country: 'AU', state: 'New South Wales', district: 'Greater Sydney' },
  { name: 'Melbourne', label: 'Melbourne', country: 'AU', state: 'Victoria', district: 'Greater Melbourne' },
  { name: 'Brisbane', label: 'Brisbane', country: 'AU', state: 'Queensland', district: 'City of Brisbane' },
  { name: 'Perth', label: 'Perth', country: 'AU', state: 'Western Australia', district: 'Greater Perth' },
  { name: 'Adelaide', label: 'Adelaide', country: 'AU', state: 'South Australia', district: 'Greater Adelaide' },
  { name: 'Parramatta', label: 'Parramatta', country: 'AU', state: 'New South Wales', district: 'City of Parramatta' },
  { name: 'Canberra', label: 'Canberra', country: 'AU', state: 'ACT', district: 'ACT' },
  { name: 'Gold Coast', label: 'Gold Coast', country: 'AU', state: 'Queensland', district: 'City of Gold Coast' },

  { name: 'Dubai', label: 'Dubai', country: 'AE', state: 'Dubai Emirate', district: 'Dubai Emirate' },
  { name: 'Abu Dhabi', label: 'Abu Dhabi', country: 'AE', state: 'Abu Dhabi Emirate', district: 'Abu Dhabi Region' },
  { name: 'Sharjah', label: 'Sharjah', country: 'AE', state: 'Sharjah Emirate', district: 'Sharjah Emirate' },
  { name: 'Ajman', label: 'Ajman', country: 'AE', state: 'Ajman Emirate', district: 'Ajman Emirate' },

  // Specific areas & localities within major cities
  { name: 'Kukatpally', label: 'Kukatpally, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Kukatpally', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Banjara Hills', label: 'Banjara Hills, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Banjara Hills', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Jubilee Hills', label: 'Jubilee Hills, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Jubilee Hills', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Hitec City', label: 'Hitec City, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Hitec City', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Gachibowli', label: 'Gachibowli, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Gachibowli', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Madhapur', label: 'Madhapur, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Madhapur', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Secunderabad', label: 'Secunderabad, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Secunderabad', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Ameerpet', label: 'Ameerpet, Hyderabad', city: 'Hyderabad', parentCity: 'Hyderabad', locality: 'Ameerpet', country: 'IN', state: 'Telangana', district: 'Hyderabad Urban' },
  { name: 'Plano', label: 'Plano, Dallas', city: 'Dallas', parentCity: 'Dallas', locality: 'Plano', country: 'US', state: 'Texas', district: 'Collin/Denton County' },
  { name: 'Camden', label: 'Camden, London', city: 'London', parentCity: 'London', locality: 'Camden', country: 'GB', state: 'Greater London', district: 'Inner London' },
  { name: 'Bondi', label: 'Bondi, Sydney', city: 'Sydney', parentCity: 'Sydney', locality: 'Bondi', country: 'AU', state: 'New South Wales', district: 'Waverley Council' },
  { name: 'Deira', label: 'Deira, Dubai', city: 'Dubai', parentCity: 'Dubai', locality: 'Deira', country: 'AE', state: 'Dubai Emirate', district: 'Dubai Creek' },
  { name: 'Business Bay', label: 'Business Bay, Dubai', city: 'Dubai', parentCity: 'Dubai', locality: 'Business Bay', country: 'AE', state: 'Dubai Emirate', district: 'Downtown Dubai' },

  { name: 'Toronto', label: 'Toronto', country: 'CA', state: 'Ontario', district: 'Greater Toronto Area' },
  { name: 'Vancouver', label: 'Vancouver', country: 'CA', state: 'British Columbia', district: 'Metro Vancouver' },
  { name: 'Montreal', label: 'Montreal', country: 'CA', state: 'Quebec', district: 'Greater Montreal' },
  { name: 'Berlin', label: 'Berlin', country: 'DE', state: 'Berlin', district: 'Berlin' },
  { name: 'Munich', label: 'Munich', country: 'DE', state: 'Bavaria', district: 'Munich Region' },
  { name: 'Paris', label: 'Paris', country: 'FR', state: 'Île-de-France', district: 'Paris' },
  { name: 'Dublin', label: 'Dublin', country: 'IE', state: 'Leinster', district: 'County Dublin' },
  { name: 'Auckland', label: 'Auckland', country: 'NZ', state: 'Auckland Region', district: 'Auckland' },
  { name: 'Singapore', label: 'Singapore', country: 'SG', state: 'Singapore', district: 'Central Singapore' }
];

function extractPowerDirectives(rawQuery) {
  let text = String(rawQuery || '');
  const directives = {
    phonesOnly: false,
    websiteOnly: false,
    scope: null,
    target: null
  };

  if (/\b(?:phone|phones):(?:yes|true|only)\b/i.test(text) || /\bhas:phones?\b/i.test(text)) {
    directives.phonesOnly = true;
    text = text.replace(/\b(?:phones?:\s*(?:yes|true|only)|has:phones?)\b/gi, ' ');
  }

  if (/\b(?:site|web|website):(?:yes|true|only)\b/i.test(text) || /\bhas:(?:site|website|web)\b/i.test(text)) {
    directives.websiteOnly = true;
    text = text.replace(/\b(?:(?:site|web|website):\s*(?:yes|true|only)|has:(?:site|website|web))\b/gi, ' ');
  }

  const scopeMatch = text.match(/\bscope:(district|mandal|city|state)\b/i);
  if (scopeMatch) {
    directives.scope = scopeMatch[1].toLowerCase();
    text = text.replace(/\bscope:(?:district|mandal|city|state)\b/gi, ' ');
  }

  const targetMatch = text.match(/\b(?:target|min|max|goal):(\d+)\b/i);
  if (targetMatch) {
    directives.target = parseInt(targetMatch[1], 10);
    text = text.replace(/\b(?:target|min|max|goal):\d+\b/gi, ' ');
  }

  return {
    cleanedQuery: text.replace(/\s+/g, ' ').trim(),
    directives
  };
}

function detectCountryMismatch(queryText, activeCountry = 'IN') {
  const targetCode = String(activeCountry || 'IN').toUpperCase();
  const qLower = String(queryText || '').toLowerCase();

  for (const place of SOVEREIGN_PLACES) {
    if (!isCountryEnabled(place.country)) continue;
    const escaped = place.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRe = new RegExp(`\\b${escaped}\\b`, 'i');
    if (wordRe.test(qLower)) {
      if (place.country !== targetCode) {
        const meta = COUNTRY_FLAGS[place.country] || { name: place.country, flag: '🌐' };
        return {
          detectedCountry: place.country,
          countryName: meta.name,
          flag: meta.flag,
          matchedPlace: place.name,
          matchedState: place.state
        };
      }
    }
  }
  return null;
}

function cleanNaturalLanguageIntent(raw) {
  let text = String(raw || '').trim();
  text = text.replace(/^(?:can\s+you\s+(?:please\s+)?(?:find|get|search|show)|could\s+you\s+find|please\s+(?:find|get)|find\s+me|search\s+for|look\s+for|show\s+me|i\s+want(?:\s+to\s+find)?)\s+/i, '');
  text = text.replace(/^(?:the|all|top|best)\s+/i, '');
  return text.trim();
}

async function suggest(input = {}, countryFallback = 'IN') {
  const t0 = Date.now();
  let q = '';
  let country = 'IN';
  const isMasterMode = Boolean(input && typeof input === 'object' && input.isMaster);

  if (typeof input === 'string') {
    q = input;
    country = countryFallback || 'IN';
  } else if (input && typeof input === 'object') {
    q = input.q || input.query || '';
    country = input.country || countryFallback || 'IN';
  }

  const activeCountry = String(country || 'IN').toUpperCase();
  const { cleanedQuery: rawCleaned, directives } = extractPowerDirectives(cleanNaturalLanguageIntent(q));
  const norm = normalizeScrapeIntent({ query: rawCleaned, country: activeCountry });
  const categoryPart = norm.query;
  const locationPart = norm.location;
  const disambigLocRaw = norm.rawLocation || norm.location;
  const cleanedQuery = locationPart ? `${categoryPart} in ${locationPart}` : categoryPart;

  if (!cleanedQuery || cleanedQuery.length < 2) {
    return {
      query: cleanedQuery, directives, detectedCountryMismatch: null, category: null,
      suggestions: [], latencyMs: Date.now() - t0
    };
  }

  // Country Mismatch Auto-Detection (checks explicit sovereign places + normalizer state codes)
  let mismatch = detectCountryMismatch(cleanedQuery, activeCountry);
  if (!mismatch && norm.country && norm.country !== activeCountry && isCountryEnabled(norm.country)) {
    const meta = COUNTRY_FLAGS[norm.country] || { name: norm.country, flag: '🌐' };
    mismatch = {
      detectedCountry: norm.country,
      countryName: meta.name,
      flag: meta.flag,
      matchedPlace: disambigLocRaw || locationPart
    };
  }
  let effectiveCountry = mismatch?.detectedCountry || activeCountry;

  // Umbrella, NAICS & Niche Matching localized for effectiveCountry
  let brainHit = resolveQuerySync(categoryPart, effectiveCountry);
  let umbrella = resolveUmbrella(categoryPart, effectiveCountry);
  const classification = classifyQuery(categoryPart, effectiveCountry);
  const isDirectPassthrough = classification?.mode === 'direct_passthrough';
  const naics = (brainHit || isDirectPassthrough) ? null : resolveNaics(categoryPart);
  const commodity = resolveCommodity(categoryPart);
  const niche = resolveNiche(categoryPart);
  const isLeafMode = classification?.expansionMode === 'leaf';
  let subvectors = (isDirectPassthrough || isLeafMode)
    ? [categoryPart]
    : (brainHit?.subvectors?.length ? brainHit.subvectors : getSubvectorsForQuery(categoryPart, effectiveCountry));

  const titleCaseFallback = categoryPart.replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
  const suggestions = [];
  let primaryLabel = (isDirectPassthrough || isLeafMode)
    ? titleCaseFallback
    : (brainHit?.label || umbrella?.label || umbrella?.key || commodity?.label || niche?.label || titleCaseFallback);

  // Check for multi-location / homonymous places across active & enabled sovereign countries
  // Note: direct_passthrough means an unknown phrase (e.g. a bare Indian town/mandal/village/PIN);
  // it must NOT suppress location disambiguation.
  const hasKnownCategoryHit = Boolean(brainHit || umbrella || commodity || niche);
  const normalizedBareLoc = (!locationPart && !hasKnownCategoryHit) ? (normalizeLocation(categoryPart).value || categoryPart) : '';
  const targetLoc = input?.skipGeo ? '' : (disambigLocRaw || ((!norm.correctedLocation && (!hasKnownCategoryHit || /^\d{3,6}$/.test(categoryPart))) ? normalizedBareLoc : ''));
  const disambiguated = targetLoc.length >= 2
    ? await disambiguateLocation(targetLoc, effectiveCountry, { allowSlowNetwork: Boolean(locationPart) })
    : [];

  if (!mismatch && disambiguated.length > 0 && disambiguated[0].country && disambiguated[0].country !== activeCountry && isCountryEnabled(disambiguated[0].country)) {
    const topCc = disambiguated[0].country;
    const meta = COUNTRY_FLAGS[topCc] || { name: topCc, flag: '🌐' };
    mismatch = {
      detectedCountry: topCc,
      countryName: meta.name,
      flag: meta.flag,
      matchedPlace: disambiguated[0].name,
      matchedState: disambiguated[0].state || ''
    };
    effectiveCountry = topCc;
    if (!isDirectPassthrough) {
      brainHit = resolveQuerySync(categoryPart, effectiveCountry);
      umbrella = resolveUmbrella(categoryPart, effectiveCountry);
      subvectors = classification?.expansionMode === 'leaf'
        ? [categoryPart]
        : (brainHit?.subvectors?.length ? brainHit.subvectors : getSubvectorsForQuery(categoryPart, effectiveCountry));
      primaryLabel = brainHit?.label || umbrella?.label || umbrella?.key || commodity?.label || niche?.label || titleCaseFallback;
    }
  }

  if (disambiguated.length > 0) {
    const masterLabels = isMasterMode ? getCountryAdminLabels(effectiveCountry) : null;
    for (const d of disambiguated.slice(0, 8)) {
      const qHead = locationPart ? primaryLabel : 'Businesses';
      const dCountry = d.country || effectiveCountry;
      const dCountryName = COUNTRY_FLAGS[dCountry]?.name || dCountry;
      if (isMasterMode) {
        const hasDist = Boolean(d.district && d.district !== d.state);
        if (!hasDist && !d.state) continue;
        const targetAdmin = hasDist
          ? `${d.district}${d.state ? `, ${d.state}` : ''}`
          : d.state;
        const adminLbl = masterLabels ? (hasDist ? masterLabels.level2 : masterLabels.level1) : 'Territory';
        suggestions.push({
          type: hasDist ? 'district' : 'state',
          scope: hasDist ? 'district' : 'state',
          text: `${qHead} in ${targetAdmin}`,
          subtitle: d.name && d.name.toLowerCase() !== String(hasDist ? d.district : d.state).toLowerCase()
            ? `Includes ${d.name} · ${targetAdmin} · ${dCountryName}`
            : `${targetAdmin} · ${dCountryName}`,
          badge: d.badge || `${adminLbl} · ${dCountry}`,
          category: qHead,
          city: targetAdmin,
          parentCity: targetAdmin,
          district: d.district || '',
          state: d.state || '',
          country: dCountry,
          coordinates: { lat: d.lat, lng: d.lng },
          isDisambiguated: true,
          countryDisabled: Boolean(d.countryDisabled),
          autoSwitchCountry: Boolean(!d.countryDisabled && dCountry !== activeCountry),
          naics
        });
        continue;
      }
      const placeLabel = d.label || (d.state && !String(d.name).includes(d.state) ? `${d.name}, ${d.state}` : d.name);
      suggestions.push({
        type: 'location',
        text: `${qHead} in ${placeLabel}`,
        subtitle: `${placeLabel} · ${dCountryName}`,
        badge: d.badge || `${d.district || d.state} · ${dCountry}`,
        category: qHead,
        city: d.name,
        parentCity: d.parentCity || d.name,
        district: d.district || '',
        state: d.state || '',
        mandal: d.mandal || '',
        country: dCountry,
        coordinates: { lat: d.lat, lng: d.lng },
        isDisambiguated: true,
        countryDisabled: Boolean(d.countryDisabled),
        autoSwitchCountry: Boolean(!d.countryDisabled && dCountry !== activeCountry),
        naics
      });
    }
  }

  const locBase = String(locationPart || '').split(',')[0].trim().toLowerCase();
  const matchedPlace = SOVEREIGN_PLACES.find((p) =>
    p.country === effectiveCountry && p.name.toLowerCase() === locBase
  ) || SOVEREIGN_PLACES.find((p) => p.name.toLowerCase() === locBase);
  const masterLocationPromotion = (isMasterMode && locationPart)
    ? (suggestMasterLocations(locationPart, effectiveCountry, 1)[0] || null)
    : null;
  const fullDisplayLoc = isMasterMode
    ? (masterLocationPromotion?.displayName || '')
    : (matchedPlace
      ? (matchedPlace.state && !String(matchedPlace.label || '').includes(matchedPlace.state)
          ? `${matchedPlace.label}, ${matchedPlace.state}`
          : (matchedPlace.label || matchedPlace.name))
      : locationPart);
  const purePlaceMatch = !locationPart && (SOVEREIGN_PLACES.find((p) => p.name.toLowerCase() === String(categoryPart || '').toLowerCase()) || disambiguated.length > 0);
  const foreignPlaceMatched = Boolean(
    matchedPlace && matchedPlace.country !== activeCountry && !isCountryEnabled(matchedPlace.country)
  ) || Boolean(
    !mismatch && disambiguated.length > 0 && disambiguated[0]?.country && disambiguated[0].country !== activeCountry
  );
  const entityInfo = disambiguateEntity(categoryPart || cleanedQuery);
  const entityLabel = entityInfo.isIndividual ? 'Individual Practitioner' : 'Business Establishment';

  // 1. Direct matched parsed intent with full City + State + Country context (or District/State only in Master)
  if (!purePlaceMatch && !foreignPlaceMatched && suggestions.length < 4 && (!isMasterMode || !locationPart || Boolean(fullDisplayLoc))) {
    const directText = fullDisplayLoc ? `${primaryLabel} in ${fullDisplayLoc}` : primaryLabel;
    suggestions.push({
      type: locationPart ? (masterLocationPromotion?.scope || 'location') : 'intent',
      scope: masterLocationPromotion?.scope || undefined,
      text: directText,
      category: primaryLabel,
      city: isMasterMode ? fullDisplayLoc : (matchedPlace ? matchedPlace.name : (locationPart || '')),
      country: effectiveCountry,
      badge: isMasterMode && masterLocationPromotion
        ? masterLocationPromotion.badge
        : (matchedPlace
          ? `${matchedPlace.label} · ${matchedPlace.state}`
          : (isDirectPassthrough ? 'Direct Engine Search' : (COUNTRY_FLAGS[effectiveCountry]?.name || effectiveCountry))),
      subtitle: isMasterMode && masterLocationPromotion
        ? masterLocationPromotion.subtitle
        : (matchedPlace ? `${matchedPlace.label}, ${matchedPlace.state} · ${COUNTRY_FLAGS[effectiveCountry]?.name || effectiveCountry}` : undefined),
      mode: classification?.mode || 'niche',
      autoSwitchCountry: Boolean(mismatch),
      entityType: entityInfo.entityType,
      entityBadge: entityLabel,
      naics,
      subvectors: isDirectPassthrough ? [] : subvectors.slice(0, 4)
    });
  }

  // 2. Location gazetteer matches: strictly Districts & States when isMasterMode, Cities for Client
  const locLower = String(locationPart || cleanedQuery || '').toLowerCase();
  if (isMasterMode && locLower.length >= 2 && suggestions.length < 8) {
    const qHead = (locationPart && !purePlaceMatch) ? primaryLabel : 'Businesses';
    for (const adm of suggestMasterLocations(locLower, effectiveCountry, 6)) {
      const targetName = adm.displayName || adm.name;
      suggestions.push({
        type: adm.scope || 'district',
        scope: adm.scope || 'district',
        text: `${qHead} in ${targetName}`,
        subtitle: adm.subtitle,
        badge: adm.badge,
        category: qHead,
        city: targetName,
        state: adm.stateName || '',
        country: adm.country || effectiveCountry,
        autoSwitchCountry: (adm.country || effectiveCountry) !== activeCountry
      });
    }
  } else if (!isMasterMode && locLower.length >= 2 && suggestions.length < 8) {
    for (const place of SOVEREIGN_PLACES) {
      if (!isCountryEnabled(place.country) && place.country !== effectiveCountry && (!foreignPlaceMatched || disambiguated[0]?.country !== place.country)) {
        continue;
      }
      if (place.name.toLowerCase().startsWith(locLower) || place.state.toLowerCase().startsWith(locLower) || place.label.toLowerCase().includes(locLower)) {
        const qHead = (locationPart && !purePlaceMatch) ? primaryLabel : 'Businesses';
        suggestions.push({
          type: 'location',
          text: `${qHead} in ${place.label}, ${place.state}`,
          subtitle: `${place.label}, ${place.state} · ${COUNTRY_FLAGS[place.country]?.name || place.country} (${place.district})`,
          badge: `${place.state} · ${place.country}`,
          category: qHead,
          city: place.name,
          country: place.country,
          autoSwitchCountry: place.country !== activeCountry
        });
      }
    }
  }

  // 3. Localized Subcategories with full location context (skip for bare cities, direct pass-through, or explicit leaf queries)
  if (!purePlaceMatch && !isDirectPassthrough && classification?.expansionMode !== 'leaf' && suggestions.length < 8) {
    for (const sub of subvectors.slice(0, 5)) {
      if (sub.toLowerCase() !== primaryLabel.toLowerCase()) {
        const countryName = COUNTRY_FLAGS[effectiveCountry]?.name || effectiveCountry;
        suggestions.push({
          type: 'subvector',
          text: fullDisplayLoc ? `${sub} in ${fullDisplayLoc}` : sub,
          subtitle: matchedPlace ? `${matchedPlace.label || matchedPlace.name}, ${matchedPlace.state} · ${countryName}` : (fullDisplayLoc ? `${fullDisplayLoc} · ${countryName}` : undefined),
          category: sub,
          city: matchedPlace ? matchedPlace.name : (locationPart || ''),
          country: effectiveCountry,
          badge: 'Sub-category',
          naics
        });
      }
    }
  }

  // 4. Attach instant lead cache count and ensure complete State & Country transparency
  for (const s of suggestions) {
    const sCountry = s.country || effectiveCountry;
    const countryName = COUNTRY_FLAGS[sCountry]?.name || sCountry;

    if (!s.subtitle && s.city) {
      const sCityBase = String(s.city || '').split(',')[0].trim().toLowerCase();
      const p = SOVEREIGN_PLACES.find((sp) => sp.country === sCountry && sp.name.toLowerCase() === sCityBase)
        || SOVEREIGN_PLACES.find((sp) => sp.name.toLowerCase() === sCityBase);
      if (p) {
        s.subtitle = `${p.label || p.name}, ${p.state} · ${countryName}${p.district ? ` (${p.district})` : ''}`;
      } else {
        s.subtitle = `${s.city} · ${countryName}`;
      }
    }

    try {
      const searchTargetCity = s.parentCity || s.city || locationPart;
      const searchTargetQuery = s.category || primaryLabel;
      const cached = store.findExistingLeadsForSearch({
        city: searchTargetCity,
        query: searchTargetQuery,
        umbrellaKey: umbrella?.key || '',
        country: sCountry
      });
      if (Array.isArray(cached) && cached.length > 0) {
        s.cachedLeadCount = cached.length;
        s.badge = `⚡ Instant (${cached.length.toLocaleString()} Leads)`;
        s.isInstantCache = true;
      }
    } catch (_) { }
  }

  const uniqueSuggestions = [];
  const seenSugText = new Set();
  for (const item of suggestions) {
    const k = String(item?.text || '').trim().toLowerCase();
    if (!k || seenSugText.has(k)) continue;
    seenSugText.add(k);
    uniqueSuggestions.push(item);
    if (uniqueSuggestions.length >= 12) break;
  }

  return {
    query: cleanedQuery,
    parsedCategory: primaryLabel,
    parsedCity: locationPart,
    entityType: entityInfo.entityType,
    entityBadge: entityLabel,
    directives,
    detectedCountryMismatch: mismatch,
    category: { label: primaryLabel, naics, subvectors },
    suggestions: uniqueSuggestions,
    latencyMs: Date.now() - t0
  };
}

module.exports = {
  extractPowerDirectives,
  detectCountryMismatch,
  suggest
};
