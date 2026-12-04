'use strict';

/**
 * contract.js
 * Standardized Engine Contract & Normalized Lead Schema.
 */

const crypto = require('crypto');
const { parsePhoneDetails, isDummyPhoneDigits, isVirtualProxyInPhone, isCoordinateLikePhone, BLACKLISTED_PHONES } = require('./phoneUtils');
const { parseAddress } = require('../services/addressParser');
const { sanitizeSafeUrl } = require('../middleware/security');
const { sanitizeSocialUrl, getRegistrableDomain } = require('../taxonomy/safetyFilter');

function generateLeadId(lead) {
  const parts = [
    lead.name || '',
    lead.phone || lead.mobilePhone || '',
    lead.address || lead.locality || lead.city || '',
    lead.country || ''
  ].map(s => String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));
  return 'lead_' + crypto.createHash('sha256').update(parts.join('_')).digest('hex').slice(0, 16);
}

function buildFallbackMapsLink(raw, name, locality, city) {
  const explicit = String(raw.mapsLink || raw.googleMapsUrl || raw.link || '').trim();
  if (explicit) return explicit;
  if (raw.place_id || raw.placeId) {
    return `https://www.google.com/maps/place/?q=place_id:${raw.place_id || raw.placeId}`;
  }
  const lat = Number(raw.lat ?? raw.latitude);
  const lng = Number(raw.lng ?? raw.longitude);
  const label = [name, locality, city].filter(Boolean).join(', ');
  if (label) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}`;
  }
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  return '';
}

function normalizeLead(raw = {}, source = 'unknown') {
  const cc = String(raw.country || raw.countryCode || 'IN').toUpperCase().trim();
  const cleanName = String(raw.name || raw.title || '').trim();
  const parsedAddr = parseAddress(raw.address || '', cc, raw.city || '');
  const authenticLocality = String(parsedAddr.area || raw.locality || raw.area || '').trim();
  const cleanLocality = authenticLocality || String(raw.locality || raw.area || '').trim();
  const cleanCity = String(parsedAddr.city || raw.city || '').trim();
  const searchZone = String(raw.searchZone || '').trim();
  const effectiveZone = authenticLocality || searchZone || cleanCity;
  const mapsUrl = buildFallbackMapsLink(raw, cleanName, authenticLocality || searchZone, cleanCity);

  const srcName = String(raw.source || source).trim();

  // Multi-phone collection & canonical 10-digit subscriber deduplication
  const rawCandidatePhones = [
    raw.phone,
    raw.mobilePhone,
    raw.landlinePhone,
    raw.landline,
    ...(Array.isArray(raw.phones) ? raw.phones : [])
  ].filter(Boolean).map(x => String(x).trim()).filter(x => !isCoordinateLikePhone(x));

  const phonesMap = new Map();
  let verifiedMobile = '';
  let verifiedLandline = '';

  for (const cand of rawCandidatePhones) {
    if (!cand) continue;
    const compact = cand.replace(/[^\d+]/g, '');
    if (cc !== 'IN' && /^\+?91[6-9]\d{9}$/.test(compact)) continue;
    const info = parsePhoneDetails(cand, cc);
    const d10 = info.primary ? info.primary.replace(/\D/g, '').slice(-10) : cand.replace(/\D/g, '').slice(-10);
    if (!d10 || d10.length < 7 || BLACKLISTED_PHONES.has(d10) || isDummyPhoneDigits(d10)) continue;
    const formatted = info.primary || cand;
    if (!phonesMap.has(d10)) {
      phonesMap.set(d10, formatted);
    }
    if (info.isMobile && !info.isVirtualProxy && !verifiedMobile) {
      verifiedMobile = info.primary || info.mobile || formatted;
    } else if (info.isLandline && !verifiedLandline) {
      verifiedLandline = info.primary || info.landline || formatted;
    }
  }

  const initialPhones = Array.from(phonesMap.values());
  const initialPhone = verifiedMobile || verifiedLandline || initialPhones[0] || '';

  const rawMob = String(raw.mobilePhone || '').trim();
  const rawMobCheck = rawMob ? parsePhoneDetails(rawMob, cc) : null;
  const safeRawMob = (rawMob && rawMobCheck?.isMobile && !isVirtualProxyInPhone(rawMob) && !isDummyPhoneDigits(rawMob)) ? rawMobCheck.primary || rawMob : '';
  const rawLandline = String(raw.landlinePhone || raw.landline || '').trim();
  const safeRawLandline = (rawLandline && !isCoordinateLikePhone(rawLandline) && !isDummyPhoneDigits(rawLandline, { isLandline: true })) ? rawLandline : '';
  const isVirtual = Boolean(raw.isVirtualProxy || isVirtualProxyInPhone(raw.phone || raw.mobilePhone));

  const lead = {
    id: raw.id || '',
    name: cleanName,
    phone: initialPhone,
    mobilePhone: verifiedMobile || safeRawMob,
    mobileVerified: verifiedMobile ? 'Yes' : (safeRawMob && raw.isMobile ? 'Yes' : (isVirtual ? 'Proxy' : 'No')),
    landlinePhone: verifiedLandline || safeRawLandline,
    phones: initialPhones,
    isMobile: Boolean(verifiedMobile || safeRawMob),
    isLandline: Boolean(verifiedLandline || (raw.isLandline && rawCandidatePhones.length > 0) || isVirtual),
    isVirtualProxy: isVirtual,
    whatsappAvailable: Boolean(raw.whatsappAvailable),
    whatsappLink: sanitizeSafeUrl(raw.whatsappLink, { whatsappOnly: true }),
    callUrl: raw.callUrl || '',
    email: String(raw.email || '').trim().toLowerCase(),
    emailVerified: Boolean(raw.emailVerified),
    emails: Array.isArray(raw.emails) ? [...new Set(raw.emails.filter(Boolean).map(e => e.toLowerCase()))] : [],
    website: sanitizeSafeUrl(raw.website || ''),
    instagram: sanitizeSocialUrl(raw.instagram || '', 'instagram'),
    facebook: sanitizeSocialUrl(raw.facebook || '', 'facebook'),
    linkedin: sanitizeSocialUrl(raw.linkedin || '', 'linkedin'),
    twitter: sanitizeSocialUrl(raw.twitter || '', 'twitter'),
    youtube: sanitizeSocialUrl(raw.youtube || '', 'youtube'),
    tiktok: sanitizeSocialUrl(raw.tiktok || '', 'tiktok'),
    instagramFollowers: raw.instagramFollowers || '',
    facebookFollowers: raw.facebookFollowers || '',
    youtubeSubscribers: raw.youtubeSubscribers || '',
    linkedinFollowers: raw.linkedinFollowers || '',
    socialMediaCount: Number(raw.socialMediaCount || 0),
    address: String(raw.address || '').trim(),
    area: String(authenticLocality || parsedAddr.area || raw.area || '').trim(),
    locality: authenticLocality || cleanLocality,
    searchZone,
    zone: effectiveZone,
    mandal: String(raw.mandal || '').trim(),
    city: cleanCity,
    district: String(raw.district || '').trim(),
    state: String(raw.state || parsedAddr.state || '').trim(),
    country: cc,
    pincode: String(raw.pincode || raw.postalCode || parsedAddr.postalCode || '').trim(),
    postalCode: String(raw.postalCode || raw.pincode || parsedAddr.postalCode || '').trim(),
    lat: Number.isFinite(Number(raw.lat ?? raw.latitude)) ? Number(raw.lat ?? raw.latitude) : null,
    lng: Number.isFinite(Number(raw.lng ?? raw.longitude)) ? Number(raw.lng ?? raw.longitude) : null,
    category: String(raw.category || '').trim(),
    subcategory: String(raw.subcategory || '').trim(),
    matchedSubcategory: String(raw.matchedSubcategory || raw.subcategory || '').trim(),
    query: String(raw.query || '').trim(),
    sessionId: String(raw.sessionId || '').trim(),
    rating: Number.isFinite(Number(raw.rating ?? raw.totalScore)) ? Number(raw.rating ?? raw.totalScore) : null,
    reviewsCount: Number.isFinite(Number(raw.reviewsCount ?? raw.reviews)) ? Number(raw.reviewsCount ?? raw.reviews) : null,
    businessStatus: String(raw.businessStatus || raw.business_status || 'OPERATIONAL').toUpperCase(),
    priceRange: raw.priceRange || '',
    operatingHours: raw.operatingHours || null,
    mapsLink: mapsUrl,
    googleMapsUrl: mapsUrl,
    placeId: String(raw.placeId || raw.place_id || '').trim(),
    photo: String(raw.photo || raw.featured_image || raw.image || raw.thumbnail || '').trim(),
    photos: Array.isArray(raw.photos)
      ? Array.from(new Set(raw.photos.filter((p) => typeof p === 'string' && p.startsWith('http'))))
      : (raw.photo && typeof raw.photo === 'string' && raw.photo.startsWith('http') ? [raw.photo] : []),
    logo: raw.logo || raw.avatar || '',
    entityType: raw.entityType || 'establishment',
    practitionerTitle: String(raw.practitionerTitle || raw.credential || '').trim(),
    clinicAffiliation: String(raw.clinicAffiliation || '').trim(),
    decisionMaker: raw.decisionMaker || null,
    npi: String(raw.npi || '').trim(),
    practoUrl: String(raw.practoUrl || '').trim(),
    verified: Boolean(raw.verified || raw.isMobile),
    aiVerified: Boolean(raw.aiVerified),
    source: srcName,
    sources: Array.isArray(raw.sources) && raw.sources.length ? [...new Set(raw.sources)] : [srcName],
    sourceCount: Number(raw.sourceCount || (Array.isArray(raw.sources) ? new Set(raw.sources).size : 1)),
    qualityScore: Number(raw.qualityScore || 0),
    scrapedAt: raw.scrapedAt || new Date().toISOString()
  };

  if (lead.logo && /google\.com\/s2\/favicons|gstatic\.com\/faviconV2/i.test(lead.logo)) {
    lead.logo = '';
  }
  if (!lead.logo && lead.photo) {
    lead.logo = lead.photo;
  }
  if (!lead.photo && lead.logo && !/google\.com\/s2\/favicons/i.test(lead.logo)) {
    lead.photo = lead.logo;
  }
  if (lead.photo && !lead.photos.includes(lead.photo)) {
    lead.photos = [lead.photo, ...lead.photos];
  }

  if (!lead.id) lead.id = generateLeadId(lead);

  if (cc !== 'IN') {
    const isForeignIn = (v) => /^\+?91[6-9]\d{9}$/.test(String(v || '').replace(/[^\d+]/g, ''));
    lead.phones = lead.phones.filter((p) => !isForeignIn(p));
    if (isForeignIn(lead.mobilePhone)) lead.mobilePhone = '';
    if (isForeignIn(lead.phone)) lead.phone = '';
    if (/^https?:\/\/wa\.me\/91[6-9]\d{9}/i.test(lead.whatsappLink || '')) {
      lead.whatsappLink = '';
      lead.whatsappAvailable = false;
    }
    if (!lead.phone) {
      lead.phone = lead.mobilePhone || lead.landlinePhone || lead.phones[0] || '';
    }
  }

  if (lead.phone) {
    const info = parsePhoneDetails(lead.phone, cc);
    if (info.isVirtualProxy) {
      lead.isVirtualProxy = true;
      lead.isMobile = false;
      lead.isLandline = true;
      lead.mobileVerified = 'Proxy';
      lead.landlinePhone = info.landline || lead.phone;
      lead.mobilePhone = '';
      lead.whatsappAvailable = false;
      lead.whatsappLink = '';
      lead.needsPhoneRescue = true;
    } else if (info.isMobile) {
      lead.isMobile = true;
      lead.isLandline = false;
      lead.mobileVerified = 'Yes';
      lead.mobilePhone = info.primary || info.mobile || lead.mobilePhone;
      lead.phone = info.primary || lead.phone;
      lead.whatsappAvailable = true;
      lead.whatsappLink = info.whatsappLink || lead.whatsappLink;
      lead.verified = true;
    } else if (info.isLandline) {
      lead.isLandline = true;
      lead.landlinePhone = info.primary || info.landline || lead.landlinePhone;
      if (!lead.mobilePhone) {
        lead.isMobile = false;
        lead.mobileVerified = 'No';
        lead.whatsappAvailable = Boolean(lead.whatsappLink);
      }
    } else if (info.mobileVerified === 'Unverified') {
      lead.mobileVerified = 'Unverified';
      lead.phone = info.primary || lead.phone;
      if (!lead.mobilePhone) {
        lead.isMobile = false;
        lead.whatsappAvailable = Boolean(lead.whatsappLink);
      }
    }
  }

  // Ensure verified mobile and landline are always present in lead.phones without duplicates
  if (lead.mobilePhone) {
    const mD10 = lead.mobilePhone.replace(/\D/g, '').slice(-10);
    const existingIdx = lead.phones.findIndex(p => p.replace(/\D/g, '').slice(-10) === mD10);
    if (existingIdx >= 0) lead.phones[existingIdx] = lead.mobilePhone;
    else lead.phones.unshift(lead.mobilePhone);
  }
  if (lead.landlinePhone) {
    const lD10 = lead.landlinePhone.replace(/\D/g, '').slice(-10);
    const existingIdx = lead.phones.findIndex(p => p.replace(/\D/g, '').slice(-10) === lD10);
    if (existingIdx >= 0) lead.phones[existingIdx] = lead.landlinePhone;
    else lead.phones.push(lead.landlinePhone);
  }
  if (!lead.phone && lead.phones.length > 0) {
    lead.phone = lead.mobilePhone || lead.landlinePhone || lead.phones[0];
  }

  if (lead.website) {
    const webLower = lead.website.toLowerCase();
    if (webLower.includes('facebook.com')) {
      if (!lead.facebook) lead.facebook = sanitizeSocialUrl(lead.website, 'facebook');
      lead.website = '';
    } else if (webLower.includes('instagram.com')) {
      if (!lead.instagram) lead.instagram = sanitizeSocialUrl(lead.website, 'instagram');
      lead.website = '';
    } else if (webLower.includes('linkedin.com')) {
      if (!lead.linkedin) lead.linkedin = sanitizeSocialUrl(lead.website, 'linkedin');
      lead.website = '';
    } else if (webLower.includes('youtube.com') || webLower.includes('youtu.be')) {
      if (!lead.youtube) lead.youtube = sanitizeSocialUrl(lead.website, 'youtube');
      lead.website = '';
    } else if (webLower.includes('twitter.com') || webLower.includes('x.com')) {
      if (!lead.twitter) lead.twitter = sanitizeSocialUrl(lead.website, 'twitter');
      lead.website = '';
    }
  }

  const discoveredSocials = [lead.instagram, lead.facebook, lead.linkedin, lead.twitter, lead.youtube, lead.tiktok].filter(Boolean);
  if (discoveredSocials.length > 0 && !lead.socialMediaCount) {
    lead.socialMediaCount = discoveredSocials.length;
  }

  if (lead.isMobile && !lead.whatsappLink && lead.mobilePhone) {
    const digits = lead.mobilePhone.replace(/\D/g, '');
    lead.whatsappAvailable = true;
    lead.whatsappLink = `https://wa.me/${digits}`;
  }
  if (!lead.callUrl && lead.phone) {
    lead.callUrl = `tel:${lead.phone.replace(/\s+/g, '')}`;
  }
  return lead;
}

module.exports = {
  generateLeadId,
  normalizeLead
};
