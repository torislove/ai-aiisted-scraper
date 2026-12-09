'use strict';

/**
 * windows-cluster/engine_bridge.js
 * Zero-modification Node bridge connecting the P2P Python cluster to all existing
 * engines under ../server/src/engines/* without modifying any existing file.
 * Accepts job + checkpoint JSON on stdin/args and streams NDJSON leads + checkpoints to stdout.
 */

const path = require('path');

function readJobInput() {
  const b64Arg = process.argv.find((a) => a.startsWith('--job-b64='));
  if (b64Arg) {
    return JSON.parse(Buffer.from(b64Arg.slice(8), 'base64').toString('utf8'));
  }
  const fs = require('fs');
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
  const concurrency = Math.max(1, Math.min(14, Number(input.concurrency || 6)));

  const serverRoot = path.resolve(__dirname, '../server/src');
  const { scrapeDirectGoogleMapsBatch } = require(path.join(serverRoot, 'engines/gmapDirect'));
  const { scrapeSovereignSingleZone } = require(path.join(serverRoot, 'engines/directories'));
  const { scrapeDeepWebSerp } = require(path.join(serverRoot, 'engines/serp'));
  const { scrapeSocialDorks } = require(path.join(serverRoot, 'engines/socialDork'));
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
  const emitLead = (raw, sourceEngine) => {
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
    emit({ type: 'lead', lead: candidate });
  };

  const startStage = Number(ckpt.stage_idx || 0);

  // Stage 0: Google Maps Direct RPC (paginated)
  if (startStage <= 0 && !controller.signal.aborted) {
    emit({ type: 'checkpoint', checkpoint: { stage_idx: 0, stage: 'gmap_direct', zone: zoneName } });
    try {
      await scrapeDirectGoogleMapsBatch({
        queries: queries.slice(0, 3),
        zone: zObj,
        baseCity,
        countryCode: country,
        maxPages: 3,
        secondaryMaxPages: 2,
        concurrency,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
        onLead: (r) => emitLead(r, 'gmap_direct')
      });
    } catch (_) {}
  }

  // Stage 1: Sovereign Country Directories + OSM Commercial POI
  if (startStage <= 1 && !controller.signal.aborted) {
    emit({ type: 'checkpoint', checkpoint: { stage_idx: 1, stage: 'directories_osm', zone: zoneName } });
    try {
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
        onLead: (r) => emitLead(r, 'sovereign_directory')
      });
    } catch (_) {}
  }

  // Stage 2: Deep Web SERP + Social Dork Extraction
  if (startStage <= 2 && !controller.signal.aborted) {
    emit({ type: 'checkpoint', checkpoint: { stage_idx: 2, stage: 'serp_social', zone: zoneName } });
    const locStr = zoneName === baseCity ? baseCity : `${zoneName}, ${baseCity}`;
    await Promise.allSettled([
      scrapeDeepWebSerp({
        category: queries[0] || category,
        city: locStr,
        country,
        maxPages: 2,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        onLead: (r) => emitLead(r, 'deep_serp')
      }),
      scrapeSocialDorks({
        category: queries[0] || category,
        location: locStr,
        countryCode: country,
        maxPages: 1,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        onLead: (r) => emitLead(r, 'social_dork')
      })
    ]);
  }

  emit({
    type: 'done',
    aborted: controller.signal.aborted,
    checkpoint: { stage_idx: controller.signal.aborted ? startStage : 3, stage: controller.signal.aborted ? 'interrupted' : 'completed', zone: zoneName }
  });
}

main().catch((err) => {
  emit({ type: 'error', message: err?.message || String(err) });
  process.exit(1);
});
