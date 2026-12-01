#!/usr/bin/env node
/**
 * scripts/geo/fetch-extracts.mjs
 * Downloads the five sovereign-country OpenStreetMap extracts that feed the
 * self-hosted Nominatim stack (IN, US, GB, AU, AE).
 *
 *   node scripts/geo/fetch-extracts.mjs                  # all five (~14 GB)
 *   node scripts/geo/fetch-extracts.mjs --without-us     # 4 countries (~3.5 GB)
 *   node scripts/geo/fetch-extracts.mjs --only=IN,AE     # subset
 *   node scripts/geo/fetch-extracts.mjs --force          # re-download
 *
 * Downloads resume from scratch on purpose: a half-written PBF imports as a
 * broken database, which is far more expensive than re-downloading.
 */
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'geo-data', 'extracts');

const EXTRACTS = [
  { code: 'IN', name: 'India', gb: 1.7, url: 'https://download.geofabrik.de/asia/india/india-latest.osm.pbf' },
  { code: 'US', name: 'United States', gb: 12.3, url: 'https://download.geofabrik.de/north-america/us/us-latest.osm.pbf' },
  { code: 'GB', name: 'United Kingdom', gb: 2.3, url: 'https://download.geofabrik.de/europe/united-kingdom/united-kingdom-latest.osm.pbf' },
  { code: 'AU', name: 'Australia', gb: 1.0, url: 'https://download.geofabrik.de/australia-oceania/australia/australia-latest.osm.pbf' },
  // Geofabrik has no UAE-only extract; the GCC file (AE, SA, OM, QA, BH, KW)
  // is filtered down to AE by the countrycodes parameter on every lookup.
  { code: 'AE', name: 'United Arab Emirates (GCC extract)', gb: 0.26, url: 'https://download.geofabrik.de/asia/gcc-states/gcc-states-latest.osm.pbf' }
];

function parseArgs(argv) {
  const args = { withoutUs: false, force: false, only: null, help: false };
  for (const raw of argv) {
    if (raw === '--without-us') args.withoutUs = true;
    else if (raw === '--force') args.force = true;
    else if (raw === '--help' || raw === '-h') args.help = true;
    else if (raw.startsWith('--only=')) {
      args.only = raw.slice('--only='.length).split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);
    } else {
      console.error('Unknown argument: ' + raw);
      args.help = true;
    }
  }
  return args;
}

function human(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return value.toFixed(unit >= 2 ? 2 : 0) + ' ' + units[unit];
}

async function download(entry, force) {
  const target = path.join(OUT_DIR, entry.code + '.osm.pbf');
  if (!force && existsSync(target) && statSync(target).size > 1_000_000) {
    console.log('[geo] ' + entry.code + ' already present (' + human(statSync(target).size) + ') - skipping');
    return target;
  }
  const tmp = target + '.part';
  console.log('[geo] ' + entry.code + ' ' + entry.name + ' ~' + entry.gb + ' GB -> ' + path.relative(ROOT, target));
  const response = await fetch(entry.url);
  if (!response.ok || !response.body) {
    throw new Error(entry.code + ' download failed: HTTP ' + response.status);
  }
  const expected = Number(response.headers.get('content-length') || 0);
  const started = Date.now();
  const sink = createWriteStream(tmp);
  const source = Readable.fromWeb(response.body);
  let written = 0;
  source.on('data', (chunk) => {
    written += chunk.length;
  });
  const ticker = setInterval(() => {
    const pct = expected > 0 ? ' (' + Math.round((written / expected) * 100) + '%)' : '';
    console.log('[geo]   ' + entry.code + ' ' + human(written) + pct);
  }, 15000);
  try {
    await pipeline(source, sink);
  } finally {
    clearInterval(ticker);
  }
  const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
  renameSync(tmp, target);
  console.log('[geo] ' + entry.code + ' done in ' + seconds + 's (' + human(statSync(target).size) + ')');
  return target;
}

function printHelp() {
  console.log('Usage: node scripts/geo/fetch-extracts.mjs [--without-us] [--only=IN,US] [--force]');
  console.log('Countries: ' + EXTRACTS.map((e) => e.code + ' (' + e.gb + ' GB)').join(', '));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  const selected = EXTRACTS.filter((entry) => {
    if (args.withoutUs && entry.code === 'US') return false;
    if (args.only && !args.only.includes(entry.code)) return false;
    return true;
  });
  if (selected.length === 0) {
    console.error('[geo] nothing selected');
    printHelp();
    process.exitCode = 1;
    return;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const files = [];
  for (const entry of selected) {
    files.push(await download(entry, args.force));
  }
  const rel = files.map((file) => path.relative(ROOT, file)).join(' ');
  console.log('');
  console.log('[geo] next: merge into one PBF (required, Nominatim imports a single file)');
  console.log('  osmium merge --overwrite ' + rel + ' -o geo-data/sovereign-5.osm.pbf');
  console.log('');
  console.log('[geo] osmium comes from osmium-tool:');
  console.log('  Windows: winget install --id OSM.osmium-tool   (or conda install -c conda-forge osmium-tool)');
  console.log('  Debian/Ubuntu: sudo apt install osmium-tool');
  console.log('');
  console.log('[geo] then: docker compose -f docker-compose.geo.yaml up -d');
}

main().catch((err) => {
  console.error('[geo] failed: ' + (err && err.message ? err.message : err));
  process.exitCode = 1;
});
