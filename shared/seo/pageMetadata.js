const SITE_ORIGIN = 'https://scraper.co.in';

export function absoluteCanonical(path = '/') {
  const clean = String(path || '/').startsWith('/') ? String(path) : `/${path}`;
  return `${SITE_ORIGIN}${clean}`;
}

export function buildPageMetadata({
  title = 'Scraper.co.in — Made in India B2B Lead Extraction & Hyperlocal Map Scraper (IN, US, GB, AU, AE)',
  description = 'Proudly Made in India (~80 MB Zero-Chromium engine, 40x lighter than headless Chrome). Full ward, town, mandal & village lead extraction across India, US, UK, Australia & UAE. 1 scrape = full city, free resumes, Developer API v1, CSV & Google Sheets export.',
  path = '/',
  robots = 'index,follow',
  image = `${SITE_ORIGIN}/og-image.png`,
  keywords = 'business lead scraper, Google Maps scraper India, Made in India SaaS, B2B contact extractor, WhatsApp business finder, Outscraper alternative, Apollo alternative, Apify alternative, developer lead API'
} = {}) {
  const canonical = absoluteCanonical(path);
  return { title, description, canonical, robots, image, keywords };
}

export function buildDefaultJsonLd(meta, extra = null) {
  const graph = [
    {
      '@type': 'Organization',
      '@id': `${SITE_ORIGIN}/#org`,
      name: 'Scraper.co.in',
      url: SITE_ORIGIN,
      foundingLocation: { '@type': 'Country', name: 'India' },
      description: 'Proudly Made in India hyperlocal & enterprise B2B intelligence platform covering India, US, UK, Australia & UAE.'
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_ORIGIN}/#software`,
      name: 'Scraper.co.in (LocIntel Client & Master)',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, Chrome, Edge, Firefox, Windows Desktop',
      url: SITE_ORIGIN,
      countryOfOrigin: 'IN',
      description: meta.description,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'INR',
        description: '5 Free Client City Scrapes + 1 Free Master District/State Scrape (Paid plans coming soon)'
      }
    },
    {
      '@type': 'WebPage',
      name: meta.title,
      description: meta.description,
      url: meta.canonical
    }
  ];
  if (extra && typeof extra === 'object') graph.push(extra);
  return { '@context': 'https://schema.org', '@graph': graph };
}

export function serializeJsonLd(value) {
  return JSON.stringify(value).replace(/</g, '\u003c');
}
