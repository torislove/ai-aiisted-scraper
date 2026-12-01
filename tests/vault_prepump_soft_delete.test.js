'use strict';

const assert = require('assert');
const store = require('../server/src/store');
const { pumpMatchingVaultLeads } = require('../server/src/services/vaultPrePump');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL: ${name} -> ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('Running Permanent Admin Vault & Wave-0 Hierarchical Pre-Pump tests...');

test('User delete soft-hides leads while keeping them permanently in Admin Master Vault, and Wave-0 Pre-Pump delivers matching subcategory leads to new users', () => {
  const sidOld = `sweep_vault_test_old_${Date.now()}`;
  const sidNew = `sweep_vault_test_new_${Date.now()}`;
  const uniqueName = `Apex Dental Hospital ${Date.now()}`;

  // 1. User A scrapes a hospital/dental lead in Hyderabad
  store.saveVendor({
    id: `lead_test_${Date.now()}`,
    name: uniqueName,
    category: 'Dental Clinic & Hospital',
    subcategory: 'Dentists',
    city: 'Hyderabad',
    country: 'IN',
    phone: '+91 98480 12345',
    website: 'https://apexdentalhyd.example.com',
    sessionId: sidOld,
    ownerUserId: 'usr_a'
  }, sidOld);

  // 2. User A deletes their session/folder
  store.deleteSession(sidOld);

  // Admin Master Vault MUST still retain the lead permanently!
  const adminAll = store.getAllVendors({ includeHidden: true });
  const retained = adminAll.find((l) => l.name === uniqueName);
  assert.ok(retained, 'Admin Master Vault must retain lead after user deletes session');
  assert.strictEqual(retained.userHidden, true, 'Lead should be marked userHidden for old user');

  // 3. User B searches "dentists" in "Hyderabad" -> Wave-0 Pre-Pump delivers it immediately!
  const pumped = pumpMatchingVaultLeads({
    query: 'dentists',
    city: 'Hyderabad',
    country: 'IN',
    queriesToRun: ['dentists', 'dental clinic'],
    sessionId: sidNew,
    ownerUserId: 'usr_b'
  });

  assert.ok(pumped.pumpedCount >= 1, 'Expected at least 1 matching lead pumped from Admin Master Vault');
  const match = pumped.pumpedLeads.find((l) => l.name === uniqueName);
  assert.ok(match, 'Expected previously scraped & user-deleted dental hospital to pump for dentists search');
  assert.strictEqual(match.ownerUserId, 'usr_b');
  assert.strictEqual(match.userHidden, false);
  assert.strictEqual(match.vaultPumped, true);
});

console.log(`Completed: ${passed} passed.`);
process.exit(process.exitCode || 0);
