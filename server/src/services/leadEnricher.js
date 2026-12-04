'use strict';

/**
 * server/src/services/leadEnricher.js
 * Three-Priority Zero-Timeout Contact & Mobile Rescue Engine:
 * 1. Fast Website Lane (up to 48 workers): homepage + /contact + /about crawl + TLS fallback.
 * 2. Priority Phone Rescue Lane (16 workers): rescues missing/0-prefixed mobiles via Google Place,
 *    JustDial (IN), and Bing TLS BEFORE spending cycles on social-only lookups.
 * 3. Social Enrichment Lane (8 workers): Bing ck/a-unwrapped Instagram/Facebook/LinkedIn/Email enrichment.
 */

const https = require('https');
const http = require('http');
const store = require('../store');
const sse = require('../sse');
const HardwareSafetyEngine = require('./hardwareSafety');
const { localHttpAgent, sharedHttpsAgent } = require('./concurrency');
const { extractDeepBusinessContacts } = require('../engines/contactExtractor');
const { parsePhoneDetails, extractPhonesFromText, BLACKLISTED_PHONES, isDummyPhoneDigits } = require('../engines/phoneUtils');
const { isValidBusinessEmail, namesMatchLoosely, checkDomainMx, getRegistrableDomain, sanitizeSocialUrl, isSharedDirectoryHost } = require('../taxonomy/safetyFilter');
const { extractStreetToken, parseAddress } = require('./addressParser');
const { lookupBusinessInJustdial } = require('../engines/justdial');
const { lookupPlaceInGoogleMaps } = require('../engines/gmapDirect');
const { isTlsSidecarHealthy } = require('../engines/tlsSidecar');
const { searchSerpCards, NON_OFFICIAL_WEBSITE_HOSTS_RE } = require('../engines/serp');

const SOCIAL_SITE_RE = /(?:instagram\.com|facebook\.com|linkedin\.com|youtube\.com|twitter\.com|x\.com|tiktok\.com|wikipedia\.org|wikidata\.org|reddit\.com|quora\.com)/i;

function parseSerpCardsForLead(cards = [], lead = {}, country = 'IN') {
  const cc = String(country || lead.country || 'IN').toUpperCase();
  const out = { phones: [], emails: [] };
  const phonesMap = new Map();
  const emailsSet = new Set();

  for (const card of cards) {
    const url = String(card?.url || card?.rawUrl || '').trim();
    const title = String(card?.title || '').trim();
    const snippet = String(card?.snippet || '').trim();
    const combined = `${title} ${snippet} ${url}`;
    if (!bingMatchesLeadIdentity(combined, lead)) continue;

    if (!out.website && /^https?:\/\//i.test(url)) {
      try {
        const u = new URL(url);
        if (!NON_OFFICIAL_WEBSITE_HOSTS_RE.test(u.hostname) && !SOCIAL_SITE_RE.test(u.hostname) && !isSharedDirectoryHost(u.hostname)) {
          out.website = u.origin;
        }
      } catch (_) {}
    }

    const socialHay = `${url}\n${snippet}`;
    if (!out.instagram) {
      const ig = socialHay.match(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9_.-]+)/i);
      if (ig) out.instagram = sanitizeSocialUrl(`https://instagram.com/${ig[1]}`, 'instagram') || '';
    }
    if (!out.facebook) {
      const fb = socialHay.match(/https?:\/\/(?:www\.|m\.|mbasic\.)?(?:facebook|fb)\.com\/([a-zA-Z0-9_.-]+)/i);
      if (fb && !/^(?:popular|explore|hashtag|tags|groups|events|pages|sharer|share|login|watch|marketplace|directory|search)$/i.test(fb[1])) {
        out.facebook = sanitizeSocialUrl(`https://facebook.com/${fb[1]}`, 'facebook') || '';
      }
    }
    if (!out.linkedin) {
      const li = socialHay.match(/https?:\/\/(?:www\.)?linkedin\.com\/((?:company|in)\/[a-zA-Z0-9_.-]+)/i);
      if (li) out.linkedin = sanitizeSocialUrl(`https://linkedin.com/${li[1]}`, 'linkedin') || '';
    }
    if (!out.youtube) {
      const yt = socialHay.match(/https?:\/\/(?:www\.)?youtube\.com\/((?:@|channel\/|c\/)[a-zA-Z0-9_.-]+)/i);
      if (yt) out.youtube = sanitizeSocialUrl(`https://youtube.com/${yt[1]}`, 'youtube') || '';
    }

    const emailMatches = `${title} ${snippet}`.match(/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z]{2,15}/g) || [];
    for (const em of emailMatches) {
      const cleanEm = em.toLowerCase();
      if (isValidBusinessEmail(cleanEm)) emailsSet.add(cleanEm);
    }

    const phoneInfo = extractPhonesFromText(`${title} ${snippet}`, cc);
    for (const p of [phoneInfo.mobilePhone, phoneInfo.landlinePhone, ...(phoneInfo.phones || [])].filter(Boolean)) {
      const info = parsePhoneDetails(p, cc);
      const d10 = info.primary ? info.primary.replace(/\D/g, '').slice(-10) : String(p).replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, info.primary || p);
      }
      if (info.isMobile && !info.isVirtualProxy && !out.mobilePhone) {
        out.mobilePhone = info.mobile || p;
        out.isMobile = true;
        out.whatsappAvailable = true;
        out.whatsappLink = phoneInfo.whatsappLink || info.whatsappLink || `https://wa.me/${String(out.mobilePhone).replace(/\D/g, '')}`;
      } else if (info.isLandline && !out.landlinePhone) {
        out.landlinePhone = info.landline || p;
        out.isLandline = true;
      }
    }
  }

  out.emails = Array.from(emailsSet);
  out.email = out.emails[0] || '';
  out.phones = Array.from(phonesMap.values());
  out.phone = out.mobilePhone || out.landlinePhone || out.phones[0] || '';
  return out;
}

async function rescueEmailAndWebsiteViaSerp(lead, country = 'IN') {
  if (!lead?.name) return {};
  const cc = String(country || lead.country || 'IN').toUpperCase();
  const city = String(lead.city || lead.locality || '').trim();
  const q = `"${lead.name}" ${city ? `"${city}"` : ''} (email OR contact OR reservations OR instagram OR facebook)`.replace(/\s+/g, ' ').trim();
  const cards = await searchSerpCards(q, 0).catch(() => []);
  const parsed = parseSerpCardsForLead(cards, lead, cc);
  if (parsed.email) {
    const mxOk = await checkDomainMx(parsed.email);
    if (mxOk === false) {
      parsed.email = '';
      parsed.emails = [];
    } else if (mxOk === true) {
      parsed.emailVerified = true;
    }
  }
  return parsed;
}

function postJson(url, payload, timeoutMs = 5500) {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      const data = JSON.stringify(payload);
      const req = http.request({
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method: 'POST',
        agent: localHttpAgent,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
        timeout: timeoutMs
      }, (res) => {
        let body = '';
        res.on('data', chunk => {
          body += chunk;
          if (body.length > 1024 * 1024) {
            res.destroy();
            resolve(null);
          }
        });
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch (_) { resolve(null); } });
      });
      req.on('error', () => resolve(null));
      req.on('timeout', () => { req.destroy(); resolve(null); });
      req.write(data);
      req.end();
    } catch (_) { resolve(null); }
  });
}

function httpsGetText(url, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      const req = https.get(url, {
        agent: sharedHttpsAgent,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
        },
        timeout: timeoutMs
      }, (res) => {
        if (res.statusCode !== 200) { res.resume(); return resolve(''); }
        let d = '';
        res.on('data', chunk => { d += chunk; if (d.length > 220000) { res.destroy(); resolve(d); } });
        res.on('end', () => resolve(d));
        res.on('error', () => resolve(d || ''));
      });
      req.on('error', () => resolve(''));
      req.on('timeout', () => { req.destroy(); resolve(''); });
    } catch (_) { resolve(''); }
  });
}

function unwrapBingHtml(html) {
  if (!html || !html.includes('bing.com/ck/a')) return html || '';
  return html.replace(/https?:\/\/(?:www\.)?bing\.com\/ck\/a\?[^"'\s<>]+/gi, (raw) => {
    try {
      const u = new URL(raw.replace(/&amp;/gi, '&')).searchParams.get('u');
      if (u && u.startsWith('a1')) {
        const decoded = Buffer.from(u.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    } catch (_) {}
    return raw;
  });
}

function parseDossierHtml(rawHtml, country = 'IN') {
  if (!rawHtml) return {};
  const html = unwrapBingHtml(rawHtml);
  const cleanText = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const result = {};
  const phoneInfo = extractPhonesFromText(cleanText, country);
  if (phoneInfo.mobilePhone) {
    result.mobilePhone = phoneInfo.mobilePhone;
    const p = parsePhoneDetails(phoneInfo.mobilePhone, country);
    result.phone = p.primary || phoneInfo.mobilePhone;
    result.isMobile = true;
    result.whatsappLink = phoneInfo.whatsappLink;
    result.whatsappAvailable = true;
  } else if (phoneInfo.landlinePhone) {
    result.landlinePhone = phoneInfo.landlinePhone;
    result.phone = phoneInfo.landlinePhone;
    result.isLandline = true;
  }

  const emailMatches = cleanText.match(/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z]{2,15}/g) || [];
  const validEmails = emailMatches.filter((e) => !/(bing\.com|duckduckgo|microsoft)/i.test(e) && isValidBusinessEmail(e));
  if (validEmails.length > 0) result.email = validEmails[0].toLowerCase();

  const ig = html.match(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9_.-]+)/i);
  if (ig) {
    const cleanIg = sanitizeSocialUrl(`https://instagram.com/${ig[1]}`, 'instagram');
    if (cleanIg) result.instagram = cleanIg;
  }
  const fb = html.match(/https?:\/\/(?:www\.)?facebook\.com\/([a-zA-Z0-9_.-]+)/i);
  if (fb) {
    const cleanFb = sanitizeSocialUrl(`https://facebook.com/${fb[1]}`, 'facebook');
    if (cleanFb) result.facebook = cleanFb;
  }
  const li = html.match(/https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/([a-zA-Z0-9_.-]+)/i);
  if (li) {
    const cleanLi = sanitizeSocialUrl(`https://linkedin.com/${li[0].includes('/in/') ? 'in' : 'company'}/${li[1]}`, 'linkedin');
    if (cleanLi) result.linkedin = cleanLi;
  }
  const yt = html.match(/https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/)([a-zA-Z0-9_.-]+)/i);
  if (yt) {
    const cleanYt = sanitizeSocialUrl(`https://youtube.com/@${yt[1]}`, 'youtube');
    if (cleanYt) result.youtube = cleanYt;
  }
  return result;
}

function bingMatchesLeadIdentity(rawHtml, lead = {}) {
  if (!rawHtml) return false;
  const hay = rawHtml.toLowerCase();
  const phoneDigits = String(lead.phone || lead.mobilePhone || '').replace(/\D/g, '').slice(-10);
  if (phoneDigits.length >= 8 && hay.replace(/\D/g, '').includes(phoneDigits)) return true;
  const parsedAddr = parseAddress(lead.address || '', lead.country || 'IN', lead.city || '');
  const zip = String(lead.postalCode || lead.pincode || parsedAddr.postalCode || '').trim().toLowerCase();
  const street = extractStreetToken(lead.address || '');
  if (zip && street && hay.includes(zip) && hay.includes(street)) return true;

  // Name + City/Domain identity match so zero-phone dossier rescues & Python /enrich/lead responses aren't discarded
  const cleanName = String(lead.name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
  const nameTokens = cleanName.split(/\s+/).filter((t) => t.length >= 3 && !/^(?:clinic|hospital|centre|center|services|india|private|limited|ltd|llc|inc|dr)$/.test(t));
  const cleanCity = String(lead.city || lead.locality || '').toLowerCase().trim();
  const matchedTokens = nameTokens.filter((t) => hay.includes(t));
  if (nameTokens.length >= 2 && matchedTokens.length >= 2 && (!cleanCity || hay.includes(cleanCity))) return true;
  if (nameTokens.length === 1 && cleanName.length >= 5 && hay.includes(cleanName) && cleanCity && hay.includes(cleanCity)) return true;
  return false;
}

async function rescuePhoneAndBasics(lead, country = 'IN') {
  if (!lead) return {};
  const name = lead.name || '';
  const locality = lead.locality || lead.zone || '';
  const city = lead.city || '';
  const placeId = lead.placeId || '';
  const cc = String(country || lead.country || 'IN').toUpperCase();

  const needsRescue = !lead.mobilePhone || lead.isVirtualProxy || !lead.isMobile;
  const skipGmapLookup = (lead.source === 'gmap_direct_rpc' && Boolean(lead.phone) && !lead.isVirtualProxy) || lead.source === 'deep_web_serp';
  const [gmapPlace, jdMatch] = await Promise.all([
    (needsRescue && !skipGmapLookup && (placeId || name))
      ? lookupPlaceInGoogleMaps({ name, locality, city, lat: lead.lat, lng: lead.lng, country: cc, placeId }).catch(() => null)
      : Promise.resolve(null),
    (cc === 'IN' && !lead.mobilePhone && !lead.isVirtualProxy && lead.source !== 'deep_web_serp' && name && city)
      ? lookupBusinessInJustdial(name, locality, city).catch(() => null)
      : Promise.resolve(null)
  ]);

  const res = { phones: [] };
  const phonesMap = new Map();

  for (const hit of [gmapPlace, jdMatch]) {
    if (!hit) continue;
    if (!placeId && hit.name && !namesMatchLoosely(name, hit.name)) continue;

    const hitCandidates = [
      hit.phone, hit.mobilePhone, hit.landlinePhone,
      ...(Array.isArray(hit.phones) ? hit.phones : [])
    ].filter(Boolean).map(x => String(x).trim());

    for (const cand of hitCandidates) {
      const pInfo = parsePhoneDetails(cand, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : cand.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || cand);
      }
      if (pInfo.isMobile && !pInfo.isVirtualProxy && !res.mobilePhone) {
        res.mobilePhone = pInfo.mobile || cand;
        res.isMobile = true;
        res.isVirtualProxy = false;
        res.mobileVerified = 'Yes';
        res.whatsappLink = pInfo.whatsappLink || `https://wa.me/${String(res.mobilePhone).replace(/\D/g, '')}`;
        res.whatsappAvailable = true;
      } else if (pInfo.isLandline && !res.landlinePhone) {
        res.landlinePhone = pInfo.landline || cand;
        res.isLandline = true;
      }
    }

    if (hit.website && !res.website) res.website = hit.website;
    if (hit.mapsLink && !res.mapsLink) res.mapsLink = hit.mapsLink;
    if (hit.placeId && !res.placeId) res.placeId = hit.placeId;
    if (hit.rating && !res.rating) res.rating = hit.rating;
    if (hit.reviewsCount && !res.reviewsCount) res.reviewsCount = hit.reviewsCount;
  }

  res.phones = Array.from(phonesMap.values());
  res.phone = res.mobilePhone || res.landlinePhone || res.phones[0] || '';

  // Domain-locked: never query blind SERP if website exists or for Web SERP leads
  if (res.mobilePhone || lead.website || lead.source === 'deep_web_serp') return res;

  const qPhone = `"${name}" ${city} phone OR mobile OR contact`;
  const phoneCards = await searchSerpCards(qPhone, 0).catch(() => []);
  if (phoneCards.length > 0) {
    const parsed = parseSerpCardsForLead(phoneCards, lead, cc);
    if (parsed.phone || parsed.mobilePhone || parsed.instagram || parsed.facebook || parsed.email) {
      const mergedPhones = Array.from(new Set([...(res.phones || []), ...(parsed.phones || [])]));
      const phone = res.mobilePhone || res.landlinePhone || res.phone || parsed.mobilePhone || parsed.phone || mergedPhones[0] || '';
      return {
        ...parsed,
        ...res,
        phones: mergedPhones,
        phone,
        mobilePhone: res.mobilePhone || parsed.mobilePhone || '',
        landlinePhone: res.landlinePhone || parsed.landlinePhone || '',
        whatsappLink: res.whatsappLink || parsed.whatsappLink || ''
      };
    }
  }
  const bingHtml = await httpsGetText(`https://www.bing.com/search?adlt=strict&q=${encodeURIComponent(qPhone)}`, 3800);
  if (bingHtml && !/lowyat\.net|answers\.microsoft\.com/i.test(bingHtml) && bingMatchesLeadIdentity(bingHtml, lead)) {
    const parsed = parseDossierHtml(bingHtml, cc);
    const mergedPhones = Array.from(new Set([...(res.phones || []), ...(parsed.phones || [])]));
    const phone = res.mobilePhone || res.landlinePhone || res.phone || parsed.mobilePhone || parsed.phone || mergedPhones[0] || '';
    return {
      ...parsed,
      ...res,
      phones: mergedPhones,
      phone,
      mobilePhone: res.mobilePhone || parsed.mobilePhone || '',
      landlinePhone: res.landlinePhone || parsed.landlinePhone || '',
      whatsappLink: res.whatsappLink || parsed.whatsappLink || ''
    };
  }
  return res;
}

async function huntOnlineDossier(name, locality, city, country = 'IN', website = '', placeId = '', leadContext = {}) {
  const cc = String(country || 'IN').toUpperCase();
  const safeSite = website && !isSharedDirectoryHost(website) ? website : '';
  const sidecarAvailable = !safeSite && (await isTlsSidecarHealthy());
  const [sidecarRes, gmapPlace, jdMatch] = await Promise.all([
    sidecarAvailable
      ? postJson(`${(process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '')}/enrich/lead`, { name, locality, city, country: cc, website: safeSite }, 3500)
      : Promise.resolve(null),
    lookupPlaceInGoogleMaps({ name, locality, city, country: cc, placeId }).catch(() => null),
    cc === 'IN' ? lookupBusinessInJustdial(name, locality, city).catch(() => null) : Promise.resolve(null)
  ]);

  const res = { phones: [] };
  const phonesMap = new Map();

  for (const hit of [gmapPlace, jdMatch]) {
    if (!hit) continue;
    if (!placeId && hit.name && !namesMatchLoosely(name, hit.name)) continue;

    const hitCandidates = [
      hit.phone, hit.mobilePhone, hit.landlinePhone,
      ...(Array.isArray(hit.phones) ? hit.phones : [])
    ].filter(Boolean).map(x => String(x).trim());

    for (const cand of hitCandidates) {
      const pInfo = parsePhoneDetails(cand, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : cand.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || cand);
      }
      if (pInfo.isMobile && !pInfo.isVirtualProxy && !res.mobilePhone) {
        res.mobilePhone = pInfo.mobile || cand;
        res.isMobile = true;
        res.whatsappLink = pInfo.whatsappLink || `https://wa.me/${String(res.mobilePhone).replace(/\D/g, '')}`;
        res.whatsappAvailable = true;
      } else if (pInfo.isLandline && !res.landlinePhone) {
        res.landlinePhone = pInfo.landline || cand;
        res.isLandline = true;
      }
    }

    if (hit.website && !res.website) res.website = hit.website;
    if (hit.mapsLink && !res.mapsLink) res.mapsLink = hit.mapsLink;
    if (hit.rating && !res.rating) res.rating = hit.rating;
    if (hit.reviewsCount && !res.reviewsCount) res.reviewsCount = hit.reviewsCount;
  }

  if (sidecarRes?.success && sidecarRes.lead && bingMatchesLeadIdentity(JSON.stringify(sidecarRes.lead), { ...leadContext, name, city, country: cc })) {
    const l = sidecarRes.lead;
    const sidecarCandidates = [
      l.phone, l.mobilePhone, l.landlinePhone,
      ...(Array.isArray(l.phones) ? l.phones : [])
    ].filter(Boolean).map(x => String(x).trim());

    for (const cand of sidecarCandidates) {
      const pInfo = parsePhoneDetails(cand, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : cand.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || cand);
      }
      if (pInfo.isMobile && !pInfo.isVirtualProxy && !res.mobilePhone) {
        res.mobilePhone = pInfo.mobile || cand;
        res.isMobile = true;
        res.whatsappLink = l.whatsappLink || pInfo.whatsappLink || `https://wa.me/${String(res.mobilePhone).replace(/\D/g, '')}`;
        res.whatsappAvailable = true;
      } else if (pInfo.isLandline && !res.landlinePhone) {
        res.landlinePhone = pInfo.landline || cand;
        res.isLandline = true;
      }
    }

    if (l.email && isValidBusinessEmail(l.email) && !res.email) res.email = l.email;
    for (const k of ['instagram', 'facebook', 'linkedin', 'youtube']) {
      const cleanSoc = sanitizeSocialUrl(l[k] || '', k);
      if (cleanSoc && !res[k]) res[k] = cleanSoc;
    }
    for (const k of ['mapsLink', 'address', 'rating', 'reviewsCount', 'website']) {
      if (l[k] && !res[k]) res[k] = l[k];
    }
  }

  res.phones = Array.from(phonesMap.values());
  res.phone = res.mobilePhone || res.landlinePhone || res.phones[0] || '';

  if (res.email && isValidBusinessEmail(res.email)) {
    const mxOk = await checkDomainMx(res.email);
    if (mxOk === false) res.email = '';
    else if (mxOk === true) res.emailVerified = true;
  }

  if (website && res.mobilePhone && res.instagram && res.facebook && res.email) return res;

  // Query working Yahoo + TLS SERP first (plain Node Bing gets honeypot decoys / JS shells)
  const serpRes = await rescueEmailAndWebsiteViaSerp({ ...leadContext, name, city, country: cc, phone: res.phone || leadContext.phone }, cc);
  const mergedPhones = Array.from(new Set([...(res.phones || []), ...(serpRes.phones || [])]));
  const phone = res.mobilePhone || res.landlinePhone || res.phone || serpRes.mobilePhone || serpRes.phone || mergedPhones[0] || '';
  if (serpRes.instagram || serpRes.facebook || serpRes.email || serpRes.website || serpRes.mobilePhone) {
    return {
      ...serpRes,
      ...res,
      phones: mergedPhones,
      phone,
      mobilePhone: res.mobilePhone || serpRes.mobilePhone || '',
      landlinePhone: res.landlinePhone || serpRes.landlinePhone || '',
      whatsappLink: res.whatsappLink || serpRes.whatsappLink || ''
    };
  }

  const queryStr = `"${name}" ${city} (instagram OR facebook OR linkedin OR phone)`;
  const bingHtml = await httpsGetText(`https://www.bing.com/search?adlt=strict&q=${encodeURIComponent(queryStr)}`, 3800);
  if (bingHtml && !/lowyat\.net|answers\.microsoft\.com/i.test(bingHtml) && bingMatchesLeadIdentity(bingHtml, { ...leadContext, name, city, country: cc, phone: res.phone || leadContext.phone })) {
    const parsed = parseDossierHtml(bingHtml, cc);
    const allMergedPhones = Array.from(new Set([...mergedPhones, ...(parsed.phones || [])]));
    const bestPhone = phone || parsed.mobilePhone || parsed.phone || allMergedPhones[0] || '';
    return {
      ...parsed,
      ...serpRes,
      ...res,
      phones: allMergedPhones,
      phone: bestPhone,
      mobilePhone: res.mobilePhone || serpRes.mobilePhone || parsed.mobilePhone || '',
      landlinePhone: res.landlinePhone || serpRes.landlinePhone || parsed.landlinePhone || '',
      whatsappLink: res.whatsappLink || serpRes.whatsappLink || parsed.whatsappLink || ''
    };
  }
  return {
    ...serpRes,
    ...res,
    phones: mergedPhones,
    phone,
    mobilePhone: res.mobilePhone || serpRes.mobilePhone || '',
    landlinePhone: res.landlinePhone || serpRes.landlinePhone || '',
    whatsappLink: res.whatsappLink || serpRes.whatsappLink || ''
  };
}

function applyHuntedToLead(lead, hunted) {
  let changed = false;
  if (!hunted) return false;
  const cc = String(lead.country || 'IN').toUpperCase();

  const allHuntedCands = [
    hunted.phone, hunted.mobilePhone, hunted.landlinePhone,
    ...(Array.isArray(hunted.phones) ? hunted.phones : [])
  ].filter(Boolean).map(x => String(x).trim());

  if (allHuntedCands.length > 0) {
    const existingList = [
      lead.phone, lead.mobilePhone, lead.landlinePhone,
      ...(Array.isArray(lead.phones) ? lead.phones : [])
    ].filter(Boolean).map(x => String(x).trim());

    const phonesMap = new Map();
    for (const p of existingList) {
      const pInfo = parsePhoneDetails(p, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : p.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || p);
      }
    }

    const prevCount = phonesMap.size;
    for (const p of allHuntedCands) {
      const pInfo = parsePhoneDetails(p, cc);
      const d10 = pInfo.primary ? pInfo.primary.replace(/\D/g, '').slice(-10) : p.replace(/\D/g, '').slice(-10);
      if (d10 && !BLACKLISTED_PHONES.has(d10) && !isDummyPhoneDigits(d10) && !phonesMap.has(d10)) {
        phonesMap.set(d10, pInfo.primary || p);
      }
      if (pInfo.isMobile && !pInfo.isVirtualProxy && (!lead.mobilePhone || lead.mobileVerified !== 'Yes')) {
        lead.mobilePhone = pInfo.mobile || p;
        lead.isMobile = true;
        lead.isVirtualProxy = false;
        lead.verified = true;
        lead.whatsappAvailable = true;
        lead.whatsappLink = pInfo.whatsappLink || `https://wa.me/${String(lead.mobilePhone).replace(/\D/g, '')}`;
        lead.mobileVerified = 'Yes';
        changed = true;
      } else if (pInfo.isLandline && !lead.landlinePhone) {
        lead.landlinePhone = pInfo.landline || p;
        lead.isLandline = true;
        changed = true;
      }
    }

    if (phonesMap.size > prevCount) {
      lead.phones = Array.from(phonesMap.values());
      changed = true;
    }
  }

  if (!lead.phone || (lead.mobilePhone && lead.phone !== lead.mobilePhone && !lead.landlinePhone)) {
    lead.phone = lead.mobilePhone || lead.landlinePhone || lead.phones?.[0] || lead.phone || '';
  }
  if (hunted.website && !lead.website) { lead.website = hunted.website; changed = true; }
  if (hunted.placeId && !lead.placeId) { lead.placeId = hunted.placeId; changed = true; }
  if (hunted.email && isValidBusinessEmail(hunted.email) && (!lead.email || !isValidBusinessEmail(lead.email))) {
    lead.email = hunted.email.toLowerCase();
    lead.emails = Array.from(new Set([...(lead.emails || []).filter(isValidBusinessEmail), lead.email]));
    changed = true;
  }
  for (const k of ['instagram', 'facebook', 'linkedin', 'twitter', 'youtube', 'mapsLink']) {
    if (hunted[k] && !lead[k]) { lead[k] = hunted[k]; changed = true; }
  }
  if (hunted.decisionMaker && !lead.decisionMaker) { lead.decisionMaker = hunted.decisionMaker; changed = true; }
  if (hunted.mapsLink && !lead.googleMapsUrl) { lead.googleMapsUrl = hunted.mapsLink; changed = true; }
  if (hunted.rating && !lead.rating) { lead.rating = hunted.rating; changed = true; }
  if (hunted.reviewsCount && !lead.reviewsCount) { lead.reviewsCount = hunted.reviewsCount; changed = true; }
  if (hunted.address && (!lead.address || lead.address === lead.city)) {
    const cityLow = String(lead.city || '').toLowerCase();
    const huntedLow = String(hunted.address || '').toLowerCase();
    const outOfDelhiState = /\bdelhi\b/.test(cityLow) && /\b(?:andhra\s+pradesh|vijayawada|maharashtra|mumbai|karnataka|bengaluru|tamil\s+nadu|chennai|telangana|hyderabad|gujarat|kerala|west\s+bengal|kolkata)\b/i.test(huntedLow);
    if (!outOfDelhiState) {
      lead.address = hunted.address;
      changed = true;
    }
  }
  return changed;
}

const _lastEnrichEmit = new Map();
function finalizeEnrichedLead(lead, sessionId) {
  const socials = [lead.instagram, lead.facebook, lead.linkedin, lead.twitter, lead.youtube].filter(Boolean);
  lead.socialMediaCount = socials.length;
  lead._socialCount = socials.length;
  store.saveVendor(lead, sessionId);
  const sid = sessionId || lead.sessionId || null;
  sse.broadcastVendor(lead, sid);
  if (sid) {
    const now = Date.now();
    if (_lastEnrichEmit.size > 200) _lastEnrichEmit.clear();
    if (now - (_lastEnrichEmit.get(sid) || 0) >= 1800) {
      _lastEnrichEmit.set(sid, now);
      const sessIdsCount = typeof store.getSessionLeadCount === 'function' ? store.getSessionLeadCount(sid) : 0;
      if (sessIdsCount > 1000) {
        sse.broadcastProgress({ sessionId: sid, status: 'running', vendorsFound: sessIdsCount, enrichedHeartbeat: true }, sid);
        return;
      }
      const sessLeads = store.getVendorsBySession(sid);
      let phonesFound = 0, mobilesFound = 0, landlinesFound = 0, emailsFound = 0;
      for (const l of sessLeads) {
        if (l.mobilePhone || l.isMobile) { mobilesFound++; phonesFound++; }
        else if (l.phone || l.landlinePhone) { landlinesFound++; phonesFound++; }
        if (l.email || (Array.isArray(l.emails) && l.emails.length > 0)) emailsFound++;
      }
      sse.broadcastProgress({ sessionId: sid, status: 'running', vendorsFound: sessLeads.length, phonesFound, mobilesFound, landlinesFound, emailsFound }, sid);
    }
  }
}

async function enrichVendor(vendorId) {
  const lead = store.getVendorById(vendorId);
  if (!lead) return { ok: false, message: 'Vendor not found in active store' };
  const country = lead.country || 'IN';
  if (lead.website && !isSharedDirectoryHost(lead.website)) { try { await extractDeepBusinessContacts(lead, country); } catch (_) {} }
  if (!lead.phone || !lead.mobilePhone || !lead.instagram || !lead.facebook || !lead.email) {
    try {
      const hunted = await huntOnlineDossier(lead.name, lead.locality, lead.city, country, lead.website, lead.placeId);
      applyHuntedToLead(lead, hunted);
    } catch (_) {}
  }
  finalizeEnrichedLead(lead, lead.sessionId);
  return { ok: true, success: true, vendor: lead };
}

const websiteQueue = [];
const zeroPhoneRescueQueue = [];
const phoneRescueQueue = [];
const socialEnrichQueue = [];
const stoppedSessions = new Set();
let activeWebWorkers = 0;
let activeRescueWorkers = 0;
let activeSocialWorkers = 0;

function abortSessionEnrichment(sessionId) {
  if (!sessionId) return;
  stoppedSessions.add(sessionId);
  if (stoppedSessions.size > 40) {
    const first = stoppedSessions.values().next().value;
    stoppedSessions.delete(first);
  }
  const keep = (item) => item && item.sessionId !== sessionId;
  for (const q of [websiteQueue, zeroPhoneRescueQueue, phoneRescueQueue, socialEnrichQueue]) {
    const filtered = q.filter(keep);
    q.length = 0;
    q.push(...filtered);
  }
}

function getWorkerLimits() {
  const prof = HardwareSafetyEngine.getProfile();
  return {
    maxWeb: Math.max(1, Math.min(18, Number(prof.webEnrichWorkers) || 1)),
    maxRescue: Math.max(1, Math.min(10, Number(prof.huntWorkers) || 1)),
    maxSocial: prof.isThrottled ? 1 : Math.max(1, Math.min(4, Number(prof.huntWorkers) || 1))
  };
}

function getQueueLimits(profOverride = null) {
  const prof = profOverride || HardwareSafetyEngine.getProfile();
  const gb = Number(prof.totalGb) || 1;
  if (gb <= 1.2 || prof.isThrottled) {
    return {
      maxWeb: 350,
      maxZeroPhone: 250,
      maxUpgradePhone: 120,
      maxSocial: 150,
      socialDeferZeroThreshold: 35
    };
  }
  if (gb <= 2.5) {
    return {
      maxWeb: 900,
      maxZeroPhone: 450,
      maxUpgradePhone: 250,
      maxSocial: 350,
      socialDeferZeroThreshold: 150
    };
  }
  return {
    maxWeb: 2500,
    maxZeroPhone: 800,
    maxUpgradePhone: 500,
    maxSocial: 1200,
    socialDeferZeroThreshold: 350
  };
}

function getEnricherStats() {
  return {
    activeWebWorkers,
    activeRescueWorkers,
    activeSocialWorkers,
    activeHuntWorkers: activeRescueWorkers + activeSocialWorkers,
    websiteQueue: websiteQueue.length,
    hunterQueue: zeroPhoneRescueQueue.length + phoneRescueQueue.length + socialEnrichQueue.length
  };
}

function enqueuePhoneRescue(item, lead) {
  if (!item || !lead) return;
  const limits = getQueueLimits();
  const hasAnyPhone = Boolean(lead.phone || lead.mobilePhone || lead.landlinePhone);
  if (!hasAnyPhone) {
    if (zeroPhoneRescueQueue.length < limits.maxZeroPhone) {
      zeroPhoneRescueQueue.push(item);
      pumpPhoneRescueQueue();
    }
    return;
  }
  if (!lead.mobilePhone && phoneRescueQueue.length < limits.maxUpgradePhone) {
    phoneRescueQueue.push(item);
    pumpPhoneRescueQueue();
  }
}

function pumpWebsiteQueue() {
  const { maxWeb } = getWorkerLimits();
  while (activeWebWorkers < maxWeb && websiteQueue.length > 0) {
    const item = websiteQueue.shift();
    if (!item || stoppedSessions.has(item.sessionId)) continue;
    activeWebWorkers++;
    (async () => {
      try {
        const { lead, sessionId, country } = item;
        const changed = await extractDeepBusinessContacts(lead, country);
        if (stoppedSessions.has(sessionId)) return;
        if (changed) finalizeEnrichedLead(lead, sessionId);
        const limits = getQueueLimits();
        if (!lead.mobilePhone) {
          enqueuePhoneRescue(item, lead);
        } else if ((!lead.email || !lead.instagram || !lead.facebook) && socialEnrichQueue.length < limits.maxSocial) {
          socialEnrichQueue.push(item);
          pumpSocialQueue();
        }
      } catch (_) {} finally {
        activeWebWorkers--;
        pumpWebsiteQueue();
      }
    })();
  }
}

function pumpPhoneRescueQueue() {
  const { maxRescue } = getWorkerLimits();
  while (activeRescueWorkers < maxRescue && (zeroPhoneRescueQueue.length > 0 || phoneRescueQueue.length > 0)) {
    // Priority Tier 1: Leads with zero phone (!phone && !mobilePhone && !landlinePhone) ALWAYS drain first
    const item = zeroPhoneRescueQueue.length > 0 ? zeroPhoneRescueQueue.shift() : phoneRescueQueue.shift();
    if (!item || stoppedSessions.has(item.sessionId)) continue;
    activeRescueWorkers++;
    (async () => {
      try {
        const { lead, sessionId, country } = item;
        if (!lead.mobilePhone && !stoppedSessions.has(sessionId)) {
          const rescued = await rescuePhoneAndBasics(lead, country);
          if (!stoppedSessions.has(sessionId) && applyHuntedToLead(lead, rescued)) {
            finalizeEnrichedLead(lead, sessionId);
          }
        }
        if (!stoppedSessions.has(sessionId)) {
          const limits = getQueueLimits();
          if (lead.website && !isSharedDirectoryHost(lead.website) && (!lead.email || !lead.instagram || !lead.facebook) && websiteQueue.length < limits.maxWeb) {
            websiteQueue.push(item);
            pumpWebsiteQueue();
          } else if ((!lead.email || !lead.instagram || !lead.facebook) && socialEnrichQueue.length < limits.maxSocial) {
            socialEnrichQueue.push(item);
            pumpSocialQueue();
          }
        }
      } catch (_) {} finally {
        activeRescueWorkers--;
        pumpPhoneRescueQueue();
        const limits = getQueueLimits();
        if (zeroPhoneRescueQueue.length === 0 && phoneRescueQueue.length < Math.min(150, limits.maxUpgradePhone)) pumpSocialQueue();
      }
    })();
  }
}

function pumpSocialQueue() {
  const limits = getQueueLimits();
  if (zeroPhoneRescueQueue.length > limits.socialDeferZeroThreshold) return;
  const { maxSocial } = getWorkerLimits();
  const limit = phoneRescueQueue.length > 80 ? Math.min(2, maxSocial) : maxSocial;
  while (activeSocialWorkers < limit && socialEnrichQueue.length > 0) {
    const item = socialEnrichQueue.shift();
    if (!item || stoppedSessions.has(item.sessionId)) continue;
    activeSocialWorkers++;
    (async () => {
      try {
        const { lead, sessionId, country } = item;
        const missingSocialOrEmail = !lead.email || !lead.website || !lead.instagram || !lead.facebook;
        if (missingSocialOrEmail && !stoppedSessions.has(sessionId)) {
          const hadWebsite = Boolean(lead.website);
          const serpHunted = await rescueEmailAndWebsiteViaSerp(lead, country).catch(() => null);
          let updated = serpHunted ? applyHuntedToLead(lead, serpHunted) : false;
          if (!hadWebsite && lead.website && !stoppedSessions.has(sessionId)) {
            if (await extractDeepBusinessContacts(lead, country).catch(() => false)) updated = true;
          }
          if ((!lead.email || !lead.instagram || !lead.facebook) && !stoppedSessions.has(sessionId) && (await isTlsSidecarHealthy())) {
            const safeSite = lead.website && !isSharedDirectoryHost(lead.website) ? lead.website : '';
            const hunted = await postJson(`${(process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '')}/enrich/lead`, {
              name: lead.name, locality: lead.locality, city: lead.city, country, website: safeSite
            }, 20000);
            if (!stoppedSessions.has(sessionId) && hunted?.success && hunted.lead && bingMatchesLeadIdentity(JSON.stringify(hunted.lead), lead) && applyHuntedToLead(lead, hunted.lead)) {
              updated = true;
            }
          }
          if (updated && !stoppedSessions.has(sessionId)) finalizeEnrichedLead(lead, sessionId);
        }
      } catch (_) {} finally {
        activeSocialWorkers--;
        pumpSocialQueue();
      }
    })();
  }
}

function queueLeadEnrichment(lead, sessionId, country = 'IN') {
  if (!lead || stoppedSessions.has(sessionId)) return;
  const limits = getQueueLimits();
  const hasAnyPhone = Boolean(lead.phone || lead.mobilePhone || lead.landlinePhone);
  const hasOfficialWebsite = Boolean(lead.website && !isSharedDirectoryHost(lead.website));
  const needsWeb = hasOfficialWebsite && (!lead.email || !lead.mobilePhone || !lead.instagram || !lead.facebook || !lead.linkedin || !lead.whatsappLink);
  if (needsWeb && websiteQueue.length < limits.maxWeb) {
    websiteQueue.push({ lead, sessionId, country });
    pumpWebsiteQueue();
    return;
  }
  if (!hasAnyPhone || !lead.mobilePhone) {
    enqueuePhoneRescue({ lead, sessionId, country }, lead);
    return;
  }
  if ((!lead.email || !lead.instagram || !lead.facebook) && socialEnrichQueue.length < limits.maxSocial) {
    socialEnrichQueue.push({ lead, sessionId, country });
    pumpSocialQueue();
  }
}

async function drainSessionEnrichment(sessionId, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const hasZero = zeroPhoneRescueQueue.some((i) => i.sessionId === sessionId);
    const hasUpgrade = phoneRescueQueue.some((i) => i.sessionId === sessionId);
    const hasWeb = websiteQueue.some((i) => i.sessionId === sessionId);
    const hasSocial = socialEnrichQueue.some((i) => i.sessionId === sessionId);
    const activeTotal = activeRescueWorkers + activeWebWorkers + activeSocialWorkers;
    if (!hasZero && !hasUpgrade && !hasWeb && !hasSocial && activeTotal === 0) break;
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function drainPhoneRescue(sessionId, timeoutMs = 18000) {
  return drainSessionEnrichment(sessionId, timeoutMs);
}

async function enrichBatchLeads(ids = [], sessionId = null) {
  const limits = getQueueLimits();
  const idList = Array.isArray(ids) ? ids.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 250) : [];
  let queuedWeb = 0;
  let queuedHunt = 0;
  for (const id of idList) {
    const lead = store.getVendorById(id) || store.vendors?.get?.(id);
    if (!lead) continue;
    const country = lead.country || 'IN';
    const sid = lead.sessionId || sessionId || null;
    if (lead.website && !isSharedDirectoryHost(lead.website) && websiteQueue.length < limits.maxWeb) {
      websiteQueue.push({ lead, sessionId: sid, country });
      queuedWeb++;
    } else if (!lead.mobilePhone && phoneRescueQueue.length < limits.maxUpgradePhone) {
      phoneRescueQueue.push({ lead, sessionId: sid, country });
      queuedHunt++;
    } else if (socialEnrichQueue.length < limits.maxSocial) {
      socialEnrichQueue.push({ lead, sessionId: sid, country });
      queuedHunt++;
    }
  }
  if (queuedWeb > 0) pumpWebsiteQueue();
  if (queuedHunt > 0) { pumpPhoneRescueQueue(); pumpSocialQueue(); }
  return { ok: true, queued: queuedWeb + queuedHunt, queuedWeb, queuedHunt, stats: getEnricherStats() };
}

module.exports = {
  enrichVendor,
  huntOnlineDossier,
  rescuePhoneAndBasics,
  rescueEmailAndWebsiteViaSerp,
  parseSerpCardsForLead,
  queueLeadEnrichment,
  drainPhoneRescue,
  drainSessionEnrichment,
  abortSessionEnrichment,
  enrichBatchLeads,
  getEnricherStats,
  getQueueLimits
};
