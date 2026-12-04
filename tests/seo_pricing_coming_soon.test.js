'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-seo-coming-soon-'));
process.env.STORAGE_ROOT = TMP_ROOT;

const express = require('../server/node_modules/express');
const siteConfigStore = require('../server/src/services/siteConfigStore');
const { registerSiteConfigRoutes } = require('../server/src/routes/siteConfigRoutes');

async function main() {
  let srv;
  try {
    // 1. paidPlansComingSoon defaults to false (live payment gateways) and can be toggled cleanly by Admin
    const pubBefore = siteConfigStore.getPublicSiteConfig();
    assert.strictEqual(pubBefore.pricing.paidPlansComingSoon, false, 'paidPlansComingSoon must default to false when payment gateways are active');

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.user = { id: 'admin_test', role: 'admin' }; next(); });
    registerSiteConfigRoutes(app);
    srv = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const baseUrl = `http://127.0.0.1:${srv.address().port}`;

    const putOff = await fetch(`${baseUrl}/api/admin/pricing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paidPlansComingSoon: false })
    });
    assert.strictEqual(putOff.status, 200);
    assert.strictEqual(siteConfigStore.getPublicSiteConfig().pricing.paidPlansComingSoon, false);

    const putOn = await fetch(`${baseUrl}/api/admin/pricing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paidPlansComingSoon: true })
    });
    assert.strictEqual(putOn.status, 200);
    assert.strictEqual(siteConfigStore.getPublicSiteConfig().pricing.paidPlansComingSoon, true);

    // 2. Verify SEO pages, Made in India messaging, Competitors, API Docs & Sitemap generator contents
    const pricingPageSrc = fs.readFileSync(path.resolve(__dirname, '../shared/pages/PricingPage.jsx'), 'utf8');
    assert.ok(pricingPageSrc.includes('paidPlansComingSoon') && pricingPageSrc.includes('COMING SOON'), 'PricingPage must show Coming Soon mode');

    const pricingSectionSrc = fs.readFileSync(path.resolve(__dirname, '../shared/landing/PricingSection.jsx'), 'utf8');
    assert.ok(pricingSectionSrc.includes('COMING SOON'), 'Landing PricingSection must mark paid tiers Coming Soon');

    const whyUsSrc = fs.readFileSync(path.resolve(__dirname, '../shared/pages/WhyUsPage.jsx'), 'utf8');
    assert.ok(whyUsSrc.includes('Made in India') && whyUsSrc.includes('Outscraper') && whyUsSrc.includes('Apollo'), 'WhyUsPage must showcase Made in India + competitors');

    const seoGenSrc = fs.readFileSync(path.resolve(__dirname, '../client/scripts/generate-seo-pages.mjs'), 'utf8');
    assert.ok(seoGenSrc.includes('/why-us') && seoGenSrc.includes('/api-docs') && seoGenSrc.includes('/pricing') && seoGenSrc.includes('sitemap.xml'), 'SEO generator must prerender core comparison/API/pricing pages and sitemap.xml');

    const masterSitemap = fs.readFileSync(path.resolve(__dirname, '../master/public/sitemap.xml'), 'utf8');
    assert.ok(masterSitemap.includes('https://master.scraper.co.in/'), 'Master sitemap must include master origin');

    console.log('[PASS] tests/seo_pricing_coming_soon.test.js');
  } finally {
    if (srv) await new Promise((resolve) => srv.close(resolve));
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
