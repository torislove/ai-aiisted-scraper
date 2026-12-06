'use strict';

/**
 * server/src/routes/shareRoutes.js
 * REST + Public endpoints for Custom-Domain Branded Contact & CSV/vCard Sharing.
 */

const shareStore = require('../services/shareStore');
const folderStore = require('../folderStore');
const store = require('../store');
const { safeContentDispositionFilename } = require('../middleware/security');

function uid(req) {
  return req.user?.id || req.user?.uid || '';
}

function clientIpOf(req) {
  const fwd = String(req.get?.('x-forwarded-for') || '').split(',')[0].trim();
  return fwd || req.ip || 'local';
}

function requireShareOwner(req, res) {
  const userId = uid(req);
  if (!userId) {
    res.status(401).json({ ok: false, error: 'Sign in required to manage shares.' });
    return '';
  }
  return userId;
}

function isAdmin(req) {
  return req.user?.role === 'admin' || req.user?.role === 'superadmin';
}

function requestOrigin(req) {
  const host = req.get('x-forwarded-host') || req.get('host') || '';
  if (!host) return '';
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  return `${proto}://${host}`;
}

function registerShareRoutes(app, { requireAuth } = {}) {
  app.get('/api/shares/domain', (req, res) => {
    const owner = requireShareOwner(req, res);
    if (!owner) return;
    const domain = shareStore.getShareDomain(owner);
    res.json({ ok: true, customDomain: domain, fallbackOrigin: requestOrigin(req) });
  });

  app.patch('/api/shares/domain', (req, res) => {
    const owner = requireShareOwner(req, res);
    if (!owner) return;
    try {
      const out = shareStore.setShareDomain(owner, req.body?.customDomain ?? req.body?.domain ?? '');
      res.json(out);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/shares', (req, res) => {
    const owner = requireShareOwner(req, res);
    if (!owner) return;
    const shares = shareStore.listShares(owner, isAdmin(req), requestOrigin(req));
    res.json({ ok: true, customDomain: shareStore.getShareDomain(owner), shares });
  });

  app.post('/api/shares', (req, res) => {
    const owner = requireShareOwner(req, res);
    if (!owner) return;
    try {
      const b = req.body || {};
      if (b.folderId && !folderStore.canAccessFolderById(b.folderId, owner, isAdmin(req))) {
        return res.status(404).json({ ok: false, error: 'Saved folder not found.' });
      }
      const created = shareStore.createShare({
        ownerUserId: owner,
        title: b.title,
        query: b.query,
        city: b.city,
        country: b.country,
        folderId: b.folderId,
        sessionId: b.sessionId,
        leadIds: b.leadIds,
        leads: b.leads,
        customDomain: b.customDomain,
        slug: b.slug,
        publishToDirectory: Boolean(b.publishToDirectory),
        publisherName: b.publisherName,
        publisherNote: b.publisherNote,
        allowCsv: b.allowCsv !== false,
        allowVcf: b.allowVcf !== false,
        expiresInHours: b.expiresInHours,
        maxViews: b.maxViews,
        maxDownloads: b.maxDownloads,
        passcode: b.passcode,
        recipientEmails: b.recipientEmails,
        fallbackOrigin: requestOrigin(req),
        store,
        folderStore
      });
      res.status(201).json({ ok: true, share: created });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/shares/:token', (req, res) => {
    const owner = requireShareOwner(req, res);
    if (!owner) return;
    const out = shareStore.revokeShare(req.params.token, owner, isAdmin(req));
    res.status(out.statusCode || 200).json(out);
  });

  app.get('/api/public/directory', (req, res) => {
    const q = String(req.query?.q || '').trim();
    const limit = Number(req.query?.limit) || 100;
    const directories = shareStore.listPublicDirectory({ q, limit, fallbackOrigin: requestOrigin(req) });
    return res.json({
      ok: true,
      portalOrigin: shareStore.PUBLIC_CONTACTS_ORIGIN,
      platform: 'Scraper',
      platformUrl: 'https://scraper.co.in',
      directories
    });
  });

  const sendSharePayload = (req, res, pass) => {
    const resolved = shareStore.resolvePublicShare(req.params.token, {
      passcode: pass,
      clientIp: clientIpOf(req),
      viewerUserId: uid(req), viewerEmail: req.user?.email, isAdmin: isAdmin(req),
      isDownload: false,
      store,
      folderStore
    });
    if (!resolved.ok) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(resolved.statusCode || 404).json({
        ok: false,
        requiresPasscode: Boolean(resolved.requiresPasscode),
        error: resolved.error
      });
    }
    shareStore.recordShareHit(req.params.token, 'view');
    const origin = requestOrigin(req);
    const enc = encodeURIComponent(resolved.record.token);
    const base = shareStore.normalizeOriginUrl(resolved.record.customDomain || origin) || origin;
    const slugSeg = resolved.record.slug ? `/l/${encodeURIComponent(resolved.record.slug)}` : `/s/${enc}`;
    const contactsBase = shareStore.normalizeOriginUrl(resolved.record.customDomain || shareStore.PUBLIC_CONTACTS_ORIGIN) || shareStore.PUBLIC_CONTACTS_ORIGIN;
    const exportToken = resolved.record.hasPasscode ? shareStore.createExportToken(resolved.record.token, 900) : '';
    const etParam = exportToken ? `&et=${encodeURIComponent(exportToken)}` : '';

    if (!resolved.record.publishToDirectory || resolved.record.hasPasscode) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'no-store, private');
    }
    return res.json({
      ok: true,
      exportToken,
      share: {
        token: resolved.record.token,
        slug: resolved.record.slug || '',
        title: resolved.record.title,
        query: resolved.record.query,
        city: resolved.record.city,
        country: resolved.record.country,
        leadCount: resolved.leads.length,
        phoneCount: resolved.leads.filter((l) => l.phone || l.mobilePhone || l.landlinePhone).length,
        allowCsv: resolved.record.allowCsv,
        allowVcf: resolved.record.allowVcf,
        hasPasscode: Boolean(resolved.record.hasPasscode),
        customDomain: resolved.record.customDomain || '',
        publishToDirectory: Boolean(resolved.record.publishToDirectory),
        publisherName: resolved.record.publisherName || '',
        publisherNote: resolved.record.publisherNote || '',
        webpageUrl: `${base}${slugSeg}`,
        contactsUrl: `${contactsBase}${slugSeg}`,
        googleSheetsUrl: `${base}/s/${enc}?auto=sheets`,
        createdAt: resolved.record.createdAt,
        expiresAt: resolved.record.expiresAt,
        maxDownloads: resolved.record.maxDownloads || 0,
        csvUrl: `${base}/api/public/shares/${enc}/export?format=csv${etParam}`,
        vcfUrl: `${base}/api/public/shares/${enc}/export?format=vcf${etParam}`
      },
      leads: resolved.leads
    });
  };

  app.get('/api/public/shares/:token', requireAuth, (req, res) => {
    const pass = String(req.get('x-share-passcode') || '').trim();
    return sendSharePayload(req, res, pass);
  });

  app.post('/api/public/shares/:token/unlock', requireAuth, (req, res) => {
    const pass = String(req.body?.passcode || req.get('x-share-passcode') || '').trim();
    return sendSharePayload(req, res, pass);
  });

  app.get('/api/public/shares/:token/export', requireAuth, (req, res) => {
    const exportToken = String(req.query?.et || '').trim();
    const pass = String(req.get('x-share-passcode') || '').trim();
    const format = String(req.query?.format || 'csv').toLowerCase();
    if (!['csv', 'vcf', 'json'].includes(format)) {
      return res.status(400).json({ ok: false, error: 'Choose CSV, vCard, or JSON.' });
    }
    const resolved = shareStore.resolvePublicShare(req.params.token, {
      passcode: pass,
      exportToken,
      clientIp: clientIpOf(req),
      viewerUserId: uid(req), viewerEmail: req.user?.email, isAdmin: isAdmin(req),
      isDownload: true,
      store,
      folderStore
    });
    if (!resolved.ok) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return res.status(resolved.statusCode || 404).json({ ok: false, error: resolved.error });
    }
    if ((format === 'csv' || format === 'json') && !resolved.record.allowCsv) {
      return res.status(403).json({ ok: false, error: 'Data export is disabled for this share link.' });
    }
    if (format === 'vcf' && !resolved.record.allowVcf) {
      return res.status(403).json({ ok: false, error: 'vCard download is disabled for this share link.' });
    }
    shareStore.recordShareHit(req.params.token, 'download');
    const slug = safeContentDispositionFilename(
      `${resolved.record.query || 'leads'}_${resolved.record.city || resolved.record.country || 'shared'}`.replace(/\s+/g, '_'),
      'shared_leads'
    );
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (format === 'json') {
      return res.json({ ok: true, platform: 'Scraper', platformUrl: 'https://scraper.co.in', count: resolved.leads.length, leads: resolved.leads });
    }
    if (format === 'vcf') {
      const vcf = shareStore.buildVcfFromLeads(resolved.leads);
      res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.vcf"`);
      return res.send(vcf);
    }
    const csv = shareStore.safeCsvExport(store.buildCsvForLeads(resolved.leads));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.csv"`);
    return res.send('\ufeff' + csv);
  });
}

module.exports = { registerShareRoutes };
