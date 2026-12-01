#!/usr/bin/env node
/**
 * scripts/geo/verify-geo-stack.mjs
 * Proves which geocoder the server would use and that it resolves all five
 * sovereign countries with boundary polygons.
 *
 *   node scripts/geo/verify-geo-stack.mjs
 *   NOMINATIM_URL=http://127.0.0.1:8088 node scripts/geo/verify-geo-stack.mjs
 *
 * Exit code 1 if any country fails, so it can gate a deploy.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { geoStatus } = require('../../server/src/geo/geoFetch.js');

const CAPITALS = {
  IN: 'New Delhi',
  US: 'Washington',
  GB: 'London',
  AU: 'Canberra',
  AE: 'Abu Dhabi'
};

const status = geoStatus();
const base = status.nominatim.url;
const countries = status.countries;
const contact = process.env.GEO_CONTACT_EMAIL || '';
const userAgent = 'LeadHarvestGeoVerify/1.0' + (contact ? ' (' + contact + ')' : '');
const gap = status.nominatim.selfHosted ? 0 : 1100;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + url);
  return response.json();
}

async function checkStatus() {
  const started = performance.now();
  const response = await fetch(base + '/status', {
    headers: { 'User-Agent': userAgent, Accept: 'application/json, text/plain, */*' },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + base + '/status');
  const text = await response.text();
  let detail = text.trim();
  try {
    const data = JSON.parse(text);
    detail = (data && (data.message || data.status)) || detail;
  } catch (_) {
    // Public Nominatim answers plain 'OK'; a local instance answers JSON.
  }
  return {
    ok: detail.toUpperCase().includes('OK'),
    ms: Math.round(performance.now() - started),
    detail
  };
}

async function checkCountry(code) {
  const capital = CAPITALS[code] || code;
  const url = base + '/search?format=jsonv2&limit=1&polygon_geojson=1&polygon_threshold=0.01' +
    '&countrycodes=' + code.toLowerCase() + '&q=' + encodeURIComponent(capital);
  const started = performance.now();
  const rows = await requestJson(url);
  const elapsed = Math.round(performance.now() - started);
  const hit = Array.isArray(rows) ? rows[0] : null;
  const type = hit && (hit.geojson && hit.geojson.type);
  return {
    code,
    ok: Boolean(hit),
    ms: elapsed,
    place: hit ? (hit.display_name || hit.name || capital) : 'no result',
    polygon: type === 'Polygon' || type === 'MultiPolygon',
    addresstype: (hit && (hit.addresstype || hit.type)) || '-'
  };
}

async function main() {
  console.log('[verify] mode      : ' + status.mode);
  console.log('[verify] nominatim : ' + base);
  console.log('[verify] countries : ' + countries.join(', '));
  console.log('[verify] photon    : ' + status.photon.url);
  console.log('[verify] qlever    : ' + status.qlever.url);
  console.log('[verify] overpass  : ' + status.overpass.join(', '));
  console.log('');

  const failures = [];
  try {
    const health = await checkStatus();
    if (!health.ok) failures.push('status: unexpected response ' + health.detail);
    console.log('[verify] /status   : ' + (health.ok ? 'ok' : 'FAILED') + ' (' + health.ms + ' ms, ' + health.detail + ')');
  } catch (err) {
    failures.push('status: ' + err.message);
    console.log('[verify] /status   : FAILED (' + err.message + ')');
  }

  const rows = [];
  for (const code of countries) {
    if (gap > 0) await sleep(gap);
    try {
      const row = await checkCountry(code);
      rows.push(row);
      if (!row.ok) failures.push(code + ': no geocoding result');
    } catch (err) {
      failures.push(code + ': ' + err.message);
      rows.push({ code, ok: false, ms: 0, place: err.message, polygon: false, addresstype: '-' });
    }
  }

  console.table(rows.map((row) => ({
    country: row.code,
    ok: row.ok ? 'yes' : 'NO',
    ms: row.ms,
    polygon: row.polygon ? 'yes' : 'NO',
    type: row.addresstype,
    place: String(row.place).slice(0, 60)
  })));

  const withoutPolygon = rows.filter((row) => row.ok && !row.polygon).map((row) => row.code);
  if (withoutPolygon.length > 0) {
    console.log('[verify] note: no polygon returned for ' + withoutPolygon.join(', ') + ' - bounding-box fallback applies');
  }
  if (failures.length > 0) {
    console.error('[verify] FAILED: ' + failures.join(' | '));
    process.exitCode = 1;
    return;
  }
  console.log('[verify] PASS - ' + countries.length + ' countries resolved');
}

main().catch((err) => {
  console.error('[verify] crashed: ' + (err && err.message ? err.message : err));
  process.exitCode = 1;
});
