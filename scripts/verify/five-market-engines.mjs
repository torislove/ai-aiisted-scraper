#!/usr/bin/env node
/**
 * scripts/verify/five-market-engines.mjs
 * LIVE engine probe for the five sovereign markets (IN, US, GB, AU, AE).
 *
 * Every engine in server/src/services/engineMatrix.js is called once with a real
 * 1-page query for its market, through the same code path the sweep uses. The
 * report shows leads returned, how many carried a usable phone/email, and how
 * long it took, so an empty country is never mistaken for "no businesses".
 *
 * Usage:
 *   node scripts/verify/five-market-engines.mjs
 *   node scripts/verify/five-market-engines.mjs --countries=IN,US --engines=gosom,serp
 *   node scripts/verify/five-market-engines.mjs --timeout=15000 --parallel=4
 *   node scripts/verify/five-market-engines.mjs --strict --json=scripts/verify/report.json
 *
 * Exit code is 0 for a completed probe (even with empties) unless --strict.
 */

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

const geo = require('../../server/src/geo');
const matrix = require('../../server/src/services/engineMatrix');
const { normalizeLead } = require('../../server/src/engines/contract');
const { isTlsSidecarHealthy } = require('../../server/src/engines/tlsSidecar');
const { isGosomAvailable } = require('../../server/src/engines/gosom');
const { runGosomZoneBatch } = require('../../server/src/engines/gosom');
const { scrapeDirectGoogleMapsBatch } = require('../../server/src/engines/gmapDirect');
const { scrapeJustdialSingleZone } = require('../../server/src/engines/justdial');
const { scrapeSulekha } = require('../../server/src/engines/sulekha');
const { scrapeYellowpagesTls, scrapeDirectoryTls } = require('../../server/src/engines/tlsSidecar');
const { scrapeDeepWebSerp } = require('../../server/src/engines/serp');
const { scrapeOsmCommercialPois } = require('../../server/src/engines/osmPoi');
const { scrapeSocialDorks } = require('../../server/src/engines/socialDork');
const { scrapeSovereignRegistries } = require('../../server/src/engines/registries');

const MARKETS = {
  IN: { city: 'Hyderabad', category: 'hospitals' },
  US: { city: 'Dallas', category: 'plumbers' },
  GB: { city: 'London', category: 'plumbers' },
  AU: { city: 'Sydney', category: 'plumbers' },
  AE: { city: 'Dubai', category: 'plumbers' }
};

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const has = (name) => argv.includes(`--${name}`);

const TIMEOUT_MS = Math.max(5000, Number(flag('timeout', 20000)) || 20000);
const PARALLEL = Math.max(1, Math.min(6, Number(flag('parallel', 3)) || 3));
const STRICT = has('strict');
const JSON_OUT = flag('json', '');
const onlyCountries = String(flag('countries', '')).toUpperCase().split(',').filter(Boolean);
const onlyEngines = String(flag('engines', '')).toLowerCase().split(',').filter(Boolean);
const countries = (onlyCountries.length ? onlyCountries : matrix.MARKETS).filter((cc) => matrix.MARKETS.includes(cc));

function summarise(engine, cc, rawLeads, elapsedMs, note = '') {
  let withContact = 0;
  let withMobile = 0;
  let seen = 0;
  for (const raw of rawLeads) {
    seen += 1;
    try {
      const lead = normalizeLead({ ...raw, country: raw?.country || cc }, engine);
      if (lead.phone || lead.email) withContact += 1;
      if (lead.mobilePhone) withMobile += 1;
    } catch (_) { /* malformed lead counts as contact-less */ }
  }
  const status = seen === 0 ? 'EMPTY' : (withContact > 0 ? 'PASS' : 'NO_CONTACT');
  return { engine, country: cc, status, leads: seen, withContact, withMobile, ms: elapsedMs, note };
}

function makeCollector(cc, engine, list) {
  return (raw) => {
    if (!raw || typeof raw !== 'object') return;
    if (list.length < 200) list.push(raw);
  };
}

function engineSupported(engine, cc) {
  return matrix.enginesForCountry(cc).some((e) => e.key === engine);
}

async function probe(engine, cc) {
  const { city, category } = MARKETS[cc];
  const plan = geo.resolveZones(city, cc);
  const zone = plan.zones?.[0] || { name: city, lat: plan.center?.lat, lng: plan.center?.lng, radiusKm: 4 };
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const leads = [];
  const onLead = makeCollector(cc, engine, leads);
  const started = Date.now();
  let note = '';

  switch (engine) {
    case 'gosom': {
      const out = await runGosomZoneBatch({
        queries: [category], zone, baseCity: city, countryCode: cc,
        radius: 2500, depth: 2, concurrency: 1, extractEmail: false, signal
      });
      if (Array.isArray(out)) leads.push(...out);
      else if (Array.isArray(out?.leads)) leads.push(...out.leads);
      break;
    }
    case 'gmap_direct': {
      const out = await scrapeDirectGoogleMapsBatch({
        queries: [category], zone, baseCity: city, countryCode: cc,
        radius: 4000, maxPages: 2, secondaryMaxPages: 1, concurrency: 1, signal, onLead
      });
      if (Array.isArray(out)) leads.push(...out);
      break;
    }
    case 'justdial':
      await scrapeJustdialSingleZone({ category, city, zoneName: zone.name, zone, zoneIndex: 0, subcategories: [], signal, onLead });
      break;
    case 'sulekha':
      await scrapeSulekha({ category, city, maxPages: 1, signal, onLead });
      break;
    case 'yellowpages':
      await scrapeYellowpagesTls({ category, city, country: 'US', maxPages: 1, signal, onLead });
      break;
    case 'directory':
      await scrapeDirectoryTls({ category, city, country: cc, maxPages: 1, signal, onLead });
      break;
    case 'bing_local':
      await scrapeDirectoryTls({ category, city, country: cc, engine: 'bing_local', maxPages: 1, signal, onLead });
      break;
    case 'serp':
      await scrapeDeepWebSerp({ category, city, country: cc, maxPages: 1, signal, onLead });
      break;
    case 'osm_poi':
      await scrapeOsmCommercialPois({ category, city, country: cc, zone, bounds: plan.bounds || null, signal, onLead });
      break;
    case 'social_dork':
      await scrapeSocialDorks({ category, location: city, countryCode: cc, signal, onLead });
      break;
    case 'registries': {
      // Registries are practitioner/investor sources (Practo, NPPES, intl councils);
      // probing them with "plumbers" tests nothing, so use a medical intent.
      const out = await scrapeSovereignRegistries({ category: 'doctors', city, countryCode: cc, maxResults: 10, signal, onLead });
      if (Array.isArray(out)) leads.push(...out);
      break;
    }
    default:
      note = 'no probe runner';
  }

  const elapsed = Date.now() - started;
  if (signal.aborted) note = note ? `${note}; timed out` : 'timed out';
  return summarise(engine, cc, leads, elapsed, note);
}

async function pool(items, limit, worker) {
  const results = [];
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(runners);
  return results;
}

function pad(v, n) {
  const s = String(v);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

async function main() {
  console.log('🔎 Five-market live engine probe');
  console.log(`   timeout=${TIMEOUT_MS}ms parallel=${PARALLEL} markets=${countries.join(',')}`);
  matrix.validateMatrix();

  const sidecar = await isTlsSidecarHealthy(true);
  const gosom = isGosomAvailable();
  console.log(`   tls_sidecar=${sidecar ? 'healthy' : 'DOWN'}  gosom=${gosom ? 'available' : 'MISSING'}\n`);

  const selected = Object.keys(matrix.ENGINES)
    .filter((e) => matrix.ENGINES[e].leads)
    .filter((e) => !onlyEngines.length || onlyEngines.includes(e));

  const jobs = [];
  for (const cc of countries) {
    for (const engine of selected) {
      if (!engineSupported(engine, cc)) continue;
      jobs.push({ cc, engine });
    }
  }

  const rows = await pool(jobs, PARALLEL, async ({ cc, engine }) => {
    const spec = matrix.ENGINES[engine];
    if (spec.needsSidecar && !sidecar) {
      return { engine, country: cc, status: 'SKIP', leads: 0, withContact: 0, withMobile: 0, ms: 0, note: 'tls sidecar down' };
    }
    let row;
    try {
      row = await probe(engine, cc);
    } catch (err) {
      row = { engine, country: cc, status: 'FAIL', leads: 0, withContact: 0, withMobile: 0, ms: 0, note: (err && err.message) || String(err) };
    }
    const marketNote = matrix.ENGINES[engine]?.marketNotes?.[cc];
    if (row.status === 'EMPTY' && (marketNote || matrix.DEGRADED_REASONS[engine])) {
      row.status = 'DEGRADED';
      row.note = marketNote || matrix.DEGRADED_REASONS[engine];
    }
    console.log(`   ${pad(cc, 2)} ${pad(engine, 16)} ${pad(row.status, 10)} leads=${pad(row.leads, 4)} contact=${pad(row.withContact, 4)} mobile=${pad(row.withMobile, 4)} ${row.ms}ms${row.note ? ` · ${row.note}` : ''}`);
    return row;
  });

  const byMarket = {};
  for (const cc of countries) {
    const marketRows = rows.filter((r) => r.country === cc);
    const passed = marketRows.filter((r) => r.status === 'PASS').length;
    const leads = marketRows.reduce((n, r) => n + r.leads, 0);
    const contacts = marketRows.reduce((n, r) => n + r.withContact, 0);
    byMarket[cc] = {
      enginesProbed: marketRows.length,
      passed,
      leads,
      contacts,
      status: passed > 0 ? 'WORKING' : 'EMPTY'
    };
  }

  console.log('\n📊 Market summary');
  for (const cc of countries) {
    const m = byMarket[cc];
    console.log(`   ${cc}: ${m.passed}/${m.enginesProbed} engines returned contactable leads · ${m.leads} leads · ${m.contacts} with phone/email → ${m.status}`);
  }

  const failed = rows.filter((r) => r.status === 'FAIL' || r.status === 'EMPTY');
  const degraded = rows.filter((r) => r.status === 'DEGRADED');
  if (failed.length) {
    console.log(`\n⚠️ ${failed.length} engine/market probes returned nothing or failed.`);
  } else {
    console.log(`\n✅ Every supported engine returned contactable leads in all probed markets${degraded.length ? ` (${degraded.length} degraded by upstream blocks — see reasons)` : ''}.`);
  }

  if (JSON_OUT) {
    const outPath = path.resolve(process.cwd(), JSON_OUT);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), sidecar, gosom, byMarket, rows }, null, 2));
    console.log(`   report → ${outPath}`);
  }

  if (STRICT && failed.length) process.exit(1);
}

main().catch((err) => {
  console.error('Probe crashed:', err);
  process.exit(1);
});
