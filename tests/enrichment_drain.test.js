'use strict';

const assert = require('assert');
const { drainSessionEnrichment, queueLeadEnrichment, getEnricherStats } = require('../server/src/services/leadEnricher');

console.log('Testing drainSessionEnrichment...');

// Test 1: Calling drainSessionEnrichment on an empty session returns quickly
async function runDrainTests() {
  const start = Date.now();
  await drainSessionEnrichment('empty_session_test', 5000);
  const elapsed = Date.now() - start;
  assert(elapsed < 2000, `Empty drain should finish fast, took ${elapsed}ms`);

  // Test 2: Enricher stats reporting
  const stats = getEnricherStats();
  assert(typeof stats === 'object', 'Stats should be an object');
  assert(typeof stats.activeRescueWorkers === 'number', 'activeRescueWorkers should be a number');
  assert(typeof stats.activeWebWorkers === 'number', 'activeWebWorkers should be a number');
  assert(typeof stats.activeSocialWorkers === 'number', 'activeSocialWorkers should be a number');

  console.log('✔ All enrichment drain tests passed!');
}

runDrainTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
