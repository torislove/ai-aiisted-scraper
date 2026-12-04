'use strict';

/**
 * server/src/routes/folderRoutes.js
 * REST endpoints for Automatic Hierarchical Scraped Folders & Scoped Exports.
 */

const folderStore = require('../folderStore');
const store = require('../store');
const sse = require('../sse');
const searchUsage = require('../services/searchUsage');
const crmService = require('../services/crmService');
const { startMasterSweep } = require('../master/masterOrchestrator');
const { pushBatchesDirect } = require('../services/adminVaultSync');
const { safeContentDispositionFilename } = require('../middleware/security');

function viewerId(req) {
  return req.user?.id || req.user?.uid || null;
}

function canAccess(req, folder) {
  return folderStore.canAccessFolder(folder, viewerId(req), req.user?.role === 'admin' || req.user?.role === 'superadmin');
}

function registerFolderRoutes(app, orchestrator) {
  // List auto-saved Root Folders scoped strictly to requester workspace (legacy/unowned folders stay Admin-only)
  app.get('/api/folders', (req, res) => {
    const uid = viewerId(req);
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    if (!uid && !isAdmin) return res.json({ ok: true, folders: [] });
    const folders = folderStore.listFolders(uid, isAdmin);
    res.json({ ok: true, folders });
  });

  // Get leads + filtered Sub-Categories / Sub-Locations / Segments / Runs for a Root Folder
  app.get('/api/folders/:id/leads', (req, res) => {
    const detail = folderStore.getFolderDetail(req.params.id, {
      subcategory: String(req.query.subcategory || ''),
      sublocation: String(req.query.zone || req.query.sublocation || ''),
      segment: String(req.query.segment || ''),
      runSessionId: String(req.query.runSessionId || '')
    });
    if (!detail) return res.status(404).json({ ok: false, error: 'Folder not found' });
    if (!canAccess(req, detail.folder)) return res.status(403).json({ ok: false, error: 'This folder belongs to another workspace.' });
    res.json({ ok: true, ...detail });
  });

  // Scoped CSV export (whole folder OR specific sub-category / ward / segment / run)
  app.get('/api/folders/:id/export', (req, res) => {
    const subcat = String(req.query.subcategory || '');
    const subloc = String(req.query.zone || req.query.sublocation || '');
    const segment = String(req.query.segment || '');
    const runSessionId = String(req.query.runSessionId || '');
    const detail = folderStore.getFolderDetail(req.params.id, {
      subcategory: subcat,
      sublocation: subloc,
      segment,
      runSessionId
    });
    if (!detail) return res.status(404).json({ ok: false, error: 'Folder not found' });
    if (!canAccess(req, detail.folder)) return res.status(403).json({ ok: false, error: 'This folder belongs to another workspace.' });

    const csv = store.buildCsvForLeads(detail.leads);
    const parts = [detail.folder.query, detail.folder.city, subcat, subloc, segment].filter(Boolean);
    const slug = safeContentDispositionFilename(parts.map((p) => folderStore.slugKey(p)).filter(Boolean).join('_') || 'leads', 'leads');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}_leads.csv"`);
    res.send('\ufeff' + csv);
  });

  // Resume a paused/interrupted/stopped folder from its uncompleted zones into the SAME folder (0 extra scrape credits)
  app.post('/api/folders/:id/resume', async (req, res) => {
    let reservation = null;
    const uid = req.user?.id || req.user?.uid || '';
    let resumeKey = '';
    try {
      const detail = folderStore.getFolderDetail(req.params.id);
      if (!detail?.folder) return res.status(404).json({ ok: false, error: 'Folder not found' });
      if (!canAccess(req, detail.folder)) return res.status(403).json({ ok: false, error: 'This folder belongs to another workspace.' });
      const f = detail.folder;
      const lastRunSid = Array.isArray(f.sessionIds) && f.sessionIds.length ? f.sessionIds[f.sessionIds.length - 1] : undefined;
      const liveSession = lastRunSid ? orchestrator.getActiveSession(lastRunSid) : null;
      if (liveSession && liveSession.status === 'running') {
        return res.json({
          ok: true,
          sessionId: liveSession.id,
          folderId: f.id,
          isMaster: Boolean(f.isMaster),
          status: 'running',
          query: f.query,
          cityName: f.city,
          country: f.country,
          totalZones: liveSession.totalSteps || f.totalZones || 1,
          completedZones: liveSession.completedSteps || f.completedZones || 0,
          existingLeadsCount: detail.leads?.length || 0,
          duplicate: true
        });
      }
      if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin' && !req.user.isLocalDev && uid) {
        const runningForUser = orchestrator.findActiveSessionForUser?.(uid);
        if (runningForUser && runningForUser.id !== lastRunSid) {
          return res.status(409).json({
            ok: false,
            error: `Only one active scrape per account is allowed at a time ("${runningForUser.query} · ${runningForUser.location}" is still running). Stop or finish it first.`,
            reason: 'active_scrape_in_progress',
            activeSessionId: runningForUser.id,
            folderId: runningForUser.folderId || ''
          });
        }
      }
      const nextZone = folderStore.firstUncompletedZoneIndex(f);
      resumeKey = `${f.isMaster ? 'master' : 'client'}-resume:${f.id}:${nextZone}`;
      if (req.user) {
        reservation = searchUsage.reserveResume(req.user, {
          edition: f.isMaster ? 'master' : 'client',
          idempotencyKey: resumeKey,
          sourceSessionId: lastRunSid || f.id,
          sourceFolder: f,
          isSessionLive: false
        });
        resumeKey = reservation.idempotencyKey || resumeKey;
      }
      const limits = reservation?.limits || {};
      const payload = {
        query: f.query,
        location: f.city,
        country: f.country,
        subcategories: f.subcategoriesPlanned?.length ? f.subcategoriesPlanned : undefined,
        zoneMode: f.zoneMode || undefined,
        startZoneIndex: nextZone,
        resumeFolderId: f.id,
        resumeSessionId: lastRunSid,
        ownerUserId: viewerId(req) || 'default',
        maxLeads: Number.isFinite(Number(limits.maxLeads)) ? Number(limits.maxLeads) : 0,
        maxStateDistricts: Number.isFinite(Number(limits.maxStateDistricts)) ? Number(limits.maxStateDistricts) : undefined
      };
      const result = f.isMaster
        ? await startMasterSweep(payload)
        : await orchestrator.startSweep(payload);
      if (reservation) {
        const accepted = searchUsage.complete(uid, resumeKey, result);
        if (lastRunSid) searchUsage.linkSession(uid, resumeKey, lastRunSid);
        if (accepted?.sessionId) searchUsage.linkSession(uid, resumeKey, accepted.sessionId);
      }
      res.json({ ...result, existingLeads: detail.leads || [], existingLeadsCount: (detail.leads || []).length });
    } catch (err) {
      if (reservation && !reservation.duplicate) searchUsage.release(uid, resumeKey);
      res.status(err.statusCode || 500).json({ ok: false, error: err.message });
    }
  });

  // Delete a Root Folder, abort any active sweep session, and hide its stored leads from Cockpit
  app.delete('/api/folders/:id', (req, res) => {
    const detail = folderStore.getFolderDetail(req.params.id);
    if (!detail) return res.status(404).json({ ok: false, error: 'Folder not found' });
    if (!canAccess(req, detail.folder)) return res.status(403).json({ ok: false, error: 'This folder belongs to another workspace.' });
    const meta = folderStore.deleteFolder(req.params.id);
    if (meta && Array.isArray(meta.sessionIds)) {
      for (const sid of meta.sessionIds) {
        try { orchestrator?.stopSweep?.(sid, { ownerUserId: req.user?.id || req.user?.uid, isAdmin: req.user?.role === 'admin' || req.user?.role === 'superadmin' }); } catch (_) {}
        orchestrator?.activeSessions?.delete(sid);
      }
    }
    res.json({ ok: true, deleted: Boolean(meta), folder: meta });
  });

  // Compatibility endpoint for getSessionVault(sessionId)
  // Reserved sub-paths (list/export/...) are registered later on the app and must
  // fall through, otherwise '/api/sessions/list' is captured as id="list".
  app.get('/api/sessions/:id', (req, res, next) => {
    const sid = req.params.id;
    if (sid === 'list' || sid === 'export') return next();
    const detail = folderStore.getFolderDetail(sid);
    if (detail) {
      if (!canAccess(req, detail.folder)) return res.status(403).json({ ok: false, error: 'This session belongs to another workspace.' });
      return res.json({
        ok: true,
        session: {
          ...detail.folder,
          vendors: detail.leads
        }
      });
    }
    const vendors = store.getVendorsBySession(sid);
    const uid = req.user?.id || req.user?.uid;
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    if (!isAdmin && vendors.some((l) => String(l.ownerUserId || '') !== String(uid || ''))) {
      return res.status(403).json({ ok: false, error: 'This session belongs to another workspace.' });
    }
    res.json({ ok: true, session: { id: sid, vendors } });
  });

  // Admin: Sync all existing server folders & leads into the permanent Admin Vault
  app.post('/api/admin/vault/sync-all', (req, res) => {
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    if (!isAdmin) return res.status(403).json({ ok: false, error: 'Admin access required.' });
    const folders = folderStore.listFolders('admin', true);
    let totalLeadsSynced = 0;
    for (const f of folders) {
      const detail = folderStore.getFolderDetail(f.id);
      const leads = Array.isArray(detail?.leads) ? detail.leads : [];
      totalLeadsSynced += leads.length;
      if (leads.length > 0 && typeof orchestrator?.vaultSync?.enqueueExisting === 'function') {
        try { orchestrator.vaultSync.enqueueExisting(leads); } catch (_) {}
      }
    }
    if (typeof store.enqueueAllLeadsToVaultSync === 'function') {
      try { store.enqueueAllLeadsToVaultSync(); } catch (_) {}
    }
    if (typeof store.flushAdminVaultSync === 'function') {
      store.flushAdminVaultSync().catch(() => {});
    }
    res.json({ ok: true, totalFolders: folders.length, totalLeadsSynced, syncStatus: store.getAdminVaultSyncStatus?.() || null });
  });

  // Admin: On-demand cache-free streaming push directly from local store/SQLite to remote server & Admin Vault
  app.post('/api/admin/vault/push-remote', async (req, res) => {
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    if (!isAdmin) return res.status(403).json({ ok: false, error: 'Admin access required.' });
    const targetUrl = String(req.body?.targetUrl || process.env.ADMIN_VAULT_SYNC_URL || '').trim();
    const masterKey = String(req.body?.masterKey || process.env.MASTER_KEY || '').trim();
    const bearerToken = String(req.body?.token || '').trim();
    const batchSize = Math.max(10, Math.min(100, Number(req.body?.batchSize) || 50));
    if (!targetUrl || (!masterKey && !bearerToken)) {
      return res.status(400).json({ ok: false, error: 'targetUrl and either masterKey or token are required.' });
    }
    try {
      const result = await pushBatchesDirect({
        batchesIterable: store.iterateAllVendorsBatched(batchSize),
        syncUrl: targetUrl,
        masterKey,
        bearerToken,
        originId: process.env.SANDBOX_USER_ID || 'default'
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  // Admin: Push leads from any Vault folder organically into an active session, saved CRM, or custom webhook
  app.post('/api/admin/folders/:id/push', async (req, res) => {
    try {
      const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
      if (!isAdmin) return res.status(403).json({ ok: false, error: 'Admin access required.' });
      const detail = folderStore.getFolderDetail(req.params.id);
      if (!detail) return res.status(404).json({ ok: false, error: 'Folder not found.' });
      const leads = Array.isArray(detail.leads) ? detail.leads : [];
      if (leads.length === 0) return res.status(400).json({ ok: false, error: 'No leads in this folder to push.' });

      const body = req.body || {};
      const targetType = String(body.targetType || (body.targetSessionId ? 'session' : (body.connectionId ? 'crm' : 'webhook'))).toLowerCase();

      if (targetType === 'session') {
        const targetSessionId = String(body.targetSessionId || '').trim();
        if (!targetSessionId) return res.status(400).json({ ok: false, error: 'targetSessionId is required.' });
        const organic = body.organic !== false;
        const batchSize = Math.max(5, Math.min(50, Number(body.batchSize || 20)));
        const intervalMs = Math.max(50, Math.min(1000, Number(body.intervalMs || 250)));

        const deliverAll = async () => {
          let delivered = 0;
          for (let i = 0; i < leads.length; i += batchSize) {
            const chunk = leads.slice(i, i + batchSize);
            for (const lead of chunk) {
              const cloned = { ...lead, sessionId: targetSessionId, organicAdminPush: true, userHidden: false };
              const saved = store.saveVendor(cloned, targetSessionId);
              const out = (saved && saved.lead) ? saved.lead : cloned;
              sse.broadcastVendor(out, targetSessionId, { isMaster: Boolean(detail.folder?.isMaster), ownerUserId: out.ownerUserId || 'default' });
              delivered += 1;
            }
            if (organic && i + batchSize < leads.length) {
              await new Promise((r) => setTimeout(r, intervalMs));
            }
          }
          return delivered;
        };

        if (organic && leads.length > batchSize) {
          deliverAll().catch(() => {});
          return res.json({ ok: true, targetType: 'session', targetSessionId, totalRequested: leads.length, delivered: Math.min(batchSize, leads.length), streaming: true });
        }
        const delivered = await deliverAll();
        return res.json({ ok: true, targetType: 'session', targetSessionId, totalRequested: leads.length, delivered, streaming: false });
      }

      if (targetType === 'crm') {
        const connectionId = String(body.connectionId || '').trim();
        if (!connectionId) return res.status(400).json({ ok: false, error: 'connectionId is required.' });
        const result = await crmService.pushLeads({
          connectionId,
          ownerUserId: req.user?.id || req.user?.uid || 'admin',
          isAdmin: true,
          leads,
          meta: { query: detail.folder?.query, city: detail.folder?.city, country: detail.folder?.country, source: 'admin_vault_push' }
        });
        return res.json({ ok: true, targetType: 'crm', ...result });
      }

      const webhookUrl = String(body.webhookUrl || '').trim();
      if (!webhookUrl) return res.status(400).json({ ok: false, error: 'webhookUrl is required.' });
      const safeWebhookUrl = crmService.validateOutboundEndpoint(webhookUrl);
      const t0 = Date.now();
      const resp = await fetch(safeWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'Scraper.co.in Admin Vault',
          folderId: detail.folder?.id,
          title: detail.folder?.title,
          query: detail.folder?.query,
          city: detail.folder?.city,
          country: detail.folder?.country,
          totalLeads: leads.length,
          leads
        })
      });
      const latencyMs = Date.now() - t0;
      if (!resp.ok) return res.status(502).json({ ok: false, error: `Webhook returned HTTP ${resp.status}`, httpStatus: resp.status, latencyMs });
      return res.json({ ok: true, targetType: 'webhook', totalRequested: leads.length, delivered: leads.length, httpStatus: resp.status, latencyMs });
    } catch (err) {
      res.status(err.statusCode || 500).json({ ok: false, error: err.message });
    }
  });
}

module.exports = { registerFolderRoutes };
