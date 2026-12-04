'use strict';

/**
 * scripts/push-local-vault.js
 * Cache-free on-demand push: streams local leads from SQLite + hot store in
 * bounded 50-lead batches straight to a live Scraper server /api/admin/vault/ingest
 * without creating any duplicate outbox cache file.
 */

try {
  require('dotenv').config({ path: require('path').join(__dirname, '../server/.env') });
} catch (_) {}

const store = require('../server/src/store');
const { pushBatchesDirect } = require('../server/src/services/adminVaultSync');

function parseArgs(argv = []) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    out[k] = v;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetUrl = String(args.url || process.env.ADMIN_VAULT_SYNC_URL || 'https://api.scraper.co.in').replace(/\/+$/, '');
  const masterKey = String(args.key || process.env.MASTER_KEY || '').trim();
  let bearerToken = String(args.token || '').trim();
  const batchSize = Math.max(10, Math.min(100, Number(args.batch) || 50));

  if (!bearerToken && args.email && args.password) {
    const loginRes = await fetch(`${targetUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: args.email, password: args.password })
    });
    const loginJson = await loginRes.json().catch(() => ({}));
    if (!loginRes.ok || !loginJson.token) {
      throw new Error(loginJson.message || `Admin login failed (${loginRes.status})`);
    }
    bearerToken = loginJson.token;
  }

  if (!masterKey && !bearerToken) {
    console.error('Usage: node scripts/push-local-vault.js --url https://api.scraper.co.in --key <MASTER_KEY>');
    console.error('   or: node scripts/push-local-vault.js --url https://api.scraper.co.in --email <admin> --password <pass>');
    process.exit(1);
  }

  const summary = store.getVaultSummary({ recentLimit: 0 });
  console.log(`[PushLocalVault] Streaming ${summary.totalLeads} local leads to ${targetUrl} in batches of ${batchSize}...`);

  const res = await pushBatchesDirect({
    batchesIterable: store.iterateAllVendorsBatched(batchSize),
    syncUrl: targetUrl,
    masterKey,
    bearerToken,
    paceMs: 25,
    onBatch: ({ batchesSent, totalSent, totalAccepted }) => {
      if (batchesSent % 10 === 0) {
        console.log(`[PushLocalVault] Progress: ${totalSent}/${summary.totalLeads} pushed (${totalAccepted} accepted)...`);
      }
    }
  });
  console.log('[PushLocalVault] Done:', res);
}

main().catch((err) => {
  console.error('[PushLocalVault] Failed:', err.message);
  process.exit(1);
});
