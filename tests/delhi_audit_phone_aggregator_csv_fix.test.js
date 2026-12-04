'use strict';

const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');

async function testPhantomPhoneAndCountryGuards() {
  const {
    parsePhoneDetails,
    extractPhonesFromText,
    isDummyPhoneDigits
  } = require('../server/src/engines/phoneUtils');
  const { normalizeLead } = require('../server/src/engines/contract');

  // 1. Reject T9 "reviews" vanity strings & corrupted 7384397 digits in JS
  assert.strictEqual(isDummyPhoneDigits('01977384397', { isLandline: true }), true);
  assert.strictEqual(isDummyPhoneDigits('917607384397', { isLandline: false }), true);
  assert.strictEqual(isDummyPhoneDigits('910000000005', { isLandline: false }), true);

  const fromReviews = parsePhoneDetails('197 reviews', 'IN');
  assert.strictEqual(fromReviews.primary, '');
  assert.strictEqual(fromReviews.landline, '');

  const directPhantom = parsePhoneDetails('02847 384 397', 'IN');
  assert.strictEqual(directPhantom.primary, '');
  assert.strictEqual(directPhantom.landline, '');

  const phantomMobile = parsePhoneDetails('+91 76073 84397', 'IN');
  assert.strictEqual(phantomMobile.mobile, '');
  assert.strictEqual(phantomMobile.isMobile, false);

  const textRes = extractPhonesFromText('Rated 197 reviews, call 02847 384 397 or +91 98188 29903 or 011 4144 2233', 'IN');
  assert.strictEqual(textRes.mobilePhone, '+919818829903');
  assert.ok(!textRes.phones.some((p) => p.replace(/\D/g, '').endsWith('7384397')));

  // 2. Foreign +39 Italy number must not become Indian Primary Mobile / WhatsApp Yes
  const foreignInLead = normalizeLead({
    name: 'Sidewalk Bakery',
    country: 'IN',
    phone: '+39 348 968 7419',
    landlinePhone: '011 6677 1304'
  });
  assert.strictEqual(foreignInLead.mobileVerified, 'No');
  assert.strictEqual(foreignInLead.mobilePhone, '');
  assert.strictEqual(foreignInLead.whatsappLink, '');

  // 3. Python gmap_rpc must never T9-decode "197 reviews" / "760 reviews" into +91...7384397
  const pyCheck = [
    'import sys',
    "sys.path.insert(0, 'server/python')",
    'import gmap_rpc',
    "fake_p = [None]*15",
    "fake_p[11] = 'Crispy Burger'",
    "fake_p[12] = '197 reviews'",
    "fake_p[13] = '760 reviews'",
    "fake_p[14] = 'tel:098188 29903'",
    "phones = gmap_rpc._extract_phones_from_place(fake_p, 'IN')",
    "assert '098188 29903' in phones, f'Expected mobile preserved, got {phones}'",
    "assert not any('7384397' in p.replace(' ', '') for p in phones), f'T9 phantom leaked: {phones}'",
    "print('PY_GMAP_RPC_OK')"
  ].join('\n');
  const pyOut = execFileSync(process.env.PYTHON || 'python', ['-c', pyCheck], {
    cwd: path.resolve(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.ok(pyOut.includes('PY_GMAP_RPC_OK'));
}

async function testAggregatorBlocklistAndCleanup() {
  const {
    isSharedDirectoryHost,
    isValidBusinessEmail,
    sanitizeSocialUrl
  } = require('../server/src/taxonomy/safetyFilter');
  const { extractDeepBusinessContacts } = require('../server/src/engines/contactExtractor');

  for (const url of [
    'https://www.zomato.com/ncr/indian-punch-restaurant',
    'https://zoma.to/order/19700572',
    'https://zomato.onelink.me/xqzv/123',
    'https://link.zomato.com/xqzv/abc',
    'https://www.swiggy.com/menu/435619',
    'https://magicpin.in/New-Delhi/store/1552c09/',
    'https://linktr.ee/somecafe'
  ]) {
    assert.strictEqual(isSharedDirectoryHost(url), true, `Expected aggregator blocked: ${url}`);
    const lead = { name: 'Test Restaurant', website: url };
    const crawled = await extractDeepBusinessContacts(lead, 'IN');
    assert.strictEqual(crawled, false, `Contact extractor must never crawl aggregator: ${url}`);
  }

  assert.strictEqual(isSharedDirectoryHost('https://punjabibynature.in/'), false);

  for (const badEmail of ['care@magicpin.in', 'support@swiggy.in', 'support-in@google.com', 'info@zomato.com', 'z00000000@lsus.edu']) {
    assert.strictEqual(isValidBusinessEmail(badEmail), false, `Expected platform email rejected: ${badEmail}`);
  }
  assert.strictEqual(isValidBusinessEmail('reservations@punjabibynature.in'), true);

  for (const [field, url] of [
    ['instagram', 'https://instagram.com/zomato'],
    ['instagram', 'https://instagram.com/mymagicpindelhi'],
    ['instagram', 'https://instagram.com/swiggyindia'],
    ['facebook', 'https://facebook.com/mymagicpin'],
    ['linkedin', 'https://linkedin.com/company/zomato'],
    ['linkedin', 'https://linkedin.com/company/10072367'],
    ['youtube', 'https://youtube.com/channel/UC2k3Ynsz9imCRtASKUGCxew']
  ]) {
    assert.strictEqual(sanitizeSocialUrl(url, field), '', `Expected aggregator social handle blocked: ${url}`);
  }
  assert.strictEqual(sanitizeSocialUrl('https://instagram.com/vietnomindia', 'instagram'), 'https://instagram.com/vietnomindia');
}

async function testCsvFormulaErrorFixAndGeoOutlier() {
  const { matrixToCsv, matrixToTsv, sanitizeCsvFormulaCell } = await import('../shared/utils/sheetHtmlBuilder.js');
  const { isWithinCityBounds } = require('../server/src/geo');

  // Verify Google Sheets #ERROR! fix on leading +91 numbers
  assert.strictEqual(sanitizeCsvFormulaCell('+91 79709 02389'), "'+91 79709 02389");
  assert.strictEqual(sanitizeCsvFormulaCell('=CMD()'), "'=CMD()");
  const csv = matrixToCsv([['Primary Mobile', 'Business Name'], ['+91 79709 02389', 'Dohful']]);
  assert.ok(csv.includes(`"'+91 79709 02389"`), `Expected CSV to neutralize leading +, got: ${csv}`);
  const tsv = matrixToTsv([['Primary Mobile'], ['+91 79709 02389']]);
  assert.ok(tsv.includes("'+91 79709 02389"));

  // Verify cross-state Vijayawada 520002 is rejected inside Delhi even without resolvedGeo.state
  assert.strictEqual(
    isWithinCityBounds(
      {
        name: 'Sri Raveendra Gold Covering',
        address: '2Town, Besant Rd, Governor Peta, Vijayawada, Andhra Pradesh 520002',
        city: 'Delhi',
        country: 'IN',
        lat: 28.61,
        lng: 77.20
      },
      'Delhi',
      { cityName: 'Delhi', country: 'IN' }
    ),
    false
  );
  // Valid NCR neighbor with Gurgaon 122xxx pincode stays allowed
  assert.strictEqual(
    isWithinCityBounds(
      {
        name: 'CyberHub Bistro',
        address: 'DLF Cyber City, Gurugram, Haryana 122002',
        city: 'Delhi',
        country: 'IN',
        lat: 28.495,
        lng: 77.089
      },
      'Delhi',
      { cityName: 'Delhi', country: 'IN' }
    ),
    true
  );
}

(async () => {
  await testPhantomPhoneAndCountryGuards();
  await testAggregatorBlocklistAndCleanup();
  await testCsvFormulaErrorFixAndGeoOutlier();
  console.log('[delhi_audit_phone_aggregator_csv_fix.test.js] ALL ASSERTIONS PASSED');
})();
