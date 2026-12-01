/**
 * phoneClassify.js
 * Universal sovereign phone classification facade.
 * Strictly <= 250 lines.
 */

import { safeStr } from '../v2/utils/safeTypes.js';
import { parseAdaptivePhone, candidatesFrom, isObviousSequence, isCoordinateLikePhone, INDIAN_MOBILE_RE, PHONE_LIKE } from './phoneBase.js';
import { parseIndianPhone, isIndianMobile, isIndianLandline } from './phoneIndia.js';

export { parseAdaptivePhone, parseIndianPhone, isIndianMobile, isIndianLandline, candidatesFrom, isObviousSequence, isCoordinateLikePhone, INDIAN_MOBILE_RE, PHONE_LIKE };

export function getDisplayPhone(vendor) {
  if (!vendor) return null;
  if (typeof vendor !== 'object') {
    const s = safeStr(vendor);
    return s && !s.toLowerCase().includes('requires') && !isCoordinateLikePhone(s) ? s : null;
  }
  const mob = safeStr(vendor.mobilePhone);
  if (mob && !mob.toLowerCase().includes('requires') && !isCoordinateLikePhone(mob)) return mob;
  const ph = safeStr(vendor.phone);
  if (ph && !ph.toLowerCase().includes('requires') && !isCoordinateLikePhone(ph)) return ph;
  const land = safeStr(vendor.landlinePhone);
  if (land && !land.toLowerCase().includes('requires') && !isCoordinateLikePhone(land)) return land;

  if (Array.isArray(vendor.phones) && vendor.phones.length > 0) {
    for (const p of vendor.phones) {
      const val = safeStr(typeof p === 'string' ? p : p?.displayPhone || p?.e164 || p?.national || p?.raw);
      if (val && !val.toLowerCase().includes('requires') && !isCoordinateLikePhone(val)) return val;
    }
  }
  const wa = safeStr(vendor.whatsapp);
  if (wa && !wa.toLowerCase().includes('requires') && !isCoordinateLikePhone(wa)) return wa;
  const pri = safeStr(vendor.phone_primary);
  if (pri && !pri.toLowerCase().includes('requires') && !isCoordinateLikePhone(pri)) return pri;
  return null;
}

const KNOWN_MARKET_CITIES = [
  { re: /\b(london|manchester|birmingham|leeds|edinburgh|glasgow|bristol|liverpool)\b/i, cc: 'GB' },
  { re: /\b(dallas|austin|houston|new york|chicago|miami|los angeles|san francisco|atlanta|seattle)\b/i, cc: 'US' },
  { re: /\b(sydney|melbourne|brisbane|perth|adelaide|canberra|parramatta|gold coast)\b/i, cc: 'AU' },
  { re: /\b(dubai|abu dhabi|sharjah|ajman)\b/i, cc: 'AE' }
];

export function resolveLeadCountry(vendor, activeCountry = 'IN') {
  const vCc = safeStr(vendor?.country || vendor?.countryCode).toUpperCase();
  const aCc = safeStr(activeCountry || 'IN').toUpperCase();
  const locText = `${safeStr(vendor?.city)} ${safeStr(vendor?.address)}`;
  for (const m of KNOWN_MARKET_CITIES) {
    if (m.re.test(locText)) return m.cc;
  }
  return vCc || aCc || 'IN';
}

export function getAllDisplayPhones(vendor, defaultCountry = 'IN') {
  if (!vendor) return { mobile: null, landline: null, primary: null, all: [] };
  const hint = resolveLeadCountry(vendor, defaultCountry);
  const rawList = [
    vendor.mobilePhone,
    vendor.landlinePhone,
    vendor.phone,
    ...(Array.isArray(vendor.phones) ? vendor.phones : []),
    vendor.phone_primary
  ].filter(Boolean);

  let mobile = null;
  let landline = null;
  const all = [];
  const seenDigits = new Set();

  for (const raw of rawList) {
    const parsed = hint === 'IN'
      ? parseIndianPhone(raw)
      : parseAdaptivePhone(raw, hint);
    if (!parsed) continue;

    const digits = safeStr(parsed.e164 || parsed.national).replace(/\D/g, '');
    const subscriberKey = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!subscriberKey || seenDigits.has(subscriberKey)) continue;
    seenDigits.add(subscriberKey);

    all.push(parsed);
    if (parsed.isMobile && !mobile) {
      mobile = parsed;
    } else if (parsed.isLandline && !landline) {
      landline = parsed;
    }
  }

  const primary = mobile || landline || all[0] || null;
  return { mobile, landline, primary, all };
}

export function formatLeadPhone(phoneVal, countryHint = 'IN') {
  if (!phoneVal) return null;
  const cc = safeStr(countryHint || 'IN').toUpperCase();
  if (cc === 'IN') {
    const parsed = parseIndianPhone(phoneVal);
    if (parsed) return parsed;
  }
  return parseAdaptivePhone(phoneVal, cc);
}

export function isMobilePhone(phoneStr, countryHint = 'IN') {
  if (!phoneStr) return false;
  const resolved = formatLeadPhone(phoneStr, countryHint);
  if (resolved) return Boolean(resolved.isMobile);
  const text = safeStr(phoneStr);
  if (text.startsWith('0') || text.startsWith('+910')) return false;
  return false;
}

export function whatsappNumber(phoneStr, countryHint = 'IN') {
  if (!phoneStr) return '';
  const resolved = formatLeadPhone(phoneStr, countryHint);
  if (resolved && resolved.isMobile) {
    if (resolved.whatsappUrl) return resolved.whatsappUrl.replace(/^https:\/\/wa\.me\//, '');
    return safeStr(resolved.e164).replace(/\D/g, '');
  }
  return '';
}

export function classifyPhone(phoneStr, countryHint = null) {
  const safePhoneStr = safeStr(phoneStr);
  if (!safePhoneStr || safePhoneStr.toLowerCase().includes('requires') || isCoordinateLikePhone(safePhoneStr)) {
    return { type: 'none', phoneType: 'none', raw: '', digits: '', display: 'No contact', isMobile: false, isLandline: false, hasWhatsapp: false };
  }
  const resolved = formatLeadPhone(phoneStr, countryHint || 'IN');
  if (resolved) {
    const isMobile = Boolean(resolved.isMobile);
    const digits = resolved.e164 ? safeStr(resolved.e164).replace(/\D/g, '') : safePhoneStr.replace(/\D/g, '');
    return {
      type: isMobile ? 'mobile' : 'landline',
      phoneType: isMobile ? 'mobile' : 'landline',
      isMobile,
      isLandline: !isMobile,
      hasWhatsapp: isMobile,
      raw: safePhoneStr,
      digits,
      display: resolved.display || safePhoneStr,
      callUrl: resolved.callUrl || `tel:${digits || safePhoneStr}`,
      whatsappUrl: isMobile
        ? (name, city, category, rating) => {
            const text = `Hi ${safeStr(name) || 'there'}, I found your ${safeStr(category) || 'business'} listing${city ? ` in ${safeStr(city)}` : ''}${rating ? ` (${rating}★)` : ''} and wanted to connect.`;
            return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
          }
        : undefined
    };
  }
  return {
    type: 'landline',
    phoneType: 'landline',
    isMobile: false,
    isLandline: true,
    hasWhatsapp: false,
    raw: safePhoneStr,
    digits: safePhoneStr.replace(/\D/g, ''),
    display: safePhoneStr,
    callUrl: `tel:${safePhoneStr}`
  };
}
