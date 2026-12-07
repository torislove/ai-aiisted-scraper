'use strict';

/**
 * server/src/engines/contactExtractor/index.js
 * High-Speed Pure HTTP + JSON-LD + Microdata Business Contact & Social Extractor.
 * Zero Chromium instances. Follows bounded same-origin contact/about links, parses page text,
 * tel:/mailto:/JSON-LD signals, and falls back to the TLS Sidecar.
 */

const http = require('http');
const https = require('https');
const { URL } = require('url');
const { crawlWebsiteContactsTls } = require('../tlsSidecar');
const { renderPageLightpanda } = require('../lightpanda');
const { parsePhoneDetails, extractPhonesFromText, BLACKLISTED_PHONES } = require('../phoneUtils');
const { isValidBusinessEmail, checkDomainMx, getRegistrableDomain, sanitizeSocialUrl, isSharedDirectoryHost } = require('../../taxonomy/safetyFilter');
const { resolveSafePublicHost } = require('../../middleware/security');

let activeLightpanda = 0;
const MAX_LIGHTPANDA_CONCURRENT = 2;

const IGNORE_IG = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'popular', 'tags', 'hashtag', 'directory', 'search', 'about', 'legal', 'accounts', 'developer', 'o1']);
const IGNORE_FB = new Set(['2008', 'people', 'p', 'sharer', 'sharer.php', 'share', 'share.php', 'wordpresscom', 'groups', 'events', 'help', 'pages', 'tr', 'plugins', 'dialog', 'privacy', 'policies', 'login', 'recover', 'watch', 'marketplace', 'pg', 'directory', 'hashtag', 'search']);
const IGNORE_EMAIL_RE = /\.(png|jpe?g|webp|gif|svg|css|js)$|sentry|example\.com|wixpress|domain\.com|noreply@|john@email\.com|robert@broofa\.com|@broofa\.com|@email\.com|@crazygames\.com|@test\.com|@yourdomain|@company\.com/i;

function normalizeUrl(targetUrl) {
  if (!targetUrl) return '';
  let u = String(targetUrl).trim();
  if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'https://' + u;
  return u;
}

async function fetchText(targetUrl, timeoutMs = 3000, hops = 0) {
  if (hops > 3 || timeoutMs < 400) return '';
  let parsed;
  try {
    const u = normalizeUrl(targetUrl);
    if (!u) return '';
    parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const isPublic = await resolveSafePublicHost(parsed.hostname);
    if (!isPublic) return '';
  } catch (_) {
    return '';
  }

  return new Promise((resolve) => {
    try {
      const transport = parsed.protocol === 'https:' ? https : http;
      const req = transport.get(parsed, {
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
        }
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          try {
            const redirectUrl = new URL(res.headers.location, parsed).toString();
            return fetchText(redirectUrl, timeoutMs - 400, hops + 1).then(resolve);
          } catch (_) { return resolve(''); }
        }
        if (res.statusCode !== 200) { res.resume(); return resolve(''); }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', chunk => {
          data += chunk;
          if (data.length > 220000) { res.destroy(); resolve(data); }
        });
        res.on('end', () => resolve(data));
        res.on('error', () => resolve(data || ''));
      });
      req.on('error', () => resolve(''));
      req.on('timeout', () => { req.destroy(); resolve(''); });
    } catch (_) { resolve(''); }
  });
}

const CONTACT_PATHS = [
  ['/contact', 1], ['/contact-us', 1], ['/about', 1],
  ['/reservations', 1], ['/booking', 1], ['/bookings', 1], ['/enquire', 1], ['/enquiry', 1],
  ['/contactme', 2], ['/contact-me', 2], ['/contact_us', 2], ['/contactus', 2],
  ['/contactenos', 2], ['/contacto', 2], ['/contacter', 2], ['/contatto', 2],
  ['/contato', 2], ['/get-in-touch', 2], ['/reach-us', 2], ['/reach-out', 2],
  ['/nous-contacter', 2], ['/fale-conosco', 2], ['/kontakt', 2],
  ['/concierge', 2], ['/travel-desk', 2], ['/tours', 2], ['/packages', 2], ['/tariff', 2],
  ['/about-us', 3], ['/team', 3], ['/staff', 3], ['/doctors', 3],
  ['/appointments', 3], ['/locations', 3]
];
const CONTACT_LINK_RE = /contact|reach[\s_-]*(?:us|out)|get[\s_-]*in[\s_-]*touch|talk[\s_-]*to[\s_-]*us|speak[\s_-]*to[\s_-]*us|write[\s_-]*to[\s_-]*us|email[\s_-]*us|call[\s_-]*us|phone[\s_-]*us|message[\s_-]*us|send[\s_-]*(?:us[\s_-]*)?(?:a[\s_-]*)?message|(?:enquir|inquir)[ye]|customer[\s_-]*(?:care|support|service)|support[\s_-]*us|appointment|book(?:ing|[\s_-]*(?:now|a))|reserv(?:ation|e)|concierge|travel[\s_-]*desk|tariff|tours?|packages?|request[\s_-]*a[\s_-]*call|find[\s_-]*us|cont[aá]ct|cont[aá]ctenos|contacto|contacter|contatto|contato|fale[\s_-]*conosco|nous[\s_-]*contacter|kontakt/i;
const RELATED_LINK_RE = /about|team|staff|doctor|appointment|location|branch|clinic|office|tour|package|resort|hotel/i;
const HOSPITALITY_EMAIL_PREFIX_RE = /^(?:reservations?|bookings?|frontdesk|concierge|tours?|holidays?|travel|packages?|desk|gm|info|contact|hello|sales|support|enquir(?:y|ies))@/i;
const INTERNAL_PAGE_SKIP_RE = /\.(pdf|jpg|jpeg|png|gif|svg|css|js|zip|woff2?|ttf|ico|mp4|mp3)$/i;

function discoverContactSubpages(homeHtml, baseUrl) {
  let base;
  try { base = new URL(baseUrl); } catch (_) { return []; }
  const root = base.origin;
  const candidates = new Map();
  const add = (rawUrl, priority = 1) => {
    try {
      const url = new URL(String(rawUrl).replace(/&amp;/gi, '&'), base);
      if (url.origin !== root || !/^https?:$/.test(url.protocol) || INTERNAL_PAGE_SKIP_RE.test(url.pathname)) return;
      url.hash = '';
      const normalized = url.toString().replace(/\/$/, '') || root;
      candidates.set(normalized, Math.min(priority, candidates.get(normalized) ?? priority));
    } catch (_) { }
  };

  // Contact details for deep profile URLs are commonly published at the root.
  if (base.pathname.split('/').filter(Boolean).length > 0) {
    for (const path of ['/contact', '/contact-us', '/about']) add(`${root}${path}`, 0);
  }
  for (const [path, priority] of CONTACT_PATHS) add(`${root}${path}`, priority);

  const anchorRe = /<a\b([^>]*?)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;
  while (homeHtml && (match = anchorRe.exec(homeHtml)) !== null) {
    const attributes = `${match[1]} ${match[3]}`;
    const href = match[2];
    const label = match[4].replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/\s+/g, ' ');
    if (CONTACT_LINK_RE.test(`${href} ${attributes} ${label}`)) add(href, 0);
    else if (RELATED_LINK_RE.test(`${href} ${attributes} ${label}`)) add(href, 3);
    else add(href, 4);
  }

  return [...candidates.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 8)
    .map(([url]) => url);
}

// Decode Cloudflare's data-cfemail obfuscation.
function decodeCfEmail(hex) {
  try {
    const key = parseInt(String(hex).slice(0, 2), 16);
    const bytes = [];
    for (let i = 2; i < String(hex).length; i += 2) bytes.push(parseInt(String(hex).slice(i, i + 2), 16) ^ key);
    return Buffer.from(bytes).toString('utf8');
  } catch (_) { return ''; }
}

// Decode "name [at] domain [dot] com" style obfuscation.
function decodeObfuscatedEmails(text) {
  if (!text) return [];
  const deob = String(text)
    .replace(/\s*[\(\[\{]\s*at\s*[\)\]\}]\s*/gi, '@')
    .replace(/\s*[\(\[\{]\s*dot\s*[\)\]\}]\s*/gi, '.')
    .replace(/&#64;|&commat;/gi, '@')
    .replace(/%40/gi, '@')
    .replace(/\s+@\s+/g, '@')
    .replace(/\s*\.\s*/g, '.');
  return (deob.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g) || []).map((e) => e.toLowerCase());
}

function extractJsonLdSignals(html, signals) {
  const ldRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ldRe.exec(html)) !== null) {
    try {
      const raw = JSON.parse(m[1]);
      const items = Array.isArray(raw) ? raw : [raw];
      for (const obj of items) {
        if (!obj || typeof obj !== 'object') continue;
        signals.objects.push(obj);
        if (obj.telephone) signals.phones.push(String(obj.telephone));
        if (obj.email) signals.emails.push(String(obj.email).replace(/^mailto:/i, '').trim().toLowerCase());
        if (obj.logo) {
          const lUrl = typeof obj.logo === 'string' ? obj.logo : (obj.logo?.url || '');
          if (lUrl) signals.logos.push(String(lUrl).trim());
        }
        if (obj.image) {
          const iUrl = typeof obj.image === 'string' ? obj.image : (obj.image?.url || (Array.isArray(obj.image) ? obj.image[0] : ''));
          if (iUrl) signals.photos.push(String(iUrl).trim());
        }
        const sameAs = Array.isArray(obj.sameAs) ? obj.sameAs : (obj.sameAs ? [obj.sameAs] : []);
        for (const s of sameAs) signals.links.push(String(s));
      }
    } catch (_) { }
  }
}

function matchSocialHandle(html, extraLinksText, regex, ignoredSet) {
  const combined = `${extraLinksText}\n${html}`;
  let m;
  while ((m = regex.exec(combined)) !== null) {
    const handle = String(m[1] || '').replace(/[/?#].*$/, '').trim();
    if (handle && handle.length >= 3 && !ignoredSet.has(handle.toLowerCase())) {
      return handle;
    }
  }
  return '';
}

function parseContactDataFromHtml(html, countryCode = 'IN') {
  if (!html) return null;
  const ldSignals = { phones: [], emails: [], links: [], objects: [], logos: [], photos: [] };
  extractJsonLdSignals(html, ldSignals);

  const mailtoMatches = [];
  const mailRe = /href=["']mailto:([^"'?#\s>]+)/gi;
  let mm;
  while ((mm = mailRe.exec(html)) !== null) {
    try { mailtoMatches.push(decodeURIComponent(mm[1]).trim().toLowerCase()); } catch (_) { mailtoMatches.push(mm[1].trim().toLowerCase()); }
  }

  const telMatches = [];
  const telRe = /href=["']tel:([^"'>]+)["']/gi;
  let tm;
  while ((tm = telRe.exec(html)) !== null) {
    try { telMatches.push(decodeURIComponent(tm[1]).trim()); } catch (_) { telMatches.push(tm[1].trim()); }
  }

  const textEmails = (html.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g) || []).map(e => e.toLowerCase());
  const cfEmails = [];
  const cfRe = /data-cfemail=["']([0-9a-f]+)["']/gi;
  let cfM;
  while ((cfM = cfRe.exec(html)) !== null) {
    const decoded = decodeCfEmail(cfM[1]);
    if (decoded) cfEmails.push(decoded.toLowerCase());
  }
  const obfuscatedEmails = decodeObfuscatedEmails(html);
  const emails = Array.from(new Set([...ldSignals.emails, ...mailtoMatches, ...textEmails, ...cfEmails, ...obfuscatedEmails]))
    .filter((e) => !IGNORE_EMAIL_RE.test(e) && isValidBusinessEmail(e))
    .slice(0, 6);

  const strippedText = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  let mobilePhone = null;
  let landlinePhone = null;
  let whatsappLink = null;

  for (const rawTel of [...ldSignals.phones, ...telMatches]) {
    const info = parsePhoneDetails(rawTel, countryCode);
    if (info.mobile && !mobilePhone) {
      mobilePhone = info.mobile;
      whatsappLink = info.whatsappLink;
    } else if (info.landline && !landlinePhone) {
      landlinePhone = info.landline;
    }
  }

  const fromText = extractPhonesFromText(`${strippedText}\n${html.match(/wa\.me\/[^\s"'<>]+|api\.whatsapp\.com[^\s"'<>]+/gi)?.join(' ') || ''}`, countryCode);
  if (!mobilePhone && fromText.mobilePhone) {
    mobilePhone = fromText.mobilePhone;
    whatsappLink = fromText.whatsappLink;
  }
  if (!landlinePhone && fromText.landlinePhone) landlinePhone = fromText.landlinePhone;
  if (!whatsappLink && fromText.whatsappLink) whatsappLink = fromText.whatsappLink;

  let decisionMaker = null;
  for (const obj of ldSignals.objects || []) {
    if (obj['@type'] === 'Person' || obj.founder || obj.director) {
      const p = obj.founder || obj.director || (obj['@type'] === 'Person' ? obj : null);
      if (p && (p.name || typeof p === 'string')) {
        decisionMaker = {
          name: String(p.name || p).trim(),
          title: String(p.jobTitle || 'Founder / Director').trim(),
          source: 'json-ld'
        };
        break;
      }
    }
  }

  if (!decisionMaker) {
    const titleRe = /\b(proprietor|founder|co-founder|owner|managing\s+director|general\s+manager|front\s+office\s+manager|reservation\s+manager|hotel\s+manager|tour\s+(?:director|manager|coordinator)|travel\s+(?:consultant|manager)|director|ceo|principal)\b/ig;
    let tm;
    while ((tm = titleRe.exec(strippedText)) !== null) {
      const afterTitle = strippedText.slice(tm.index + tm[0].length, tm.index + tm[0].length + 60);
      const nameMatch = afterTitle.match(/^[ \t]*(?::|-|–|—|\bis\b)?[ \t]*([A-Z][a-z]{1,18}(?:[ \t]+[A-Z][a-z]{1,18}){1,3})\b/);
      if (nameMatch && nameMatch[1] && nameMatch[1].length < 35 && !/^(about|contact|our|the|team|services|home|privacy|of|is|apartment|hotel|company|building)\b/i.test(nameMatch[1])) {
        decisionMaker = {
          name: nameMatch[1].trim(),
          title: tm[1].toUpperCase(),
          source: 'page-text'
        };
        break;
      }
    }
  }

  const extraLinksText = ldSignals.links.join('\n');
  const igHandle = matchSocialHandle(html, extraLinksText, /instagram\.com\/([a-zA-Z0-9_.-]+)/gi, IGNORE_IG);
  const fbHandle = matchSocialHandle(html, extraLinksText, /(?:www\.|m\.|mbasic\.)?(?:facebook|fb)\.com\/([a-zA-Z0-9_.-]+)/gi, IGNORE_FB);
  const liMatch = `${extraLinksText}\n${html}`.match(/linkedin\.com\/((?:company|in)\/[a-zA-Z0-9_.-]+)/i);
  const twMatch = `${extraLinksText}\n${html}`.match(/(?:twitter|x)\.com\/([a-zA-Z0-9_]{2,})/i);
  const ytMatch = `${extraLinksText}\n${html}`.match(/youtube\.com\/(?:@|channel\/|c\/)([a-zA-Z0-9_.-]+)/i);

  const ogM = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const ogImage = ogM ? ogM[1].trim() : '';

  const photoCandidate = ldSignals.photos[0] || ogImage || '';
  const logoCandidate = ldSignals.logos[0] || '';

  return {
    emails,
    mobilePhone,
    landlinePhone,
    whatsappLink,
    decisionMaker,
    photo: photoCandidate,
    logo: logoCandidate,
    instagram: igHandle ? sanitizeSocialUrl(`https://instagram.com/${igHandle}`, 'instagram') || null : null,
    facebook: fbHandle ? sanitizeSocialUrl(`https://facebook.com/${fbHandle}`, 'facebook') || null : null,
    linkedin: liMatch ? sanitizeSocialUrl(`https://linkedin.com/${liMatch[1]}`, 'linkedin') || null : null,
    twitter: twMatch && !['intent', 'share', 'home'].includes(twMatch[1].toLowerCase()) ? sanitizeSocialUrl(`https://x.com/${twMatch[1]}`, 'twitter') || null : null,
    youtube: ytMatch ? sanitizeSocialUrl(`https://youtube.com/@${ytMatch[1]}`, 'youtube') || null : null
  };
}

async function mergeParsedContacts(lead, parsed, countryCode) {
  let changed = false;
  if (!parsed) return false;
  if (parsed.emails?.length > 0) {
    const siteHost = getRegistrableDomain(lead.website || '');
    const checked = [];
    for (const em of parsed.emails) {
      if (!isValidBusinessEmail(em)) continue;
      const mx = await checkDomainMx(em);
      if (mx === false) continue;
      checked.push({
        email: em.toLowerCase(),
        verified: mx === true,
        sameDomain: Boolean(siteHost && em.toLowerCase().endsWith(siteHost)),
        hospPriority: HOSPITALITY_EMAIL_PREFIX_RE.test(em)
      });
    }
    checked.sort((a, b) => Number(b.sameDomain) - Number(a.sameDomain) || Number(b.verified) - Number(a.verified) || Number(b.hospPriority) - Number(a.hospPriority));
    const orderedEmails = checked.map((x) => x.email);
    const mergedEmails = Array.from(new Set([...(lead.emails || []).filter(isValidBusinessEmail), ...orderedEmails]));
    if (orderedEmails.length > 0 && (!lead.email || !isValidBusinessEmail(lead.email) || mergedEmails.length > (lead.emails?.length || 0))) {
      if (!lead.email || !isValidBusinessEmail(lead.email) || (checked[0].sameDomain && !lead.email.endsWith(siteHost))) {
        lead.email = checked[0].email;
        if (checked[0].verified) lead.emailVerified = true;
      }
      lead.emails = mergedEmails;
      changed = true;
    }
  }
  if (parsed.mobilePhone && !lead.mobilePhone) {
    const d10 = parsed.mobilePhone.replace(/\D/g, '').slice(-10);
    if (!BLACKLISTED_PHONES.has(d10)) {
      lead.mobilePhone = parsed.mobilePhone;
      if (!lead.phone) lead.phone = countryCode === 'IN' ? `+91 ${d10.slice(0, 5)} ${d10.slice(5)}` : parsed.mobilePhone;
      lead.isMobile = true;
      lead.verified = true;
      lead.whatsappAvailable = true;
      lead.whatsappLink = parsed.whatsappLink || `https://wa.me/${parsed.mobilePhone.replace(/\D/g, '')}`;
      changed = true;
    }
  }
  if (parsed.landlinePhone && !lead.landlinePhone) {
    lead.landlinePhone = parsed.landlinePhone;
    if (!lead.phone) lead.phone = parsed.landlinePhone;
    lead.isLandline = true;
    changed = true;
  }
  if (parsed.whatsappLink && !lead.whatsappLink) {
    lead.whatsappLink = parsed.whatsappLink;
    lead.whatsappAvailable = true;
    changed = true;
  }
  if (parsed.decisionMaker && !lead.decisionMaker) {
    lead.decisionMaker = parsed.decisionMaker;
    changed = true;
  }
  if (parsed.photo && !lead.photo) {
    lead.photo = parsed.photo;
    changed = true;
  }
  if (parsed.logo && !lead.logo) {
    lead.logo = parsed.logo;
    changed = true;
  }
  for (const field of ['instagram', 'facebook', 'linkedin', 'twitter', 'youtube']) {
    if (parsed[field] && !lead[field]) {
      lead[field] = parsed[field];
      changed = true;
    }
  }
  return changed;
}

const DOMAIN_EMAIL_CACHE = new Map();
const DOMAIN_EMAIL_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_DOMAIN_EMAIL_CACHE = 800;

function setDomainEmailCache(domain, entry) {
  if (!domain) return;
  if (DOMAIN_EMAIL_CACHE.size >= MAX_DOMAIN_EMAIL_CACHE) {
    const oldestKey = DOMAIN_EMAIL_CACHE.keys().next().value;
    if (oldestKey) DOMAIN_EMAIL_CACHE.delete(oldestKey);
  }
  DOMAIN_EMAIL_CACHE.set(domain, entry);
}

async function tryExtensionContactOffload(lead, baseUrl, countryCode) {
  const ownerId = String(lead?.ownerUserId || '').trim();
  if (!ownerId || ownerId === 'default' || process.env.DISABLE_EXTENSION_CONTACT_OFFLOAD === '1') return null;
  try {
    const { getActiveWorkers, dispatchBlindTicket } = require('../../routes/extensionRoutes');
    const edition = lead?.isMaster ? 'master' : 'client';
    if (!getActiveWorkers(ownerId, edition).length) return null;
    const res = await dispatchBlindTicket({
      targetUrl: baseUrl,
      mode: 'extract_contacts',
      userId: ownerId,
      businessName: lead?.name || '',
      timeoutMs: 8000,
      edition
    });
    if (!res?.ok) return null;
    if (res.parsedContacts && typeof res.parsedContacts === 'object') {
      const pc = res.parsedContacts;
      const phoneInfo = extractPhonesFromText(Array.isArray(pc.phones) ? pc.phones.join(' , ') : '', countryCode);
      return {
        emails: Array.isArray(pc.emails) ? pc.emails : [],
        mobilePhone: phoneInfo.mobilePhone || null,
        landlinePhone: phoneInfo.landlinePhone || null,
        whatsappLink: pc.whatsappLink || phoneInfo.whatsappLink || null,
        instagram: pc.instagram || null,
        facebook: pc.facebook || null,
        linkedin: pc.linkedin || null,
        twitter: pc.twitter || null,
        youtube: pc.youtube || null
      };
    }
    if (typeof res.rawBody === 'string' && res.rawBody.trim()) {
      return parseContactDataFromHtml(res.rawBody, countryCode);
    }
  } catch (_) {}
  return null;
}

async function extractDeepBusinessContacts(lead, countryCode = 'IN', opts = {}) {
  if (!lead || !lead.website) return false;
  const baseUrl = normalizeUrl(lead.website).replace(/\/$/, '');
  if (isSharedDirectoryHost(baseUrl)) return false;
  const domain = getRegistrableDomain(baseUrl);
  const cached = domain && DOMAIN_EMAIL_CACHE.get(domain);
  let changed = false;

  // Shared-domain reuse: a hospital site with 40 doctors is crawled once.
  if (cached && cached.expiresAt > Date.now()) {
    if (Array.isArray(cached.emails) && cached.emails.length) {
      if (await mergeParsedContacts(lead, { emails: cached.emails.slice(0, 6) }, countryCode)) changed = true;
    }
    // Email-only backfill must not re-crawl a domain that already produced
    // nothing: 400 doctor profiles on one hospital site are one crawl.
    if (opts.emailOnly) return changed;
  }

  // User-RAM Extension Offload: fetch & parse website HTML on the paired user's browser RAM first.
  const extParsed = await tryExtensionContactOffload(lead, baseUrl, countryCode);
  if (extParsed) {
    if (extParsed.emails?.length && domain) {
      setDomainEmailCache(domain, { emails: extParsed.emails.slice(0, 6), expiresAt: Date.now() + DOMAIN_EMAIL_TTL_MS });
    }
    if (await mergeParsedContacts(lead, extParsed, countryCode)) changed = true;
    if (lead.email && (lead.mobilePhone || lead.instagram || lead.facebook)) return changed;
  }

  try {
    const homeHtml = await fetchText(baseUrl, 4000);
    const subPages = discoverContactSubpages(homeHtml, baseUrl);
    const subHtmls = await Promise.all(subPages.map((u) => fetchText(u, 3000).catch(() => '')));
    const visited = new Set([baseUrl, ...subPages].map((u) => { try { return new URL(u).toString().replace(/\/$/, ''); } catch (_) { return u; } }));
    const nestedContactPages = subHtmls.flatMap((html, index) => {
      if (!html) return [];
      return discoverContactSubpages(html, subPages[index]).filter((url) => {
        try {
          const normalized = new URL(url).toString().replace(/\/$/, '');
          if (visited.has(normalized)) return false;
          visited.add(normalized);
          return true;
        } catch (_) { return false; }
      });
    }).slice(0, 4);
    const nestedHtmls = await Promise.all(nestedContactPages.map((u) => fetchText(u, 2500).catch(() => '')));
    const combinedHtml = [homeHtml, ...subHtmls, ...nestedHtmls].filter(Boolean).join('\n');
    if (combinedHtml.trim()) {
      const parsed = parseContactDataFromHtml(combinedHtml, countryCode);
      if (parsed?.emails?.length && domain) {
        setDomainEmailCache(domain, { emails: parsed.emails.slice(0, 6), expiresAt: Date.now() + DOMAIN_EMAIL_TTL_MS });
      }
      if (await mergeParsedContacts(lead, parsed, countryCode)) changed = true;
      if (opts.emailOnly && lead.email) return changed;
    }
  } catch (_) { }

  if (!lead.email || !lead.mobilePhone || !lead.instagram || !lead.facebook) {
    try {
      const tlsRes = await crawlWebsiteContactsTls(baseUrl, 3);
      if (tlsRes) {
        const phoneJoined = Array.isArray(tlsRes.phones) ? tlsRes.phones.join(' , ') : '';
        const phoneInfo = extractPhonesFromText(phoneJoined, countryCode);
        const adapted = {
          emails: tlsRes.emails || [],
          mobilePhone: phoneInfo.mobilePhone || null,
          landlinePhone: phoneInfo.landlinePhone || null,
          whatsappLink: tlsRes.whatsapp || phoneInfo.whatsappLink || null,
          instagram: tlsRes.socials?.instagram || null,
          facebook: tlsRes.socials?.facebook || null,
          linkedin: tlsRes.socials?.linkedin || null,
          twitter: tlsRes.socials?.twitter || null,
          youtube: tlsRes.socials?.youtube || null
        };
        if (await mergeParsedContacts(lead, adapted, countryCode)) changed = true;
      }
    } catch (_) { }
  }

  if (domain && !DOMAIN_EMAIL_CACHE.has(domain)) {
    setDomainEmailCache(domain, {
      emails: lead.email && isValidBusinessEmail(lead.email) ? [lead.email] : [],
      expiresAt: Date.now() + DOMAIN_EMAIL_TTL_MS
    });
  }
  return changed;
}

module.exports = { extractDeepBusinessContacts, parseContactDataFromHtml, discoverContactSubpages, normalizeUrl };
