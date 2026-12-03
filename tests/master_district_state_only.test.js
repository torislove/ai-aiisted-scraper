'use strict';

/**
 * Verifies strict District / County / LGA / Emirate / State-only enforcement in Master Edition
 * across IN, US, GB, AU, AE (plus Admin-configurable markets) with zero city-only targets.
 */

const assert = require('assert');
const http = require('http');
const express = require('../server/node_modules/express');
const mge = require('../server/src/master/masterGeoEngine');
const ss = require('../server/src/services/searchSuggest');
const { registerMasterRoutes } = require('../server/src/master/masterRoutes');
const { getCountryAdminLabels, findParentTerritoryForCity } = require('../server/src/master/adminRegistry');

async function main() {
  // 1. Validate all 5 primary country legal terminology labels
  for (const cc of ['IN', 'US', 'GB', 'AU', 'AE']) {
    const lbl = getCountryAdminLabels(cc);
    assert.ok(lbl.level1 && lbl.level2 && lbl.scopeText, `Missing admin labels for ${cc}`);
    assert.ok(!/\bcity\b/i.test(lbl.scopeText), `Master scopeText must NOT contain "city" for ${cc}: ${lbl.scopeText}`);
  }

  // 2. Allowed Level 1 (State/Nation/Emirate) & Level 2 (District/County/LGA/Metro Borough)
  const allowedCases = [
    ['Andhra Pradesh', 'IN', 'state'],
    ['Telangana', 'IN', 'state'],
    ['Guntur District', 'IN', 'district'],
    ['NTR District', 'IN', 'district'],
    ['Texas', 'US', 'state'],
    ['Harris County, Texas', 'US', 'district'],
    ['Travis County, Texas', 'US', 'district'],
    ['England', 'GB', 'state'],
    ['Greater Manchester', 'GB', 'district'],
    ['Greater London', 'GB', 'district'],
    ['New South Wales', 'AU', 'state'],
    ['Greater Sydney', 'AU', 'district'],
    ['Dubai', 'AE', 'state'],
    ['Abu Dhabi Region', 'AE', 'district']
  ];

  for (const [loc, cc, expectedScope] of allowedCases) {
    const res = await mge.validateMasterLocationAsync(loc, cc);
    assert.strictEqual(res.ok, true, `Expected Master to ACCEPT "${loc}" (${cc}), got: ${res.error}`);
    assert.strictEqual(res.scope, expectedScope, `Expected scope "${expectedScope}" for "${loc}", got "${res.scope}"`);
  }

  // 3. Strictly REJECTED standalone cities / towns / suburbs / PINs (must return parent District/County suggestions)
  const rejectedCases = [
    ['Chilakaluripet', 'IN', /Palnadu District/i],
    ['Vijayawada', 'IN', /NTR District/i],
    ['Guntur', 'IN', /Guntur District/i],
    ['522616', 'IN', /Palnadu|Guntur/i],
    ['Austin', 'US', /Travis County/i],
    ['Houston', 'US', /Harris County/i],
    ['New York City', 'US', /New York County|New York/i],
    ['Manchester', 'GB', /Greater Manchester/i],
    ['London', 'GB', /Greater London/i],
    ['Parramatta', 'AU', /Parramatta|Greater Sydney/i]
  ];

  for (const [loc, cc, expectedHintRe] of rejectedCases) {
    const res = await mge.validateMasterLocationAsync(loc, cc);
    assert.strictEqual(res.ok, false, `Expected Master to REJECT bare city/PIN "${loc}" (${cc})`);
    assert.strictEqual(res.code, 'CITY_NOT_ALLOWED_IN_MASTER', `Expected CITY_NOT_ALLOWED_IN_MASTER for "${loc}"`);
    assert.ok(
      Array.isArray(res.suggestions) && res.suggestions.some((s) => expectedHintRe.test(s)),
      `Expected parent suggestion matching ${expectedHintRe} for "${loc}", got: ${JSON.stringify(res.suggestions)}`
    );
  }

  // 4. Parent lookup helper for reverse town -> District mapping
  const chParent = findParentTerritoryForCity('Chilakaluripet', 'IN');
  assert.ok(chParent && /Palnadu District/i.test(chParent.districtName));

  // 5. searchSuggest.suggest with isMaster=true must NOT return bare city rows
  const suggestRes = await ss.suggest({ q: 'paint stores in Austin', country: 'US', isMaster: true });
  assert.ok(
    suggestRes.suggestions.every((s) => !s.city || !/^Austin$/i.test(s.city)),
    `Master suggest leaked bare city "Austin": ${JSON.stringify(suggestRes.suggestions)}`
  );
  assert.ok(
    suggestRes.suggestions.some((s) => /Travis County/i.test(s.text || s.city)),
    'Master suggest for Austin must promote Travis County, Texas'
  );

  // 6. Express /api/master/scrape/start rejects bare city HTTP 400 before running
  const app = express();
  app.use(express.json());
  registerMasterRoutes(app, { stopSweep: () => ({ ok: true }) });
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = srv.address().port;
    const startRes = await fetch(`http://127.0.0.1:${port}/api/master/scrape/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'paint shops', location: 'Chilakaluripet', country: 'IN' })
    });
    assert.strictEqual(startRes.status, 400);
    const body = await startRes.json();
    assert.strictEqual(body.code, 'CITY_NOT_ALLOWED_IN_MASTER');
    assert.ok(/Palnadu District/i.test(body.suggestedLocation || (body.suggestions || []).join(',')));
  } finally {
    srv.close();
  }

  console.log('[master_district_state_only.test.js] ALL ASSERTIONS PASSED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
