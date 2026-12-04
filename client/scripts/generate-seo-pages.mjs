import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTRIES } from '../../shared/data/countries.js';
import { SEO_PAGES } from '../../shared/data/seoPages.js';
import { API_ENDPOINTS } from '../../shared/pages/apiDocsData.js';

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(clientRoot, 'dist');
const baseHtml = await readFile(path.join(distRoot, 'index.html'), 'utf8');
const siteOrigin = 'https://scraper.co.in';
const buildDate = new Date().toISOString().slice(0, 10);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function replaceMeta(html, pattern, value) {
  if (!pattern.test(html)) throw new Error(`Missing expected metadata tag: ${pattern}`);
  return html.replace(pattern, (_match, prefix, suffix) => `${prefix}${escapeHtml(value)}${suffix}`);
}

async function writeStaticPage(urlPath, { title, description, content, priority = '0.8', changefreq = 'weekly' }) {
  const canonical = `${siteOrigin}${urlPath}`;
  let html = baseHtml.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = replaceMeta(html, /(<meta\s+name="description"\s+content=")[^"]*("\s*\/?>)/i, description);
  html = replaceMeta(html, /(<meta\s+name="robots"\s+content=")[^"]*("\s*\/?>)/i, 'index,follow');
  html = replaceMeta(html, /(<link\s+rel="canonical"\s+href=")[^"]*("\s*\/?>)/i, canonical);
  html = replaceMeta(html, /(<meta\s+property="og:url"\s+content=")[^"]*("\s*\/?>)/i, canonical);
  html = replaceMeta(html, /(<meta\s+property="og:title"\s+content=")[^"]*("\s*\/?>)/i, title);
  html = replaceMeta(html, /(<meta\s+property="og:description"\s+content=")[^"]*("\s*\/?>)/i, description);
  html = replaceMeta(html, /(<meta\s+name="twitter:url"\s+content=")[^"]*("\s*\/?>)/i, canonical);
  html = replaceMeta(html, /(<meta\s+name="twitter:title"\s+content=")[^"]*("\s*\/?>)/i, title);
  html = replaceMeta(html, /(<meta\s+name="twitter:description"\s+content=")[^"]*("\s*\/?>)/i, description);
  if (urlPath !== '/') {
    html = html.replace('<div id="root"></div>', `<div id="root">${content}</div>`);
    if (!html.includes('<h1>')) throw new Error(`Static page has no heading: ${urlPath}`);
  }
  const outputFile = path.join(distRoot, urlPath === '/' ? 'index.html' : urlPath.slice(1), ...(urlPath === '/' ? [] : ['index.html']));
  await mkdir(path.dirname(outputFile), { recursive: true });
  await writeFile(outputFile, html, 'utf8');
  return { url: urlPath, priority, changefreq };
}

const pageCss = `<style>.seo-static-page{max-width:980px;margin:0 auto;padding:32px 20px 64px;color:#172033;font:16px/1.65 system-ui,sans-serif}.seo-static-page nav{font-size:13px;margin-bottom:28px;color:#526078}.seo-static-page h1{font-size:clamp(30px,5vw,46px);line-height:1.12;letter-spacing:-.035em;margin:0 0 18px}.seo-static-page h2{font-size:22px;margin:32px 0 12px}.seo-static-page a{color:#0369a1;font-weight:650}.seo-static-page li{margin:6px 0}.seo-table{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px}.seo-table th,.seo-table td{border:1px solid #e2e8f0;padding:10px 12px;text-align:left}.seo-table th{background:#f8fafc}</style>`;
const generatedEntries = [];

generatedEntries.push(await writeStaticPage('/', {
  title: 'Scraper.co.in — Made in India B2B Lead Extraction & Hyperlocal Map Scraper (IN, US, GB, AU, AE)',
  description: 'Proudly Made in India (~80 MB Zero-Chromium engine, 40x lighter than headless Chrome). Full zone, ward, town, mandal & village lead extraction across India, US, UK, Australia & UAE. 5 free Client + 1 free Master scrape with free resumes.',
  content: '',
  priority: '1.0',
  changefreq: 'daily'
}));

const corePlatformPages = [
  {
    urlPath: '/why-us',
    priority: '0.95',
    title: 'Why Scraper.co.in (Made in India) vs Apollo, Outscraper, Apify & PhantomBuster',
    description: 'Compare Scraper.co.in vs Apollo.io, Outscraper, Apify, PhantomBuster & Instant Data Scraper: Made in India ~80 MB zero-Chromium speed, 100% free checkpoint resumes, full zone coverage across India & 5 markets, and per-scrape economics.',
    content: `<main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Why Scraper.co.in</nav>
      <h1>Why Scraper.co.in Outperforms Every Lead Scraper — Made in India for Global Scale</h1>
      <p>Engineered in India for agencies, sales teams, and developers operating across India (Districts, HQ Wards, Towns, Mandals &amp; Villages), United States, United Kingdom, Australia, and UAE.</p>
      <h2>Engineering Scale &amp; 40x Lower Memory Footprint</h2>
      <ul>
        <li><strong>~80 MB Zero-Chromium Engine vs 1.8–3.4 GB Headless Chrome:</strong> Runs massively parallel zone sweeps without memory crashes.</li>
        <li><strong>Zero Skipped Zones &amp; Free Resumes:</strong> Interrupted sweeps checkpoint every completed zone index and resume from where they stopped at <strong>0 extra credits</strong> (1 complete sweep = 1 credit).</li>
        <li><strong>Dual Client + Master Architecture:</strong> Client Cockpit extracts city wards/localities; Master Territory Fleet resolves entire Districts, Towns, Mandals &amp; Villages in one run.</li>
      </ul>
      <h2>Head-to-Head Competitor Comparison</h2>
      <table class="seo-table">
        <thead><tr><th>Platform</th><th>Billing Model</th><th>Engine Footprint</th><th>Zone Depth</th><th>Resumable Sweeps</th></tr></thead>
        <tbody>
          <tr><td><strong>Scraper.co.in (Made in India)</strong></td><td>Per Scrape (5 Client + 1 Master Free)</td><td>~80 MB Zero-Chromium</td><td>Full Wards, Towns, Mandals &amp; Villages</td><td>100% Free Checkpointed Resume</td></tr>
          <tr><td>Apollo.io</td><td>Per-Seat + Export Credits</td><td>Static Outdated Database</td><td>No Live Hyperlocal Zone Grids</td><td>N/A (Static DB)</td></tr>
          <tr><td>Outscraper</td><td>Metered Per-Lead + Enrichment Add-ons</td><td>3.4 GB Heavy Chrome Farm Queue</td><td>Surface Maps Queries</td><td>Paid Re-runs</td></tr>
          <tr><td>Apify</td><td>Actor Compute + Proxy Credits</td><td>2.6 GB+ Playwright Containers</td><td>Requires Custom Actors</td><td>Manual Scripting</td></tr>
          <tr><td>PhantomBuster</td><td>Time-Slot &amp; Session-Cookie Limits</td><td>1.8 GB+ Cloud Browser</td><td>Single-Query Throttling</td><td>Slot Re-charges</td></tr>
          <tr><td>Instant Data Scraper</td><td>Manual Tab Clicking</td><td>950 MB+ Single Chrome Tab</td><td>Single Visible DOM Page Only</td><td>No Persistence</td></tr>
        </tbody>
      </table>
      <p><a href="/api-docs">Explore Developer API v1</a> · <a href="/pricing">View 5-Market Pricing</a> · <a href="/directory">Browse City Guides</a></p>
    </main>${pageCss}`
  },
  {
    urlPath: '/api-docs',
    priority: '0.95',
    title: 'Developer API v1 & Endpoints (Client, Master, Zones, SSE, CRM) | Scraper.co.in',
    description: 'Full Scraper.co.in Developer API v1 reference: POST /api/v1/search, POST /api/v1/master/search, /api/v1/zones, /api/v1/jobs/:id, SSE live streaming, CSV/vCard export, and HMAC webhooks.',
    content: `<main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Developer API v1</nav>
      <h1>Scraper.co.in Developer API v1 — City &amp; Master Territory Extraction API</h1>
      <p>Made in India B2B Extraction API at <code>https://api.scraper.co.in/api/v1</code>. Launch Client city sweeps, Master District/State sweeps, stream live verified leads over Server-Sent Events (SSE), export RFC-compliant CSV/vCard, and push straight into HubSpot, Zoho, or Google Sheets.</p>
      <p><strong>Free Developer Sandbox:</strong> Test every key with 2 Free Sandbox Credits. <strong>Paid API Plans: Coming Soon.</strong></p>
      <h2>Complete REST &amp; SSE API Endpoint Reference</h2>
      <table class="seo-table">
        <thead><tr><th>Method</th><th>Endpoint</th><th>Scope</th><th>What It Does</th></tr></thead>
        <tbody>
          ${API_ENDPOINTS.map((ep) => `<tr><td><strong>${escapeHtml(ep.method)}</strong></td><td><code>${escapeHtml(ep.path)}</code></td><td>${escapeHtml(ep.scope || 'client+master')}</td><td>${escapeHtml(ep.plainTitle || ep.desc)}</td></tr>`).join('')}
        </tbody>
      </table>
      <p><a href="/pricing?tab=api">API Credits &amp; Upcoming Tiers</a> · <a href="/why-us">Why Scraper.co.in</a></p>
    </main>${pageCss}`
  },
  {
    urlPath: '/pricing',
    priority: '0.9',
    title: 'Per-Scrape Pricing & Free Starter (Paid Plans Coming Soon) | Scraper.co.in',
    description: 'Start free with 5 Client city scrapes + 1 Master district/state scrape (never expiring, promo codes supported). Monthly Plans, Time Passes, Scrape Packs & Developer API tiers are Coming Soon.',
    content: `<main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Pricing</nav>
      <h1>Start Free (5 Client + 1 Master) · Paid Plans Coming Soon</h1>
      <p>Proudly built in India with transparent per-scrape economics across India (INR), United States (USD), United Kingdom (GBP), Australia (AUD), and UAE (AED). Pay per territory scrape — never per lead.</p>
      <h2>Active Free Starter &amp; Upcoming Paid Plans</h2>
      <ul>
        <li><strong>Free Starter (Active Now):</strong> 5 Client city scrapes + 1 Master District/State scrape with unlimited leads per sweep, CSV/vCard export, Sheet Viewer, and 100% free zone resumes.</li>
        <li><strong>Paid Monthly Plans, Time Passes (1h / 5h / 1w), Pay-Per-Scrape Packs &amp; Developer API Paid Tiers:</strong> <em>Coming Soon — opening shortly across all 5 markets.</em></li>
      </ul>
      <p><a href="/why-us">Compare Cost vs Competitors</a> · <a href="/api-docs">Developer API v1 Docs</a></p>
    </main>${pageCss}`
  },
  {
    urlPath: '/extensions',
    priority: '0.8',
    title: 'Browser Extension Accelerator (Edge, Firefox & Chrome) | Scraper.co.in',
    description: 'Install the official Scraper.co.in Browser Extension on Microsoft Edge, Firefox, or Chrome to run free multi-lane local sweeps at zero cloud cost.',
    content: `<main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Browser Extensions</nav>
      <h1>Scraper.co.in Browser Extension Accelerator</h1>
      <p>Pair our Made in India ~80 MB server engine with official Microsoft Edge, Firefox Add-on, and Chrome lanes for blazing parallel local extraction.</p>
      <p><a href="/why-us">See Architecture &amp; RAM Benchmarks</a> · <a href="/pricing">Pricing &amp; Plans</a></p>
    </main>${pageCss}`
  },
  {
    urlPath: '/open-csv',
    priority: '0.75',
    title: 'Open CSV Leads in Google Sheets & Interactive Table | Scraper.co.in',
    description: 'Instantly view, filter, copy to clipboard, convert to Excel (.xls), and open exported B2B lead CSV files in Google Sheets on desktop and mobile.',
    content: `<main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Open CSV in Sheets</nav>
      <h1>Open Lead CSV Files Directly in Google Sheets</h1>
      <p>Upload or auto-open any exported Scraper.co.in CSV file in our interactive Sheet Viewer, export Excel (.xls), or copy clean tab-separated rows into Google Sheets in one click.</p>
    </main>${pageCss}`
  }
];

for (const page of corePlatformPages) {
  generatedEntries.push(await writeStaticPage(page.urlPath, page));
}

for (const page of SEO_PAGES) {
  const related = SEO_PAGES.filter((item) => item.countryCode === page.countryCode && item.path !== page.path);
  const workspace = `/command?${new URLSearchParams({ country: page.countryCode, q: page.category, city: page.city })}`;
  const content = `
    <main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / <a href="/directory">Markets</a> / <a href="/leads/${page.countrySlug}">${escapeHtml(page.countryName)}</a> / ${escapeHtml(page.city)}</nav>
      <article>
        <h1>${escapeHtml(page.category)} in ${escapeHtml(page.city)}, ${escapeHtml(page.state)}</h1>
        <p>Explore how to prepare a local search for publicly listed ${escapeHtml(page.category.toLowerCase())} in ${escapeHtml(page.city)}, ${escapeHtml(page.state)}, ${escapeHtml(page.countryName)}. The location belongs to the supported ${escapeHtml(page.hierarchy)} search flow.</p>
        <p>Search results depend on available public sources and may be incomplete. Contact details are not guaranteed to be complete or independently verified, and no live lead count is implied by this guide.</p>
        <p><a href="${escapeHtml(workspace)}">Prepare this search in Client</a></p>
      </article>
      <section aria-labelledby="related-guides">
        <h2 id="related-guides">More ${escapeHtml(page.countryName)} search guides</h2>
        <ul>${related.map((item) => `<li><a href="${escapeHtml(item.path)}">${escapeHtml(item.category)} in ${escapeHtml(item.city)}</a></li>`).join('')}</ul>
      </section>
      <p><a href="/directory">Browse all supported markets</a></p>
    </main>${pageCss}`;
  generatedEntries.push(await writeStaticPage(page.path, { title: page.title, description: page.description, content, priority: '0.8', changefreq: 'weekly' }));
}

for (const country of COUNTRIES) {
  const countrySlug = country.code.toLowerCase();
  const countryPages = SEO_PAGES.filter((page) => page.countryCode === country.code);
  const content = `
    <main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Markets / ${escapeHtml(country.name)}</nav>
      <h1>Public business search in ${escapeHtml(country.name)}</h1>
      <p>Explore supported category and location guides for ${escapeHtml(country.name)} (Made in India B2B extraction engine). Search scope follows the available ${escapeHtml(country.adminHierarchy)} workflow across zones, towns, mandals, and cities.</p>
      <h2>Published search guides</h2>
      <ul>${countryPages.map((page) => `<li><a href="${escapeHtml(page.path)}">${escapeHtml(page.category)} in ${escapeHtml(page.city)}</a></li>`).join('')}</ul>
      <h2>Supported search locations</h2>
      <p>${country.cities.map(escapeHtml).join(' · ')}</p>
      <p><a href="/directory">Browse the five supported markets</a> · <a href="/why-us">Why Scraper.co.in</a> · <a href="/api-docs">Developer API v1</a></p>
    </main>${pageCss}`;
  const description = `Explore supported category and location search guides for publicly listed businesses in ${country.name} via Scraper.co.in (~80 MB Zero-Chromium engine, free resumes).`;
  generatedEntries.push(await writeStaticPage(`/leads/${countrySlug}`, {
    title: `Business Search in ${country.name} | Scraper.co.in`, description, content, priority: '0.85', changefreq: 'weekly'
  }));
}

const directoryContent = `
  <main id="seo-page" class="seo-static-page">
    <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Markets</nav>
    <h1>Business search markets and category guides across IN, US, GB, AU &amp; AE</h1>
    <p>Browse our supported search markets engineered in India: India (Wards, Towns, Mandals &amp; Villages), United States, United Kingdom, Australia, and UAE.</p>
    ${COUNTRIES.map((country) => {
      const code = country.code.toLowerCase();
      const pages = SEO_PAGES.filter((page) => page.countryCode === country.code);
      return `<section><h2><a href="/leads/${code}">${escapeHtml(country.name)}</a></h2><ul>${pages.map((page) => `<li><a href="${escapeHtml(page.path)}">${escapeHtml(page.category)} in ${escapeHtml(page.city)}</a></li>`).join('')}</ul></section>`;
    }).join('')}
  </main>${pageCss}`;
generatedEntries.push(await writeStaticPage('/directory', {
  title: 'Markets and Category Location Guides (IN, US, GB, AU, AE) | Scraper.co.in',
  description: 'Browse curated B2B & local business search guides across India, the United States, the United Kingdom, Australia and the UAE.',
  content: directoryContent,
  priority: '0.85',
  changefreq: 'weekly'
}));

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${generatedEntries.map((entry) => `  <url><loc>${siteOrigin}${entry.url}</loc><lastmod>${buildDate}</lastmod><changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority></url>`).join('\n')}\n</urlset>\n`;
const robotsTxt = `User-agent: *\nAllow: /\nDisallow: /command\nDisallow: /folders\nDisallow: /login\nDisallow: /signup\nSitemap: ${siteOrigin}/sitemap.xml\n`;
await writeFile(path.join(distRoot, 'sitemap.xml'), sitemap, 'utf8');
await writeFile(path.join(distRoot, 'robots.txt'), robotsTxt, 'utf8');
console.log(`Generated ${generatedEntries.length} static SEO pages (${corePlatformPages.length} core platform, ${SEO_PAGES.length} category/location, ${COUNTRIES.length} market hubs, 1 directory) + sitemap.xml.`);
