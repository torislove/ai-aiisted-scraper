'use strict';

/**
 * Backfills email + contact details for leads that have a website but no email.
 *
 * Usage:
 *   node scripts/verify/backfill_emails.cjs --country US --limit 100
 *   node scripts/verify/backfill_emails.cjs --country US --query hospital --limit 500
 *   node scripts/verify/backfill_emails.cjs --all-countries --limit 200
 *   node scripts/verify/backfill_emails.cjs --country US --dry-run --limit 25
 *
 * Runs against the local store directly (no server restart needed). Re-runnable:
 * leads that already have a valid email are skipped.
 */

const store = require('../../server/src/store');
const { backfillEmails } = require('../../server/src/services/emailBackfill');
const { isValidBusinessEmail } = require('../../server/src/taxonomy/safetyFilter');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const has = (name) => args.includes(`--${name}`);

const country = String(flag('country', '')).toUpperCase();
const query = flag('query', '');
const city = flag('city', '');
const limit = Number(flag('limit', 200));
const concurrency = Number(flag('concurrency', 8));
const dryRun = has('dry-run');
const allCountries = has('all-countries');

function coverage(cc) {
  const leads = store.getAllVendors(cc ? { country: cc } : {});
  const withSite = leads.filter((l) => l.website);
  const withEmail = leads.filter((l) => isValidBusinessEmail(l.email));
  const missing = withSite.filter((l) => !isValidBusinessEmail(l.email));
  return { total: leads.length, withSite: withSite.length, withEmail: withEmail.length, missing: missing.length };
}

async function runOne(cc) {
  const before = coverage(cc);
  console.log(`\n[${cc || 'ALL'}] before: ${before.total} leads · ${before.withSite} websites (${((before.withSite / Math.max(1, before.total)) * 100).toFixed(1)}%) · ${before.withEmail} emails · ${before.missing} websites without email`);
  const result = await backfillEmails({
    country: cc,
    query,
    city,
    limit,
    concurrency,
    dryRun,
    emailsOnly: true,
    onProgress: (p) => console.log(`  … ${p.scanned}/${p.total} scanned · ${p.found} emails found`)
  });
  const after = coverage(cc);
  const rate = (n, d) => `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
  console.log(`[${cc || 'ALL'}] result: scanned ${result.scanned} · domains ${result.domains} · found ${result.found} · updated ${result.updated} · ${result.ms}ms${dryRun ? ' (dry run)' : ''}`);
  console.log(`[${cc || 'ALL'}] after: ${after.withEmail} emails (${rate(after.withEmail, after.total)} of all leads, ${rate(after.withEmail, after.withSite)} of leads with websites)`);
  if (result.samples?.length) console.log('  samples:', result.samples.join(' | '));
  return result;
}

(async () => {
  if (allCountries) {
    for (const cc of ['IN', 'US', 'GB', 'AU', 'AE']) await runOne(cc);
  } else {
    await runOne(country);
  }
})().catch((err) => {
  console.error('[backfill] fatal:', err.message);
  process.exitCode = 1;
});
