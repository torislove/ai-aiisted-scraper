#!/usr/bin/env node
/**
 * scripts/geo/build-places5.mjs
 * Builds:
 *   1. Upgraded local server/db/geonames_<CC>.json ([name, lat, lng, fcode, pop, state, district])
 *      for the 5 active sovereign countries (IN, US, GB, AU, AE).
 *   2. Compact committed server/src/geo/places5.json.gz containing state-accurate settlements
 *      and multi-state/cross-country homonyms across IN, US, GB, AU, AE (~1-2 MB gzipped)
 *      so cloud deployments (Railway) have instant <1ms sub-city & multi-state disambiguation.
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
const DB_DIR = path.join(ROOT, 'server', 'db');
const OUT_GZ = path.join(ROOT, 'server', 'src', 'geo', 'places5.json.gz');

const COUNTRIES = ['IN', 'US', 'GB', 'AU', 'AE'];
const ALLOWED_FCODES = new Set([
  'PPL', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4', 'PPLC', 'PPLX', 'PPLL', 'ADM3', 'ADM4', 'ADM5'
]);
const SEAT_FCODES = new Set(['PPLC', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4']);
const IMPORTANT_SUB_FCODES = new Set(['PPLX', 'PPLL', 'ADM3', 'ADM4']);
const BAD_NAME_RE = /\b(airport|railway|junction|station|reservoir|dam|forest|hill|lake|cemetery|unincorporated)\b/i;

function cleanNameKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'LeadHarvestGeoBuilder/1.0' },
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function fetchAndExtractCountry(cc, tmpBase) {
  const zipFile = path.join(tmpBase, `${cc}.zip`);
  const extractDir = path.join(tmpBase, cc);
  const res = await fetch(`https://download.geonames.org/export/dump/${cc}.zip`, {
    headers: { 'User-Agent': 'LeadHarvestGeoBuilder/1.0' },
    signal: AbortSignal.timeout(120000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${cc}.zip`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(zipFile, buf);
  fs.mkdirSync(extractDir, { recursive: true });
  if (process.platform === 'win32') {
    await execFileAsync('powershell', [
      '-NoProfile', '-Command',
      `Expand-Archive -Path '${zipFile}' -DestinationPath '${extractDir}' -Force`
    ]);
  } else {
    await execFileAsync('unzip', ['-q', '-o', zipFile, '-d', extractDir]);
  }
  return path.join(extractDir, `${cc}.txt`);
}

async function main() {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'places5_'));
  const needsNetwork = process.argv.includes('--refresh') || COUNTRIES.some((cc) => {
    try {
      const p = path.join(DB_DIR, `geonames_${cc}.json`);
      if (!fs.existsSync(p)) return true;
      const head = fs.readFileSync(p, 'utf8').slice(0, 200);
      return (head.split(',').length < 7);
    } catch (_) { return true; }
  });
  try {
    let admin1Raw = '';
    let admin2Raw = '';
    if (needsNetwork) {
      console.log('[places5] Downloading admin1 & admin2 tables from GeoNames...');
      [admin1Raw, admin2Raw] = await Promise.all([
        fetchText('https://download.geonames.org/export/dump/admin1CodesASCII.txt'),
        fetchText('https://download.geonames.org/export/dump/admin2Codes.txt')
      ]);
    } else {
      console.log('[places5] Building places5.json.gz from local 7-column geonames_<CC>.json tables...');
    }

    const admin1Map = new Map();
    for (const line of admin1Raw.split('\n')) {
      if (!line) continue;
      const [code, name] = line.split('\t');
      if (/^(IN|US|GB|AU|AE)\./.test(code)) admin1Map.set(code.trim(), String(name || '').trim());
    }

    const admin2Map = new Map();
    for (const line of admin2Raw.split('\n')) {
      if (!line) continue;
      const [code, name] = line.split('\t');
      if (/^(IN|US|GB|AU|AE)\./.test(code)) admin2Map.set(code.trim(), String(name || '').trim());
    }
    console.log(`[places5] Loaded admin1=${admin1Map.size}, admin2=${admin2Map.size}`);

    fs.mkdirSync(DB_DIR, { recursive: true });
    const allSettlements = [];

    for (const cc of COUNTRIES) {
      const localPath = path.join(DB_DIR, `geonames_${cc}.json`);
      const useLocal = !process.argv.includes('--refresh') && fs.existsSync(localPath);
      if (useLocal) {
        try {
          const cached = JSON.parse(fs.readFileSync(localPath, 'utf8'));
          if (Array.isArray(cached) && cached.length > 0 && cached[0].length >= 7) {
            for (const r of cached) {
              const [name, lat, lng, fcode, pop, stateName, districtName] = r;
              const fc = String(fcode || '').toUpperCase();
              const isKeepAdm = fc === 'ADM3' || fc === 'ADM4';
              if (!name || (fc.startsWith('ADM') && !isKeepAdm)) continue;
              if (stateName || districtName) {
                allSettlements.push({
                  name,
                  key: cleanNameKey(name),
                  state: stateName || districtName,
                  district: districtName || '',
                  cc,
                  lat,
                  lng,
                  fcode: fc,
                  pop: Number(pop || 0)
                });
              }
            }
            console.log(`[places5] Reused local ${cc}: ${cached.length.toLocaleString()} rows -> geonames_${cc}.json`);
            continue;
          }
        } catch (_) {}
      }
      const tsvPath = await fetchAndExtractCountry(cc, tmpBase);
      const tsv = fs.readFileSync(tsvPath, 'utf8');
      const localRows = [];

      for (const line of tsv.split('\n')) {
        if (!line) continue;
        const c = line.split('\t');
        const fclass = c[6];
        const fcode = c[7];
        if ((fclass !== 'P' && fclass !== 'A') || !ALLOWED_FCODES.has(fcode)) continue;
        const name = (c[1] || c[2] || '').trim();
        if (!name || name.length < 2 || BAD_NAME_RE.test(name)) continue;
        const lat = Math.round(Number(c[4]) * 10000) / 10000;
        const lng = Math.round(Number(c[5]) * 10000) / 10000;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const pop = Number(c[14] || 0);
        const a1 = String(c[10] || '').trim();
        const a2 = String(c[11] || '').trim();
        const stateName = admin1Map.get(`${cc}.${a1}`) || '';
        const districtName = a1 && a2 ? (admin2Map.get(`${cc}.${a1}.${a2}`) || '') : '';

        localRows.push([name, lat, lng, fcode, pop, stateName, districtName]);

        if (fclass === 'P' && (stateName || districtName)) {
          allSettlements.push({
            name,
            key: cleanNameKey(name),
            state: stateName || districtName,
            district: districtName,
            cc,
            lat,
            lng,
            fcode,
            pop
          });
        }
      }

      fs.writeFileSync(localPath, JSON.stringify(localRows), 'utf8');
      console.log(`[places5] Updated ${cc}: ${localRows.length.toLocaleString()} local rows -> geonames_${cc}.json`);
    }

    // Group by normalized name to identify homonyms & notable places cleanly
    const byKey = new Map();
    for (const row of allSettlements) {
      if (!row.key) continue;
      let list = byKey.get(row.key);
      if (!list) {
        list = [];
        byKey.set(row.key, list);
      }
      list.push(row);
    }

    // Build state lookup table + deduplicated compact rows:
    // Keep any entry that is a seat (PPLC/PPLA/PPLA2), has pop >= 2000, OR shares its name
    // across multiple distinct states/countries when at least one variant has pop >= 500 or SEAT_FCODES.
    const stateList = [];
    const stateIdx = new Map();
    const internState = (s) => {
      if (!s) return -1;
      if (stateIdx.has(s)) return stateIdx.get(s);
      const id = stateList.length;
      stateList.push(s);
      stateIdx.set(s, id);
      return id;
    };
    const districtList = [];
    const districtIdx = new Map();
    const internDistrict = (d) => {
      if (!d) return -1;
      if (districtIdx.has(d)) return districtIdx.get(d);
      const id = districtList.length;
      districtList.push(d);
      districtIdx.set(d, id);
      return id;
    };

    const packedRows = [];
    for (const [, group] of byKey.entries()) {
      // Deduplicate by (cc + state), keeping highest-pop/seat representative in that state
      const perState = new Map();
      for (const item of group) {
        const sk = `${item.cc}:${item.state.toLowerCase()}`;
        const prev = perState.get(sk);
        const itemScore = (SEAT_FCODES.has(item.fcode) ? 5000000 : 0) + item.pop;
        const prevScore = prev ? (SEAT_FCODES.has(prev.fcode) ? 5000000 : 0) + prev.pop : -1;
        if (!prev || itemScore > prevScore) perState.set(sk, item);
      }

      const candidates = Array.from(perState.values()).sort((a, b) => {
        const aSeat = SEAT_FCODES.has(a.fcode) ? 1 : 0;
        const bSeat = SEAT_FCODES.has(b.fcode) ? 1 : 0;
        if (b.pop !== a.pop) return b.pop - a.pop;
        return bSeat - aSeat;
      });

      const hasNotable = candidates.some((c) => SEAT_FCODES.has(c.fcode) || IMPORTANT_SUB_FCODES.has(c.fcode) || c.pop >= 500);
      const isHomonym = candidates.length >= 2;
      for (const c of candidates.slice(0, 12)) {
        const keepImportantSub = IMPORTANT_SUB_FCODES.has(c.fcode) && (c.cc === 'IN' || c.pop >= 500 || isHomonym);
        const keepPop = c.cc === 'IN' ? c.pop >= 500 : c.pop >= 1500;
        if (SEAT_FCODES.has(c.fcode) || keepImportantSub || keepPop || (isHomonym && hasNotable && c.pop >= 200)) {
          packedRows.push([
            c.name,
            internState(c.state),
            c.cc,
            Math.round(c.lat * 1000) / 1000,
            Math.round(c.lng * 1000) / 1000,
            c.pop,
            internDistrict(c.district)
          ]);
        }
      }
    }

    const payload = JSON.stringify({ states: stateList, districts: districtList, rows: packedRows });
    const gz = zlib.gzipSync(Buffer.from(payload, 'utf8'), { level: 9 });
    fs.writeFileSync(OUT_GZ, gz);
    console.log(`[places5] Built ${path.relative(ROOT, OUT_GZ)}: ${packedRows.length.toLocaleString()} settlements (${stateList.length} states, ${districtList.length} districts), ${(gz.length / 1024).toFixed(1)} KB gzipped`);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[places5] ERROR:', err);
  process.exit(1);
});
