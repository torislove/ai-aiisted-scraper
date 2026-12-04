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

test('User delete soft-hides leads while keeping them permanently in Admin Master Vault, and non-admin Wave-0 Pre-Pump never leaks cross-tenant leads', () => {
  const sidOld = `sweep_vault_test_old_${Date.now()}`;
  const sidNew = `sweep_vault_test_new_${Date.now()}`;
  const sidAdmin = `sweep_vault_test_admin_${Date.now()}`;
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

  // 3. Non-admin User B searches "dentists" in "Hyderabad" -> ZERO cross-tenant Admin Vault leakage!
  const pumpedB = pumpMatchingVaultLeads({
    query: 'dentists',
    city: 'Hyderabad',
    country: 'IN',
    queriesToRun: ['dentists', 'dental clinic'],
    sessionId: sidNew,
    ownerUserId: 'usr_b',
    isAdmin: false
  });
  assert.strictEqual(pumpedB.pumpedCount, 0, 'Non-admin User B must NEVER receive User A or Admin Master Vault leads');

  // 4. Admin search retains full access to Admin Master Vault
  const pumpedAdmin = pumpMatchingVaultLeads({
    query: 'dentists',
    city: 'Hyderabad',
    country: 'IN',
    queriesToRun: ['dentists', 'dental clinic'],
    sessionId: sidAdmin,
    ownerUserId: 'usr_admin_001',
    isAdmin: true
  });
  assert.ok(pumpedAdmin.pumpedCount >= 1, 'Expected Admin search to access Admin Master Vault');
  const match = pumpedAdmin.pumpedLeads.find((l) => l.name === uniqueName);
  assert.ok(match, 'Expected retained dental hospital to remain accessible in Admin Vault');
});

console.log(`Completed: ${passed} passed.`);
process.exit(process.exitCode || 0);
