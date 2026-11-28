'use strict';

/**
 * server/src/services/addressParser.js
 * Multi-Country Structured Address Parser across IN, US, GB, AU, AE.
 * Extracts streetToken, area/locality, city, state/emirate/county, postalCode, and country
 * without stamping Search Zone metadata into city or locality.
 */

const US_STATES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
  'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
  'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC'
]);
const US_STATE_NAMES = {
  texas: 'TX', california: 'CA', florida: 'FL', 'new york': 'NY', illinois: 'IL', georgia: 'GA',
  washington: 'WA', arizona: 'AZ', colorado: 'CO', massachusetts: 'MA', oklahoma: 'OK', louisiana: 'LA',
  'new mexico': 'NM', arkansas: 'AR'
};

const IN_STATES = [
  'Andhra Pradesh', 'Telangana', 'Maharashtra', 'Karnataka', 'Tamil Nadu', 'Delhi', 'Gujarat',
  'Rajasthan', 'Uttar Pradesh', 'West Bengal', 'Kerala', 'Madhya Pradesh', 'Punjab', 'Haryana',
  'Bihar', 'Odisha', 'Assam', 'Jharkhand', 'Chhattisgarh', 'Uttarakhand', 'Goa', 'Chandigarh'
];

const GUNTUR_LOCALITIES = {
  'brodipet': { name: 'Brodipet', pin: '522002' },
  'arundelpet': { name: 'Arundelpet', pin: '522002' },
  'arundalpet': { name: 'Arundelpet', pin: '522002' },
  'gorantla': { name: 'Gorantla', pin: '522034' },
  'koritepadu': { name: 'Koritepadu', pin: '522007' },
  'old guntur': { name: 'Old Guntur', pin: '522001' },
  'kothapet': { name: 'Kothapet', pin: '522001' },
  'main road': { name: 'Main Road', pin: '522001' },
  'sangadigunta': { name: 'Sangadigunta', pin: '522003' },
  'lalapet': { name: 'Lalapet', pin: '522003' },
  'at agraharam': { name: 'At Agraharam', pin: '522004' },
  'ananda theertha agraharam': { name: 'At Agraharam', pin: '522004' },
  'nallapadu': { name: 'Nallapadu', pin: '522005' },
  'krishna nagar': { name: 'Krishna Nagar', pin: '522006' },
  'pattabhipuram': { name: 'Pattabhipuram', pin: '522006' },
  'gujjanagundla': { name: 'Gujjanagundla', pin: '522006' },
  'vidya nagar': { name: 'Vidya Nagar', pin: '522006' },
  'vidyanagar': { name: 'Vidya Nagar', pin: '522006' },
  'syamala nagar': { name: 'Syamala Nagar', pin: '522006' },
  'auto nagar': { name: 'Auto Nagar', pin: '522006' },
  'autonagar': { name: 'Auto Nagar', pin: '522006' },
  'amaravathi road': { name: 'Amaravathi Road', pin: '522007' },
  'amaravati road': { name: 'Amaravathi Road', pin: '522007' },
  'chandramouli nagar': { name: 'Chandramouli Nagar', pin: '522007' },
  'brindavan gardens': { name: 'Brindavan Gardens', pin: '522006' },
  'naaz centre': { name: 'Naaz Centre', pin: '522001' },
  'naaz center': { name: 'Naaz Centre', pin: '522001' },
  'chuttugunta': { name: 'Chuttugunta', pin: '522004' },
  'nallacheruvu': { name: 'Nallacheruvu', pin: '522004' },
  'hanuman nagar': { name: 'Hanuman Nagar', pin: '522006' },
  'lakshmipuram': { name: 'Lakshmipuram', pin: '522007' },
  'laxmipuram': { name: 'Lakshmipuram', pin: '522007' },
  'gujjannaguntla': { name: 'Gujjanagundla', pin: '522006' },
  'gujjanagunta': { name: 'Gujjanagundla', pin: '522006' },
  'kotha peta': { name: 'Kothapet', pin: '522001' },
  'kothapeta': { name: 'Kothapet', pin: '522001' },
  'nagarampalem': { name: 'Nagarampalem', pin: '522004' },
  'donka road': { name: 'Donka Road', pin: '522007' },
  'bharath peta': { name: 'Bharath Peta', pin: '522002' },
  'bharathpet': { name: 'Bharath Peta', pin: '522002' },
  'panduranga nagar': { name: 'Panduranga Nagar', pin: '522007' },
  'guntur bazar': { name: 'Guntur Bazar', pin: '522001' },
  'takkellapadu': { name: 'Takkellapadu', pin: '522509' },
  'nagaral': { name: 'Nagaral', pin: '522001' },
  'rajendra nagar': { name: 'Rajendra Nagar', pin: '522006' },
  'ring road': { name: 'Ring Road', pin: '522007' },
  'inner ring road': { name: 'Inner Ring Road', pin: '522034' },
  'svn colony': { name: 'SVN Colony', pin: '522006' },
  'stambalagaruvu': { name: 'Stambalagaruvu', pin: '522006' },
  'kanna vari thota': { name: 'Kanna Vari Thota', pin: '522004' },
  'pedakakani': { name: 'Pedakakani', pin: '522509' },
  'namburu': { name: 'Namburu', pin: '522508' },
  'mangalagiri': { name: 'Mangalagiri', pin: '522503' },
  'perecherla': { name: 'Perecherla', pin: '522009' }
};

const IN_CITY_STATE_MAP = {
  guntur: 'Andhra Pradesh', vijayawada: 'Andhra Pradesh', visakhapatnam: 'Andhra Pradesh', vizag: 'Andhra Pradesh',
  tirupati: 'Andhra Pradesh', nellore: 'Andhra Pradesh', kakinada: 'Andhra Pradesh', rajahmundry: 'Andhra Pradesh',
  kurnool: 'Andhra Pradesh', kadapa: 'Andhra Pradesh', anantapur: 'Andhra Pradesh', ongole: 'Andhra Pradesh',
  eluru: 'Andhra Pradesh', machilipatnam: 'Andhra Pradesh', vizianagaram: 'Andhra Pradesh', tenali: 'Andhra Pradesh',
  hyderabad: 'Telangana', secunderabad: 'Telangana', warangal: 'Telangana', karimnagar: 'Telangana', nizamabad: 'Telangana',
  bangalore: 'Karnataka', bengaluru: 'Karnataka', mysore: 'Karnataka', mysuru: 'Karnataka', mangalore: 'Karnataka',
  chennai: 'Tamil Nadu', coimbatore: 'Tamil Nadu', madurai: 'Tamil Nadu', salem: 'Tamil Nadu', trichy: 'Tamil Nadu',
  mumbai: 'Maharashtra', pune: 'Maharashtra', nagpur: 'Maharashtra', nashik: 'Maharashtra', thane: 'Maharashtra',
  delhi: 'Delhi', 'new delhi': 'Delhi', noida: 'Uttar Pradesh', ghaziabad: 'Uttar Pradesh', gurgaon: 'Haryana', gurugram: 'Haryana',
  ahmedabad: 'Gujarat', surat: 'Gujarat', vadodara: 'Gujarat', rajkot: 'Gujarat',
  kolkata: 'West Bengal', howrah: 'West Bengal', jaipur: 'Rajasthan', jodhpur: 'Rajasthan', udaipur: 'Rajasthan',
  lucknow: 'Uttar Pradesh', kanpur: 'Uttar Pradesh', varanasi: 'Uttar Pradesh', agra: 'Uttar Pradesh',
  kochi: 'Kerala', cochin: 'Kerala', thiruvananthapuram: 'Kerala', bhopal: 'Madhya Pradesh', indore: 'Madhya Pradesh',
  patna: 'Bihar', bhubaneswar: 'Odisha', chandigarh: 'Chandigarh'
};

const US_CITY_STATE_MAP = {
  austin: 'TX', dallas: 'TX', houston: 'TX', 'san antonio': 'TX', 'fort worth': 'TX',
  'los angeles': 'CA', 'san francisco': 'CA', 'san diego': 'CA', 'san jose': 'CA', sacramento: 'CA',
  miami: 'FL', orlando: 'FL', tampa: 'FL', jacksonville: 'FL', chicago: 'IL',
  'new york': 'NY', brooklyn: 'NY', queens: 'NY', manhattan: 'NY', seattle: 'WA', atlanta: 'GA',
  denver: 'CO', phoenix: 'AZ', boston: 'MA', philadelphia: 'PA', nashville: 'TN', charlotte: 'NC'
};

const AU_CITY_STATE_MAP = {
  sydney: 'NSW', newcastle: 'NSW', melbourne: 'VIC', geelong: 'VIC',
  brisbane: 'QLD', 'gold coast': 'QLD', perth: 'WA', adelaide: 'SA', hobart: 'TAS', canberra: 'ACT', darwin: 'NT'
};

const AE_CITY_STATE_MAP = {
  dubai: 'Dubai', 'abu dhabi': 'Abu Dhabi', sharjah: 'Sharjah', ajman: 'Ajman',
  'ras al khaimah': 'Ras Al Khaimah', fujairah: 'Fujairah', 'umm al quwain': 'Umm Al Quwain'
};

const AU_STATES = new Set(['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT']);
const AU_STATE_NAMES = {
  nsw: 'NSW', 'new south wales': 'NSW',
  vic: 'VIC', victoria: 'VIC',
  qld: 'QLD', queensland: 'QLD',
  wa: 'WA', 'western australia': 'WA',
  sa: 'SA', 'south australia': 'SA',
  tas: 'TAS', tasmania: 'TAS',
  act: 'ACT', 'australian capital territory': 'ACT',
  nt: 'NT', 'northern territory': 'NT'
};
const AE_EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Fujairah', 'Umm Al Quwain'];

function extractStreetToken(rawAddress = '') {
  const m = String(rawAddress || '').match(/\b(\d{1,6})\s+([a-z0-9]{3,})/i);
  return m ? `${m[1]} ${m[2].toLowerCase()}` : '';
}

function parseAddress(rawAddress = '', countryCode = 'IN', fallbackCity = '') {
  const addr = String(rawAddress || '').replace(/\s+/g, ' ').trim();
  const cc = String(countryCode || 'IN').toUpperCase();
  const out = {
    area: '',
    city: '',
    state: '',
    postalCode: '',
    country: cc,
    streetToken: extractStreetToken(addr)
  };
  if (!addr) {
    out.city = String(fallbackCity || '').trim();
    return out;
  }

  const parts = addr.split(',').map((s) => s.trim()).filter(Boolean);

  if (cc === 'US' || cc === 'CA') {
    const zipMatch = addr.match(/\b(\d{5})(?:-\d{4})?\b/) || addr.match(/\b([A-Z]\d[A-Z]\s?\d[A-Z]\d)\b/i);
    if (zipMatch) out.postalCode = zipMatch[1].toUpperCase();
    for (let i = parts.length - 1; i >= 0; i--) {
      const seg = parts[i].replace(/\b\d{5}(?:-\d{4})?\b/g, '').trim();
      if (/^(?:usa|united states|us|canada|ca)$/i.test(seg)) continue;
      const stCode = seg.toUpperCase();
      if (US_STATES.has(stCode)) { out.state = stCode; continue; }
      const stFull = US_STATE_NAMES[seg.toLowerCase()];
      if (stFull) { out.state = stFull; continue; }
      const combo = seg.match(/^(.+?)\s+([A-Z]{2})$/);
      if (combo && US_STATES.has(combo[2])) {
        out.state = combo[2];
        if (!out.city) out.city = combo[1].trim();
        continue;
      }
      if (!out.city && seg && !/^\d/.test(seg) && seg.length <= 40) {
        out.city = seg;
      } else if (out.city && !out.area && i > 0 && !/^\d/.test(seg) && seg.length <= 40) {
        out.area = seg;
      }
    }
    if (parts.length === 1 && fallbackCity && parts[0].toLowerCase() !== fallbackCity.toLowerCase()) {
      out.city = fallbackCity;
      out.area = parts[0];
    } else if (!out.city && fallbackCity) {
      out.city = fallbackCity;
    }
    const usCityKey = String(out.city || fallbackCity || '').toLowerCase().trim();
    if (!out.state && US_CITY_STATE_MAP[usCityKey]) {
      out.state = US_CITY_STATE_MAP[usCityKey];
    }
    return out;
  }

  if (cc === 'IN') {
    const pin = addr.match(/\b([1-8]\d{5})\b/);
    if (pin) out.postalCode = pin[1];
    for (const st of IN_STATES) {
      if (new RegExp(`\\b${st}\\b`, 'i').test(addr)) { out.state = st; break; }
    }
    const cleanParts = [];
    for (const p of parts) {
      const cleaned = p.replace(/\b[1-8]\d{5}\b/g, '').replace(/\bIndia\b/gi, '').trim();
      if (!cleaned || IN_STATES.some((s) => s.toLowerCase() === cleaned.toLowerCase())) continue;
      if (cleanParts.length === 0 || cleanParts[cleanParts.length - 1].toLowerCase() !== cleaned.toLowerCase()) {
        cleanParts.push(cleaned);
      }
    }
    if (cleanParts.length >= 2) {
      out.city = cleanParts[cleanParts.length - 1];
      out.area = cleanParts[cleanParts.length - 2];
    } else if (cleanParts.length === 1) {
      if (fallbackCity && cleanParts[0].toLowerCase() !== fallbackCity.toLowerCase()) {
        out.city = fallbackCity;
        out.area = cleanParts[0];
      } else {
        out.city = cleanParts[0];
      }
    }
    if (!out.city && fallbackCity) out.city = fallbackCity;

    const addrLower = addr.toLowerCase();
    let matchedLocality = null;
    for (const [k, locMeta] of Object.entries(GUNTUR_LOCALITIES)) {
      if (new RegExp(`\\b${k}\\b`, 'i').test(addrLower)) {
        matchedLocality = locMeta;
        break;
      }
    }
    if (matchedLocality) {
      out.area = matchedLocality.name;
      if (!out.postalCode) out.postalCode = matchedLocality.pin;
    }

    const cityKey = String(out.city || fallbackCity || '').toLowerCase().trim();
    const fbKey = String(fallbackCity || '').toLowerCase().trim();
    if (GUNTUR_LOCALITIES[cityKey] && (!fallbackCity || /guntur/i.test(fallbackCity))) {
      out.area = GUNTUR_LOCALITIES[cityKey].name;
      out.city = 'Guntur';
      if (!out.postalCode) out.postalCode = GUNTUR_LOCALITIES[cityKey].pin;
    }
    if (!out.postalCode && (cityKey === 'guntur' || fbKey === 'guntur')) {
      out.postalCode = '522001';
    }
    if (!out.state) {
      out.state = IN_CITY_STATE_MAP[cityKey] || IN_CITY_STATE_MAP[fbKey] || '';
    }
    return out;
  }

  if (cc === 'GB') {
    const ukPost = addr.match(/\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b/i);
    if (ukPost) {
      const compact = ukPost[1].toUpperCase().replace(/\s+/g, '');
      out.postalCode = compact.length > 4 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact;
    }
    const cleanParts = parts
      .map((p) => p.replace(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi, '').replace(/\b(?:UK|United Kingdom|England|Scotland|Wales)\b/gi, '').replace(/\blondon\s+colony\b/gi, 'London').trim())
      .filter(Boolean);
    if (cleanParts.length >= 2) {
      out.city = cleanParts[cleanParts.length - 1];
      out.area = cleanParts[cleanParts.length - 2];
    } else if (cleanParts.length === 1) {
      if (fallbackCity && cleanParts[0].toLowerCase() !== fallbackCity.toLowerCase()) {
        out.city = fallbackCity;
        out.area = cleanParts[0];
      } else {
        out.city = cleanParts[0];
      }
    }
    if (/\b(?:london\s+colony|greater\s+london)\b/i.test(out.city)) out.city = 'London';
    if (!out.city && /\blondon\b/i.test(addr)) out.city = 'London';
    if (!out.city && fallbackCity) out.city = /\blondon\s+colony\b/i.test(fallbackCity) ? 'London' : fallbackCity;
    if (/\bscotland\b/i.test(addr)) out.state = 'Scotland';
    else if (/\bwales\b/i.test(addr)) out.state = 'Wales';
    else if (/\blondon\b/i.test(addr) || /^london$/i.test(out.city)) out.state = 'Greater London';
    else out.state = 'England';
    return out;
  }

  if (cc === 'AU') {
    const m = addr.match(/\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\s+(\d{4})\b/i);
    if (m) {
      out.state = m[1].toUpperCase();
      out.postalCode = m[2];
    } else {
      const pc = addr.match(/\b(\d{4})\b/);
      if (pc) out.postalCode = pc[1];
    }
    const cleanParts = parts
      .map((p) => p.replace(/\b(?:NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\b/gi, '').replace(/\b\d{4}\b/g, '').replace(/\bAustralia\b/gi, '').trim())
      .filter(Boolean);
    if (cleanParts.length >= 2) {
      out.city = cleanParts[cleanParts.length - 1];
      out.area = cleanParts[cleanParts.length - 2];
    } else if (cleanParts.length === 1) {
      if (fallbackCity && cleanParts[0].toLowerCase() !== fallbackCity.toLowerCase()) {
        out.city = fallbackCity;
        out.area = cleanParts[0];
      } else {
        out.city = cleanParts[0];
      }
    }
    if (!out.city && fallbackCity) out.city = fallbackCity;
    const auCityKey = String(out.city || fallbackCity || '').toLowerCase().trim();
    if (!out.state && AU_CITY_STATE_MAP[auCityKey]) {
      out.state = AU_CITY_STATE_MAP[auCityKey];
    }
    return out;
  }

  if (cc === 'AE') {
    for (const em of AE_EMIRATES) {
      if (new RegExp(`\\b${em}\\b`, 'i').test(addr)) { out.state = em; break; }
    }
    const cleanParts = parts
      .map((p) => p.replace(/\b(?:UAE|United Arab Emirates)\b/gi, '').trim())
      .filter(Boolean);
    if (cleanParts.length >= 2) {
      out.city = out.state || cleanParts[cleanParts.length - 1];
      out.area = cleanParts[cleanParts.length - 2];
    } else if (cleanParts.length === 1) {
      if (fallbackCity && cleanParts[0].toLowerCase() !== fallbackCity.toLowerCase()) {
        out.city = fallbackCity;
        out.area = cleanParts[0];
      } else {
        out.city = out.state || cleanParts[0];
      }
    }
    if (!out.city && fallbackCity) out.city = fallbackCity;
    const aeCityKey = String(out.city || fallbackCity || '').toLowerCase().trim();
    if (!out.state && AE_CITY_STATE_MAP[aeCityKey]) {
      out.state = AE_CITY_STATE_MAP[aeCityKey];
    }
    return out;
  }

  // Generic postal code & city extraction for any of the 195+ countries
  if (!out.postalCode) {
    const pcMatch = addr.match(/\b([A-Z\d]{2,4}[-\s]?[A-Z\d]{2,4})\b/i) || addr.match(/\b(\d{4,6})\b/);
    if (pcMatch) out.postalCode = pcMatch[1];
  }
  if (!out.city && parts.length >= 2) {
    out.city = parts[parts.length - 1].replace(/^[,\s-]+|[,\s-]+$/g, '');
    out.area = parts[parts.length - 2].replace(/^[,\s-]+|[,\s-]+$/g, '');
  }

  if (!out.city && fallbackCity) out.city = fallbackCity;
  return out;
}

function getKnownLocalityAndPin(rawText = '', cityName = '') {
  const t = String(rawText || '').toLowerCase();
  if (/guntur/i.test(cityName) || /guntur/i.test(t)) {
    for (const [k, meta] of Object.entries(GUNTUR_LOCALITIES)) {
      if (new RegExp(`\\b${k}\\b`, 'i').test(t)) return meta;
    }
  }
  return null;
}

module.exports = {
  US_STATES,
  US_STATE_NAMES,
  AU_STATES,
  AU_STATE_NAMES,
  GUNTUR_LOCALITIES,
  IN_CITY_STATE_MAP,
  US_CITY_STATE_MAP,
  AU_CITY_STATE_MAP,
  AE_CITY_STATE_MAP,
  extractStreetToken,
  parseAddress,
  getKnownLocalityAndPin
};
