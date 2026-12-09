'use strict';

/**
 * windows-cluster/engine_bridge.js
 * Zero-modification Node bridge connecting every P2P node to ALL 12 existing engines
 * under ../server/src/engines/* with per-engine telemetry, cooldown support,
 * India-first B2B/practitioner coverage, and contact enrichment.
 */

const fs = require('fs');
const path = require('path');

function readJobInput() {
  const b64Arg = process.argv.find((a) => a.startsWith('--job-b64='));
  if (b64Arg) {
    return JSON.parse(Buffer.from(b64Arg.slice(8), 'base64').toString('utf8'));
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
  const ckpt = input.checkpoint || {};
  const concurrency = Math.max(1, Math.min(12, Number(input.concurrency || 6)));
  const disabledSet = new Set((input.disabledEngines || []).map((e) => String(e).toLowerCase()));
  const deviceClass = String(input.deviceClass || 'desktop-pc').toLowerCase();
  const isMobile = deviceClass === 'mobile-android';

  const serverRoot = path.resolve(__dirname, '../server/src');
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
  const queries = Array.from(new Set([category, ...subcategories].filter(Boolean))).slice(0, 6);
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
    if (candidate.website && !candidate.email && pendingEnrich.length < 15) {
      pendingEnrich.push(candidate);
    }
    emit({ type: 'lead', lead: candidate });
  };

  async function runEngineStage(stageIdx, engineId, fn) {
    if (controller.signal.aborted) return;
    if (disabledSet.has(engineId)) {
      emit({ type: 'engine_status', engine: engineId, country, status: 'cooldown', leads: 0, ms: 0 });
      return;
    }
    const t0 = Date.now();
    const counter = { count: 0 };
    emit({ type: 'engine_status', engine: engineId, country, status: 'running', leads: 0, ms: 0 });
    emit({ type: 'checkpoint', checkpoint: { stage_idx: stageIdx, stage: engineId, zone: zoneName } });
    try {
      const outcome = await fn(counter);
      const ms = Date.now() - t0;
      const explicitStatus = outcome?.status || (counter.count > 0 ? 'ok' : 'empty');
      emit({
        type: 'engine_status',
        engine: engineId,
        country,
        status: explicitStatus,
        leads: counter.count,
        ms,
        error: outcome?.error || ''
      });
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

  const startStage = Number(ckpt.stage_idx || 0);
  const locStr = zoneName === baseCity ? baseCity : `${zoneName}, ${baseCity}`;

  // Stage 0: Gosom Native Go Engine (desktop/laptop only, skips cleanly on Android/mobile)
  if (startStage <= 0) {
    await runEngineStage(0, 'gosom', async (counter) => {
      if (isMobile || !isGosomAvailable()) return { status: 'skipped', error: isMobile ? 'mobile_skip' : 'gosom_bin_missing' };
      const rows = await runGosomZoneBatch({
        queries: queries.slice(0, 3),
        zone: zObj,
        baseCity,
        countryCode: country,
        concurrency: Math.min(6, concurrency),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)])
      });
      for (const r of rows || []) emitLead(r, 'gosom', counter);
      return null;
    });
  }

  // Stage 1: Direct Google Maps RPC (:5003 TLS Sidecar)
  if (startStage <= 1) {
    await runEngineStage(1, 'gmap_direct', async (counter) => {
      await scrapeDirectGoogleMapsBatch({
        queries: queries.slice(0, 3),
        zone: zObj,
        baseCity,
        countryCode: country,
        maxPages: 3,
        secondaryMaxPages: 2,
        concurrency,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]),
        onLead: (r) => emitLead(r, 'gmap_direct', counter)
      });
    });
  }

  // Stage 2: Country Directories (IN: JustDial + Sulekha, US/CA: YellowPages, GB/AU/AE: Intl TLS + OSM POI)
  if (startStage <= 2) {
    const dirEngineName = country === 'IN' ? 'justdial_sulekha_osm' : (country === 'US' || country === 'CA' ? 'yellowpages_osm' : 'intl_dirs_osm');
    await runEngineStage(2, dirEngineName, async (counter) => {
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
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]),
        onLead: (r) => emitLead(r, dirEngineName, counter)
      });
    });
  }

  // Stage 3: IndiaMART B2B Directory (India only)
  if (startStage <= 3 && country === 'IN') {
    await runEngineStage(3, 'indiamart', async (counter) => {
      await scrapeIndiaMartDirectory({
        category: queries[0] || category,
        subcategories: queries,
        city: baseCity,
        district: job.district || '',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        onLead: (r) => emitLead(r, 'indiamart', counter)
      });
    });
  }

  // Stage 4: Licensed Practitioner & Investor Registries (Practo IN, NPPES US, Doctify/Okadoc/HotDoc Intl)
  if (startStage <= 4) {
    const regName = country === 'IN' ? 'practo_registry' : (country === 'US' ? 'nppes_registry' : 'intl_registry');
    await runEngineStage(4, regName, async (counter) => {
      await scrapeSovereignRegistries({
        category: queries[0] || category,
        city: baseCity,
        countryCode: country,
        maxResults: 25,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
        onLead: (r) => emitLead(r, regName, counter)
      });
    });
  }

  // Stage 5: Deep Web SERP + Social Dorks (All Countries)
  if (startStage <= 5) {
    await runEngineStage(5, 'serp_social', async (counter) => {
      await Promise.allSettled([
        scrapeDeepWebSerp({
          category: queries[0] || category,
          city: locStr,
          country,
          maxPages: 2,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
          onLead: (r) => emitLead(r, 'deep_serp', counter)
        }),
        scrapeSocialDorks({
          category: queries[0] || category,
          location: locStr,
          countryCode: country,
          maxPages: 1,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
          onLead: (r) => emitLead(r, 'social_dork', counter)
        })
      ]);
    });
  }

  // Stage 6: Website Contact Extractor (Emails + WhatsApp + Socials on found websites)
  if (startStage <= 6 && pendingEnrich.length > 0 && !controller.signal.aborted) {
    await runEngineStage(6, 'contact_enrich', async (counter) => {
      await Promise.allSettled(
        pendingEnrich.map(async (lead) => {
          if (controller.signal.aborted) return;
          const changed = await extractDeepBusinessContacts(lead, country, { emailOnly: false });
          if (changed) {
            counter.count += 1;
            emit({ type: 'lead', lead: { ...lead, source_engine: `${lead.source_engine || 'bridge'}+contact` } });
          }
        })
      );
    });
  }

  emit({
    type: 'done',
    aborted: controller.signal.aborted,
    checkpoint: {
      stage_idx: controller.signal.aborted ? startStage : 7,
      stage: controller.signal.aborted ? 'interrupted' : 'completed',
      zone: zoneName
    }
  });
}

main().catch((err) => {
  emit({ type: 'error', message: err?.message || String(err) });
  process.exit(1);
});
