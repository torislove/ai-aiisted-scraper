import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRIES } from '../shared/data/countries.js';
import { getSeoPage, getSeoPagesForCountry, SEO_PAGES } from '../shared/data/seoPages.js';

test('SEO category-location pages stay within the five supported markets', () => {
  const allowed = new Set(['IN', 'US', 'GB', 'AU', 'AE']);
  assert.ok(SEO_PAGES.length >= 20);
  assert.ok(SEO_PAGES.every((page) => allowed.has(page.countryCode)));
  assert.deepEqual(new Set(SEO_PAGES.map((page) => page.countryCode)), allowed);
});

test('curated guide paths resolve to their exact category and location', () => {
  const page = getSeoPage('IN', 'andhra-pradesh', 'guntur', 'dental-clinics');
  assert.equal(page?.path, '/leads/in/andhra-pradesh/guntur/dental-clinics');
  assert.equal(page?.category, 'Dental Clinics');
  assert.equal(page?.city, 'Guntur');
  assert.equal(page?.state, 'Andhra Pradesh');
  assert.equal(getSeoPage('CA', 'ontario', 'toronto', 'dentists'), null);
});

test('every published guide has complete page metadata and a supported country', () => {
  for (const country of COUNTRIES) {
    const pages = getSeoPagesForCountry(country.code);
    assert.ok(pages.length > 0, `${country.code} should have at least one curated guide`);
    for (const page of pages) {
      assert.ok(page.title.includes(page.category));
      assert.ok(page.description.includes(page.city));
      assert.match(page.path, new RegExp(`^/leads/${country.code.toLowerCase()}/`));
      assert.ok(page.state);
    }
  }
});
