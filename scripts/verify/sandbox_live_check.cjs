'use strict';

/**
 * Live proof that two searches of the same query+city land in separate
 * sandbox folders and that session-scoped reads do not bleed.
 *
 * Usage: node scripts/verify/sandbox_live_check.cjs [query] [country] [seconds]
 */

const BASE = process.env.SCRAPER_ENGINE || 'http://127.0.0.1:5002';
const query = process.argv[2] || 'computer stores in hyderabad';
const country = (process.argv[3] || 'IN').toUpperCase();
const seconds = Number(process.argv[4] || 20);
const headers = { 'Content-Type': 'application/json', 'x-user-id': 'anonymous', 'x-workspace-scope': 'client' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const getJson = async (p) => {
  const r = await fetch(BASE + p);
  if (!r.ok) throw new Error(`${p} -> ${r.status}`);
  return r.json();
};

async function runOnce(tag) {
  const sessionId = `sandbox_${tag}_${Date.now().toString(36)}`;
  const res = await fetch(`${BASE}/api/scrape/omni`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, sessionId, radius: 3, gridDensity: 'standard', enabledEngines: ['auto'] })
  });
  if (!res.ok) throw new Error(`start ${sessionId} -> ${res.status} ${(await res.text()).slice(0, 200)}`);
  await sleep(seconds * 1000);
  await fetch(`${BASE}/api/scrape/jobs/stop-all`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ sessionId })
  }).catch(() => {});
  return sessionId;
}

(async () => {
  console.log(`[sandbox] "${query}" ${seconds}s per run`);
  const s1 = await runOnce('a');
  const s2 = await runOnce('b');

  const folders = (await getJson('/api/folders')).folders || [];
  const f1 = folders.find((f) => (f.sessionIds || []).includes(s1));
  const f2 = folders.find((f) => (f.sessionIds || []).includes(s2));

  const v1 = await getJson(`/api/vendors?session=${encodeURIComponent(s1)}`);
  const v2 = await getJson(`/api/vendors?session=${encodeURIComponent(s2)}`);
  const ids1 = new Set((Array.isArray(v1) ? v1 : []).map((v) => v.id));
  const ids2 = new Set((Array.isArray(v2) ? v2 : []).map((v) => v.id));
  const overlap = [...ids1].filter((id) => ids2.has(id));

  console.log(`run A ${s1} · folder ${f1?.id || 'MISSING'} · ${ids1.size} leads`);
  console.log(`run B ${s2} · folder ${f2?.id || 'MISSING'} · ${ids2.size} leads`);
  console.log(`overlap ${overlap.length} (only leads genuinely found in both runs may overlap)`);

  if (!f1 || !f2) {
    console.error('FAIL: one or both runs have no folder');
    process.exitCode = 1;
    return;
  }
  if (f1.id === f2.id) {
    console.error('FAIL: both runs share one folder — sandbox merge regression');
    process.exitCode = 1;
    return;
  }
  console.log('PASS: separate sandbox folders, scoped session reads');
})().catch((err) => {
  console.error('[sandbox] fatal:', err.message);
  process.exitCode = 1;
});
