'use strict';

/**
 * server/src/engines/phoneUtils.js
 * Shared sovereign phone normalization & text extraction helper.
 * Correctly distinguishes Indian 0-prefixed 11-digit mobiles (072074 86771 -> +91 72074 86771)
 * from true STD city landlines (040, 080 2..., 0863, 084552..., etc.).
 */

const { parsePhoneNumber } = require('libphonenumber-js/max');

const BLACKLISTED_PHONES = new Set([
  '7326059369', '6393138454', '9938012595', '9967462575',
  '8124222266', '8888888888', '9999999999', '1141444444',
  '9925252525', '1800200000', '1800102030'
]);

const KNOWN_IN_STD_RE = /^(?:84552|84542|84582|841[4-8]2|8632|864[2-9]|8662|86722|87422|88122|8912)/;

function formatInMobile(d10) {
  return `+91 ${d10.slice(0, 5)} ${d10.slice(5)}`;
}

const PHANTOM_VANITY_SUFFIX_RE = /7384397$/; // T9 keypad encoding of "reviews" (r-e-v-i-e-w-s)

function isDummyPhoneDigits(digits, { isLandline = false } = {}) {
  const d = String(digits || '').replace(/\D/g, '');
  if (!d || d.length < 7) return true;
  if (PHANTOM_VANITY_SUFFIX_RE.test(d)) return true;
  if (/0{5,}/.test(d)) return true;
  const last10 = d.slice(-10);

  // 1. A wholly repeated number is always synthetic.
  if (/^(\d)\1{9}$/.test(last10)) return true;

  // 2. Landlines may legally repeat digits (e.g. 044 2222 2222). Only reject
  //    sequential patterns, 5+ zeros, T9 vanity noise, or invalid STD code prefixes.
  if (isLandline) {
    if (/^0[6-9]\d{8,9}$/.test(d) && !/^0(?:79|80|81|82|83|84|85|86|87|88|89)/.test(d)) return true;
    return ['1234567890', '0123456789', '9876543210', '0987654321', '1234512345', '5432154321'].includes(last10);
  }

  // 3. A plausible Indian STD landline (0 + valid area code 01x..08x + subscriber starting 2-6).
  if (/^0(?:1[1-9]|2\d|3\d|4\d|5\d|7[1-9]|8\d)\d{7,8}$/.test(d)) return false;

  // 4. Any run of >= 5 consecutive identical digits on a mobile-style number.
  if (/(\d)\1{4,}/.test(d)) return true;

  // 5. Frequency check: >= 7 identical digits in last 10, or >= 6 if 4-digit run exists
  if (last10.length === 10) {
    const freq = {};
    for (const ch of last10) freq[ch] = (freq[ch] || 0) + 1;
    const maxFreq = Math.max(...Object.values(freq));
    if (maxFreq >= 7) return true;
    if (maxFreq >= 6 && /(\d)\1{3,}/.test(last10)) return true;
    if (['1234567890', '0123456789', '9876543210', '0987654321', '1234512345', '5432154321'].includes(last10)) return true;
  }
  return false;
}

function isTollFreeNumber(rawOrDigits) {
  const str = String(rawOrDigits || '').trim().replace(/[\s()-]/g, '');
  const digits = str.replace(/\D/g, '');
  return /^(?:\+?91|0)?1800\d*/i.test(digits) ||
         /^(?:\+?91|0)?1860\d*/i.test(digits) ||
         /^(?:\+?91|0)?140\d*/i.test(digits) ||
         /^0?1800/i.test(str) ||
         /^1860/i.test(str) ||
         /\b1800\s*\d{3,}/i.test(str);
}

function isCoordinateLikePhone(raw) {
  const value = String(raw || '').trim();
  const match = value.match(/^([+-]?\d{1,3}\.\d+)[\s,;|/]+([+-]?\d{1,3}\.\d+)(?:[\s,;|/]+([+-]?\d{1,6}(?:\.\d+)?))?$/);
  if (!match) return false;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

const JD_VIRTUAL_P4 = new Set([
  '8401', '7383', '8460', '8128', '9035', '8197', '9731', '9606',
  '9054', '7041', '9972', '9724', '7411', '8511', '8105', '8123',
  '8488', '8792', '8904', '8732', '7947', '7942', '6353'
]);

function isVirtualProxyInPhone(digits = '') {
  const d = String(digits || '').replace(/\D/g, '');
  const d10 = d.length === 12 && d.startsWith('91') ? d.slice(2) : (d.length === 11 && d.startsWith('0') ? d.slice(1) : d);
  if (d10.length === 10) {
    if (JD_VIRTUAL_P4.has(d10.slice(0, 4))) return true;
  }
  if (/^0?(?:7947|7942|7949|8460|8128|8047)/.test(d)) return true;
  return false;
}

function parsePhoneDetails(rawPhone, countryCode = 'IN') {
  const empty = { primary: '', mobile: '', landline: '', isMobile: false, isLandline: false, mobileVerified: 'No', whatsappLink: '' };
  if (!rawPhone) return empty;
  const raw = String(rawPhone).trim();
  if (!raw || /requires|obfuscated/i.test(raw) || isCoordinateLikePhone(raw)) return empty;
  // Never pass strings containing alphabetic words (e.g. "197 reviews") into libphonenumber T9 vanity decoder
  const strippedTel = raw.replace(/^tel:\s*/i, '').replace(/\b(?:ext\.?|x)\s*\d+\s*$/i, '').trim();
  if (/[a-zA-Z]/.test(strippedTel)) return empty;

  const cc = String(countryCode || 'IN').toUpperCase();
  const rawDigits = raw.replace(/\D/g, '');
  const rawLast10 = rawDigits.slice(-10);
  if (BLACKLISTED_PHONES.has(rawLast10) || isDummyPhoneDigits(rawDigits)) return empty;

  const isTollFree = isTollFreeNumber(raw);
  if (isTollFree) {
    return {
      primary: raw,
      mobile: '',
      landline: raw,
      isMobile: false,
      isLandline: true,
      mobileVerified: 'No',
      whatsappLink: ''
    };
  }

  if (cc === 'IN' && isVirtualProxyInPhone(rawDigits)) {
    const d10 = rawDigits.slice(-10);
    const formatted = d10.length === 10 ? formatInMobile(d10) : raw;
    return {
      primary: formatted,
      mobile: '',
      landline: formatted,
      isMobile: false,
      isLandline: true,
      isVirtualProxy: true,
      mobileVerified: 'Proxy',
      whatsappLink: ''
    };
  }

  try {
    const parsed = parsePhoneNumber(raw, cc);
    if (parsed && parsed.isValid()) {
      const type = parsed.getType ? parsed.getType() : 'UNKNOWN';
      const e164 = parsed.format('E.164');
      const national = parsed.formatNational();
      const natDigits = String(parsed.nationalNumber || '').replace(/\D/g, '');
      const e164Digits = e164.replace(/\D/g, '');

      if (isDummyPhoneDigits(natDigits, { isLandline: type !== 'MOBILE' }) || isDummyPhoneDigits(e164Digits, { isLandline: type !== 'MOBILE' })) {
        return empty;
      }

      if (cc === 'IN') {
        if (parsed.country && parsed.country !== 'IN') {
          return empty;
        }
        const isTrueFixed = isTollFree || type === 'FIXED_LINE' || (type !== 'MOBILE' && KNOWN_IN_STD_RE.test(natDigits));
        const isInMobile = !isTrueFixed && !isTollFree && (type === 'MOBILE' || (natDigits.length === 10 && /^[6-9]\d{9}$/.test(natDigits)));
        if (isInMobile) {
          return {
            primary: formatInMobile(natDigits),
            mobile: e164,
            landline: '',
            isMobile: true,
            isLandline: false,
            mobileVerified: 'Yes',
            whatsappLink: `https://wa.me/${e164Digits}`
          };
        }
        return {
          primary: national || e164,
          mobile: '',
          landline: national || e164,
          isMobile: false,
          isLandline: true,
          mobileVerified: 'No',
          whatsappLink: ''
        };
      }

      if (cc !== 'IN' && (/^(?:\+|00)?91[6-9]\d{9}$/.test(rawDigits) || parsed.country === 'IN')) {
        return empty;
      }

      const isLocalCountry = parsed.country === cc;
      const isFixed = type === 'FIXED_LINE'
        || type === 'VOIP'
        || type === 'SHARED_COST'
        || type === 'TOLL_FREE'
        || type === 'PREMIUM_RATE'
        || type === 'UAN'
        || type === 'PERSONAL_NUMBER';
      // US/CA NANP shares prefixes between mobile & fixed lines; FIXED_LINE_OR_MOBILE is Unverified (never fake-stamp wa.me)
      const isStrictMobile = isLocalCountry && type === 'MOBILE';
      const isNanpAmbiguous = isLocalCountry && !isFixed && type === 'FIXED_LINE_OR_MOBILE' && (cc === 'US' || cc === 'CA');
      const isLandline = isFixed || isNanpAmbiguous;
      if (!isLocalCountry && !raw.startsWith('+')) {
        return empty;
      }
      return {
        primary: national || e164,
        mobile: isStrictMobile ? e164 : '',
        landline: isLandline ? (national || e164) : '',
        isMobile: isStrictMobile,
        isLandline,
        mobileVerified: isStrictMobile ? 'Yes' : (isNanpAmbiguous ? 'Unverified' : 'No'),
        whatsappLink: isStrictMobile ? `https://wa.me/${e164Digits}` : ''
      };
    }
  } catch (_) {}

  let cleanDigits = raw.replace(/\D/g, '');
  if (cc === 'IN') {
    if (cleanDigits.length === 11 && cleanDigits.startsWith('0')) cleanDigits = cleanDigits.slice(1);
    else if (cleanDigits.length === 12 && cleanDigits.startsWith('91')) cleanDigits = cleanDigits.slice(2);
    if (cleanDigits.length === 10 && /^[6-9]/.test(cleanDigits) && !BLACKLISTED_PHONES.has(cleanDigits) && !KNOWN_IN_STD_RE.test(cleanDigits)) {
      return {
        primary: formatInMobile(cleanDigits),
        mobile: `+91${cleanDigits}`,
        landline: '',
        isMobile: true,
        isLandline: false,
        mobileVerified: 'Yes',
        whatsappLink: `https://wa.me/91${cleanDigits}`
      };
    }
    if (raw.startsWith('0') || (cleanDigits.length >= 7 && cleanDigits.length <= 11)) {
      return { primary: raw, mobile: '', landline: raw, isMobile: false, isLandline: true, mobileVerified: 'No', whatsappLink: '' };
    }
  }

  return { primary: raw, mobile: '', landline: '', isMobile: false, isLandline: false, mobileVerified: 'No', whatsappLink: '' };
}

function extractPhonesFromText(text, countryCode = 'IN') {
  if (!text) return { mobilePhone: '', landlinePhone: '', whatsappLink: '', phones: [] };
  const cc = String(countryCode || 'IN').toUpperCase();
  const candidates = new Set();

  const waRe = /(?:wa\.me\/|api\.whatsapp\.com\/send\?[^"'\s]*?phone=)(?:\+?(\d{10,15}))/gi;
  let m;
  let waMob = '';
  let waLink = '';
  while ((m = waRe.exec(text)) !== null) {
    const info = parsePhoneDetails(`+${m[1]}`, cc);
    if (info.mobile) {
      waMob = info.mobile;
      waLink = info.whatsappLink;
      break;
    }
  }

  const pattern = cc === 'IN'
    ? /(?:\+91|0091|0)?[\s.-]*(?:[6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}|[6-9]\d{9})\b|\b0(?:1[1-9]|2\d|3\d|4\d|5\d|7[1-9]|8\d)\d{0,2}[\s.-]?[2-6]\d{5,7}\b/g
    : /\+?\d[\d\s().-]{7,16}\d/g;

  const rawMatches = text.match(pattern) || [];
  let bestMobile = waMob;
  let bestLandline = '';
  for (const cand of rawMatches) {
    const info = parsePhoneDetails(cand, cc);
    if (info.mobile && !bestMobile) {
      bestMobile = info.mobile;
      waLink = info.whatsappLink;
    } else if (info.landline && !bestLandline) {
      bestLandline = info.landline;
    }
    if ((info.isMobile || info.isLandline) && info.primary) candidates.add(info.primary);
    if (candidates.size >= 6) break;
  }

  return {
    mobilePhone: bestMobile,
    landlinePhone: bestLandline,
    whatsappLink: waLink || (bestMobile ? `https://wa.me/${bestMobile.replace(/\D/g, '')}` : ''),
    phones: Array.from(candidates)
  };
}

module.exports = {
  BLACKLISTED_PHONES,
  JD_VIRTUAL_P4,
  isDummyPhoneDigits,
  isTollFreeNumber,
  isCoordinateLikePhone,
  isVirtualProxyInPhone,
  parsePhoneDetails,
  extractPhonesFromText
};
