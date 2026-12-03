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
  return req.user?.id || req.user?.uid || 'default';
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

function registerShareRoutes(app) {
  app.get('/api/shares/domain', (req, res) => {
    const domain = shareStore.getShareDomain(uid(req));
    res.json({ ok: true, customDomain: domain, fallbackOrigin: requestOrigin(req) });
  });

  app.patch('/api/shares/domain', (req, res) => {
    try {
      const out = shareStore.setShareDomain(uid(req), req.body?.customDomain ?? req.body?.domain ?? '');
      res.json(out);
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/shares', (req, res) => {
    const shares = shareStore.listShares(uid(req), isAdmin(req), requestOrigin(req));
    res.json({ ok: true, customDomain: shareStore.getShareDomain(uid(req)), shares });
  });

  app.post('/api/shares', (req, res) => {
    try {
      const b = req.body || {};
      const created = shareStore.createShare({
        ownerUserId: uid(req),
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
        passcode: b.passcode,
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
    const out = shareStore.revokeShare(req.params.token, uid(req), isAdmin(req));
    res.status(out.statusCode || 200).json(out);
  });

  app.get('/api/public/directory', (req, res) => {
    const q = String(req.query?.q || '').trim();
    const limit = Number(req.query?.limit) || 100;
    const directories = shareStore.listPublicDirectory({ q, limit, fallbackOrigin: requestOrigin(req) });
    return res.json({
      ok: true,
      portalOrigin: shareStore.PUBLIC_CONTACTS_ORIGIN,
      platform: 'Scraper.co.in',
      platformUrl: 'https://scraper.co.in',
      directories
    });
  });

  app.get('/api/public/shares/:token', (req, res) => {
    const pass = String(req.query?.passcode || req.get('x-share-passcode') || '').trim();
    const resolved = shareStore.resolvePublicShare(req.params.token, { passcode: pass, store, folderStore });
    if (!resolved.ok) {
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
    return res.json({
      ok: true,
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
        customDomain: resolved.record.customDomain || '',
        publishToDirectory: Boolean(resolved.record.publishToDirectory),
        publisherName: resolved.record.publisherName || '',
        publisherNote: resolved.record.publisherNote || '',
        webpageUrl: `${base}${slugSeg}`,
        contactsUrl: `${contactsBase}${slugSeg}`,
        googleSheetsUrl: `${base}/s/${enc}?auto=sheets`,
        createdAt: resolved.record.createdAt,
        expiresAt: resolved.record.expiresAt,
        csvUrl: `${base}/api/public/shares/${enc}/export?format=csv${pass ? `&passcode=${encodeURIComponent(pass)}` : ''}`,
        vcfUrl: `${base}/api/public/shares/${enc}/export?format=vcf${pass ? `&passcode=${encodeURIComponent(pass)}` : ''}`
      },
      leads: resolved.leads
    });
  });

  app.get('/api/public/shares/:token/export', (req, res) => {
    const pass = String(req.query?.passcode || req.get('x-share-passcode') || '').trim();
    const format = String(req.query?.format || 'csv').toLowerCase();
    const resolved = shareStore.resolvePublicShare(req.params.token, { passcode: pass, store, folderStore });
    if (!resolved.ok) {
      return res.status(resolved.statusCode || 404).json({ ok: false, error: resolved.error });
    }
    if (format === 'csv' && !resolved.record.allowCsv) {
      return res.status(403).json({ ok: false, error: 'CSV download is disabled for this share link.' });
    }
    if (format === 'vcf' && !resolved.record.allowVcf) {
      return res.status(403).json({ ok: false, error: 'vCard download is disabled for this share link.' });
    }
    shareStore.recordShareHit(req.params.token, 'download');
    const slug = safeContentDispositionFilename(
      `${resolved.record.query || 'leads'}_${resolved.record.city || resolved.record.country || 'shared'}`.replace(/\s+/g, '_'),
      'shared_leads'
    );
    if (format === 'json') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.json({ ok: true, platform: 'Scraper.co.in', platformUrl: 'https://scraper.co.in', count: resolved.leads.length, leads: resolved.leads });
    }
    if (format === 'vcf') {
      const vcf = shareStore.buildVcfFromLeads(resolved.leads);
      res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.vcf"`);
      return res.send(vcf);
    }
    const csv = store.buildCsvForLeads(resolved.leads);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.csv"`);
    return res.send('\ufeff' + csv);
  });
}

module.exports = { registerShareRoutes };
