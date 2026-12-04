'use strict';

/**
 * local-engine/index.js
 * Standalone 6-10 GB System-RAM Local Compute Server (default port 5055).
 * Physically separate from Railway deployment: scrapes locally and streams ONLY leads to live server.
 */

const express = require('../server/node_modules/express');
const { getLocalSystemRamProfile } = require('./hardwareProfile');
const { LocalZoneRunner } = require('./zoneRunner');

function createLocalEngineApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Master-Key, X-Device-Id, X-System-Sig, X-Phone');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const runner = new LocalZoneRunner();
  const sseClients = new Set();

  runner.on('event', (ev) => {
    const line = `event: ${ev.type || 'message'}\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const res of sseClients) {
      try { res.write(line); } catch (_) { sseClients.delete(res); }
    }
  });

  app.get('/health', (req, res) => {
    const profile = getLocalSystemRamProfile();
    res.json({ ok: true, status: 'online', ...profile });
  });

  app.post('/api/local-engine/start', async (req, res) => {
    try {
      const body = req.body || {};
      const bearerToken = String(body.bearerToken || (req.headers.authorization || '').replace(/^Bearer\s+/i, '')).trim();
      const targetServerUrl = String(body.targetServerUrl || `http://127.0.0.1:${process.env.PORT || 5002}`).replace(/\/+$/, '');
      if (process.env.ENFORCE_LOCAL_QUOTA !== '0' && !body.resumeFolderId) {
        let tokenUid = '';
        try {
          if (bearerToken.includes('.')) {
            tokenUid = String(JSON.parse(Buffer.from(bearerToken.split('.')[1], 'base64url').toString('utf8'))?.uid || '');
          }
        } catch (_) {}
        const ownerCheckId = String(body.ownerUserId || tokenUid || '').trim();
        const activeLocal = ownerCheckId ? runner.findActiveSessionForUser?.(ownerCheckId) : null;
        if (activeLocal) {
          return res.status(409).json({
            ok: false,
            error: `Only one active scrape per account is allowed at a time ("${activeLocal.query} · ${activeLocal.location}" is still running).`,
            reason: 'active_scrape_in_progress',
            activeSessionId: activeLocal.id
          });
        }
        const authResp = await fetch(`${targetServerUrl}/api/local-uplink/authorize-scrape`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
            ...(req.headers['x-device-id'] ? { 'x-device-id': req.headers['x-device-id'] } : {}),
            ...(req.headers['x-system-sig'] ? { 'x-system-sig': req.headers['x-system-sig'] } : {}),
            ...(req.headers['x-phone'] ? { 'x-phone': req.headers['x-phone'] } : {})
          },
          body: JSON.stringify({
            edition: (body.scope === 'district' || body.scope === 'state') ? 'master' : 'client',
            scope: body.scope || 'auto',
            idempotencyKey: body.idempotencyKey || '',
            deviceId: body.deviceId || req.headers['x-device-id'] || '',
            systemSig: body.systemSig || req.headers['x-system-sig'] || '',
            phone: body.phone || body.phoneNumber || ''
          }),
          signal: AbortSignal.timeout(5000)
        });
        const authData = await authResp.json().catch(() => ({}));
        if (!authResp.ok || !authData.ok) {
          return res.status(authResp.status || 403).json({
            ok: false,
            error: authData.error || 'Quota or authentication check failed.',
            reason: authData.reason || 'upgrade_required',
            upgradeRequired: Boolean(authData.upgradeRequired)
          });
        }
      }
      const out = await runner.startSweep({ ...body, bearerToken });
      res.json(out);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/local-engine/stop', (req, res) => {
    const out = runner.stopSweep(req.body?.sessionId || '');
    res.status(out.ok ? 200 : 404).json(out);
  });

  app.get('/api/local-engine/status/:sessionId', (req, res) => {
    const st = runner.getStatus(req.params.sessionId);
    if (!st) return res.status(404).json({ ok: false, error: 'Session not found' });
    res.json({ ok: true, ...st });
  });

  app.get('/api/local-engine/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
  });

  return { app, runner };
}

if (require.main === module) {
  const port = Number(process.env.LOCAL_ENGINE_PORT || 5055);
  const { app } = createLocalEngineApp();
  app.listen(port, '127.0.0.1', () => {
    const p = getLocalSystemRamProfile();
    console.log(`[LocalEngine] Listening on http://127.0.0.1:${port} | ${p.tier} (${(p.heapTargetMb / 1024).toFixed(0)} GB Heap, ${p.zoneConcurrency} zones)`);
  });
}

module.exports = { createLocalEngineApp };
