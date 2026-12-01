const SITE_ORIGIN = 'https://scraper.co.in';

export function absoluteCanonical(path = '/') {
  const clean = String(path || '/').startsWith('/') ? String(path) : `/${path}`;
  return `${SITE_ORIGIN}${clean}`;
}

export function buildPageMetadata({
  title = 'Scraper.co.in — local business search across five markets',
  description = 'Search publicly listed businesses in India, the United States, the United Kingdom, Australia and the UAE.',
  path = '/',
  robots = 'index,follow',
  image = `${SITE_ORIGIN}/og-image.png`
} = {}) {
  const canonical = absoluteCanonical(path);
  return { title, description, canonical, robots, image };
}

export function serializeJsonLd(value) {
  return JSON.stringify(value).replace(/</g, '\u003c');
}
