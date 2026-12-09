'use strict';

/**
 * windows-cluster/engine_bridge.js
 * Zero-Sandbox Full System-RAM Parallel Bridge connecting every cluster worker to ALL 12
 * existing engines under ../server/src/engines/* at maximum local throughput.
 */

const fs = require('fs');
const path = require('path');

process.env.LOCAL_TURBO_RAM = '1';
process.env.ENFORCE_LOCAL_QUOTA = '0';

function readJobInput() {
  const prefix = '--job-b64=';
  const b64Arg = process.argv.find((a) => a.startsWith(prefix));
  if (b64Arg) {
    return JSON.parse(Buffer.from(b64Arg.slice(prefix.length), 'base64').toString('utf8'));
  }
  const raw = fs.readFileSync(0, 'utf8');
  return JSON.parse(raw || '{}');
}

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function main() {
  const input = readJobInput();
  const job = input.job || {};
  if (input.dryRun) {
    emit({ type: 'done', dryRun: true, zone: job.zone || '' });
    return;
  }
  const ckpt = input.checkpoint || {};
  const concurrency = Math.max(2, Math.min(16, Number(input.concurrency || 10)));
  const heapMb = Math.max(2048, Number(input.heapMb || 8192));
  const disabledSet = new Set((input.disabledEngines || []).map((e) => String(e).toLowerCase()));
  const doneSet = new Set((ckpt.done_engines || []).map((e) => String(e).toLowerCase()));
  const deviceClass = String(input.deviceClass || 'desktop-pc').toLowerCase();
  const isMobile = deviceClass === 'mobile-android';

  const serverRoot = path.resolve(__dirname, '../server/src');
  const { applyResourceProfile } = require(path.join(serverRoot, 'services/concurrency'));
  const is10Gb = heapMb >= 8192;
  applyResourceProfile({
    totalGb: String(Math.max(6, Math.round(heapMb / 1024))),
    tier: is10Gb ? 'local_10gb_ultraturbo' : 'local_6gb_ultraturbo',
    zoneConcurrency: concurrency,
    gosomConcurrency: Math.min(14, concurrency),
    gmapDirectConcurrency: concurrency,
    directoryConcurrency: concurrency
  });

  const { runGosomZoneBatch, isGosomAvailable } = require(path.join(serverRoot, 'engines/gosom'));
  const { scrapeDirectGoogleMapsBatch } = require(path.join(serverRoot, 'engines/gmapDirect'));
  const { scrapeSovereignSingleZone } = require(path.join(serverRoot, 'engines/directories'));
  const { scrapeIndiaMartDirectory } = require(path.join(serverRoot, 'engines/directories/indiaMart'));
  const { scrapeSovereignRegistries } = require(path.join(serverRoot, 'engines/registries'));
  const { scrapeDeepWebSerp } = require(path.join(serverRoot, 'engines/serp'));
  const { scrapeSocialDorks } = require(path.join(serverRoot, 'engines/socialDork'));
  const { extractDeepBusinessContacts } = require(path.join(serverRoot, 'engines/contactExtractor'));
  const { classifyQuery, passesUniversalPurityGate } = require(path.join(serverRoot, 'taxonomy/classifier'));

  const country = String(job.country || 'IN').toUpperCase();
  const baseCity = String(job.district || job.state || job.zone || '').trim();
  const zoneName = String(job.zone || baseCity).trim();
  const category = String(job.category || '').trim();
  let subcategories = [];
  try {
    subcategories = Array.isArray(job.subcategories)
      ? job.subcategories
      : JSON.parse(job.subcategories_json || '[]');
  } catch (_) {
    subcategories = [];
  }
  const psychSynonyms = Array.isArray(input.psychologySynonyms) ? input.psychologySynonyms : [];
  const queries = Array.from(new Set([category, ...subcategories, ...psychSynonyms].filter(Boolean))).slice(0, 14);
  const minExpected = Math.max(25, Number(input.minExpected || 35));
  const specificity = classifyQuery(category || 'businesses', country);

  const zObj = {
    name: zoneName,
    lat: Number(job.lat || 0),
    lng: Number(job.lng || 0),
    radiusKm: Number(job.radius_km || 3.0)
  };

  const controller = new AbortController();
  const onStopSignal = () => controller.abort();
  process.on('SIGTERM', onStopSignal);
  process.on('SIGINT', onStopSignal);

  const seen = new Set();
  const pendingEnrich = [];

  const emitLead = (raw, sourceEngine, counterObj) => {
    if (!raw || !raw.name) return;
    const candidate = {
      ...raw,
      country,
      state: job.state || '',
      zone: raw.zone || zoneName,
      category,
      source_engine: raw.source || raw.source_engine || sourceEngine
    };
    try {
      if (!passesUniversalPurityGate(candidate, specificity)) return;
    } catch (_) {}
    const k = String(candidate.placeId || candidate.place_id || '') ||
      `${String(candidate.name).toLowerCase()}::${String(candidate.mobilePhone || candidate.phone || '')}`;
    if (seen.has(k)) return;
    seen.add(k);
    if (counterObj) counterObj.count += 1;
    if (candidate.website && !candidate.email && pendingEnrich.length < 30) {
      pendingEnrich.push(candidate);
    }
    emit({ type: 'lead', lead: candidate });
  };

  async function runEngineParallel(engineId, fn) {
    if (controller.signal.aborted || doneSet.has(engineId)) return;
    if (disabledSet.has(engineId)) {
      emit({ type: 'engine_status', engine: engineId, country, status: 'cooldown', leads: 0, ms: 0 });
      return;
    }
    const t0 = Date.now();
    const counter = { count: 0 };
    emit({ type: 'engine_status', engine: engineId, country, status: 'running', leads: 0, ms: 0 });
    try {
      const outcome = await fn(counter);
      const ms = Date.now() - t0;
      const explicitStatus = outcome?.status || (counter.count > 0 ? 'ok' : 'empty');
      doneSet.add(engineId);
      emit({
        type: 'engine_status',
        engine: engineId,
        country,
        status: explicitStatus,
        leads: counter.count,
        ms,
        error: outcome?.error || ''
      });
      emit({ type: 'checkpoint', checkpoint: { done_engines: Array.from(doneSet), zone: zoneName } });
    } catch (err) {
      const ms = Date.now() - t0;
      const msg = String(err?.message || err || 'error');
      const isRate = /429|rate|captcha|block|timeout/i.test(msg);
      emit({
        type: 'engine_status',
        engine: engineId,
        country,
        status: isRate ? 'rate_limited' : 'failed',
        leads: counter.count,
        ms,
        error: msg.slice(0, 200)
      });
    }
  }

  const locStr = zoneName === baseCity ? baseCity : `${zoneName}, ${baseCity}`;
  const dirEngineName = country === 'IN' ? 'justdial_sulekha_osm' : (country === 'US' || country === 'CA' ? 'yellowpages_osm' : 'intl_dirs_osm');
  const regName = country === 'IN' ? 'practo_registry' : (country === 'US' ? 'nppes_registry' : 'intl_registry');

  // Wave A: Fire ALL primary country scrapers simultaneously using full System RAM semaphores
  const waveATasks = [
    runEngineParallel('gosom', async (counter) => {
      if (isMobile || !isGosomAvailable()) return { status: 'skipped', error: isMobile ? 'mobile_skip' : 'gosom_bin_missing' };
      const rows = await runGosomZoneBatch({
        queries: queries.slice(0, 8),
        zone: zObj,
        baseCity,
        countryCode: country,
        concurrency: Math.min(10, concurrency),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40000)])
      });
      for (const r of rows || []) emitLead(r, 'gosom', counter);
      return null;
    }),
    runEngineParallel('gmap_direct', async (counter) => {
      await scrapeDirectGoogleMapsBatch({
        queries: queries.slice(0, 8),
        zone: zObj,
        baseCity,
        countryCode: country,
        maxPages: 4,
        secondaryMaxPages: 2,
        concurrency,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
        onLead: (r) => emitLead(r, 'gmap_direct', counter)
      });
    }),
    runEngineParallel(dirEngineName, async (counter) => {
      await scrapeSovereignSingleZone({
        country,
        category: queries[0] || category,
        city: baseCity,
        district: job.district || '',
        zoneName,
        zone: zObj,
        zoneIndex: Number(ckpt.zone_idx || 0),
        intentType: specificity?.intentType || 'service',
        subcategories: queries,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
        onLead: (r) => emitLead(r, dirEngineName, counter)
      });
    }),
    runEngineParallel(regName, async (counter) => {
      const rawCat = String(queries[0] || category).replace(/\s*\([^)]*\)\s*$/, '').trim();
      await scrapeSovereignRegistries({
        category: rawCat,
        city: baseCity,
        countryCode: country,
        maxResults: 40,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
        onLead: (r) => emitLead(r, regName, counter)
      });
    }),
    runEngineParallel('serp_social', async (counter) => {
      await Promise.allSettled([
        scrapeDeepWebSerp({
          category: queries[0] || category,
          city: locStr,
          country,
          maxPages: 3,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
          onLead: (r) => emitLead(r, 'deep_serp', counter)
        }),
        scrapeSocialDorks({
          category: queries[0] || category,
          location: locStr,
          countryCode: country,
          maxPages: 2,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
          onLead: (r) => emitLead(r, 'social_dork', counter)
        })
      ]);
    })
  ];

  if (country === 'IN') {
    waveATasks.push(
      runEngineParallel('indiamart', async (counter) => {
        const cleanB2b = String(queries[0] || category).replace(/\s*\([^)]*\)\s*$/, '').trim();
        await scrapeIndiaMartDirectory({
          category: cleanB2b,
          subcategories: queries.map((q) => String(q).replace(/\s*\([^)]*\)\s*$/, '').trim()),
          city: baseCity,
          district: job.district || '',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(38000)]),
          onLead: (r) => emitLead(r, 'indiamart', counter)
        });
      })
    );
  }

  await Promise.allSettled(waveATasks);

  // Wave A2: 4-Quadrant Micro-Grid Auto-Zoom when Google Maps caps (>=45 leads) or zone yields < expected
  if ((seen.size >= 45 || seen.size < minExpected) && zObj.lat && zObj.lng && !controller.signal.aborted) {
    await runEngineParallel('micro_grid_zoom', async (counter) => {
      const rKm = Math.max(1.2, Number(zObj.radiusKm || 3.0));
      const dDeg = (rKm * 0.42) / 111.0;
      const subR = Math.max(0.8, Number((rKm * 0.55).toFixed(2)));
      const quads = [
        { name: `${zoneName} NW`, lat: zObj.lat + dDeg, lng: zObj.lng - dDeg, radiusKm: subR },
        { name: `${zoneName} NE`, lat: zObj.lat + dDeg, lng: zObj.lng + dDeg, radiusKm: subR },
        { name: `${zoneName} SW`, lat: zObj.lat - dDeg, lng: zObj.lng - dDeg, radiusKm: subR },
        { name: `${zoneName} SE`, lat: zObj.lat - dDeg, lng: zObj.lng + dDeg, radiusKm: subR }
      ];
      await Promise.allSettled(
        quads.map((qz) =>
          scrapeDirectGoogleMapsBatch({
            queries: queries.slice(0, 5),
            zone: qz,
            baseCity,
            countryCode: country,
            maxPages: 3,
            secondaryMaxPages: 1,
            concurrency: Math.max(2, Math.floor(concurrency / 2)),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
            onLead: (r) => emitLead(r, 'micro_grid_zoom', counter)
          }).catch(() => null)
        )
      );
    });
  }

  // Wave B: Deep Contact Extraction in fast bounded parallel chunks (remainder handled async by email_enricher_loop)
  const inlineEnrichBatch = pendingEnrich.slice(0, 12);
  if (inlineEnrichBatch.length > 0 && !controller.signal.aborted) {
    await runEngineParallel('contact_enrich', async (counter) => {
      const chunkSize = Math.max(6, Math.min(12, concurrency * 2));
      for (let i = 0; i < inlineEnrichBatch.length; i += chunkSize) {
        if (controller.signal.aborted) break;
        const slice = inlineEnrichBatch.slice(i, i + chunkSize);
        await Promise.allSettled(
          slice.map(async (lead) => {
            const changed = await Promise.race([
              extractDeepBusinessContacts(lead, country, { emailOnly: false }),
              new Promise((resolve) => setTimeout(() => resolve(false), 4500)),
            ]);
            if (changed) {
              counter.count += 1;
              emit({ type: 'lead', lead: { ...lead, source_engine: `${lead.source_engine || 'bridge'}+contact` } });
            }
          })
        );
      }
    });
  }

  emit({
    type: 'done',
    aborted: controller.signal.aborted,
    checkpoint: {
      done_engines: Array.from(doneSet),
      stage: controller.signal.aborted ? 'interrupted' : 'completed',
      zone: zoneName
    }
  });
}

main().catch((err) => {
  emit({ type: 'error', message: err?.message || String(err) });
  process.exit(1);
});
