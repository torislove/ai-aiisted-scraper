'use strict';

/**
 * engines/socialDork/index.js
 * High-Speed Zero-Browser Multi-Platform Social Hunter (Instagram, Facebook & LinkedIn).
 * Uses Bing + Yahoo + TLS Sidecar with Bing ck/a & Yahoo RU base64 unwrapping (zero DDG deadlocks).
 */

const { normalizeLead } = require('../contract');
const { extractPhonesFromText, parsePhoneDetails } = require('../phoneUtils');
const { serpSemaphore } = require('../../services/concurrency');
const { isUnsafeLeadOrUrl, isValidBusinessEmail, SPAM_ARTICLE_TITLE_RE } = require('../../taxonomy/safetyFilter');
const { classifyQuery, passesUniversalPurityGate } = require('../../taxonomy/classifier');

const SOCIAL_STOP_TOKENS = new Set(['store', 'stores', 'shop', 'shops', 'service', 'services', 'repair', 'repairs', 'center', 'centre', 'centers', 'centres', 'firm', 'firms', 'company', 'companies', 'dealer', 'dealers', 'supplier', 'suppliers', 'club', 'clubs', 'house', 'mart']);

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const BLOCKED_NOISE_RE = /\b(porn|xnxx|xvideos|xhamster|pornhub|eporner|pornmd|erotictube|fuckedtube|iwank|porzo|rat\.xxx|suhag\s*rat|suhagraat|sex\s*videos?|hot\s*sex|xxx|rotten\s*tomatoes|wikipedia\.org|t\.me\/|play\.google\.com|semrush\.com|youtube\.com\/watch|reddit\.com|quora\.com)\b/i;

function unwrapSearchUrl(rawUrl) {
  const s = String(rawUrl || '').replace(/&amp;/gi, '&').trim();
  if (/bing\.com\/ck\/a/i.test(s)) {
    try {
      const enc = new URL(s).searchParams.get('u');
      if (enc && enc.startsWith('a1')) {
        const b64 = enc.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        return Buffer.from(b64, 'base64').toString('utf8');
      }
    } catch (_) {}
  }
  if (/r\.search\.yahoo\.com/i.test(s)) {
    const m = s.match(/\/RU=([^/]+)\//i);
    if (m) {
      try { return decodeURIComponent(m[1]); } catch (_) {}
    }
  }
  if (/duckduckgo\.com\/l\//i.test(s)) {
    try {
      const target = new URL(s.startsWith('//') ? `https:${s}` : s).searchParams.get('uddg');
      if (target) return decodeURIComponent(target);
    } catch (_) {}
  }
  return s;
}

async function fetchSidecarHtml(url, timeoutSec = 8) {
  const sidecarBase = (process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
  try {
    const res = await fetch(`${sidecarBase}/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // unwrap decodes Bing ck/a redirects, otherwise every card URL stays on bing.com
      body: JSON.stringify({ url, timeout: timeoutSec, unwrap: true }),
      signal: AbortSignal.timeout(timeoutSec * 1000 + 1000)
    });
    if (!res.ok) return '';
    const data = await res.json();
    return typeof data?.text === 'string' ? data.text : '';
  } catch (_) {
    return '';
  }
}

const IGNORED_SOCIAL_SEGMENTS = new Set([
  'p', 'reel', 'reels', 'stories', 'explore', 'popular', 'tags', 'hashtag', 'directory',
  'about', 'legal', 'accounts', 'developer', 'sharer', 'sharer.php', 'share', 'share.php',
  'pages', 'groups', 'events', 'watch', 'marketplace', 'help', 'privacy', 'policies', 'login', 'search'
]);

// Short cooldown on DDG 429/challenge, with Yahoo-first + TLS Sidecar routing
let ddgBlockedUntil = 0;
let ddgProbe = null;

async function directFetchSocialHtml(url, timeoutMs = 4500) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return '';
    return await res.text();
  } catch (_) {
    return '';
  }
}

async function ddgSearchHtml(url) {
  if (Date.now() < ddgBlockedUntil) return '';
  if (ddgProbe) return ddgProbe;
  ddgProbe = (async () => {
    let html = await fetchSidecarHtml(url, 4);
    if (!html || !html.includes('result__a')) {
      html = await directFetchSocialHtml(url, 4000);
    }
    if (!html || !html.includes('result__a')) ddgBlockedUntil = Date.now() + 90 * 1000;
    return html || '';
  })().finally(() => { ddgProbe = null; });
  return ddgProbe;
}

async function searchSocialEngineHtml(query, page = 0, { skipFallback = false } = {}) {
  return serpSemaphore.run(async () => {
    const b = Math.max(0, Number(page) || 0) * 10 + 1;
    const yahooUrl = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}&b=${b}`;
    const yahooHtml = (await fetchSidecarHtml(yahooUrl, 4)) || (await directFetchSocialHtml(yahooUrl, 3800));
    if (yahooHtml && (yahooHtml.includes('class="dd algo') || yahooHtml.includes('algo-sr'))) {
      return yahooHtml;
    }
    if (page === 0 && !skipFallback) {
      const ddgLiteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
      const ddgLiteHtml = (Date.now() >= ddgBlockedUntil ? await fetchSidecarHtml(ddgLiteUrl, 4) : '') || '';
      if (ddgLiteHtml && ddgLiteHtml.includes('result-link')) return ddgLiteHtml;
      const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const ddgHtml = await ddgSearchHtml(ddgUrl);
      if (ddgHtml && ddgHtml.includes('result__a')) return ddgHtml;
    }
    return yahooHtml || '';
  });
}

function parseYahooSocialBlocks(html) {
  const results = [];
  if (!html) return results;
  const blocks = html.split(/<div[^>]+class=["'][^"']*\balgo-sr\b[^"']*["']/i);
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i].slice(0, 3500);
    const linkMatch = b.match(/<a[^>]+data-matarget=["']algo["'][^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
      || b.match(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const rawUrl = linkMatch[1];
    const resolved = unwrapSearchUrl(rawUrl);
    if (!resolved || /yahoo\.com\/|yimg\.com|yahoo\.uservoice\.com/i.test(resolved)) continue;
    const h3 = linkMatch[2].match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1]
      || b.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1]
      || linkMatch[2];
    const title = h3.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const snipMatch = b.match(/class=["'][^"']*\bcompText\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const snippet = snipMatch ? snipMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (title && rawUrl) results.push({ rawUrl, title, snippet });
  }
  return results;
}

function parseSocialCards(html) {
  const results = [];
  if (!html) return results;

  if (html.includes('result-link')) {
    const linkRe = /<a[^>]*href=["']([^"']+)["'][^>]*class=["']result-link["'][^>]*>([\s\S]*?)<\/a>/gi;
    const snipRe = /<td[^>]*class=["']result-snippet["'][^>]*>([\s\S]*?)<\/td>/gi;
    const snippets = [];
    let sm;
    while ((sm = snipRe.exec(html)) !== null) snippets.push(sm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    let m;
    let idx = 0;
    while ((m = linkRe.exec(html)) !== null && idx < 30) {
      let url = unwrapSearchUrl(m[1].replace(/&amp;/g, '&'));
      if (url.includes('uddg=')) {
        try {
          const u = new URL(url.startsWith('//') ? `https:${url}` : (url.startsWith('/') ? `https://lite.duckduckgo.com${url}` : url)).searchParams.get('uddg');
          if (u) url = decodeURIComponent(u);
        } catch (_) {}
      }
      const title = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (title && url && /^https?:\/\//i.test(url)) results.push({ title, rawUrl: url, snippet: snippets[idx] || '' });
      idx += 1;
    }
    if (results.length > 0) return results;
  }

  if (html.includes('algo-sr') || html.includes('class="dd algo')) {
    const yCards = parseYahooSocialBlocks(html);
    if (yCards.length > 0) return yCards;
  }

  if (html.includes('b_algo')) {
    const bingBlocks = html.split(/<li\s+class=["']b_algo["']/i);
    for (let i = 1; i < bingBlocks.length; i++) {
      const b = bingBlocks[i];
      const linkMatch = b.match(/<h2>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      const snipMatch = b.match(/<div class=["']b_caption["'][\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
      if (linkMatch) {
        results.push({
          rawUrl: linkMatch[1],
          title: linkMatch[2].replace(/<[^>]+>/g, '').trim(),
          snippet: snipMatch ? snipMatch[1].replace(/<[^>]+>/g, '').trim() : ''
        });
      }
    }
    return results;
  }

  if (html.includes('result__a')) {
    const linkRe = /<a[^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const snipRe = /<a[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    const snippets = [];
    let sm;
    while ((sm = snipRe.exec(html)) !== null) snippets.push(sm[1].replace(/<[^>]+>/g, '').trim());
    let m;
    let idx = 0;
    while ((m = linkRe.exec(html)) !== null && idx < 40) {
      results.push({
        rawUrl: m[1],
        title: m[2].replace(/<[^>]+>/g, '').trim(),
        snippet: snippets[idx] || ''
      });
      idx += 1;
    }
    return results;
  }

  if (html.includes('compTitle')) {
    const yCards = parseYahooSocialBlocks(html);
    if (yCards.length > 0) return yCards;
  }
  if (html.includes('w-gl__result')) {
    const blocks = html.split(/class=["'][^"']*\bw-gl__result\b[^"']*["']/i);
    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i].slice(0, 2000);
      const linkMatch = b.match(/<a[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      const snipMatch = b.match(/class=["'][^"']*\bw-gl__description\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      if (linkMatch) {
        results.push({
          rawUrl: linkMatch[1],
          title: linkMatch[2].replace(/<[^>]+>/g, '').trim(),
          snippet: snipMatch ? snipMatch[1].replace(/<[^>]+>/g, '').trim() : ''
        });
      }
    }
    return results;
  }
  return results;
}

function extractInternationalPhone(text, countryCode = 'IN') {
  const res = extractPhonesFromText(text, countryCode);
  const p = res.mobilePhone ? parsePhoneDetails(res.mobilePhone, countryCode) : null;
  return {
    primary: p?.primary || res.mobilePhone || res.landlinePhone || '',
    mobile: res.mobilePhone || '',
    landline: res.landlinePhone || '',
    isMobile: Boolean(res.mobilePhone),
    whatsapp: res.whatsappLink || ''
  };
}

async function scrapeSocialDorks({
  category,
  location,
  countryCode = 'IN',
  maxPages = 1,
  onLead,
  signal
}) {
  const parts = String(location || '').split(',').map((s) => s.trim()).filter(Boolean);
  const zoneToken = parts.length > 1 ? parts[0] : '';
  const baseCity = parts.length > 1 ? parts[parts.length - 1] : (parts[0] || '');
  const fastZone = Boolean(zoneToken);
  const effSig = fastZone
    ? (signal ? AbortSignal.any([signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500))
    : signal;
  const puritySpec = classifyQuery(category, countryCode);
  const isIndividual = /(?:doctor|dentist|surgeon|physician|pediatr|gynecol|cardiolog|dermatol|photographer|cinematographer|investor|partner|advocate|lawyer|cpa|architect)/i.test(category);
  const platforms = [
    { name: 'Instagram', site: 'instagram.com', field: 'instagram' },
    { name: 'Facebook', site: 'facebook.com', field: 'facebook' },
    { name: 'LinkedIn', site: isIndividual ? 'linkedin.com/in' : 'linkedin.com/company', field: 'linkedin' }
  ];
  const pagesCap = Math.max(1, Math.min(3, Number(maxPages) || 1));
  const seenUrls = new Set();

  await Promise.all(
    platforms.map(async (plat) => {
      for (let pg = 0; pg < pagesCap; pg++) {
        if (effSig?.aborted) break;
        const locQuery = zoneToken ? `${zoneToken} ${baseCity}` : baseCity;
        const query = `site:${plat.site} ${category} ${locQuery}`.trim();
        const html = await searchSocialEngineHtml(query, pg, { skipFallback: fastZone });
        if (!html || effSig?.aborted) break;

        const cards = parseSocialCards(html);
        if (cards.length === 0) break;
        let emittedOnPage = 0;

        for (const card of cards) {
          if (signal?.aborted) break;
          const { title, rawUrl, snippet } = card;
          if (!title || title.length < 3) continue;
          const targetUrl = unwrapSearchUrl(rawUrl || card.url);
          if (BLOCKED_NOISE_RE.test(title) || BLOCKED_NOISE_RE.test(targetUrl) || /bing\.com\/ck\/a/i.test(targetUrl)) continue;

          const cleanName = title
            .split('•')[0]
            .split('|')[0]
            .split('(@')[0]
            .replace(/\s*-\s*(?:Instagram|Facebook|LinkedIn|Photos and Videos).*$/i, '')
            .replace(new RegExp(`-\\s*${plat.name}.*`, 'i'), '')
            .trim();

          if (!cleanName || cleanName.length < 3 || /^(home|log in|explore|photos|linkedin)$/i.test(cleanName) || SPAM_ARTICLE_TITLE_RE.test(cleanName)) continue;

          const combinedText = `${title} ${snippet}`;
          const phoneInfo = extractInternationalPhone(combinedText, countryCode);
          const emailMatch = (combinedText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g) || []).find(isValidBusinessEmail);

          let cleanUrl = '';
          if (plat.field === 'linkedin') {
            const lm = targetUrl.match(/linkedin\.com\/((?:company|in)\/[a-zA-Z0-9_.-]+)/i);
            if (lm) cleanUrl = `https://linkedin.com/${lm[1]}`;
          } else if (plat.field === 'facebook') {
            const fbMatch = targetUrl.match(/https?:\/\/(?:www\.|m\.|mbasic\.)?(?:facebook|fb)\.com\/([a-zA-Z0-9_.-]+)/i);
            if (fbMatch && !IGNORED_SOCIAL_SEGMENTS.has(fbMatch[1].toLowerCase())) {
              cleanUrl = `https://facebook.com/${fbMatch[1]}`;
            }
          } else {
            const urlMatch = targetUrl.match(new RegExp(`https?://(?:www\\.|m\\.)?${plat.site}/([a-zA-Z0-9_.-]+)`, 'i'));
            if (urlMatch && !IGNORED_SOCIAL_SEGMENTS.has(urlMatch[1].toLowerCase())) {
              cleanUrl = `https://${plat.site}/${urlMatch[1]}`;
            }
          }
          if (!cleanUrl || seenUrls.has(cleanUrl.toLowerCase())) continue;
          // Strict authenticity gate + decoy/irrelevant filter
          const catStems = String(category || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 4 && !SOCIAL_STOP_TOKENS.has(w)).map((w) => w.slice(0, 5));
          const relevanceText = `${cleanName} ${snippet} ${targetUrl}`.toLowerCase();
          if (catStems.length > 0 && !catStems.some((s) => relevanceText.includes(s))) continue;

          seenUrls.add(cleanUrl.toLowerCase());
          const lead = normalizeLead({
            name: cleanName,
            phone: phoneInfo.primary,
            mobilePhone: phoneInfo.mobile,
            landlinePhone: phoneInfo.landline,
            isMobile: phoneInfo.isMobile,
            whatsappAvailable: Boolean(phoneInfo.whatsapp),
            whatsappLink: phoneInfo.whatsapp,
            email: emailMatch ? emailMatch.toLowerCase() : '',
            emails: emailMatch ? [emailMatch.toLowerCase()] : [],
            address: zoneToken ? `${zoneToken}, ${baseCity}` : baseCity,
            locality: zoneToken || baseCity,
            city: baseCity,
            country: countryCode,
            category,
            matchedSubcategory: category,
            [plat.field]: cleanUrl,
            source: `social_${plat.field}`,
            verified: Boolean(phoneInfo.primary)
          }, `social_${plat.field}`);
          if (isUnsafeLeadOrUrl(lead) || !passesUniversalPurityGate(lead, puritySpec)) continue;

          emittedOnPage++;
          if (typeof onLead === 'function') onLead(lead);
        }
        if (emittedOnPage === 0) break;
      }
    })
  );
}

module.exports = {
  scrapeSocialDorks,
  extractInternationalPhone,
  parseSocialCards,
  unwrapSearchUrl
};
