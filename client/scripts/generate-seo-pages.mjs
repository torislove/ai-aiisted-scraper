import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTRIES } from '../../shared/data/countries.js';
import { SEO_PAGES } from '../../shared/data/seoPages.js';

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(clientRoot, 'dist');
const baseHtml = await readFile(path.join(distRoot, 'index.html'), 'utf8');
const siteOrigin = 'https://scraper.co.in';
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function replaceMeta(html, pattern, value) {
  if (!pattern.test(html)) throw new Error(`Missing expected metadata tag: ${pattern}`);
  return html.replace(pattern, (_match, prefix, suffix) => `${prefix}${escapeHtml(value)}${suffix}`);
}

async function writeStaticPage(urlPath, { title, description, content }) {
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
  html = html.replace('<div id="root"></div>', `<div id="root">${content}</div>`);
  if (!html.includes('<h1>')) throw new Error(`Static page has no heading: ${urlPath}`);
  const outputFile = path.join(distRoot, urlPath === '/' ? 'index.html' : urlPath.slice(1), ...(urlPath === '/' ? [] : ['index.html']));
  await mkdir(path.dirname(outputFile), { recursive: true });
  await writeFile(outputFile, html, 'utf8');
  return urlPath;
}

const pageCss = `<style>.seo-static-page{max-width:920px;margin:0 auto;padding:32px 20px 64px;color:#172033;font:16px/1.65 system-ui,sans-serif}.seo-static-page nav{font-size:13px;margin-bottom:28px;color:#526078}.seo-static-page h1{font-size:clamp(30px,5vw,48px);line-height:1.12;letter-spacing:-.035em;margin:0 0 18px}.seo-static-page h2{font-size:22px;margin:34px 0 12px}.seo-static-page a{color:#0369a1;font-weight:650}.seo-static-page li{margin:6px 0}</style>`;
const generatedPaths = [];
const homeContent = `
  <main id="seo-page" class="seo-static-page">
    <h1>Search a category in a local area</h1>
    <p>Prepare searches for publicly listed businesses across India, the United States, the United Kingdom, Australia and the UAE. Client supports focused local searches; Master supports broader territory workflows. Search results depend on available sources and may be incomplete.</p>
    <p>These public guides come from curated market categories and supported locations—not from individual users' private searches.</p>
    <p><a href="/directory">Browse supported markets and category-location guides</a></p>
    <ul>${SEO_PAGES.map((page) => `<li><a href="${escapeHtml(page.path)}">${escapeHtml(page.category)} in ${escapeHtml(page.city)}, ${escapeHtml(page.countryName)}</a></li>`).join('')}</ul>
  </main>${pageCss}`;
generatedPaths.push(await writeStaticPage('/', {
  title: 'Search a Category in a Local Area | Scraper.co.in',
  description: 'Prepare local searches for publicly listed businesses in five supported markets. Browse curated category and location guides; search results may be incomplete.',
  content: homeContent
}));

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
  generatedPaths.push(await writeStaticPage(page.path, { title: page.title, description: page.description, content }));
}

for (const country of COUNTRIES) {
  const countrySlug = country.code.toLowerCase();
  const countryPages = SEO_PAGES.filter((page) => page.countryCode === country.code);
  const content = `
    <main id="seo-page" class="seo-static-page">
      <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Markets / ${escapeHtml(country.name)}</nav>
      <h1>Public business search in ${escapeHtml(country.name)}</h1>
      <p>Explore supported category and location guides for ${escapeHtml(country.name)}. Search scope follows the available ${escapeHtml(country.adminHierarchy)} workflow. Search results depend on public-source availability and may be incomplete; contact details are not guaranteed to be independently verified.</p>
      <h2>Published search guides</h2>
      <ul>${countryPages.map((page) => `<li><a href="${escapeHtml(page.path)}">${escapeHtml(page.category)} in ${escapeHtml(page.city)}</a></li>`).join('')}</ul>
      <h2>Supported search locations</h2>
      <p>${country.cities.map(escapeHtml).join(' · ')}</p>
      <p><a href="/directory">Browse the five supported markets</a></p>
    </main>${pageCss}`;
  const description = `Explore supported category and location search guides for publicly listed businesses in ${country.name}. Search results depend on available sources and may be incomplete.`;
  generatedPaths.push(await writeStaticPage(`/leads/${countrySlug}`, {
    title: `Business Search in ${country.name} | Scraper.co.in`, description, content
  }));
}

const directoryContent = `
  <main id="seo-page" class="seo-static-page">
    <nav aria-label="Breadcrumb"><a href="/">Scraper.co.in</a> / Markets</nav>
    <h1>Business search markets and category guides</h1>
    <p>Browse the currently supported search markets: India, the United States, the United Kingdom, Australia and the UAE. Guides describe search workflows, not verified lead counts or guaranteed coverage.</p>
    ${COUNTRIES.map((country) => {
      const code = country.code.toLowerCase();
      const pages = SEO_PAGES.filter((page) => page.countryCode === country.code);
      return `<section><h2><a href="/leads/${code}">${escapeHtml(country.name)}</a></h2><ul>${pages.map((page) => `<li><a href="${escapeHtml(page.path)}">${escapeHtml(page.category)} in ${escapeHtml(page.city)}</a></li>`).join('')}</ul></section>`;
    }).join('')}
  </main>${pageCss}`;
generatedPaths.push(await writeStaticPage('/directory', {
  title: 'Markets and Category Location Guides | Scraper.co.in',
  description: 'Browse curated business search guides for supported locations and categories across India, the United States, the United Kingdom, Australia and the UAE.',
  content: directoryContent
}));

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${generatedPaths.map((url) => `  <url><loc>${siteOrigin}${url}</loc></url>`).join('\n')}\n</urlset>\n`;
await writeFile(path.join(distRoot, 'sitemap.xml'), sitemap, 'utf8');
await writeFile(path.join(distRoot, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /command\nDisallow: /folders\nSitemap: ${siteOrigin}/sitemap.xml\n`, 'utf8');
console.log(`Generated ${generatedPaths.length} static SEO pages: ${SEO_PAGES.length} curated category/location pages, ${COUNTRIES.length} market hubs and one directory.`);
