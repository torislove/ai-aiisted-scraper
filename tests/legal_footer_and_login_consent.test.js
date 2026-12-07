'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function testFooterAndRoutes() {
  const expectedRoutes = [
    '/terms',
    '/privacy',
    '/acceptable-use',
    '/dpa',
    '/refund-policy',
    '/opt-out',
    '/contact'
  ];

  const footerSrc = readText('shared/landing/LegalFooter.jsx');
  for (const route of expectedRoutes) {
    assert(footerSrc.includes(`to="${route}"`) || footerSrc.includes(`to: '${route}'`), `LegalFooter missing link to ${route}`);
  }
  assert(footerSrc.includes('OPERATOR_DETAILS.supportEmail'), 'LegalFooter must reference OPERATOR_DETAILS.supportEmail');
  const legalFiles = [
    'shared/data/legal/termsData.js',
    'shared/data/legal/privacyDpaData.js',
    'shared/data/legal/aupRefundOptOutData.js',
    'shared/pages/ContactPage.jsx',
    'shared/pages/LegalDocumentPage.jsx',
    'shared/landing/LegalFooter.jsx',
    'client/scripts/generate-seo-pages.mjs'
  ];
  for (const rel of legalFiles) {
    const content = readText(rel);
    assert(!/(billing|legal|privacy|dmca|grievance|optout)@scraper\.co\.in/i.test(content), `${rel} must only use support@scraper.co.in`);
  }

  for (const layoutRel of [
    'client/src/v2/landing/LandingLayout.jsx',
    'master/src/v2/landing/LandingLayout.jsx'
  ]) {
    const src = readText(layoutRel);
    assert(src.includes('<LegalFooter'), `${layoutRel} must mount <LegalFooter />`);
  }

  for (const appRel of ['client/src/App.jsx', 'master/src/App.jsx']) {
    const src = readText(appRel);
    for (const route of expectedRoutes) {
      assert(src.includes(`path="${route}"`), `${appRel} missing route ${route}`);
    }
  }
  console.log('[PASS] LegalFooter and all 7 legal/contact routes mounted in Client and Master');
}

function testFiveCountryLegalCoverage() {
  const combined = [
    readText('shared/data/legal/termsData.js'),
    readText('shared/data/legal/privacyDpaData.js'),
    readText('shared/data/legal/aupRefundOptOutData.js')
  ].join('\n');

  const requiredStatutes = [
    // India (Primary)
    'DPDP Act',
    '3(c)(ii)',
    'Information Technology Act, 2000',
    'Section 79',
    'Grievance Officer',
    'TCCCPR',
    'Indian Copyright Act, 1957',
    'Indian Contract Act, 1872',
    'Consumer Protection Act, 2019',
    'Arbitration and Conciliation Act, 1996',
    'Hyderabad, Telangana',
    // United States
    'CFAA',
    'hiQ',
    'Bright Data',
    'Feist',
    '17 U.S.C.',
    'CCPA',
    'CAN-SPAM',
    'TCPA',
    // United Kingdom
    'UK GDPR',
    'Computer Misuse Act 1990',
    'PECR',
    'CTPS',
    // Australia
    'Privacy Act 1988',
    'Spam Act 2003',
    'Do Not Call Register Act 2006',
    // UAE
    'Federal Decree-Law No. 45 of 2021',
    'Federal Decree-Law No. 34 of 2021',
    'Cabinet Resolution No. 56 of 2024'
  ];

  for (const token of requiredStatutes) {
    assert(combined.includes(token), `Legal policy data missing required statutory reference: ${token}`);
  }
  console.log('[PASS] All 5 active countries (IN, US, UK, AU, UAE) and statutory protections verified');
}

function testLoginConsentUiEnforcement() {
  const loginSrc = readText('client/src/v2/LoginV2.jsx');
  const boxSrc = readText('shared/auth/TermsConsentBox.jsx');
  const paneSrc = readText('shared/auth/LoginBrandPane.jsx');
  const clientAuthSrc = readText('client/src/v2/auth.js');
  const masterAuthSrc = readText('master/src/v2/auth.js');

  assert(/useState\(false\)/.test(loginSrc) && loginSrc.includes('acceptedTerms'), 'LoginV2 must initialize acceptedTerms to false (unchecked)');
  assert(loginSrc.includes('<TermsConsentBox'), 'LoginV2 must render <TermsConsentBox />');
  const guardMatches = loginSrc.match(/if\s*\(!acceptedTerms\)\s*return\s+onTermsBlocked\(\)/g) || [];
  assert(guardMatches.length >= 3, `LoginV2 must gate signin, signup, and Firebase Google with onTermsBlocked() (found ${guardMatches.length})`);
  assert(loginSrc.includes('acceptedTermsRef') && loginSrc.includes('onTermsBlocked'), 'LoginV2 must pass acceptedTermsRef & onTermsBlocked to Google GSI hook');
  assert(boxSrc.includes('target="_blank"') && boxSrc.includes('rel="noopener noreferrer"'), 'TermsConsentBox links must open safely in new tabs');
  assert(paneSrc.includes('acceptedTermsRef') && paneSrc.includes('onTermsBlocked'), 'LoginBrandPane GSI hook must block sign-in when terms unchecked');
  assert(clientAuthSrc.includes('acceptedTerms') && clientAuthSrc.includes('termsVersion'), 'client/src/v2/auth.js must forward acceptedTerms and termsVersion');
  assert(masterAuthSrc.includes('acceptedTerms') && masterAuthSrc.includes('termsVersion'), 'master/src/v2/auth.js must forward acceptedTerms and termsVersion');
  console.log('[PASS] Mandatory unchecked login/signup consent UI verified across email, Firebase Google, and GSI');
}

function testServerConsentAuditAndEnforcement() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-legal-consent-'));
  const prevStorage = process.env.STORAGE_ROOT;
  const prevEnforce = process.env.ENFORCE_LOCAL_QUOTA;
  process.env.STORAGE_ROOT = tmpDir;
  process.env.ENFORCE_LOCAL_QUOTA = '0';

  const authPath = require.resolve('../server/src/auth');
  delete require.cache[authPath];

  try {
    const auth = require('../server/src/auth');

    // 1. Register explicitly refusing terms -> must reject
    assert.throws(
      () => auth.register({
        name: 'Refuse User',
        email: 'refuse@example.com',
        password: 'StrongPassword123!',
        acceptedTerms: false,
        termsVersion: '2026-12'
      }),
      /Terms of Service/i,
      'auth.register must reject explicit acceptedTerms: false'
    );

    // 2. Register accepting terms -> must persist audit metadata and hide raw IP/UA in sanitized response
    const reg = auth.register({
      name: 'Consent User',
      email: 'consent@example.com',
      password: 'StrongPassword123!',
      acceptedTerms: true,
      termsVersion: '2026-12'
    }, {
      deviceMeta: { ip: '203.0.113.42', userAgent: 'ConsentTestAgent/1.0' }
    });

    assert.strictEqual(reg.success, true);
    assert.strictEqual(reg.user.termsAcceptedVersion, '2026-12');
    assert(typeof reg.user.termsAcceptedAt === 'string' && !Number.isNaN(Date.parse(reg.user.termsAcceptedAt)));
    assert.strictEqual(reg.user.termsAcceptedIp, undefined, 'sanitizeUser must not leak raw termsAcceptedIp');
    assert.strictEqual(reg.user.termsAcceptedUa, undefined, 'sanitizeUser must not leak raw termsAcceptedUa');

    const persistedUsers = JSON.parse(fs.readFileSync(path.join(tmpDir, 'users.json'), 'utf8'));
    const stored = persistedUsers.find((u) => u.email === 'consent@example.com');
    assert(stored, 'Registered user must be persisted to users.json');
    assert.strictEqual(stored.termsAcceptedVersion, '2026-12');
    assert.strictEqual(stored.termsAcceptedIp, '203.0.113.42');
    assert.strictEqual(stored.termsAcceptedUa, 'ConsentTestAgent/1.0');

    // 3. Login explicitly refusing terms -> must reject
    assert.throws(
      () => auth.login({
        email: 'consent@example.com',
        password: 'StrongPassword123!',
        acceptedTerms: false,
        termsVersion: '2026-12'
      }),
      /Terms of Service/i,
      'auth.login must reject explicit acceptedTerms: false'
    );

    // 4. Login accepting updated version -> must update version & timestamp
    const loginRes = auth.login({
      email: 'consent@example.com',
      password: 'StrongPassword123!',
      acceptedTerms: true,
      termsVersion: '2026-12-r2'
    }, {
      deviceMeta: { ip: '198.51.100.7', userAgent: 'ConsentLoginAgent/2.0' }
    });
    assert.strictEqual(loginRes.success, true);
    assert.strictEqual(loginRes.user.termsAcceptedVersion, '2026-12-r2');

    // 5. Server route passes acceptedTerms through /api/auth/register
    const serverSrc = readText('server/server.js');
    assert(serverSrc.includes('acceptedTerms') && serverSrc.includes('termsVersion'), 'server/server.js /api/auth/register must forward acceptedTerms and termsVersion');
  } finally {
    delete require.cache[authPath];
    if (prevStorage === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = prevStorage;
    if (prevEnforce === undefined) delete process.env.ENFORCE_LOCAL_QUOTA;
    else process.env.ENFORCE_LOCAL_QUOTA = prevEnforce;
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch (_) {}
  }
  console.log('[PASS] Server-side consent enforcement and audit trail verified');
}

function testSitemapAndSeoPages() {
  const sitemapPath = path.join(ROOT, 'client/dist/sitemap.xml');
  assert(fs.existsSync(sitemapPath), 'client/dist/sitemap.xml must exist (run client build first)');
  const sitemap = fs.readFileSync(sitemapPath, 'utf8');
  const expectedSlugs = ['terms', 'privacy', 'acceptable-use', 'dpa', 'refund-policy', 'opt-out', 'contact'];
  for (const slug of expectedSlugs) {
    assert(sitemap.includes(`https://scraper.co.in/${slug}</loc>`), `sitemap.xml missing /${slug}`);
    const htmlPath = path.join(ROOT, 'client/dist', slug, 'index.html');
    assert(fs.existsSync(htmlPath), `Static SEO page missing: client/dist/${slug}/index.html`);
  }
  console.log('[PASS] Sitemap and static SEO pages generated for all 7 legal/contact routes');
}

testFooterAndRoutes();
testFiveCountryLegalCoverage();
testLoginConsentUiEnforcement();
testServerConsentAuditAndEnforcement();
testSitemapAndSeoPages();
console.log('ALL LEGAL FOOTER & LOGIN CONSENT CHECKS PASSED');
