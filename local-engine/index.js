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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Master-Key');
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
      const out = await runner.startSweep(req.body || {});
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
