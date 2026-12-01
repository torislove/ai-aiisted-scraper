'use strict';

/**
 * server/src/routes/developerApiRoutes.js
 * Scoped Developer REST + SSE API (/api/v1/*) authenticated via Admin-issued x-api-key.
 */

const siteConfigStore = require('../services/siteConfigStore');
const { assertCountryEnabled } = require('../countryRegistry');

function extractApiKey(req) {
  const direct = req.headers?.['x-api-key'];
  if (direct) return String(direct).trim();
  const auth = String(req.headers?.authorization || '').trim();
  if (/^Bearer\s+sk_live_/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  return '';
}

function requireDeveloperApiKey(req, res, next) {
  const raw = extractApiKey(req);
  const check = siteConfigStore.verifyApiKey(raw);
  if (!check.ok) {
    return res.status(check.statusCode || 401).json({ ok: false, error: check.error });
  }
  req.apiKey = check.keyRecord;
  return next();
}

function registerDeveloperApiRoutes(app, { orchestrator, store, geo } = {}) {
  app.get('/api/v1/health', requireDeveloperApiKey, (req, res) => {
    res.json({
      ok: true,
      service: 'scraper-developer-api',
      version: 'v1',
      keyPrefix: req.apiKey.keyPrefix,
      rateLimitPerMin: req.apiKey.rateLimitPerMin,
      usageCount: req.apiKey.usageCount,
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/v1/zones', requireDeveloperApiKey, async (req, res) => {
    try {
      const city = String(req.query?.city || '').trim();
      if (!city) return res.status(400).json({ ok: false, error: 'Query parameter "city" is required.' });
      const country = assertCountryEnabled(req.query?.country || 'IN');
      const zoneMode = req.query?.zoneMode === 'all' ? 'all' : 'smart';
      const resolved = await geo.resolveZonesAsync(city, country, { zoneMode });
      const zones = Array.isArray(resolved?.zones) ? resolved.zones : [];
      res.json({
        ok: true,
        city: resolved?.cityName || city,
        country,
        zoneMode,
        count: zones.length,
        zones
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/v1/search', requireDeveloperApiKey, async (req, res) => {
    try {
      const b = req.body || {};
      const query = String(b.query || '').trim();
      const city = String(b.city || b.location || '').trim();
      if (!query || !city) {
        return res.status(400).json({ ok: false, error: 'Both "query" and "city" are required.' });
      }
      const country = assertCountryEnabled(b.country || 'IN');
      const zoneMode = b.zoneMode === 'all' ? 'all' : 'smart';
      const maxLeads = Math.max(0, Math.min(1000, Number(b.maxLeads) || 200));

      if (!orchestrator || typeof orchestrator.startSweep !== 'function') {
        return res.status(503).json({ ok: false, error: 'Search orchestrator unavailable.' });
      }

      const result = await orchestrator.startSweep({
        query,
        location: city,
        country,
        zoneMode,
        maxLeads,
        ownerUserId: `apikey:${req.apiKey.id}`
      });

      res.status(202).json({
        ok: true,
        jobId: result?.sessionId || result?.id || '',
        status: 'running',
        query,
        city,
        country,
        pollUrl: `/api/v1/jobs/${result?.sessionId || ''}`,
        streamUrl: `/api/v1/stream/${result?.sessionId || ''}`
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/v1/jobs/:jobId', requireDeveloperApiKey, (req, res) => {
    const jobId = String(req.params?.jobId || '').trim();
    if (!jobId) return res.status(400).json({ ok: false, error: 'jobId is required.' });
    const sess = orchestrator?.activeSessions?.get?.(jobId);
    const leads = typeof store?.getSessionVendors === 'function' ? store.getSessionVendors(jobId) : [];
    res.json({
      ok: true,
      jobId,
      status: sess?.status || (leads.length ? 'completed' : 'not_found'),
      completedZones: Number(sess?.completedSteps || 0),
      totalZones: Number(sess?.totalSteps || 0),
      count: leads.length,
      leads
    });
  });

  app.get('/api/v1/stream/:jobId', requireDeveloperApiKey, (req, res) => {
    const jobId = String(req.params?.jobId || '').trim();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const seen = new Set();
    const sendSnapshot = () => {
      const leads = typeof store?.getSessionVendors === 'function' ? store.getSessionVendors(jobId) : [];
      for (const lead of leads) {
        const lid = lead.id || `${lead.name}_${lead.phone}`;
        if (!seen.has(lid)) {
          seen.add(lid);
          res.write(`event: lead\ndata: ${JSON.stringify(lead)}\n\n`);
        }
      }
      const sess = orchestrator?.activeSessions?.get?.(jobId);
      if (sess && sess.status !== 'running') {
        res.write(`event: done\ndata: ${JSON.stringify({ jobId, status: sess.status, count: seen.size })}\n\n`);
        clearInterval(poller);
        res.end();
      }
    };

    res.write(`event: connected\ndata: ${JSON.stringify({ jobId, ts: Date.now() })}\n\n`);
    sendSnapshot();
    const poller = setInterval(sendSnapshot, 2000);
    req.on?.('close', () => clearInterval(poller));
  });
}

module.exports = { registerDeveloperApiRoutes, requireDeveloperApiKey };
