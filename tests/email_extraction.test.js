'use strict';

const assert = require('assert');
const { parseContactDataFromHtml } = require('../server/src/engines/contactExtractor');
const { isValidBusinessEmail } = require('../server/src/taxonomy/safetyFilter');

// 1. Plain text + mailto + JSON-LD.
const html = `
  <html><head>
  <script type="application/ld+json">{"@type":"MedicalClinic","email":"frontdesk@acmeclinic.com"}</script>
  </head><body>
  <a href="mailto:info@acmeclinic.com">Email us</a>
  <p>Reach billing at accounts@acmeclinic.com</p>
  </body></html>`;
const parsed = parseContactDataFromHtml(html, 'US');
assert.ok(parsed.emails.includes('info@acmeclinic.com'));
assert.ok(parsed.emails.includes('frontdesk@acmeclinic.com'));
assert.ok(parsed.emails.includes('accounts@acmeclinic.com'));

// 2. Obfuscated "name [at] domain [dot] com".
const obfuscated = parseContactDataFromHtml('<p>Contact: office [at] nydoctors [dot] org</p>', 'US');
assert.ok(obfuscated.emails.includes('office@nydoctors.org'), `got ${obfuscated.emails}`);

// 3. Cloudflare data-cfemail.
const email = 'care@newyorkhospital.org';
const key = 0x2a;
const hex = [key, ...[...Buffer.from(email)].map((b) => b ^ key)]
  .map((b) => b.toString(16).padStart(2, '0')).join('');
const cf = parseContactDataFromHtml(`<a href="/cdn-cgi/l/email-protection" data-cfemail="${hex}">Email</a>`, 'US');
assert.ok(cf.emails.includes(email), `got ${cf.emails}`);

// 4. Junk addresses never pass.
assert.strictEqual(isValidBusinessEmail('sentry@wixpress.com'), false);
assert.strictEqual(isValidBusinessEmail('noreply@site.com'), false);
assert.strictEqual(isValidBusinessEmail('doctor@nyclinic.com'), true);

console.log('email_extraction: OK');
