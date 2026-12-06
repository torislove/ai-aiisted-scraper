'use strict';

/**
 * server/src/routes/developerApiRoutes.js
 * Advanced Scoped Developer REST + SSE API (/api/v1/*) authenticated via x-api-key.
 * Supports multi-zone searches, stop/resume controls, CSV/vCard/JSON exports,
 * branded share links, CRM sync pushes, and HMAC completion webhooks.
 */

const siteConfigStore = require('../services/siteConfigStore');
const shareStore = require('../services/shareStore');
const crmService = require('../services/crmService');
const folderStore = require('../folderStore');
const { assertCountryEnabled } = require('../countryRegistry');
const {
  validateMasterLocationAsync,
  suggestMasterLocations,
  startMasterSweep
} = require('../master/masterOrchestrator');
const { getCountryAdminLabels } = require('../master/adminRegistry');
const { safeContentDispositionFilename } = require('../middleware/security');

function extractApiKey(req) {
  const direct = req.headers?.['x-api-key'];
  if (direct) return String(direct).trim();
  const auth = String(req.headers?.authorization || '').trim();
  if (/^Bearer\s+sk_live_/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  return '';
}

function requireDeveloperApiKey(req, res, next) {
  if (siteConfigStore.getSiteConfig()?.apiProgram?.enabled === false) {
    return res.status(503).json({ ok: false, error: 'Developer API access is temporarily disabled.' });
  }
  const raw = extractApiKey(req);
  const check = siteConfigStore.verifyApiKey(raw);
  if (!check.ok) {
    if (check.rateLimitLimit !== undefined) res.setHeader('X-RateLimit-Limit', String(check.rateLimitLimit));
    if (check.rateLimitRemaining !== undefined) res.setHeader('X-RateLimit-Remaining', String(check.rateLimitRemaining));
    if (check.rateLimitResetAt !== undefined) res.setHeader('X-RateLimit-Reset', String(check.rateLimitResetAt));
    return res.status(check.statusCode || 401).json({ ok: false, error: check.error });
  }
  req.apiKey = check.keyRecord;
  res.setHeader('X-RateLimit-Limit', String(check.keyRecord.rateLimitPerMin || 30));
  res.setHeader('X-RateLimit-Remaining', String(check.keyRecord.rateLimitRemaining ?? 0));
  res.setHeader('X-RateLimit-Reset', String(check.keyRecord.rateLimitResetAt || 0));
  res.setHeader('X-RateLimit-KeyPrefix', String(check.keyRecord.keyPrefix || ''));
  return next();
}

function registerDeveloperApiRoutes(app, { orchestrator, store, geo, suggestFn } = {}) {
  const ownerIdOf = (req) => `apikey:${req.apiKey.id}`;
  const ownedJobContext = (req, jobId) => {
    const ownerId = ownerIdOf(req);
    const session = orchestrator?.activeSessions?.get?.(jobId);
    if (session && String(session.ownerUserId || '') === ownerId) {
      return { session, folder: folderStore.getFolderDetail(jobId)?.folder || null };
    }
    if (!folderStore.canAccessFolderById(jobId, ownerId, false)) return null;
    return { session: null, folder: folderStore.getFolderDetail(jobId)?.folder || null };
  };
  const requireOwnedJob = (req, res, jobId) => {
    const context = ownedJobContext(req, jobId);
    if (!context) {
      res.status(404).json({ ok: false, error: 'Job not found.' });
      return null;
    }
    return context;
  };

  app.get('/api/v1/health', requireDeveloperApiKey, (req, res) => {
    const remaining = req.apiKey.scrapeCreditsRemaining;
    if (remaining !== null && remaining !== undefined) {
      res.setHeader('X-Scrape-Credits-Remaining', String(remaining));
    }
    res.json({
      ok: true,
      service: 'scraper-developer-api',
      version: 'v1',
      editionScope: req.apiKey.editionScope || 'both',
      apiTier: req.apiKey.apiTier || 'enterprise',
      scrapeCreditsRemaining: remaining ?? null,
      scrapesUsed: Number(req.apiKey.scrapesUsed || 0),
      keyPrefix: req.apiKey.keyPrefix,
      rateLimitPerMin: req.apiKey.rateLimitPerMin,
      usageCount: req.apiKey.usageCount,
      capabilities: ['client-city-sweeps', 'master-district-state-sweeps', 'zones', 'suggest', 'csv-vcf-export', 'branded-shares', 'crm-push', 'sse-stream', 'hmac-webhooks'],
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/v1/suggest', requireDeveloperApiKey, async (req, res) => {
    try {
      const q = String(req.query?.q || '').trim();
      const country = String(req.query?.country || 'IN').toUpperCase();
      const isMaster = req.query?.isMaster === '1' || req.query?.isMaster === 'true' || req.apiKey.editionScope === 'master';
      if (!q) return res.status(400).json({ ok: false, error: 'Query parameter "q" is required.' });
      if (typeof suggestFn !== 'function') return res.status(503).json({ ok: false, error: 'Suggest service unavailable.' });
      const data = await suggestFn({ q, country, isMaster });
      res.json({ ok: true, isMaster, ...data });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/v1/master/labels', requireDeveloperApiKey, (req, res) => {
    const country = assertCountryEnabled(req.query?.country || 'IN');
    res.json({ ok: true, country, labels: getCountryAdminLabels(country) });
  });

  app.get('/api/v1/master/territories', requireDeveloperApiKey, (req, res) => {
    try {
      const q = String(req.query?.q || '').trim();
      const country = assertCountryEnabled(req.query?.country || 'IN');
      const limit = Math.min(25, Math.max(1, Number(req.query?.limit || 12)));
      const suggestions = suggestMasterLocations(q, country, limit);
      res.json({
        ok: true,
        country,
        masterOnlyRule: 'District/County/LGA/Emirate and State/Territory sweeps only',
        labels: getCountryAdminLabels(country),
        count: suggestions.length,
        territories: suggestions
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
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
        district: resolved?.district || '',
        country,
        zoneMode,
        count: zones.length,
        zones
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  const runApiSearch = async (req, res, forcedEdition = '') => {
    let creditReserved = false;
    try {
      const b = req.body || {};
      const query = String(b.query || '').trim();
      const locationInput = String(b.location || b.city || '').trim();
      if (!query || !locationInput) {
        return res.status(400).json({ ok: false, error: 'Both "query" and "location" (or "city") are required.' });
      }
      const country = assertCountryEnabled(b.country || 'IN');
      const requestedEdition = forcedEdition || String(b.edition || '').trim().toLowerCase();
      const keyScope = req.apiKey.editionScope || 'both';
      const isMasterRun = requestedEdition === 'master' || (!requestedEdition && keyScope === 'master');

      if (isMasterRun && keyScope === 'client') {
        return res.status(403).json({ ok: false, error: 'This API key is scoped to Client mode only. Issue a Master or Full-Access key for Master territory sweeps.' });
      }
      if (!isMasterRun && (requestedEdition === 'client' || keyScope === 'master') && keyScope === 'master') {
        return res.status(403).json({ ok: false, error: 'This API key is scoped to Master mode only.' });
      }
      const zoneMode = b.zoneMode === 'all' || isMasterRun ? 'all' : 'smart';
      if (b.zoneMode === 'all' && keyScope === 'client') {
        return res.status(403).json({ ok: false, error: 'Exhaustive zoneMode="all" requires a Master or Full-Access (both) API key.' });
      }

      let resolvedLocation = locationInput;
      if (isMasterRun) {
        const precheck = await validateMasterLocationAsync(locationInput, country);
        if (!precheck.ok) {
          return res.status(400).json({
            ok: false,
            code: precheck.code || 'CITY_NOT_ALLOWED_IN_MASTER',
            error: precheck.error,
            suggestedLocation: precheck.suggestedLocation || '',
            suggestions: precheck.suggestions || [],
            labels: precheck.labels || getCountryAdminLabels(country)
          });
        }
        resolvedLocation = precheck.canonicalName || locationInput;
      }

      const creditCheck = siteConfigStore.reserveApiScrapeCredit(req.apiKey.id, isMasterRun ? 'master' : 'client');
      if (!creditCheck.ok) {
        return res.status(creditCheck.statusCode || 402).json({
          ok: false,
          code: creditCheck.reason || 'api_credits_exhausted',
          error: creditCheck.error,
          upgradeUrl: '/pricing?tab=api'
        });
      }
      creditReserved = true;
      if (creditCheck.remaining !== null && creditCheck.remaining !== undefined) {
        res.setHeader('X-Scrape-Credits-Remaining', String(creditCheck.remaining));
      }

      const maxLeads = Math.max(0, Math.min(5000, Number(b.maxLeads ?? b.targetLeads ?? 200) || 0));
      const webhookUrl = b.webhookUrl ? crmService.validateOutboundEndpoint(b.webhookUrl) : '';

      const result = isMasterRun
        ? await startMasterSweep({
            query,
            location: resolvedLocation,
            country,
            subcategories: Array.isArray(b.subcategories) ? b.subcategories : undefined,
            selectedZones: Array.isArray(b.selectedZones) ? b.selectedZones : undefined,
            maxLeads,
            maxStateDistricts: Number(b.maxStateDistricts || 15),
            ownerUserId: ownerIdOf(req)
          })
        : await (async () => {
            if (!orchestrator || typeof orchestrator.startSweep !== 'function') {
              throw Object.assign(new Error('Search orchestrator unavailable.'), { statusCode: 503 });
            }
            return orchestrator.startSweep({
              query,
              location: resolvedLocation,
              country,
              zoneMode,
              subcategories: Array.isArray(b.subcategories) ? b.subcategories : undefined,
              selectedZones: Array.isArray(b.selectedZones) ? b.selectedZones : undefined,
              maxLeads,
              webhookUrl,
              webhookSecret: String(b.webhookSecret || ''),
              crmConnectionId: String(b.crmConnectionId || ''),
              ownerUserId: ownerIdOf(req)
            });
          })();

      const jobId = result?.sessionId || result?.id || '';
      res.status(202).json({
        ok: true,
        edition: isMasterRun ? 'master' : 'client',
        jobId,
        status: 'running',
        query,
        city: result?.cityName || resolvedLocation,
        location: resolvedLocation,
        country: result?.country || country,
        totalZones: Number(result?.totalZones || 0),
        maxLeads,
        creditsRemaining: creditCheck.remaining ?? null,
        pollUrl: `/api/v1/jobs/${jobId}`,
        exportCsvUrl: `/api/v1/jobs/${jobId}/export?format=csv`,
        openInGoogleSheetsUrl: `/command?session=${encodeURIComponent(jobId)}&auto=sheets`,
        streamUrl: `/api/v1/stream/${jobId}`,
        platform: 'Scraper',
        platformUrl: 'https://scraper.co.in'
      });
    } catch (err) {
      if (creditReserved) siteConfigStore.refundApiScrapeCredit(req.apiKey.id);
      res.status(err.statusCode || 400).json({ ok: false, error: err.message, reason: err.reason });
    }
  };

  app.post('/api/v1/search', requireDeveloperApiKey, (req, res) => runApiSearch(req, res));
  app.post('/api/v1/master/search', requireDeveloperApiKey, (req, res) => runApiSearch(req, res, 'master'));

  app.get('/api/v1/jobs', requireDeveloperApiKey, (req, res) => {
    const uid = ownerIdOf(req);
    const sessions = Array.from(orchestrator?.activeSessions?.values?.() || [])
      .filter((s) => String(s.ownerUserId || '') === uid)
      .sort((a, b) => Number(b.startTime || 0) - Number(a.startTime || 0))
      .map((s) => ({
        jobId: s.id,
        status: s.status,
        query: s.query,
        city: s.location,
        country: s.country,
        completedZones: Number(s.completedSteps || 0),
        totalZones: Number(s.totalSteps || 0),
        currentZone: s.currentZone || '',
        leadsHarvested: Number(s.leadsHarvested || 0),
        stopReason: s.stopReason || '',
        startTime: s.startTime
      }));
    res.json({ ok: true, count: sessions.length, jobs: sessions });
  });

  app.get('/api/v1/jobs/:jobId', requireDeveloperApiKey, (req, res) => {
    const jobId = String(req.params?.jobId || '').trim();
    if (!jobId) return res.status(400).json({ ok: false, error: 'jobId is required.' });
    const context = requireOwnedJob(req, res, jobId);
    if (!context) return;
    const sess = context.session;
    let leads = typeof store?.getVendorsBySession === 'function'
      ? store.getVendorsBySession(jobId)
      : (typeof store?.getSessionVendors === 'function' ? store.getSessionVendors(jobId) : []);

    if (String(req.query?.phonesOnly || '') === '1') {
      leads = leads.filter((l) => Boolean(l.phone || l.mobilePhone || l.landlinePhone));
    }
    if (String(req.query?.verifiedOnly || '') === '1') {
      leads = leads.filter((l) => l.verified !== false);
    }

    const total = leads.length;
    const offset = Math.max(0, parseInt(req.query?.offset || 0, 10) || 0);
    const limit = Math.min(2000, Math.max(1, parseInt(req.query?.limit || 500, 10) || 500));
    const sliced = leads.slice(offset, offset + limit);

    res.json({
      ok: true,
      jobId,
      status: sess?.status || (total ? 'completed' : 'not_found'),
      stopReason: sess?.stopReason || '',
      completedZones: Number(sess?.completedSteps || 0),
      totalZones: Number(sess?.totalSteps || 0),
      currentZone: sess?.currentZone || '',
      total,
      offset,
      limit,
      count: sliced.length,
      leads: sliced
    });
  });

  app.get('/api/v1/jobs/:jobId/export', requireDeveloperApiKey, (req, res) => {
    const jobId = String(req.params?.jobId || '').trim();
    if (!jobId) return res.status(400).json({ ok: false, error: 'jobId is required.' });
    if (!requireOwnedJob(req, res, jobId)) return;
    const format = String(req.query?.format || 'csv').toLowerCase();
    const leads = typeof store?.getVendorsBySession === 'function' ? store.getVendorsBySession(jobId) : [];
    const slug = safeContentDispositionFilename(jobId, 'leads');
    if (format === 'json') return res.json({ ok: true, jobId, count: leads.length, leads });
    if (format === 'vcf') {
      res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.vcf"`);
      return res.send(shareStore.buildVcfFromLeads(leads));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.csv"`);
    return res.send('\ufeff' + store.buildCsvForLeads(leads));
  });

  app.post('/api/v1/jobs/:jobId/stop', requireDeveloperApiKey, (req, res) => {
    if (!requireOwnedJob(req, res, String(req.params?.jobId || '').trim())) return;
    const out = orchestrator.stopSweep(req.params.jobId, { ownerUserId: ownerIdOf(req), isAdmin: false });
    res.status(out.statusCode || 200).json(out);
  });

  app.post('/api/v1/jobs/:jobId/resume', requireDeveloperApiKey, async (req, res) => {
    try {
      const context = requireOwnedJob(req, res, String(req.params?.jobId || '').trim());
      if (!context) return;
      if (!context.folder) return res.status(409).json({ ok: false, error: 'Only saved folder runs can be resumed.' });
      const f = context.folder;
      const result = await orchestrator.startSweep({
        query: f.query,
        location: f.city,
        country: f.country,
        startZoneIndex: Number(f.completedZones || 0),
        resumeFolderId: f.id,
        ownerUserId: ownerIdOf(req)
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/v1/shares', requireDeveloperApiKey, (req, res) => {
    try {
      const b = req.body || {};
      const sourceId = String(b.sessionId || b.jobId || b.folderId || '').trim();
      if (sourceId && !requireOwnedJob(req, res, sourceId)) return;
      const host = req.get('x-forwarded-host') || req.get('host') || '';
      const fallbackOrigin = host ? `${req.protocol || 'http'}://${host}` : '';
      const share = shareStore.createShare({
        ownerUserId: ownerIdOf(req),
        title: b.title,
        query: b.query,
        city: b.city,
        country: b.country,
        folderId: b.folderId,
        sessionId: b.sessionId || b.jobId,
        leadIds: b.leadIds,
        recipientEmails: b.recipientEmails,
        customDomain: b.customDomain,
        expiresInHours: b.expiresInHours,
        passcode: b.passcode,
        fallbackOrigin,
        store,
        folderStore
      });
      res.status(201).json({ ok: true, share });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/v1/shares/:token', requireDeveloperApiKey, (req, res) => {
    const out = shareStore.revokeShare(req.params.token, ownerIdOf(req), false);
    res.status(out.statusCode || 200).json(out);
  });

  app.post('/api/v1/crm/push', requireDeveloperApiKey, async (req, res) => {
    const b = req.body || {};
    const sourceId = String(b.jobId || b.sessionId || b.folderId || '').trim();
    if (sourceId && !requireOwnedJob(req, res, sourceId)) return;
    const leads = Array.isArray(b.leads) && b.leads.length > 0
      ? b.leads
      : (b.jobId || b.sessionId
        ? store.getVendorsBySession(b.jobId || b.sessionId)
        : (b.folderId ? (folderStore.getFolderDetail(b.folderId)?.leads || []) : []));
    const out = await crmService.pushLeads({
      connectionId: b.connectionId,
      ownerUserId: ownerIdOf(req),
      leads
    });
    res.status(out.statusCode || (out.ok ? 200 : 400)).json(out);
  });

  app.get('/api/v1/stream/:jobId', requireDeveloperApiKey, (req, res) => {
    const jobId = String(req.params?.jobId || '').trim();
    if (!jobId) return res.status(400).json({ ok: false, error: 'jobId is required.' });
    const context = requireOwnedJob(req, res, jobId);
    if (!context) return;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const seen = new Set();
    const sendSnapshot = () => {
      const leads = typeof store?.getVendorsBySession === 'function' ? store.getVendorsBySession(jobId) : [];
      for (const lead of leads) {
        const lid = lead.id || `${lead.name}_${lead.phone}`;
        if (!seen.has(lid)) {
          seen.add(lid);
          res.write(`event: lead\ndata: ${JSON.stringify(lead)}\n\n`);
        }
      }
      const sess = context.session;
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
