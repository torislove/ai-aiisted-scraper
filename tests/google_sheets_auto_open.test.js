'use strict';

const assert = require('assert');
const http = require('http');
const express = require('../server/node_modules/express');

const store = require('../server/src/store');
const shareStore = require('../server/src/services/shareStore');
const { registerShareRoutes } = require('../server/src/routes/shareRoutes');
const { registerGoogleSheetsRoutes } = require('../server/src/routes/googleSheetsRoutes');
const crmService = require('../server/src/services/crmService');

async function requestJson(baseUrl, method, path, body = null) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, headers: res.headers, text, json };
}

async function run() {
  // 1. Verify store CSV branding + newline sanitization (Google Sheets single-row alignment)
  const csv = store.buildCsvForLeads([
    {
      name: 'Sri Laxmi Jewels',
      category: 'Jewelry store',
      mobilePhone: '+91 98480 12345',
      address: 'Shop 4,\nBrodipet Main Rd\nGuntur',
      city: 'Guntur',
      country: 'IN'
    }
  ]);
  const lines = csv.split('\r\n').filter(Boolean);
  assert.strictEqual(lines.length, 2, 'Embedded newlines in address must flatten into 1 clean CSV row');
  assert(lines[0].includes('Source Platform') && lines[0].includes('Platform Link'), 'CSV header must include branding columns');
  assert(lines[1].includes('Scraper') && lines[1].includes('https://scraper.co.in'), 'CSV row must include Scraper & link');
  assert(lines[1].includes('Shop 4, Brodipet Main Rd, Guntur'), 'Address newlines must flatten cleanly');

  // 2. Verify invite-only share URLs and an authenticated CSV export for Google Sheets.
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'sheets_viewer', email: 'sheets-viewer@test.local' };
    next();
  });
  registerShareRoutes(app, { requireAuth: (_req, _res, next) => next() });
  registerGoogleSheetsRoutes(app);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const share = shareStore.createShare({
      ownerUserId: 'test_sheets_user',
      title: 'Guntur Jewellery Export',
      query: 'jewellery',
      city: 'Guntur',
      country: 'IN',
      recipientEmails: ['sheets-viewer@test.local'],
      leads: [
        { id: 'lead_gs_1', name: 'Test Jewellers', mobilePhone: '+91 99890 11122', city: 'Guntur', address: 'Line 1\nLine 2' }
      ]
    }, { store });

    assert(share.googleSheetsUrl && share.googleSheetsUrl.includes('?auto=sheets'), 'Share record must expose ?auto=sheets launcher URL');
    assert.strictEqual(share.platform, 'Scraper');
    assert.strictEqual(share.platformUrl, 'https://scraper.co.in');

    const csvRes = await requestJson(baseUrl, 'GET', `/api/public/shares/${encodeURIComponent(share.token)}/export?format=csv`);
    assert.strictEqual(csvRes.status, 200);
    assert.notStrictEqual(csvRes.headers.get('access-control-allow-origin'), '*', 'Private invited exports must not expose wildcard CORS');
    assert(csvRes.text.includes('Scraper') && csvRes.text.includes('https://scraper.co.in'));

    const sheetsRes = await requestJson(baseUrl, 'POST', '/api/google-sheets/create', {
      title: 'Guntur Leads',
      csv
    });
    assert.strictEqual(sheetsRes.status, 200);
    assert.strictEqual(sheetsRes.json?.ok, true);
    assert.strictEqual(sheetsRes.json?.mode, 'clipboard_sheets_new');
    assert.strictEqual(sheetsRes.json?.platform, 'Scraper');
    assert.strictEqual(sheetsRes.json?.platformUrl, 'https://scraper.co.in');

    // 3. Verify CRM Sync / Webhook payload includes Scraper attribution
    const mapped = crmService.mapLeadForConnector({ name: 'Test Lead', phone: '+91 98480 00001' }, { name: 'name', phone: 'phone' }, 'google_sheets');
    assert.strictEqual(mapped.sourcePlatform, 'Scraper');
    assert.strictEqual(mapped.platformUrl, 'https://scraper.co.in');

    const envelope = crmService.buildDeliveryPayload({ connectorId: 'custom_webhook' }, [mapped], { query: 'jewellery', city: 'Guntur' });
    assert.strictEqual(envelope.sourcePlatform, 'Scraper');
    assert.strictEqual(envelope.platformUrl, 'https://scraper.co.in');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('ALL google_sheets_auto_open tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
