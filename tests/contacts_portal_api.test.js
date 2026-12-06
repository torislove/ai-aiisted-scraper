'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-contacts-test-'));
process.env.STORAGE_ROOT = TMP_ROOT;

const express = require('../server/node_modules/express');

const store = require('../server/src/store');
const shareStore = require('../server/src/services/shareStore');
const { registerShareRoutes } = require('../server/src/routes/shareRoutes');
const { isOriginAllowed } = require('../server/src/middleware/security');

async function reqJson(baseUrl, method, path, body = null, viewer = 'owner') {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'x-test-viewer': viewer, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function run() {
  // 1. Ensure contacts.scraper.co.in passes production CORS allowlist
  assert.strictEqual(isOriginAllowed('https://contacts.scraper.co.in'), true, 'contacts.scraper.co.in must be allowed by CORS');

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const viewer = req.get('x-test-viewer');
    if (viewer === 'owner') req.user = { id: 'usr_contacts_test_1', email: 'contacts@test.local', role: 'user' };
    if (viewer === 'invitee') req.user = { id: 'usr_contacts_guest', email: 'GUEST@test.local', role: 'user' };
    if (viewer === 'other') req.user = { id: 'usr_contacts_other', email: 'other@test.local', role: 'user' };
    next();
  });
  registerShareRoutes(app, { requireAuth: (req, res, next) => req.user ? next() : res.sendStatus(401) });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 2. Create a published directory webpage with custom slug
    const createRes = await reqJson(baseUrl, 'POST', '/api/shares', {
      title: 'Guntur Jewellery Showroom Directory',
      slug: 'guntur-jewellery-dir',
      query: 'jewellery',
      city: 'Guntur',
      country: 'IN',
      publishToDirectory: true,
      recipientEmails: ['guest@test.local'],
      allowCsv: false,
      publisherName: 'Manoj Jewellery Network',
      publisherNote: 'Direct WhatsApp & Mobile Contacts',
      leads: [
        { id: 'c_1', name: 'Emmadi Silver', category: 'Jewelry store', mobilePhone: '+91 92810 79396', city: 'Guntur', zone: 'Chandramouli Nagar' }
      ]
    });
    assert.strictEqual(createRes.status, 201);
    const created = createRes.json?.share;
    assert.strictEqual(created.slug, 'guntur-jewellery-dir');
    assert.strictEqual(created.contactsUrl, 'https://contacts.scraper.co.in/l/guntur-jewellery-dir');
    assert.strictEqual(created.publishToDirectory, false);
    assert.strictEqual(created.publisherName, 'Manoj Jewellery Network');

    // 3. Verify GET /api/public/directory lists the published webpage
    const dirRes = await reqJson(baseUrl, 'GET', '/api/public/directory?q=guntur');
    assert.strictEqual(dirRes.status, 200);
    assert.strictEqual(dirRes.json?.portalOrigin, 'https://contacts.scraper.co.in');
    assert(!dirRes.json?.directories?.some((d) => d.slug === 'guntur-jewellery-dir'), 'Invited share must stay out of the public directory');

    // 4. Verify GET /api/public/shares/:slug resolves cleanly by vanity slug
    const bySlug = await reqJson(baseUrl, 'GET', '/api/public/shares/guntur-jewellery-dir');
    assert.strictEqual(bySlug.status, 200);
    assert.strictEqual(bySlug.json?.share?.token, created.token);
    assert.strictEqual(bySlug.json?.leads?.length, 1);
    const sharedPath = '/api/public/shares/guntur-jewellery-dir';
    assert.strictEqual((await reqJson(baseUrl, 'GET', sharedPath, null, 'anonymous')).status, 401);
    assert.strictEqual((await reqJson(baseUrl, 'GET', sharedPath, null, 'other')).status, 403);
    assert.strictEqual((await reqJson(baseUrl, 'GET', sharedPath, null, 'invitee')).status, 200);
    assert.strictEqual((await reqJson(baseUrl, 'GET', sharedPath + '/export?format=csv', null, 'invitee')).status, 403);
    assert.strictEqual((await reqJson(baseUrl, 'GET', sharedPath + '/export?format=json', null, 'invitee')).status, 403);

    // 5. Verify duplicate slug collision automatically deduplicates (-2)
    const dupRes = await reqJson(baseUrl, 'POST', '/api/shares', {
      title: 'Guntur Jewellery Batch 2',
      slug: 'guntur-jewellery-dir',
      recipientEmails: ['guest@test.local'],
      leads: [{ id: 'c_2', name: 'Star Imitation', mobilePhone: '+91 99633 92372' }]
    });
    assert.strictEqual(dupRes.status, 201);
    assert.strictEqual(dupRes.json?.share?.slug, 'guntur-jewellery-dir-2');

    const expiring = await reqJson(baseUrl, 'POST', '/api/shares', {
      title: 'Expiring test list',
      recipientEmails: ['guest@test.local'],
      expiresInHours: 0.000001,
      leads: [{ id: 'c_3', name: 'Fixture only' }]
    });
    assert.strictEqual(expiring.status, 201);
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.strictEqual((await reqJson(baseUrl, 'GET', `/api/public/shares/${expiring.json.share.token}`, null, 'invitee')).status, 410);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }

  console.log('ALL contacts_portal_api tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
