/**
 * phoneIndia.js
 * India-specific phone parsing rules (+91 / STD Landline 0-trunk).
 * Strictly <= 250 lines.
 */

import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { safeStr } from '../v2/utils/safeTypes.js';
import { candidatesFrom, isObviousSequence, isDummyPhoneDigits, isTollFreeNumber, isCoordinateLikePhone, INDIAN_MOBILE_RE } from './phoneBase.js';

export function parseIndianPhone(value) {
  const rawValue = (value && typeof value === 'object')
    ? (value.displayPhone || value.display || value.e164 || value.national || value.phone || value.raw || '')
    : value;
  const text = safeStr(rawValue);
  if (!text || /requires|obfuscated/i.test(text) || isCoordinateLikePhone(text)) return null;

  for (const candidate of candidatesFrom(text)) {
    let parsed;
    try {
      parsed = parsePhoneNumberFromString(candidate, 'IN');
    } catch (_) {
      continue;
    }
    if (!parsed || !parsed.isValid()) continue;
    const country = parsed.country || 'IN';
    if (country !== 'IN') continue;

    const national = safeStr(parsed.nationalNumber);
    if (national.length < 7) continue;
    if (isObviousSequence(national)) continue;
    if (isDummyPhoneDigits(national)) continue;

    const type = parsed.getType ? (parsed.getType() || 'UNKNOWN') : 'UNKNOWN';
    const indianMobileShape = national.length === 10 && INDIAN_MOBILE_RE.test(national);
    const isKnownStdPrefix = /^(?:84552|84542|84582|841[4-8]2|8632|864[2-9]|8662|86722|87422|88122|8912)/.test(national);
    const isTollFree = isTollFreeNumber(national) || isTollFreeNumber(text);
    const isVirtualProxy = /^(?:7947|8128|8460|90350|8197[0-9])/.test(national);

    const isLandline = isTollFree || isVirtualProxy || type === 'FIXED_LINE' || (type !== 'MOBILE' && isKnownStdPrefix) || !indianMobileShape;
    const isMobile = !isLandline && !isTollFree && !isVirtualProxy && (
      type === 'MOBILE' ||
      ((type === 'FIXED_LINE_OR_MOBILE' || type === 'UNKNOWN') && indianMobileShape)
    );
    if (!isMobile && !isLandline) continue;

    let display = '';
    let callUrl = '';
    if (isLandline) {
      const nationalFmt = parsed.formatNational ? parsed.formatNational() : '';
      display = (nationalFmt && nationalFmt.startsWith('0')) ? nationalFmt : ('0' + national);
      callUrl = `tel:0${national}`;
    } else {
      display = `+91 ${national.slice(0, 5)} ${national.slice(5)}`;
      callUrl = `tel:+91${national}`;
    }

    return {
      raw: text,
      display,
      e164: parsed.number,
      national,
      type: isMobile ? 'MOBILE' : 'FIXED_LINE',
      phoneType: isMobile ? 'mobile' : (isVirtualProxy ? 'proxy' : 'landline'),
      isMobile,
      isLandline,
      isVirtualProxy,
      callUrl,
      whatsappUrl: isMobile ? `https://wa.me/91${national}` : ''
    };
  }

  return null;
}

export function isIndianMobile(value) {
  const parsed = parseIndianPhone(value);
  return Boolean(parsed && parsed.isMobile);
}

export function isIndianLandline(value) {
  const parsed = parseIndianPhone(value);
  return Boolean(parsed && parsed.isLandline);
}
