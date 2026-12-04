'use strict';

/**
 * engines/serp/index.js
 * Zero-Timeout Parallel Deep Web SERP Engine (Bing + Yahoo Search + Base64 Redirect Unwrapping).
 * Replaces JS-blocked Google primp shells and failing DDG calls with high-speed live SERP pagination.
 */

const { normalizeLead } = require('../contract');
const { extractPhonesFromText } = require('../phoneUtils');
const { serpSemaphore } = require('../../services/concurrency');
const { isUnsafeLeadOrUrl, isValidBusinessEmail, SPAM_ARTICLE_TITLE_RE } = require('../../taxonomy/safetyFilter');
const { classifyQuery, passesUniversalPurityGate } = require('../../taxonomy/classifier');

const SERP_STOP_TOKENS = new Set(['store', 'stores', 'shop', 'shops', 'service', 'services', 'repair', 'repairs', 'center', 'centre', 'centers', 'centres', 'firm', 'firms', 'company', 'companies', 'dealer', 'dealers', 'supplier', 'suppliers', 'club', 'clubs', 'house', 'mart', 'office']);

const BLOCKED_SERP_RE = /\b(porn|xnxx|xvideos|xhamster|pornhub|eporner|pornmd|erotictube|fuckedtube|iwank|porzo|rat\.xxx|suhag\s*rat|suhagraat|sex\s*videos?|hot\s*sex|xxx|rotten\s*tomatoes|wikipedia|wikimedia|wikihow|britannica|libretexts|engineering\.com|merriam-webster|dictionary\.com|coursera|udemy|edx|khanacademy|geeksforgeeks|tutorialspoint|w3schools|stackoverflow|github\.com|duckduckgo|youtube\.com|play\.google\.com|support\.google\.com|about\.youtube|cricbuzz|zhihu\.com|baidu\.com|answers\.microsoft|t\.me\/|semrush|quora\.com|reddit\.com|indeed\.|glassdoor\.|naukri\.com)\b/i;
const ARTICLE_URL_PATH_RE = /\/(?:wiki|what-is|types-of|kinds-of|definition|glossary|blog|article|articles|news|chapter|lesson|tutorial|course-description|meaning)\b/i;
const ENTITY_HEAD_NOUN_RE = /\b(colleges?|universit\w*|institutes?|polytechnics?|academ(?:y|ies)|schools?|hospitals?|clinics?|cent(?:er|re)s?|doctors?|dentists?|lawyers?|attorneys?|solicitors?|firms?|contractors?|plumbers?|electricians?|services?|companies|co\.|ltd|llp|llc|inc|pvt|restaurants?|hotels?|resorts?|lodges?|homestays?|hostels?|villas?|tours?|travels?|operators?|taxis?|cabs?|shuttles?|charters?|transfers?|stores?|shops?|salons?|pharmacies|labs?|agencies?|studios?)\b/i;
const HOTEL_TRAVEL_SERP_RE = /\b(hotels?|resorts?|lodges?|homestays?|guest\s*houses?|villas?|motels?|aparthotels?|travel\w*|tours?|tourism|holidays?|vacations?|safaris?|charters?|excursions?|taxis?|cabs?|shuttles?|bus\s*charter)\b/i;
const NON_OFFICIAL_WEBSITE_HOSTS_RE = /justdial|indiamart|sulekha|yelp|practo|lybrate|yell\.com|yellowpages|yahoo\.com|bing\.com|tripadvisor\.|thrillophilia\.com|makemytrip\.com|goibibo\.com|booking\.com|expedia\.|agoda\.com|airbnb\.|vrbo\.|hostelworld\.|trivago\.|redbus\.|abhibus\.|viator\.com|getyourguide\.|klook\.|oyorooms\.com|yatra\.com|cleartrip\.com|easemytrip\.com|ixigo\.com|zomato|zoma\.to|magicpin|swiggy|eazydiner|dineout|linktr\.ee|wa\.me|bit\.ly/i;

function unwrapSerpUrl(rawUrl) {
  const s = String(rawUrl || '').replace(/&amp;/gi, '&').trim();
  if (/bing\.com\/ck\/a/i.test(s)) {
    try {
      const enc = new URL(s).searchParams.get('u');
      if (enc && enc.startsWith('a1')) return Buffer.from(enc.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    } catch (_) {}
  }
  if (/r\.search\.yahoo\.com/i.test(s)) {
    const m = s.match(/\/RU=([^/]+)\//i);
    if (m) {
      try { return decodeURIComponent(m[1]); } catch (_) {}
    }
  }
  return s;
}

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const SERP_SIDECAR = (process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
let _tlsFallbackDownUntil = 0;

// Bing answers a datacenter IP with HTTP 200 and a JS shell that contains no
// result markup. Also support Startpage + DuckDuckGo HTML fallbacks seamlessly.
function hasSerpResults(html) {
  return Boolean(html && (html.includes('b_algo') || html.includes('compTitle') || html.includes('result__a') || html.includes('w-gl__result')));
}

function combineAbort(timeoutMs, signal) {
  const timer = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timer]) : timer;
}

const SERP_HOST_COOLDOWN = new Map();

async function directFetchHtml(url, timeoutMs, signal) {
  if (signal?.aborted) return '';
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' },
      signal: combineAbort(Math.min(4000, timeoutMs), signal)
    });
    if (res.ok) return await res.text();
    return '';
  } catch (_) {
    return '';
  }
}

async function fetchViaTlsSidecar(url, timeoutMs, signal) {
  if (signal?.aborted || Date.now() < _tlsFallbackDownUntil) return '';
  try {
    const res = await fetch(`${SERP_SIDECAR}/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, timeout: Math.max(3, Math.ceil(timeoutMs / 1000)), unwrap: true }),
      signal: combineAbort(Math.min(5000, timeoutMs + 1200), signal)
    });
    if (!res.ok) {
      if (res.status === 404) _tlsFallbackDownUntil = Date.now() + 300000;
      return '';
    }
    const data = await res.json();
    return typeof data?.text === 'string' ? data.text : '';
  } catch (_) {
    return '';
  }
}

async function fetchWithRetry(url, timeoutMs = 4000, signal = null) {
  if (signal?.aborted) return '';
  const direct = await directFetchHtml(url, Math.min(3500, timeoutMs), signal);
  if (hasSerpResults(direct) || signal?.aborted) return direct;
  const viaTls = await fetchViaTlsSidecar(url, Math.min(4500, timeoutMs + 1000), signal);
  if (hasSerpResults(viaTls)) return viaTls;
  return direct || viaTls;
}

async function fetchBingPage(query, page = 0, signal = null) {
  if (signal?.aborted || (SERP_HOST_COOLDOWN.get('bing') || 0) > Date.now()) return '';
  const first = page * 10 + 1;
  const url = `https://www.bing.com/search?adlt=strict&q=${encodeURIComponent(query)}&first=${first}`;
  return serpSemaphore.run(() => fetchWithRetry(url, 4000, signal));
}

async function fetchYahooPage(query, page = 0, signal = null) {
  if (signal?.aborted || (SERP_HOST_COOLDOWN.get('yahoo') || 0) > Date.now()) return '';
  const b = page * 10 + 1;
  const url = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}&b=${b}`;
  return serpSemaphore.run(() => fetchWithRetry(url, 4000, signal));
}

async function fetchDdgSerpPage(query, signal = null) {
  if (signal?.aborted || (SERP_HOST_COOLDOWN.get('ddg') || 0) > Date.now()) return '';
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const html = await serpSemaphore.run(() => fetchWithRetry(url, 3800, signal));
  if (!html) SERP_HOST_COOLDOWN.set('ddg', Date.now() + 45000);
  return html;
}

async function fetchDdgLiteSerpPage(query, signal = null) {
  if (signal?.aborted || (SERP_HOST_COOLDOWN.get('ddglite') || 0) > Date.now()) return '';
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const html = await serpSemaphore.run(() => fetchWithRetry(url, 3800, signal));
  if (!html) SERP_HOST_COOLDOWN.set('ddglite', Date.now() + 45000);
  return html;
}

function parseDdgLiteCards(html) {
  const items = [];
  if (!html || !html.includes('result-link')) return items;
  const linkRe = /<a[^>]*href=["']([^"']+)["'][^>]*class=["']result-link["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snipRe = /<td[^>]*class=["']result-snippet["'][^>]*>([\s\S]*?)<\/td>/gi;
  const snippets = [];
  let sm;
  while ((sm = snipRe.exec(html)) !== null) snippets.push(sm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  let m;
  let idx = 0;
  while ((m = linkRe.exec(html)) !== null && idx < 40) {
    let rawUrl = m[1].replace(/&amp;/g, '&');
    if (/duckduckgo\.com\/l\//i.test(rawUrl) || rawUrl.includes('uddg=')) {
      try {
        const uddg = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : (rawUrl.startsWith('/') ? `https://lite.duckduckgo.com${rawUrl}` : rawUrl)).searchParams.get('uddg');
        if (uddg) rawUrl = decodeURIComponent(uddg);
      } catch (_) {}
    }
    const title = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (title && rawUrl) items.push({ rawUrl, title, snippet: snippets[idx] || '' });
    idx += 1;
  }
  return items;
}

async function fetchStartpagePage(query, page = 0, signal = null) {
  if (signal?.aborted || (SERP_HOST_COOLDOWN.get('startpage') || 0) > Date.now()) return '';
  const url = `https://www.startpage.com/sp/search?query=${encodeURIComponent(query)}&page=${page + 1}`;
  const html = await serpSemaphore.run(() => fetchWithRetry(url, 3800, signal));
  if (!html) SERP_HOST_COOLDOWN.set('startpage', Date.now() + 45000);
  return html;
}

function parseDdgCards(html) {
  const items = [];
  if (!html || !html.includes('result__a')) return items;
  const linkRe = /<a[^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snipRe = /<a[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippets = [];
  let sm;
  while ((sm = snipRe.exec(html)) !== null) snippets.push(sm[1].replace(/<[^>]+>/g, '').trim());
  let m;
  let idx = 0;
  while ((m = linkRe.exec(html)) !== null && idx < 40) {
    let rawUrl = m[1];
    if (/duckduckgo\.com\/l\//i.test(rawUrl)) {
      try {
        const uddg = new URL(rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl).searchParams.get('uddg');
        if (uddg) rawUrl = decodeURIComponent(uddg);
      } catch (_) {}
    }
    const title = m[2].replace(/<[^>]+>/g, '').trim();
    if (title && rawUrl) items.push({ rawUrl, title, snippet: snippets[idx] || '' });
    idx += 1;
  }
  return items;
}

function parseStartpageCards(html) {
  const items = [];
  if (!html || !html.includes('w-gl__result')) return items;
  const blocks = html.split(/class=["'][^"']*\bw-gl__result\b[^"']*["']/i);
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i].slice(0, 2200);
    const linkMatch = b.match(/<a[^>]*class=["'][^"']*result-title[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
      || b.match(/<a[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const rawUrl = linkMatch[1];
    const title = linkMatch[2].replace(/<[^>]+>/g, '').trim();
    const snipMatch = b.match(/class=["'][^"']*\bw-gl__description\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    const snippet = snipMatch ? snipMatch[1].replace(/<[^>]+>/g, '').trim() : '';
    if (title && rawUrl && !/startpage\.com/i.test(rawUrl)) items.push({ rawUrl, title, snippet });
  }
  return items;
}

function parseBingCards(html) {
  const items = [];
  if (!html) return items;
  const blocks = html.split(/<li\s+class=["']b_algo["']/i);
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i];
    const linkMatch = b.match(/<h2>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    const snipMatch = b.match(/<div class=["']b_caption["'][\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
    if (!linkMatch) continue;
    const rawUrl = linkMatch[1];
    const title = linkMatch[2].replace(/<[^>]+>/g, '').trim();
    const snippet = snipMatch ? snipMatch[1].replace(/<[^>]+>/g, '').trim() : '';
    if (title && rawUrl && !/bing\.com\/search/i.test(rawUrl)) items.push({ rawUrl, title, snippet });
  }
  return items;
}

function parseYahooCards(html) {
  const items = [];
  if (!html) return items;
  const blocks = html.split(/<div[^>]+class=["'][^"']*\balgo-sr\b[^"']*["']/i);
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i].slice(0, 3500);
    const linkMatch = b.match(/<a[^>]+data-matarget=["']algo["'][^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
      || b.match(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const rawUrl = linkMatch[1];
    const resolved = unwrapSerpUrl(rawUrl);
    if (!resolved || /yahoo\.com\/search|yimg\.com|yahoo\.uservoice\.com/i.test(resolved)) continue;
    const h3 = linkMatch[2].match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1]
      || b.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1]
      || linkMatch[2];
    const title = h3.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const snipMatch = b.match(/class=["'][^"']*\bcompText\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const snippet = snipMatch ? snipMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (title && rawUrl) items.push({ rawUrl, title, snippet });
  }
  return items;
}

function cardsToLeads(cards, category, city, country) {
  const leads = [];
  const puritySpec = classifyQuery(category, country);
  const catTokens = String(category || '')
    .toLowerCase()
    .split(/[\s,&/()-]+/)
    .map(w => (w.endsWith('s') && w.length > 4 ? w.slice(0, -1) : w))
    .filter(w => w.length >= 4 && !SERP_STOP_TOKENS.has(w));
  const cityToken = String(city || '').toLowerCase().trim();

  for (const card of cards) {
    const { title, rawUrl, snippet } = card;
    const realUrl = unwrapSerpUrl(rawUrl);
    if (BLOCKED_SERP_RE.test(realUrl) || BLOCKED_SERP_RE.test(title) || /bing\.com\/ck\/a/i.test(realUrl)) continue;
    // Reject non-ASCII CJK/Cyrillic Bing honeypot pages when searching Latin-script categories/cities
    if (/[\u4e00-\u9fff\u3040-\u30ff]/.test(title)) continue;
    if (SPAM_ARTICLE_TITLE_RE.test(title) || ARTICLE_URL_PATH_RE.test(realUrl)) continue;

    const cleanTitle = title
      .split(' - ')[0]
      .split(' | ')[0]
      .split(' : ')[0]
      .replace(/^Best\s+/i, '')
      .replace(/^Top\s+\d+\s+/i, '')
      .trim();
    if (!cleanTitle || cleanTitle.length < 3 || SPAM_ARTICLE_TITLE_RE.test(cleanTitle)) continue;
    // Reject Bing datacenter decoy titles, directory category-index listicles ("Hospitals in <City>"), or bare domain/single topic words
    if (/^(?:google|google india|bing|microsoft|yahoo|duckduckgo|wikipedia|search results?)$/i.test(cleanTitle)) continue;
    if (/^(?:[a-z&\s/-]{2,45}\s+)?(?:hospitals?|clinics?|doctors?|dentists?|paint\s*(?:stores?|shops?|dealers?)?|stores?|shops?|dealers?|suppliers?|agencies|companies|services|centres?|centers?|hotels?|restaurants?|schools?|colleges?|pharmacies|chemists?|salons?|plumbers?|electricians?|contractors?)\s+(?:in|near)\s+/i.test(cleanTitle)) continue;
    if (/^[a-z0-9.-]+\.[a-z]{2,5}$/i.test(cleanTitle)) continue;
    if (cleanTitle.split(/\s+/).length === 1 && !ENTITY_HEAD_NOUN_RE.test(cleanTitle)) continue;

    const hay = `${title} ${snippet} ${realUrl}`.toLowerCase();
    const baseCity = String(city || '').split(',')[0].trim();
    const hasCatMatch = catTokens.length === 0 || catTokens.some(t => hay.includes(t)) || Boolean(puritySpec?.strictFilterRe?.test(hay));
    const hasCityMatch = !baseCity || hay.includes(baseCity.toLowerCase()) || (cityToken && hay.includes(cityToken));
    const categoryNeedsEntity = ENTITY_HEAD_NOUN_RE.test(String(category || ''));
    const resultHasEntity = ENTITY_HEAD_NOUN_RE.test(`${cleanTitle} ${snippet}`);
    if (!hasCatMatch) continue;
    if (categoryNeedsEntity && !resultHasEntity) continue;

    const text = `${title} ${snippet}`;
    const phoneInfo = extractPhonesFromText(text, country);
    const emailMatches = (text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g) || []).filter(isValidBusinessEmail);
    const email = emailMatches[0] ? emailMatches[0].toLowerCase() : '';

    let website = '';
    try {
      const u = new URL(realUrl.startsWith('//') ? 'https:' + realUrl : realUrl);
      if (!NON_OFFICIAL_WEBSITE_HOSTS_RE.test(u.hostname)) {
        website = u.origin;
      }
    } catch (_) {}

    const bestPhone = phoneInfo.mobilePhone || phoneInfo.landlinePhone || '';
    // Require local city presence OR verified local phone (blocks global articles & encyclopedias)
    if (!hasCityMatch && !bestPhone) continue;

    const candidate = normalizeLead({
      name: cleanTitle,
      phone: bestPhone,
      mobilePhone: phoneInfo.mobilePhone || '',
      landlinePhone: phoneInfo.landlinePhone || '',
      phones: phoneInfo.phones || [],
      isMobile: Boolean(phoneInfo.mobilePhone),
      isLandline: Boolean(phoneInfo.landlinePhone && !phoneInfo.mobilePhone),
      whatsappAvailable: Boolean(phoneInfo.mobilePhone),
      whatsappLink: phoneInfo.whatsappLink || '',
      email,
      emails: email ? [email] : [],
      website,
      address: `${baseCity || city}, ${country}`,
      locality: baseCity || city,
      city: baseCity || city,
      country,
      category: '',
      matchedSubcategory: category,
      source: 'deep_web_serp',
      verified: Boolean(phoneInfo.mobilePhone)
    }, 'deep_web_serp');
    if (isUnsafeLeadOrUrl(candidate) || !passesUniversalPurityGate(candidate, puritySpec)) continue;
    leads.push(candidate);
  }
  return leads;
}

async function scrapeDeepWebSerp({
  category,
  city,
  country = 'IN',
  maxPages = 2,
  onLead,
  signal
}) {
  const cleanCat = String(category || '').replace(/[&\/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cc = String(country || 'IN').toUpperCase();
  // Quote city in queries to prevent geo-ambiguous Bing results (e.g. "Pune" not Lucknow)
  const quotedCity = `"${String(city || '').trim()}"`;
  const dirSitesByCountry = {
    IN: 'site:indiamart.com OR site:sulekha.com OR site:tradeindia.com OR site:justdial.com',
    US: 'site:yelp.com OR site:bbb.org OR site:yellowpages.com',
    GB: 'site:yell.com OR site:checkatrade.com OR site:freeindex.co.uk',
    AU: 'site:truelocal.com.au OR site:yellowpages.com.au OR site:hotfrog.com.au',
    AE: 'site:yellowpages-uae.com OR site:hidubai.com OR site:connect.ae',
    CA: 'site:yellowpages.ca OR site:yelp.ca OR site:bbb.org',
    DE: 'site:11880.com OR site:gelbeseiten.de OR site:golocal.de',
    FR: 'site:pagesjaunes.fr OR site:cylex-locale.fr',
    IE: 'site:goldenpages.ie OR site:yelp.ie',
    NZ: 'site:yellow.co.nz OR site:nocowboys.co.nz',
    SG: 'site:yellowpages.com.sg OR site:yelp.com.sg'
  };
  const dirSites = dirSitesByCountry[cc] || dirSitesByCountry.US;
  const travelSitesByCountry = {
    IN: 'site:tripadvisor.in OR site:thrillophilia.com OR site:justdial.com',
    US: 'site:tripadvisor.com OR site:yelp.com OR site:bbb.org',
    GB: 'site:tripadvisor.co.uk OR site:visitbritain.com OR site:freeindex.co.uk',
    AU: 'site:tripadvisor.com.au OR site:australia.com OR site:truelocal.com.au',
    AE: 'site:tripadvisor.ae OR site:visitdubai.com OR site:hidubai.com',
    CA: 'site:tripadvisor.ca OR site:yelp.ca OR site:yellowpages.ca',
    DE: 'site:tripadvisor.de OR site:gelbeseiten.de OR site:11880.com',
    FR: 'site:tripadvisor.fr OR site:gites-de-france.com OR site:cylex-locale.fr',
    IE: 'site:tripadvisor.ie OR site:discoverireland.ie OR site:goldenpages.ie',
    NZ: 'site:tripadvisor.co.nz OR site:newzealand.com OR site:yellow.co.nz',
    SG: 'site:tripadvisor.com.sg OR site:visitsingapore.com OR site:yellowpages.com.sg'
  };
  const queries = [
    `${cleanCat} ${quotedCity} phone contact`,
    `${dirSites} ${cleanCat} ${quotedCity}`
  ];
  if (HOTEL_TRAVEL_SERP_RE.test(cleanCat)) {
    const travelSites = travelSitesByCountry[cc] || travelSitesByCountry.US;
    queries.push(`${travelSites} ${cleanCat} ${quotedCity}`);
  }

  const zoneBudgetSig = combineAbort(6000, signal);

  await Promise.all(
    queries.map(async (query) => {
      for (let page = 0; page < Math.max(1, maxPages); page++) {
        if (zoneBudgetSig.aborted) break;
        const [bingHtml, yahooHtml] = await Promise.all([
          fetchBingPage(query, page, zoneBudgetSig),
          fetchYahooPage(query, page, zoneBudgetSig)
        ]);
        let leadsOut = cardsToLeads([...parseBingCards(bingHtml), ...parseYahooCards(yahooHtml)], category, city, country);
        if (leadsOut.length === 0 && page === 0 && !zoneBudgetSig.aborted) {
          const [ddgLiteHtml, spHtml] = await Promise.all([
            fetchDdgLiteSerpPage(query, zoneBudgetSig).catch(() => ''),
            fetchStartpagePage(query, page, zoneBudgetSig).catch(() => '')
          ]);
          const fallbackCards = [
            ...parseDdgLiteCards(ddgLiteHtml),
            ...parseStartpageCards(spHtml)
          ];
          leadsOut = cardsToLeads(fallbackCards, category, city, country);
        }
        if (leadsOut.length === 0) break;
        for (const lead of leadsOut) {
          if (zoneBudgetSig.aborted) break;
          if (typeof onLead === 'function') onLead(lead);
        }
      }
    })
  );
}

async function searchSerpCards(query, page = 0, signal = null) {
  const yahooHtml = await fetchYahooPage(query, page, signal).catch(() => '');
  const yahooCards = parseYahooCards(yahooHtml);
  if (yahooCards.length > 0) {
    return yahooCards.map((c) => ({ ...c, url: unwrapSerpUrl(c.rawUrl) }));
  }
  const ddgLiteHtml = await fetchDdgLiteSerpPage(query, signal).catch(() => '');
  return parseDdgLiteCards(ddgLiteHtml).map((c) => ({ ...c, url: unwrapSerpUrl(c.rawUrl) }));
}

module.exports = {
  scrapeDeepWebSerp,
  searchSerpCards,
  parseBingCards,
  parseYahooCards,
  parseDdgLiteCards,
  cardsToLeads,
  unwrapSerpUrl,
  NON_OFFICIAL_WEBSITE_HOSTS_RE
};
