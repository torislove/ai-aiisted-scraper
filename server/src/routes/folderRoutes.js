'use strict';

/**
 * server/src/routes/folderRoutes.js
 * REST endpoints for Automatic Hierarchical Scraped Folders & Scoped Exports.
 */

const folderStore = require('../folderStore');
const store = require('../store');
const { startMasterSweep } = require('../master/masterOrchestrator');
const { safeContentDispositionFilename } = require('../middleware/security');

function viewerId(req) {
  return req.user?.id || req.user?.uid || (process.env.NODE_ENV !== 'production' ? 'default' : null);
}

function canAccess(req, folder) {
  return folderStore.canAccessFolder(folder, viewerId(req), req.user?.role === 'admin' || req.user?.role === 'superadmin');
}

function registerFolderRoutes(app, orchestrator) {
  // List auto-saved Root Folders scoped cleanly to requester workspace (admin sees all non-archived unless using /api/admin/folders/all)
  app.get('/api/folders', (req, res) => {
    const uid = req.user?.id || req.user?.uid || 'default';
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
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

  // Resume a paused/stopped folder from the next remaining ward into the SAME folder
  app.post('/api/folders/:id/resume', async (req, res) => {
    try {
      const detail = folderStore.getFolderDetail(req.params.id);
      if (!detail) return res.status(404).json({ ok: false, error: 'Folder not found' });
      if (!canAccess(req, detail.folder)) return res.status(403).json({ ok: false, error: 'This folder belongs to another workspace.' });
      const f = detail.folder;
      const nextZone = Math.min(Math.max(0, f.completedZones || 0), Math.max(0, (f.totalZones || 1) - 1));
      const payload = {
        query: f.query,
        location: f.city,
        country: f.country,
        subcategories: f.subcategoriesPlanned?.length ? f.subcategoriesPlanned : undefined,
        startZoneIndex: nextZone,
        resumeFolderId: f.id,
        resumeSessionId: Array.isArray(f.sessionIds) && f.sessionIds.length ? f.sessionIds[f.sessionIds.length - 1] : undefined,
        ownerUserId: req.user?.id || req.user?.uid || 'default'
      };
      const result = f.isMaster
        ? await startMasterSweep(payload)
        : await orchestrator.startSweep(payload);
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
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
}

module.exports = { registerFolderRoutes };
