#!/usr/bin/env node

/**
 * scripts/provision-sandbox.mjs
 * Render, start, or tear down isolated Client + Master user sandboxes
 * cleanly in Docker Compose or Kubernetes. Provisioning requires the central
 * Admin MASTER_KEY; Docker mode also requires ADMIN_VAULT_SYNC_URL.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const action = args[0] && !args[0].startsWith('--') ? args[0] : 'render';
const flag = (name, fallback = '') => {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const rawUser = flag('user', 'demo');
const userId = rawUser.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'demo';
const mode = flag('mode', 'k8s').toLowerCase();
const domainSuffix = flag('domain', 'sandbox.scraper.co.in');
const clientPort = flag('client-port', '8101');
const masterPort = flag('master-port', '8201');
const templatePath = path.resolve(__dirname, '../k8s/sandboxes/sandbox-template.yaml');
const adminVaultUrl = process.env.ADMIN_VAULT_SYNC_URL || 'http://scraper-server-service.scraper-prod.svc.cluster.local:5002';

function renderK8sManifest() {
  const masterKey = String(process.env.MASTER_KEY || '').trim();
  if (!masterKey) throw new Error('Set MASTER_KEY to the central Admin server-to-server key before provisioning a sandbox.');
  const raw = fs.readFileSync(templatePath, 'utf8');
  return raw
    .replaceAll('__SANDBOX_ID__', userId)
    .replaceAll('__DOMAIN_SUFFIX__', domainSuffix)
    .replaceAll('__SESSION_SECRET__', crypto.randomBytes(24).toString('hex'))
    .replaceAll('__JWT_SECRET__', crypto.randomBytes(32).toString('hex'))
    .replaceAll('__MASTER_KEY__', JSON.stringify(masterKey))
    .replaceAll('__ADMIN_VAULT_SYNC_URL__', JSON.stringify(adminVaultUrl));
}

if (mode === 'k8s') {
  if (action === 'render') {
    const rendered = renderK8sManifest();
    const outDir = path.resolve(__dirname, '../k8s/sandboxes/rendered');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, `${userId}-sandbox.yaml`);
    fs.writeFileSync(outFile, rendered, { encoding: 'utf8', mode: 0o600 });
    fs.chmodSync(outFile, 0o600);
    console.log(`[sandbox] Rendered private manifest to ${outFile}; protect it because it contains the Admin sync key.`);
  } else if (action === 'up') {
    const yaml = renderK8sManifest();
    execFileSync('kubectl', ['apply', '-f', '-'], { input: yaml, stdio: ['pipe', 'inherit', 'inherit'] });
    console.log(`[sandbox] Provisioned K8s sandbox: namespace=sandbox-${userId} client=https://client-${userId}.${domainSuffix} master=https://master-${userId}.${domainSuffix}`);
  } else if (action === 'down') {
    execFileSync('kubectl', ['delete', 'deployment', 'scraper-sandbox', '-n', `sandbox-${userId}`, '--ignore-not-found=true'], { stdio: 'inherit' });
    console.log(`[sandbox] Stopped K8s sandbox compute; namespace and vault-sync storage are retained: sandbox-${userId}`);
  } else if (action === 'purge') {
    execFileSync('kubectl', ['delete', 'namespace', `sandbox-${userId}`, '--ignore-not-found=true'], { stdio: 'inherit' });
    console.log(`[sandbox] Purged K8s sandbox namespace and storage: sandbox-${userId}`);
  } else {
    console.error('Usage: node scripts/provision-sandbox.mjs <render|up|down|purge> --user <id> --mode k8s|docker');
    process.exit(1);
  }
} else if (mode === 'docker') {
  const composeFile = path.resolve(__dirname, '../docker-compose.sandbox.yaml');
  const env = { ...process.env, SANDBOX_ID: userId, CLIENT_PORT: clientPort, MASTER_PORT: masterPort };
  if (action === 'up') {
    execFileSync('docker', ['compose', '-f', composeFile, '-p', `sandbox_${userId}`, 'up', '-d', '--build'], { env, stdio: 'inherit' });
    console.log(`[sandbox] Docker sandbox running: Client=http://localhost:${clientPort} Master=http://localhost:${masterPort}`);
  } else if (action === 'down') {
    const teardownEnv = {
      ...env,
      ADMIN_VAULT_SYNC_URL: env.ADMIN_VAULT_SYNC_URL || 'http://127.0.0.1:5002',
      MASTER_KEY: env.MASTER_KEY || 'teardown-only'
    };
    execFileSync('docker', ['compose', '-f', composeFile, '-p', `sandbox_${userId}`, 'down'], { env: teardownEnv, stdio: 'inherit' });
    console.log('[sandbox] Sandbox stopped; its persistent volume is retained for vault-sync retries.');
  } else if (action === 'purge') {
    const purgeEnv = {
      ...env,
      ADMIN_VAULT_SYNC_URL: env.ADMIN_VAULT_SYNC_URL || 'http://127.0.0.1:5002',
      MASTER_KEY: env.MASTER_KEY || 'purge-only'
    };
    execFileSync('docker', ['compose', '-f', composeFile, '-p', `sandbox_${userId}`, 'down', '-v'], { env: purgeEnv, stdio: 'inherit' });
    console.log('[sandbox] Sandbox and persistent storage purged. Any unacknowledged vault outbox is lost.');
  } else {
    execFileSync('docker', ['compose', '-f', composeFile, '-p', `sandbox_${userId}`, 'config'], {
      env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
    });
    console.log('[sandbox] Docker Compose configuration validated; secrets were not printed.');
  }
}
