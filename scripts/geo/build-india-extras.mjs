#!/usr/bin/env node
/**
 * scripts/geo/build-india-extras.mjs
 * Builds two ultra-fast compact offline India indexes in server/src/geo/:
 *   1. pincode_in.json.gz — all unique 6-digit Indian Postal PIN codes (from GeoNames IN.zip)
 *   2. in_alpha/<letter>.json.gz — 26 sharded first-letter NFD-folded buckets covering ALL
 *      555,744 Indian cities, towns, mandals & villages (~4-8ms cold, <1ms hot, zero event-loop stall).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DB_IN = path.join(ROOT, 'server', 'db', 'geonames_IN.json');
const ALPHA_DIR = path.join(ROOT, 'server', 'src', 'geo', 'in_alpha');
const OUT_PIN_GZ = path.join(ROOT, 'server', 'src', 'geo', 'pincode_in.json.gz');

function foldKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function buildPincodes() {
  if (fs.existsSync(OUT_PIN_GZ) && !process.argv.includes('--refresh')) {
    console.log('[india-extras] Using existing pincode_in.json.gz');
    return;
  }
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'in_pin_'));
  const zipFile = path.join(tmpBase, 'IN.zip');
  const txtFile = path.join(tmpBase, 'IN.txt');
  try {
    console.log('[india-extras] Downloading IN.zip postal table from GeoNames...');
    const res = await fetch('https://download.geonames.org/export/zip/IN.zip', {
      headers: { 'User-Agent': 'ScraperGeoBuilder/1.0' },
      signal: AbortSignal.timeout(45000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching IN.zip`);
    fs.writeFileSync(zipFile, Buffer.from(await res.arrayBuffer()));
    if (process.platform === 'win32') {
      await execFileAsync('powershell', [
        '-NoProfile', '-Command',
        `Expand-Archive -Path '${zipFile}' -DestinationPath '${tmpBase}' -Force`
      ]);
    } else {
      await execFileAsync('unzip', ['-q', '-o', zipFile, '-d', tmpBase]);
    }
    const raw = fs.readFileSync(txtFile, 'utf8');
    const byPin = new Map();
    for (const line of raw.split('\n')) {
      if (!line) continue;
      const c = line.split('\t');
      const pin = String(c[1] || '').trim();
      const place = String(c[2] || '').trim();
      const state = String(c[3] || '').trim();
      const district = String(c[5] || '').trim();
      const lat = Number(c[9]);
      const lng = Number(c[10]);
      if (!/^\d{6}$/.test(pin) || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      let agg = byPin.get(pin);
      if (!agg) {
        agg = {
          pin,
          state,
          district,
          sumLat: 0,
          sumLng: 0,
          count: 0,
          places: new Set()
        };
        byPin.set(pin, agg);
      }
      agg.sumLat += lat;
      agg.sumLng += lng;
      agg.count += 1;
      if (!agg.state && state) agg.state = state;
      if (!agg.district && district) agg.district = district;
      if (place && agg.places.size < 4) agg.places.add(place);
    }

    const states = [];
    const sMap = new Map();
    const districts = [];
    const dMap = new Map();
    const intern = (arr, map, val) => {
      const v = String(val || '').trim();
      if (!v) return -1;
      if (map.has(v)) return map.get(v);
      const id = arr.length;
      arr.push(v);
      map.set(v, id);
      return id;
    };

    const rows = Array.from(byPin.values())
      .sort((a, b) => a.pin.localeCompare(b.pin))
      .map((item) => {
        const area = Array.from(item.places).slice(0, 2).join(', ');
        return [
          item.pin,
          area || item.district || item.state,
          intern(districts, dMap, item.district),
          intern(states, sMap, item.state),
          Math.round((item.sumLat / item.count) * 10000) / 10000,
          Math.round((item.sumLng / item.count) * 10000) / 10000
        ];
      });

    const payload = JSON.stringify({ states, districts, rows });
    const gz = zlib.gzipSync(Buffer.from(payload, 'utf8'), { level: 9 });
    fs.writeFileSync(OUT_PIN_GZ, gz);
    console.log(`[india-extras] Built ${path.relative(ROOT, OUT_PIN_GZ)}: ${rows.length.toLocaleString()} PIN codes (${states.length} states, ${districts.length} districts), ${(gz.length / 1024).toFixed(1)} KB gzipped`);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

function buildAlphaShards() {
  if (!fs.existsSync(DB_IN)) {
    console.warn('[india-extras] geonames_IN.json missing; skipping alpha shards.');
    return;
  }
  console.log('[india-extras] Building 26 NFD-folded alpha shards from geonames_IN.json...');
  const raw = JSON.parse(fs.readFileSync(DB_IN, 'utf8'));
  const states = [];
  const sMap = new Map();
  const districts = [];
  const dMap = new Map();
  const intern = (arr, map, val) => {
    const v = String(val || '').trim();
    if (!v) return -1;
    if (map.has(v)) return map.get(v);
    const id = arr.length;
    arr.push(v);
    map.set(v, id);
    return id;
  };

  const buckets = new Map();
  for (let i = 97; i <= 122; i++) buckets.set(String.fromCharCode(i), []);
  buckets.set('_', []);

  for (const r of raw) {
    if (!r || typeof r[0] !== 'string') continue;
    const key = foldKey(r[0]);
    if (!key) continue;
    const ch = key[0];
    const bucketKey = ch >= 'a' && ch <= 'z' ? ch : '_';
    const fc = String(r[3] || '');
    const lat = Math.round(Number(r[1]) * 10000) / 10000;
    const lng = Math.round(Number(r[2]) * 10000) / 10000;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    buckets.get(bucketKey).push([
      key,
      r[0],
      intern(states, sMap, r[5]),
      intern(districts, dMap, r[6]),
      lat,
      lng,
      Math.round(Number(r[4] || 0)),
      fc === 'ADM3' ? 1 : fc.startsWith('PPLA') ? 2 : fc === 'PPLX' ? 3 : 0
    ]);
  }

  fs.mkdirSync(ALPHA_DIR, { recursive: true });
  const metaPath = path.join(ALPHA_DIR, '_meta.json.gz');
  const metaGz = zlib.gzipSync(Buffer.from(JSON.stringify({ states, districts }), 'utf8'), { level: 9 });
  fs.writeFileSync(metaPath, metaGz);

  let totalBytes = metaGz.length;
  for (const [bKey, rows] of buckets.entries()) {
    rows.sort((a, b) => (a[0] === b[0] ? b[6] - a[6] : a[0].localeCompare(b[0])));
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(rows), 'utf8'), { level: 9 });
    totalBytes += gz.length;
    fs.writeFileSync(path.join(ALPHA_DIR, `${bKey}.json.gz`), gz);
  }
  console.log(`[india-extras] Built 27 alpha shards in ${path.relative(ROOT, ALPHA_DIR)}: ${raw.length.toLocaleString()} settlements, ${(totalBytes / 1024 / 1024).toFixed(2)} MB total gzipped`);
}

async function main() {
  await buildPincodes();
  buildAlphaShards();
}

main().catch((err) => {
  console.error('[india-extras] ERROR:', err);
  process.exit(1);
});
