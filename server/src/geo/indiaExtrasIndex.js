'use strict';

/**
 * server/src/geo/indiaExtrasIndex.js
 * Zero-blocking offline India indexes:
 *   1. pincode_in.json.gz — 19,238 6-digit Indian Postal PIN codes (~367 KB gzipped)
 *   2. in_alpha/<a-z>.json.gz — 555,744 Indian settlements sharded by NFD first letter
 *      loaded asynchronously via zlib.gunzip with per-letter caching (zero main-thread freeze).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const { foldGeoKey } = require('./geoCanonical');

const gunzipAsync = promisify(zlib.gunzip);

const PIN_GZ = path.join(__dirname, 'pincode_in.json.gz');
const ALPHA_DIR = path.join(__dirname, 'in_alpha');

let _pinIndex = null;
let _alphaMeta = null;
let _alphaMetaPending = null;
const _shardCache = new Map();
const _shardPending = new Map();

function loadPinIndex() {
  if (_pinIndex) return _pinIndex;
  const exactMap = new Map();
  const list = [];
  try {
    if (fs.existsSync(PIN_GZ)) {
      const parsed = JSON.parse(zlib.gunzipSync(fs.readFileSync(PIN_GZ)).toString('utf8'));
      const states = Array.isArray(parsed.states) ? parsed.states : [];
      const districts = Array.isArray(parsed.districts) ? parsed.districts : [];
      const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
      for (const r of rows) {
        const pin = String(r[0] || '');
        if (!pin) continue;
        const area = String(r[1] || '');
        const district = r[2] >= 0 ? (districts[r[2]] || '') : '';
        const state = r[3] >= 0 ? (states[r[3]] || '') : '';
        const lat = Number(r[4]);
        const lng = Number(r[5]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const obj = { pin, area, district, state, country: 'IN', lat, lng };
        exactMap.set(pin, obj);
        list.push(obj);
      }
    }
  } catch (_) {}
  _pinIndex = { exactMap, list };
  return _pinIndex;
}

function lookupIndiaPin(rawPin) {
  const digits = String(rawPin || '').replace(/\D/g, '');
  if (digits.length !== 6) return null;
  const { exactMap } = loadPinIndex();
  return exactMap.get(digits) || null;
}

function lookupIndiaPinPrefix(rawPrefix, limit = 8) {
  const digits = String(rawPrefix || '').replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 6) return [];
  const { list } = loadPinIndex();
  const out = [];
  for (const row of list) {
    if (row.pin.startsWith(digits)) {
      out.push(row);
      if (out.length >= limit) break;
    }
  }
  return out;
}

async function loadAlphaMeta() {
  if (_alphaMeta) return _alphaMeta;
  if (_alphaMetaPending) return _alphaMetaPending;
  _alphaMetaPending = (async () => {
    try {
      const fp = path.join(ALPHA_DIR, '_meta.json.gz');
      if (!fs.existsSync(fp)) return { states: [], districts: [] };
      const buf = await fs.promises.readFile(fp);
      const raw = await gunzipAsync(buf);
      const parsed = JSON.parse(raw.toString('utf8'));
      _alphaMeta = {
        states: Array.isArray(parsed.states) ? parsed.states : [],
        districts: Array.isArray(parsed.districts) ? parsed.districts : []
      };
      return _alphaMeta;
    } catch (_) {
      return { states: [], districts: [] };
    } finally {
      _alphaMetaPending = null;
    }
  })();
  return _alphaMetaPending;
}

async function loadAlphaShard(letterKey) {
  const ch = letterKey >= 'a' && letterKey <= 'z' ? letterKey : '_';
  if (_shardCache.has(ch)) return _shardCache.get(ch);
  if (_shardPending.has(ch)) return _shardPending.get(ch);

  const job = (async () => {
    try {
      const fp = path.join(ALPHA_DIR, `${ch}.json.gz`);
      if (!fs.existsSync(fp)) return { byKey: new Map(), rows: [] };
      const [meta, gzBuf] = await Promise.all([loadAlphaMeta(), fs.promises.readFile(fp)]);
      const jsonBuf = await gunzipAsync(gzBuf);
      const rawRows = JSON.parse(jsonBuf.toString('utf8'));
      const byKey = new Map();
      const rows = [];
      for (const r of rawRows) {
        const key = r[0];
        const fcType = Number(r[7] || 0);
        const fcode = fcType === 1 ? 'ADM3' : fcType === 2 ? 'PPLA' : fcType === 3 ? 'PPLX' : 'PPL';
        const obj = {
          key,
          name: r[1],
          state: r[2] >= 0 ? (meta.states[r[2]] || '') : '',
          district: r[3] >= 0 ? (meta.districts[r[3]] || '') : '',
          country: 'IN',
          lat: Number(r[4]),
          lng: Number(r[5]),
          pop: Number(r[6] || 0),
          fcode
        };
        rows.push(obj);
        let list = byKey.get(key);
        if (!list) {
          list = [];
          byKey.set(key, list);
        }
        list.push(obj);
      }
      const shard = { byKey, rows };
      // Cap shard cache size cleanly (up to 10 active first letters keeps RSS well below 150MB)
      if (_shardCache.size >= 10) {
        const oldestKey = _shardCache.keys().next().value;
        _shardCache.delete(oldestKey);
      }
      _shardCache.set(ch, shard);
      return shard;
    } catch (_) {
      return { byKey: new Map(), rows: [] };
    } finally {
      _shardPending.delete(ch);
    }
  })();

  _shardPending.set(ch, job);
  return job;
}

async function lookupIndiaAlphaExact(placeName, stateQualifier = '', limit = 10) {
  const key = foldGeoKey(placeName);
  if (!key || key.length < 2) return [];
  const shard = await loadAlphaShard(key[0]);
  const list = shard.byKey.get(key) || [];
  if (!list.length) return [];
  const qNorm = foldGeoKey(stateQualifier);
  const filtered = qNorm
    ? list.filter((r) => foldGeoKey(r.state).includes(qNorm) || foldGeoKey(r.district).includes(qNorm))
    : list;
  const pool = filtered.length > 0 ? filtered : list;
  return pool.slice(0, limit);
}

async function lookupIndiaAlphaPrefix(prefix, limit = 8) {
  const key = foldGeoKey(prefix);
  if (!key || key.length < 3) return [];
  const shard = await loadAlphaShard(key[0]);
  const matches = [];
  for (const r of shard.rows) {
    if (r.key.startsWith(key)) {
      matches.push(r);
      if (matches.length >= 60) break;
    }
  }
  matches.sort((a, b) => {
    const aExact = a.key === key ? 1 : 0;
    const bExact = b.key === key ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    const aAdm = a.fcode === 'ADM3' || a.fcode === 'PPLX' || a.fcode.startsWith('PPLA') ? 1 : 0;
    const bAdm = b.fcode === 'ADM3' || b.fcode === 'PPLX' || b.fcode.startsWith('PPLA') ? 1 : 0;
    if (aAdm !== bAdm) return bAdm - aAdm;
    return (b.pop || 0) - (a.pop || 0);
  });
  // Deduplicate by name + state so 8 village homonyms across districts show distinct variants
  const out = [];
  const seen = new Set();
  for (const m of matches) {
    const sk = `${m.key}:${foldGeoKey(m.district || m.state)}`;
    if (seen.has(sk)) continue;
    seen.add(sk);
    out.push(m);
    if (out.length >= limit) break;
  }
  return out;
}

function _normAdminName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(district|dist\.?|zilla|mandal|taluk|tehsil|state)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function _inBounds(lat, lng, bounds) {
  if (!bounds || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= bounds.minLat && lat <= bounds.maxLat && lng >= bounds.minLng && lng <= bounds.maxLng;
}

/**
 * Offline district-level settlement lookup across all-India GeoNames alpha shards
 * and PIN code centroids. Returns { mandals, towns, villages }.
 */
async function getDistrictSettlementsFromIndiaExtras(districtName, stateName = '', bounds = null) {
  const targetDist = _normAdminName(districtName);
  const targetState = _normAdminName(stateName);
  const mandals = [];
  const towns = [];
  const villages = [];
  if (!targetDist && !bounds) return { mandals, towns, villages };

  const seenMandal = new Set();
  const seenTown = new Set();
  const seenVillage = new Set();

  const matchesRow = (rowDist, rowState, lat, lng) => {
    const nd = _normAdminName(rowDist);
    // Strict district isolation: if a settlement/PIN record explicitly names a district,
    // NEVER fall back to bounding-box matching (prevents neighboring district leakage).
    if (targetDist && nd) {
      return nd === targetDist || nd.includes(targetDist) || targetDist.includes(nd);
    }
    if (bounds && _inBounds(lat, lng, bounds)) {
      if (!targetState) return true;
      const ns = _normAdminName(rowState);
      return !ns || ns === targetState || ns.includes(targetState);
    }
    return false;
  };

  const shardChars = [...'abcdefghijklmnopqrstuvwxyz', '_'];
  for (const ch of shardChars) {
    const shard = await loadAlphaShard(ch);
    if (!shard || !Array.isArray(shard.rows)) continue;
    for (const row of shard.rows) {
      if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng)) continue;
      if (!matchesRow(row.district, row.state, row.lat, row.lng)) continue;
      const nk = _normAdminName(row.name);
      if (!nk) continue;
      const entry = {
        name: row.name,
        lat: row.lat,
        lng: row.lng,
        fcode: row.fcode || 'PPL',
        pop: row.pop || 0
      };
      if (row.fcode === 'ADM3') {
        if (!seenMandal.has(nk)) {
          seenMandal.add(nk);
          mandals.push(entry);
        }
      } else if (row.fcode === 'PPLA' || row.fcode === 'PPLA2' || row.fcode === 'PPLA3' || (row.pop || 0) >= 20000) {
        if (!seenTown.has(nk)) {
          seenTown.add(nk);
          towns.push(entry);
        }
      } else if (!seenVillage.has(nk)) {
        seenVillage.add(nk);
        villages.push(entry);
      }
    }
  }

  const pinIdx = loadPinIndex();
  if (pinIdx && Array.isArray(pinIdx.list)) {
    for (const row of pinIdx.list) {
      if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng)) continue;
      if (!matchesRow(row.district, row.state, row.lat, row.lng)) continue;
      const area = String(row.area || '').trim();
      const nk = _normAdminName(area);
      if (!nk || seenMandal.has(nk) || seenTown.has(nk) || seenVillage.has(nk)) continue;
      seenVillage.add(nk);
      villages.push({
        name: area,
        lat: row.lat,
        lng: row.lng,
        fcode: 'PIN',
        pin: row.pin || '',
        pop: 0
      });
    }
  }

  return { mandals, towns, villages };
}

async function getIndiaSettlementsInBbox(bounds) {
  if (!bounds) return [];
  const out = [];
  const seen = new Set();
  const shardChars = [...'abcdefghijklmnopqrstuvwxyz', '_'];
  for (const ch of shardChars) {
    const shard = await loadAlphaShard(ch);
    if (!shard || !Array.isArray(shard.rows)) continue;
    for (const row of shard.rows) {
      if (!_inBounds(row.lat, row.lng, bounds)) continue;
      const nk = _normAdminName(row.name);
      if (!nk || seen.has(nk)) continue;
      seen.add(nk);
      const placeTag = row.fcode === 'PPLA' || row.fcode === 'PPLA2' ? 'suburb' : (row.fcode === 'PPLX' ? 'quarter' : 'neighbourhood');
      out.push({
        name: row.name,
        lat: row.lat,
        lng: row.lng,
        placeTag,
        source: 'in_extras',
        weight: row.fcode === 'PPLX' ? 92 : 84
      });
    }
  }
  const pinIdx = loadPinIndex();
  if (pinIdx && Array.isArray(pinIdx.list)) {
    for (const row of pinIdx.list) {
      if (!_inBounds(row.lat, row.lng, bounds)) continue;
      const area = String(row.area || '').trim();
      const nk = _normAdminName(area);
      if (!nk || seen.has(nk)) continue;
      seen.add(nk);
      out.push({
        name: area,
        lat: row.lat,
        lng: row.lng,
        placeTag: 'neighbourhood',
        source: 'in_pin',
        weight: 82
      });
    }
  }
  return out;
}

module.exports = {
  lookupIndiaPin,
  lookupIndiaPinPrefix,
  lookupIndiaAlphaExact,
  lookupIndiaAlphaPrefix,
  getDistrictSettlementsFromIndiaExtras,
  getIndiaSettlementsInBbox
};
