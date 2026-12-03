'use strict';

/**
 * server/src/routes/crmRoutes.js
 * REST API endpoints for connecting any CRM / Webhook and syncing scraped leads.
 */

const crmService = require('../services/crmService');
const folderStore = require('../folderStore');
const store = require('../store');

function uid(req) {
  return req.user?.id || req.user?.uid || 'default';
}

function isAdmin(req) {
  return req.user?.role === 'admin' || req.user?.role === 'superadmin';
}

function registerCrmRoutes(app) {
  app.get('/api/crm/connectors', (_req, res) => {
    res.json({ ok: true, connectors: crmService.CRM_CONNECTORS });
  });

  app.get('/api/crm/connections', (req, res) => {
    const connections = crmService.listConnections(uid(req), isAdmin(req));
    res.json({ ok: true, connections });
  });

  app.post('/api/crm/connections', (req, res) => {
    try {
      const b = req.body || {};
      const conn = crmService.saveConnection({
        ownerUserId: uid(req),
        id: b.id || '',
        connectorId: b.connectorId || 'custom_webhook',
        name: b.name,
        endpointUrl: b.endpointUrl,
        apiKey: b.apiKey,
        apiSecret: b.apiSecret,
        fieldMap: b.fieldMap,
        autoSync: b.autoSync
      });
      res.status(201).json({ ok: true, connection: conn });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/crm/connections/:id', (req, res) => {
    const out = crmService.deleteConnection(req.params.id, uid(req), isAdmin(req));
    res.status(out.statusCode || 200).json(out);
  });

  app.post('/api/crm/connections/:id/test', async (req, res) => {
    const out = await crmService.testConnection({
      connectionId: req.params.id,
      ownerUserId: uid(req),
      isAdmin: isAdmin(req)
    });
    res.status(out.statusCode || (out.ok ? 200 : 502)).json(out);
  });

  app.post('/api/crm/push', async (req, res) => {
    const b = req.body || {};
    const connectionId = String(b.connectionId || '').trim();
    if (!connectionId) return res.status(400).json({ ok: false, error: 'connectionId is required.' });

    let leads = [];
    let meta = { query: b.query || '', city: b.city || '', country: b.country || 'IN' };

    if (Array.isArray(b.leads) && b.leads.length > 0) {
      leads = b.leads;
    } else if (Array.isArray(b.leadIds) && b.leadIds.length > 0) {
      const set = new Set(b.leadIds.map((x) => String(x)));
      leads = store.getAllVendors().filter((l) => set.has(String(l.id || '')));
    } else if (b.folderId) {
      const detail = folderStore.getFolderDetail(b.folderId);
      if (detail?.folder && !folderStore.canAccessFolder(detail.folder, uid(req), isAdmin(req))) {
        return res.status(403).json({ ok: false, error: 'Folder belongs to another workspace.' });
      }
      leads = detail?.leads || [];
      meta = { query: detail?.folder?.query || '', city: detail?.folder?.city || '', country: detail?.folder?.country || 'IN' };
    } else if (b.sessionId) {
      leads = store.getVendorsBySession(b.sessionId);
    }

    const out = await crmService.pushLeads({
      connectionId,
      ownerUserId: uid(req),
      isAdmin: isAdmin(req),
      leads,
      meta
    });
    res.status(out.statusCode || (out.ok ? 200 : 502)).json(out);
  });

  app.get('/api/crm/logs', (req, res) => {
    res.json({ ok: true, logs: crmService.listLogs(uid(req), isAdmin(req)) });
  });
}

module.exports = { registerCrmRoutes };
