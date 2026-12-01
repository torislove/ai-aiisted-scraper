'use strict';

/**
 * Proves each search run gets its own sandbox folder and that per-session lead
 * reads never include another run's results (the CSV-export leak).
 */

const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-test-'));
process.env.STORAGE_ROOT = tmp;
process.env.SANDBOX_USER_ID = 'test';

const store = require('../server/src/store');
const folderStore = require('../server/src/folderStore');

const save = (sid, name, phone) => store.saveVendor({
  name,
  category: 'Computer store',
  address: `${name} street, Hyderabad`,
  phone,
  city: 'Hyderabad',
  country: 'IN',
  source: 'test'
}, sid);

save('run_a', 'A Computers', '+919000000001');
save('run_a', 'A Laptops', '+919000000002');
save('run_b', 'B Systems', '+919000000003');

const a = folderStore.startFolder({ sessionId: 'run_a', query: 'computer stores', city: 'Hyderabad', country: 'IN' });
const b = folderStore.startFolder({ sessionId: 'run_b', query: 'computer stores', city: 'Hyderabad', country: 'IN' });

assert.ok(a && b, 'both folders created');
assert.notStrictEqual(a.id, b.id, 'same query+city must create separate folders per run');

assert.strictEqual(folderStore.getFolderIdForSession('run_a'), a.id);
assert.strictEqual(folderStore.getFolderIdForSession('run_b'), b.id);

// Session-scoped reads (used by /api/vendors?session=) must never bleed.
const onlyA = store.getAllVendors({ session: 'run_a' });
const onlyB = store.getAllVendors({ session: 'run_b' });
assert.deepStrictEqual(onlyA.map((l) => l.name).sort(), ['A Computers', 'A Laptops']);
assert.deepStrictEqual(onlyB.map((l) => l.name), ['B Systems']);

// Explicit resume appends to the SAME run folder, not a new one.
const resumed = folderStore.startFolder({ sessionId: 'run_a_resume', query: 'computer stores', city: 'Hyderabad', country: 'IN', folderId: a.id });
assert.strictEqual(resumed.id, a.id, 'resume reuses the folder');
assert.ok(resumed.sessionIds.includes('run_a') && resumed.sessionIds.includes('run_a_resume'));

// Run-scoped ids are unique and stable.
const id1 = folderStore.makeCanonicalFolderId('computer stores', 'Hyderabad', 'IN', 'default', 'sweep_1');
const id2 = folderStore.makeCanonicalFolderId('computer stores', 'Hyderabad', 'IN', 'default', 'sweep_2');
assert.notStrictEqual(id1, id2, 'run key must make folder ids unique');

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
console.log('session_sandbox_isolation: OK');
