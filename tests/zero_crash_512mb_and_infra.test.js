'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { calculateProfile } = require('../server/src/services/hardwareSafety');
const {
  createCloudSweepGate,
  applyResourceProfile,
  gosomSemaphore,
  gmapRpcSemaphore,
  tlsSemaphore,
  osmSemaphore,
  serpSemaphore,
  justdialSemaphore
} = require('../server/src/services/concurrency');
const { registerExtensionRoutes, dispatchBlindTicket } = require('../server/src/routes/extensionRoutes');
const { extractDeepBusinessContacts } = require('../server/src/engines/contactExtractor');

const ROOT = path.resolve(__dirname, '..');

async function run() {
  // 1. 512MB profile must stay serialized (zoneConcurrency=1, gosomConcurrency=1) and applyResourceProfile must respect caps
  const prof512 = calculateProfile({
    totalBytes: 512 * 1024 * 1024,
    freeBytes: 240 * 1024 * 1024,
    rssBytes: 220 * 1024 * 1024,
    cpuCores: 2,
    memoryLimitBytes: 512 * 1024 * 1024
  });
  assert.strictEqual(prof512.zoneConcurrency, 1, '512MB profile must serialize zones to 1');
  assert.strictEqual(prof512.gosomConcurrency, 1, '512MB profile must cap gosomConcurrency to 1');
  applyResourceProfile(prof512);
  assert.strictEqual(gosomSemaphore.stats().limit, 1, 'gosomSemaphore must stay 1 on 512MB');
  assert(gmapRpcSemaphore.stats().limit <= 2, 'gmapRpcSemaphore must stay <= 2 on 512MB');
  assert(tlsSemaphore.stats().limit <= 6, 'tlsSemaphore must stay <= 6 on 512MB');
  assert(osmSemaphore.stats().limit <= 2, 'osmSemaphore must stay <= 2 on 512MB');
  assert(serpSemaphore.stats().limit <= 4, 'serpSemaphore must stay <= 4 on 512MB');
  assert(justdialSemaphore.stats().limit <= 4, 'justdialSemaphore must stay <= 4 on 512MB');

  // 2. Global Cloud Sweep Gate FIFO admission + abort safety
  const gate = createCloudSweepGate();
  assert.strictEqual(gate.resolveLimitForProfile({ totalGb: '0.5' }), 1, '512MB must allow 1 active cloud sweep');
  assert.strictEqual(gate.resolveLimitForProfile({ totalGb: '2.0' }), 2, '2GB must allow 2 active cloud sweeps');
  gate.setLimit(1);

  const s1 = await gate.acquire();
  assert.strictEqual(s1.acquired, true);
  assert.strictEqual(s1.queued, false);

  const positions = [];
  const ac2 = new AbortController();
  const s2Promise = gate.acquire({
    signal: ac2.signal,
    onPosition: (pos) => positions.push(pos)
  });
  const s3Positions = [];
  const s3Promise = gate.acquire({
    onPosition: (pos) => s3Positions.push(pos)
  });
  assert.deepStrictEqual(positions, [1], 'Second queued run must see queue position 1');
  assert.deepStrictEqual(s3Positions, [2], 'Third queued run must see initial queue position 2');

  ac2.abort();
  const s2Res = await s2Promise;
  assert.strictEqual(s2Res.acquired, false);
  assert.strictEqual(s2Res.aborted, true);
  assert.deepStrictEqual(s3Positions, [2, 1], 'Aborted #2 must promote #3 to position 1');

  s1.release();
  const s3Res = await s3Promise;
  assert.strictEqual(s3Res.acquired, true);
  s3Res.release();
  assert.strictEqual(gate.stats().active, 0);

  // 3. Extension extract_contacts offload + parsedContacts avoids heavy server crawling
  const mockApp = { routes: {}, get(p, h) { this.routes[`GET ${p}`] = h; }, post(p, h) { this.routes[`POST ${p}`] = h; } };
  registerExtensionRoutes(mockApp);
  mockApp.routes['POST /api/scrape/extension-heartbeat']({
    body: { edition: 'client', ramGb: 16, freeRamGb: 8, cpuCores: 8, version: '3.3.1' },
    headers: { 'x-user-id': 'offload_user_1' },
    ip: '127.0.0.1'
  }, { json: () => {} });

  const offloadPromise = dispatchBlindTicket({
    targetUrl: 'https://acme-jewellers.example',
    mode: 'extract_contacts',
    userId: 'offload_user_1',
    businessName: 'Acme Jewellers',
    edition: 'client'
  });
  let queued = [];
  mockApp.routes['POST /api/scrape/extension-heartbeat']({
    body: { edition: 'client', ramGb: 16, freeRamGb: 8, cpuCores: 8, version: '3.3.1' },
    headers: { 'x-user-id': 'offload_user_1' },
    ip: '127.0.0.1'
  }, { json: (d) => { queued = d.tickets || []; } });
  assert.strictEqual(queued.length, 1);
  assert.strictEqual(queued[0].mode, 'extract_contacts');

  mockApp.routes['POST /api/scrape/relay-result']({
    body: {
      ticketId: queued[0].ticketId,
      signature: queued[0].signature,
      ok: true,
      status: 200,
      rawBody: '',
      parsedContacts: {
        emails: ['sales@acme-jewellers.example'],
        phones: ['+91 98480 12345'],
        instagram: 'https://instagram.com/acmejewellers'
      }
    },
    headers: { 'x-user-id': 'offload_user_1' },
    ip: '127.0.0.1'
  }, { status: () => ({ json: () => {} }), json: () => {} });

  const offloadResult = await offloadPromise;
  assert.strictEqual(offloadResult.ok, true);
  assert.strictEqual(offloadResult.parsedContacts?.emails?.[0], 'sales@acme-jewellers.example');
  assert.strictEqual(typeof extractDeepBusinessContacts, 'function');

  // 4. Infrastructure alignment: Dockerfile.server, Dockerfiles, Docker Compose, K8s, Python TLS pooling
  const dfServer = fs.readFileSync(path.join(ROOT, 'Dockerfile.server'), 'utf8');
  assert(dfServer.includes('HEAP_MB=$((CGROUP_MB * 40 / 100))'), 'Dockerfile.server must cap 512MB V8 heap at 40% (~204MB)');
  assert(dfServer.includes('NO_AUTOSPAWN_SIDECAR'), 'Dockerfile.server must export NO_AUTOSPAWN_SIDECAR=1 when supervising :5003');

  const dfClient = fs.readFileSync(path.join(ROOT, 'Dockerfile.client'), 'utf8');
  const dfAdmin = fs.readFileSync(path.join(ROOT, 'Dockerfile.admin'), 'utf8');
  assert(dfClient.includes('/workspace/node_modules'), 'Dockerfile.client must symlink node_modules for @shared imports');
  assert(dfAdmin.includes('/workspace/node_modules'), 'Dockerfile.admin must symlink node_modules for @shared imports');

  const composeProd = fs.readFileSync(path.join(ROOT, 'docker-compose.prod.yaml'), 'utf8');
  assert(composeProd.includes('NO_AUTOSPAWN_SIDECAR=1'), 'docker-compose.prod.yaml must disable redundant sidecar autospawn');
  assert(composeProd.includes('--max-old-space-size=512'), 'docker-compose.prod.yaml must reserve Go/OS headroom');

  const k8sCfg = fs.readFileSync(path.join(ROOT, 'k8s/configmap.yaml'), 'utf8');
  const k8sSecrets = fs.readFileSync(path.join(ROOT, 'k8s/secrets.yaml'), 'utf8');
  const k8sIngress = fs.readFileSync(path.join(ROOT, 'k8s/ingress.yaml'), 'utf8');
  const k8sServer = fs.readFileSync(path.join(ROOT, 'k8s/server-deployment.yaml'), 'utf8');
  const k8sSandbox = fs.readFileSync(path.join(ROOT, 'k8s/sandboxes/sandbox-template.yaml'), 'utf8');
  assert(k8sCfg.includes('NO_AUTOSPAWN_SIDECAR: "1"'), 'k8s/configmap.yaml must prevent :5003 port collision');
  assert(k8sSecrets.includes('ADMIN_EMAIL') && k8sSecrets.includes('ADMIN_PASSWORD'), 'k8s/secrets.yaml must include admin bootstrap creds');
  assert(k8sIngress.includes('host: scraper.co.in') && k8sIngress.includes('host: contacts.scraper.co.in'), 'k8s/ingress.yaml must route scraper.co.in and contacts.scraper.co.in');
  assert(!k8sServer.includes('ghcr.io/scraper-coin/'), 'k8s/server-deployment.yaml must use active GHCR owner');
  assert(!k8sSandbox.includes('ghcr.io/scraper-coin/') && k8sSandbox.includes('NO_AUTOSPAWN_SIDECAR'), 'k8s sandbox template must align GHCR owner & sidecar guard');

  const tlsPy = fs.readFileSync(path.join(ROOT, 'server/python/tls_engine.py'), 'utf8');
  const gmapPy = fs.readFileSync(path.join(ROOT, 'server/python/gmap_rpc.py'), 'utf8');
  const distPy = fs.readFileSync(path.join(ROOT, 'server/python/distiller.py'), 'utf8');
  assert(tlsPy.includes('def _get_primp_client') && gmapPy.includes('def _get_primp_client'), 'Python TLS engines must pool primp.Client instances per thread');
  assert(distPy.includes('def _get_duckdb'), 'distiller.py must lazy-load duckdb to save boot RAM');

  console.log('ALL zero_crash_512mb_and_infra tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
