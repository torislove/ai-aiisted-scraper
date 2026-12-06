'use strict';

/**
 * server/src/routes/siteConfigRoutes.js
 * Admin-controlled Popups, Immediate SSE Live Push Broadcasts,
 * 5-Market Pricing & Offers, Browser Extension Store URLs, and API Interest/Keys.
 */

const siteConfigStore = require('../services/siteConfigStore');
const searchUsage = require('../services/searchUsage');

const liveEventClients = new Set();

function broadcastLiveEvent(eventName, payload = {}) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  let delivered = 0;
  for (const client of Array.from(liveEventClients)) {
    try {
      client.write(frame);
      delivered += 1;
    } catch (_) {
      liveEventClients.delete(client);
    }
  }
  return delivered;
}

function registerSiteConfigRoutes(app, { requireAdmin } = {}) {
  const adminGuard = typeof requireAdmin === 'function'
    ? requireAdmin
    : (_req, _res, next) => next();

  // ---- Public Endpoints (Firebase -> Railway CORS-safe) ----

  app.get('/api/public/site-config', (_req, res) => {
    res.json({ ok: true, ...siteConfigStore.getPublicSiteConfig() });
  });

  app.get('/api/public/promos', (req, res) => {
    const country = String(req.query?.country || 'IN').trim().toUpperCase();
    const pub = siteConfigStore.getPublicSiteConfig();
    res.json({
      ok: true,
      country,
      promos: siteConfigStore.getPromosForCountry(country),
      offerBanner: pub.pricing?.offerBanner || null,
      freeQuota: pub.pricing?.freeQuota || { clientScrapes: 5, masterScrapes: 1 }
    });
  });

  app.post('/api/promo/redeem', (req, res) => {
    const userId = String(req.user?.id || req.user?.uid || '').trim();
    const code = String(req.body?.code || '').trim();
    const country = String(req.body?.country || 'IN').trim().toUpperCase();
    const out = siteConfigStore.redeemPromoCode({ code, country, userId });
    if (!out.ok) return res.status(out.statusCode || 400).json(out);
    if (userId && (out.bonusClientScrapes > 0 || out.bonusMasterScrapes > 0)) {
      try {
        searchUsage.grantBonusScrapes(userId, {
          clientScrapes: out.bonusClientScrapes,
          masterScrapes: out.bonusMasterScrapes
        });
      } catch (_) {}
    }
    res.json(out);
  });

  // Compatibility endpoint replacing legacy empty stub
  app.get('/api/popups', (_req, res) => {
    const pub = siteConfigStore.getPublicSiteConfig();
    res.json({ ok: true, customPopups: pub.popups, offerBanner: pub.pricing?.offerBanner || null });
  });

  // Lightweight public SSE stream for immediate Admin push popups & config refreshes
  app.get('/api/public/live-events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    liveEventClients.add(res);

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch (_) {
        clearInterval(keepalive);
        liveEventClients.delete(res);
      }
    }, 25_000);

    req.on?.('close', () => {
      clearInterval(keepalive);
      liveEventClients.delete(res);
    });
  });

  // Public Developer API Interest Capture
  app.post('/api/public/api-interest', (req, res) => {
    try {
      const entry = siteConfigStore.addApiInterest(req.body || {});
      res.status(201).json({ ok: true, id: entry.id, message: 'API access request received.' });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  // ---- Admin-Only Control Routes ----

  app.get('/api/admin/site-config', adminGuard, (_req, res) => {
    res.json({ ok: true, success: true, config: siteConfigStore.getSiteConfig(), liveVisitors: liveEventClients.size });
  });

  app.get('/api/admin/popups', adminGuard, (_req, res) => {
    const cfg = siteConfigStore.getSiteConfig();
    res.json({ ok: true, success: true, popups: cfg.popups, liveVisitors: liveEventClients.size });
  });

  app.post('/api/admin/popups', adminGuard, (req, res) => {
    if (Array.isArray(req.body?.popups)) {
      siteConfigStore.resetPopups();
      for (const p of req.body.popups) siteConfigStore.upsertPopup(p);
      broadcastLiveEvent('site_config_updated', { reason: 'popups_saved', ts: Date.now() });
    }
    res.json({ ok: true, success: true, popups: siteConfigStore.getSiteConfig().popups });
  });

  app.post('/api/admin/popups/custom', adminGuard, (req, res) => {
    const popup = siteConfigStore.upsertPopup(req.body || {});
    broadcastLiveEvent('site_config_updated', { reason: 'popup_upserted', id: popup.id, ts: Date.now() });
    res.json({ ok: true, success: true, popup });
  });

  app.put('/api/admin/popups/custom/:id', adminGuard, (req, res) => {
    const popup = siteConfigStore.upsertPopup({ ...(req.body || {}), id: req.params.id });
    broadcastLiveEvent('site_config_updated', { reason: 'popup_updated', id: popup.id, ts: Date.now() });
    res.json({ ok: true, success: true, popup });
  });

  app.delete('/api/admin/popups/custom/:id', adminGuard, (req, res) => {
    const deleted = siteConfigStore.deletePopup(req.params.id);
    broadcastLiveEvent('site_config_updated', { reason: 'popup_deleted', id: req.params.id, ts: Date.now() });
    res.json({ ok: true, success: true, deleted });
  });

  app.post('/api/admin/popups/reset', adminGuard, (_req, res) => {
    siteConfigStore.resetPopups();
    broadcastLiveEvent('site_config_updated', { reason: 'popups_reset', ts: Date.now() });
    res.json({ ok: true, success: true });
  });

  app.post('/api/admin/popups/push-now', adminGuard, (req, res) => {
    const b = req.body || {};
    if (!String(b.title || '').trim()) {
      return res.status(400).json({ ok: false, error: 'Popup title is required for immediate push.' });
    }
    const popup = {
      ...siteConfigStore.sanitizePopup({ ...b, enabled: true, trigger: 'immediate', frequency: 'always' }),
      id: `push_${Date.now().toString(36)}`,
      immediate: true
    };
    const deliveredTo = broadcastLiveEvent('immediate_popup', popup);
    res.json({ ok: true, success: true, deliveredTo, popup });
  });

  app.put('/api/admin/pricing', adminGuard, (req, res) => {
    const pricing = siteConfigStore.updatePricing(req.body || {});
    broadcastLiveEvent('site_config_updated', { reason: 'pricing_updated', ts: Date.now() });
    res.json({ ok: true, success: true, pricing });
  });

  app.post('/api/admin/promos', adminGuard, (req, res) => {
    const promo = siteConfigStore.upsertPromoCode(req.body || {});
    broadcastLiveEvent('site_config_updated', { reason: 'promo_updated', ts: Date.now() });
    res.status(201).json({ ok: true, success: true, promo, promoCodes: siteConfigStore.getSiteConfig().pricing?.promoCodes || [] });
  });

  app.delete('/api/admin/promos/:id', adminGuard, (req, res) => {
    const deleted = siteConfigStore.deletePromoCode(req.params.id);
    broadcastLiveEvent('site_config_updated', { reason: 'promo_deleted', ts: Date.now() });
    res.json({ ok: true, success: true, deleted, promoCodes: siteConfigStore.getSiteConfig().pricing?.promoCodes || [] });
  });

  app.put('/api/admin/extensions', adminGuard, (req, res) => {
    const extensions = siteConfigStore.updateExtensions(req.body || {});
    broadcastLiveEvent('site_config_updated', { reason: 'extensions_updated', ts: Date.now() });
    res.json({ ok: true, success: true, extensions });
  });

  app.get('/api/admin/api-program', adminGuard, (_req, res) => {
    res.json({ ok: true, success: true, apiProgram: siteConfigStore.getSiteConfig().apiProgram });
  });

  app.post('/api/admin/api-interest/:id/approve', adminGuard, (req, res) => {
    try {
      const out = siteConfigStore.approveApiInterest({
        requestId: req.params.id,
        apiPlanId: req.body?.apiPlanId,
        rateLimitPerMin: req.body?.rateLimitPerMin,
        editionScope: req.body?.editionScope
      });
      res.json({ ok: true, success: true, ...out });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/admin/api-interest/:id/reject', adminGuard, (req, res) => {
    const updated = siteConfigStore.rejectApiInterest(req.params.id);
    if (!updated) return res.status(404).json({ ok: false, error: 'Developer API request not found.' });
    res.json({ ok: true, success: true });
  });

  app.delete('/api/admin/api-keys/:id', adminGuard, (req, res) => {
    const revoked = siteConfigStore.revokeApiKey(req.params.id);
    res.json({ ok: true, success: true, revoked });
  });

  // ---- Workspace Self-Serve API Keys (Client & Master Authenticated Users) ----

  app.get('/api/workspace/api-interest', (req, res) => {
    if (!req.user?.id && !req.user?.uid && !req.user?.email) {
      return res.status(401).json({ ok: false, error: 'Sign in to check API access requests.' });
    }
    res.json({ ok: true, requests: siteConfigStore.listWorkspaceApiInterests(req.user.email) });
  });

  app.post('/api/workspace/api-interest/:id/claim', (req, res) => {
    if (!req.user?.id && !req.user?.uid && !req.user?.email) {
      return res.status(401).json({ ok: false, error: 'Sign in with the email used for the API request.' });
    }
    try {
      const issued = siteConfigStore.claimApprovedApiInterest({
        requestId: req.params.id,
        ownerEmail: req.user.email,
        ownerUserId: req.user.id || req.user.uid || ''
      });
      res.status(201).json({ ok: true, rawKey: issued.rawKey, record: issued.record });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/workspace/api-keys', (req, res) => {
    if (!req.user?.id && !req.user?.uid && !req.user?.email) {
      return res.status(401).json({ ok: false, error: 'Sign in required to view workspace API keys.' });
    }
    const uid = req.user.id || req.user.uid || '';
    const email = req.user.email || '';
    const keys = siteConfigStore.listWorkspaceApiKeys(uid, email);
    res.json({ ok: true, keys });
  });

  app.post('/api/workspace/api-keys', (req, res) => {
    if (!req.user?.id && !req.user?.uid && !req.user?.email) {
      return res.status(401).json({ ok: false, error: 'Sign in required to create a workspace API key.' });
    }
    const uid = req.user.id || req.user.uid || '';
    const email = req.user.email || '';
    const b = req.body || {};
    const plan = String(req.user.plan || 'starter').toLowerCase();
    const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
    const existingSelfKeys = siteConfigStore.listWorkspaceApiKeys(uid, email).filter((k) => k.createdBy === 'self');
    const priorSelfScrapes = existingSelfKeys.reduce((sum, k) => sum + Number(k.scrapesUsed || 0), 0);

    let apiTier = 'sandbox';
    let quotaTotal = 2;
    let maxRate = 30;
    if (isAdmin || plan === 'premium_server' || plan === 'api_enterprise') {
      apiTier = isAdmin ? 'admin' : 'enterprise';
      quotaTotal = isAdmin ? null : 620;
      maxRate = 240;
    } else if (plan === 'enterprise' || plan === 'api_scale') {
      apiTier = 'scale';
      quotaTotal = 150;
      maxRate = 120;
    } else if (plan === 'api_builder') {
      apiTier = 'builder';
      quotaTotal = 50;
      maxRate = 60;
    } else if (plan === 'pro' || plan === 'professional') {
      apiTier = 'pro';
      quotaTotal = 10;
      maxRate = 60;
    }

    const scrapeCredits = quotaTotal === null ? null : Math.max(0, quotaTotal - priorSelfScrapes);
    if (scrapeCredits === 0 && !isAdmin) {
      return res.status(402).json({
        ok: false,
        code: 'api_credits_exhausted',
        error: 'Your workspace sandbox API credits (2 test scrapes) are already used. Upgrade to an API Builder / Scale plan or Pay-As-You-Go API Pack at /pricing?tab=api.'
      });
    }

    const created = siteConfigStore.createApiKey({
      label: String(b.label || 'Workspace Key').trim(),
      ownerEmail: email,
      ownerUserId: uid,
      editionScope: b.editionScope || 'both',
      createdBy: 'self',
      apiTier,
      scrapeCredits,
      rateLimitPerMin: Math.min(maxRate, Math.max(5, Number(b.rateLimitPerMin) || 30))
    });
    res.status(201).json({ ok: true, ...created });
  });

  app.delete('/api/workspace/api-keys/:id', (req, res) => {
    if (!req.user?.id && !req.user?.uid && !req.user?.email) {
      return res.status(401).json({ ok: false, error: 'Sign in required.' });
    }
    const uid = req.user.id || req.user.uid || '';
    const email = req.user.email || '';
    const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';
    const out = siteConfigStore.revokeWorkspaceApiKey(req.params.id, uid, email, isAdmin);
    res.status(out.statusCode || 200).json(out);
  });
}

module.exports = { registerSiteConfigRoutes, broadcastLiveEvent, liveEventClients };
