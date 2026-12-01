'use strict';

/**
 * tests/geo_selfhost_live.test.js
 * Boots a fake local Nominatim and proves the boundary resolver talks to it
 * without the public 1 req/s serialization.
 */

const assert = require('assert');
const http = require('http');
const { resolveCityBoundary } = require('../server/src/geo/osmPolygon');

const NOMINATIM_HIT = [{
  place_id: 101,
  osm_type: 'relation',
  type: 'city',
  addresstype: 'city',
  name: 'Guntur',
  display_name: 'Guntur, Andhra Pradesh, India',
  lat: '16.3067',
  lon: '80.4365',
  importance: 0.72,
  boundingbox: ['16.20', '16.42', '80.33', '80.55'],
  geojson: {
    type: 'Polygon',
    coordinates: [[[80.33, 16.20], [80.55, 16.20], [80.55, 16.42], [80.33, 16.42], [80.33, 16.20]]]
  }
}];

let requests = 0;
const server = http.createServer((req, res) => {
  requests += 1;
  if (!req.url.startsWith('/search')) {
    res.writeHead(404).end('{}');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(NOMINATIM_HIT));
});

function listen() {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

async function main() {
  const port = await listen();
  process.env.NOMINATIM_URL = 'http://127.0.0.1:' + port;

  const started = Date.now();
  const results = await Promise.all([
    resolveCityBoundary('Guntur', 'IN'),
    resolveCityBoundary('Vijayawada', 'IN'),
    resolveCityBoundary('Warangal', 'IN')
  ]);
  const elapsed = Date.now() - started;

  assert.strictEqual(requests, 3, 'each lookup must hit the configured local instance');
  assert(elapsed < 1500, 'self-hosted mode must not serialize at 1 req/s (took ' + elapsed + 'ms)');
  for (const result of results) {
    assert(result && result.bounds, 'boundary result expected');
    assert.strictEqual(result.source, 'nominatim');
    assert(result.bounds.minLat < result.bounds.maxLat);
    assert(result.bounds.areaKm2 > 0);
  }

  server.close();
  console.log('geo self-host live boundary test passed (' + results.length + ' lookups in ' + elapsed + 'ms)');
}

main().catch((err) => {
  server.close();
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
