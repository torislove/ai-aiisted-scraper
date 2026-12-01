import { COUNTRIES } from './countries.js';

const CITY_STATES = {
  IN: { Hyderabad: 'Telangana', Bengaluru: 'Karnataka', Bangalore: 'Karnataka', Mumbai: 'Maharashtra', Chennai: 'Tamil Nadu', Guntur: 'Andhra Pradesh' },
  US: { Dallas: 'Texas', Austin: 'Texas', Houston: 'Texas', Chicago: 'Illinois' },
  GB: { London: 'England', Manchester: 'England', Birmingham: 'England', Leeds: 'England' },
  AU: { Sydney: 'New South Wales', Melbourne: 'Victoria', Brisbane: 'Queensland', Perth: 'Western Australia' },
  AE: { Dubai: 'Dubai', 'Abu Dhabi': 'Abu Dhabi', Sharjah: 'Sharjah' }
};

function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function createPage(country, city, category, state) {
  const countrySlug = country.code.toLowerCase();
  const stateSlug = slugify(state);
  const citySlug = slugify(city);
  const categorySlug = slugify(category);
  return {
    countryCode: country.code,
    countryName: country.name,
    countrySlug,
    state,
    stateSlug,
    city,
    citySlug,
    category,
    categorySlug,
    path: `/leads/${countrySlug}/${stateSlug}/${citySlug}/${categorySlug}`,
    title: `${category} in ${city}, ${state} | ${country.name} — Scraper.co.in`,
    description: `Explore how to search publicly listed ${category.toLowerCase()} in ${city}, ${state}, ${country.name}. Search scope and results depend on available sources; listings are not guaranteed to be complete or independently verified.`,
    hierarchy: country.adminHierarchy
  };
}

export const SEO_PAGES = COUNTRIES.flatMap((country) => {
  const stateByCity = CITY_STATES[country.code] || {};
  const curated = country.vocabulary.flatMap((item) => {
    const city = item.sampleCity === 'Bengaluru' ? 'Bangalore' : item.sampleCity;
    const state = stateByCity[city] || stateByCity[item.sampleCity];
    return state ? [createPage(country, city, item.category, state)] : [];
  });

  // A focused example for the commonly requested dentist + city search.
  if (country.code === 'IN') curated.push(createPage(country, 'Guntur', 'Dental Clinics', 'Andhra Pradesh'));
  return curated;
});

const pagesByPath = new Map(SEO_PAGES.map((page) => [page.path, page]));

export function getSeoPage(countryCode, stateSlug, citySlug, categorySlug) {
  const path = `/leads/${String(countryCode || '').toLowerCase()}/${slugify(stateSlug)}/${slugify(citySlug)}/${slugify(categorySlug)}`;
  return pagesByPath.get(path) || null;
}

export function getSeoPagesForCountry(countryCode) {
  const code = String(countryCode || '').toUpperCase();
  return SEO_PAGES.filter((page) => page.countryCode === code);
}

export { slugify as seoSlugify };
