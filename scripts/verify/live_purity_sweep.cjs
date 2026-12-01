'use strict';

/**
 * live_purity_sweep.cjs — runs one real search against the local engine and
 * measures lead purity, not just volume.
 *
 * Usage:
 *   node scripts/verify/live_purity_sweep.cjs "computer stores in hyderabad" IN 180
 *
 * It starts the normal omni pipeline, waits for the job to settle (or the
 * time budget), then classifies the query and applies the same universal
 * purity gate the server uses. Rejected leads are bucketed by reason so the
 * top junk pattern is visible instead of guessed.
 */

const BASE = process.env.SCRAPER_ENGINE || 'http://127.0.0.1:5002';
const { classifyQuery, passesUniversalPurityGate } = require('../../server/src/taxonomy/classifier');

const query = process.argv[2] || 'computer stores in hyderabad';
const country = (process.argv[3] || 'IN').toUpperCase();
const maxSeconds = Number(process.argv[4] || 180);
const rest = query.replace(/\s+in\s+[a-z\s]+$/i, '').trim() || query;
const cityMatch = query.match(/\s+in\s+([a-z\s]+)$/i);
const city = cityMatch ? cityMatch[1].trim() : '';

const sessionId = `purity_${Date.now().toString(36)}`;
const headers = {
  'Content-Type': 'application/json',
  'x-user-id': 'anonymous',
  'x-workspace-scope': 'client'
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const getJson = async (path) => {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
};

// Count only leads this run actually saved/updated. sessionIds carries history
// from unrelated earlier searches and inflates the sample.
function inSession(vendor, id) {
  return vendor.sessionId === id || vendor.lastSessionId === id;
}

function rejectionReason(vendor, spec) {
  const cat = String(vendor.category || '');
  const name = String(vendor.name || '');
  if (!cat && !name) return 'empty record';
  if (!spec) return 'no taxonomy match';
  if (spec.rejectRe && spec.rejectRe.test(`${name} ${cat}`)) return `sibling vertical (${cat || name})`;
  if (spec.strictFilterRe && !spec.strictFilterRe.test(`${name} ${cat}`)) return `no category signal (${cat || 'no category'})`;
  return 'other';
}

(async () => {
  console.log(`[purity] "${query}" country=${country} budget=${maxSeconds}s session=${sessionId}`);
  const started = Date.now();

  const startRes = await fetch(`${BASE}/api/scrape/omni`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query,
      sessionId,
      radius: 5,
      gridDensity: 'standard',
      enabledEngines: ['auto']
    })
  });
  if (!startRes.ok) {
    console.error(`[purity] start failed ${startRes.status}: ${(await startRes.text()).slice(0, 300)}`);
    process.exitCode = 1;
    return;
  }

  let status = 'running';
  let count = 0;
  while (Date.now() - started < maxSeconds * 1000) {
    await sleep(3000);
    let jobs = [];
    let vendors = [];
    try {
      [jobs, vendors] = await Promise.all([getJson('/api/scrape/jobs'), getJson('/api/vendors')]);
    } catch (err) {
      console.warn(`[purity] poll error: ${err.message}`);
      continue;
    }
    const mine = vendors.filter((v) => inSession(v, sessionId));
    if (mine.length !== count) {
      count = mine.length;
      console.log(`[purity] ${((Date.now() - started) / 1000).toFixed(0)}s · ${count} leads`);
    }
    const job = Array.isArray(jobs) ? jobs.find((j) => j.id === sessionId) : null;
    status = job?.status || 'unknown';
    if (job && !job.sessionActive && status !== 'unknown' && Date.now() - started > 15000) break;
  }

  const vendors = (await getJson('/api/vendors')).filter((v) => inSession(v, sessionId));
  const spec = classifyQuery(rest, country);
  const reasons = new Map();
  const rejected = [];
  let passed = 0;

  for (const vendor of vendors) {
    const ok = passesUniversalPurityGate(vendor, spec);
    if (ok) {
      passed += 1;
      continue;
    }
    const reason = rejectionReason(vendor, spec);
    reasons.set(reason, (reasons.get(reason) || 0) + 1);
    if (rejected.length < 15) {
      rejected.push(`${vendor.name || '?'} [${vendor.category || 'no cat'}]`);
    }
  }

  const total = vendors.length;
  const rate = total ? ((passed / total) * 100).toFixed(1) : '0.0';
  console.log('\n=== live purity report ===');
  console.log(`query        ${rest}${city ? ` · ${city}` : ''} (${country})`);
  console.log(`taxonomy     ${spec.key} | ${spec.label}`);
  console.log(`job status   ${status}`);
  console.log(`leads        ${total}`);
  console.log(`pass purity  ${passed} (${rate}%)`);
  console.log(`rejected     ${total - passed}`);
  console.log('reasons');
  if (!reasons.size) console.log('  none');
  for (const [reason, n] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(3)}  ${reason}`);
  }
  if (rejected.length) {
    console.log('rejected samples');
    for (const row of rejected) console.log(`  - ${row}`);
  }
})().catch((err) => {
  console.error('[purity] fatal:', err.message);
  process.exitCode = 1;
});
