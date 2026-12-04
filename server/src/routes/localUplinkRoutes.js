'use strict';

/**
 * server/src/routes/localUplinkRoutes.js
 * Lightweight Lead-Only Uplink endpoint for deployed servers (Railway / VPS).
 * Receives final deduplicated leads & folder progress directly from the user's
 * isolated 6-10 GB localhost engine with <5MB overhead and zero heavy crawling.
 */

const crypto = require('crypto');
const auth = require('../auth');
const store = require('../store');
const folderStore = require('../folderStore');
const searchUsage = require('../services/searchUsage');
const { assertCountryEnabled } = require('../countryRegistry');

function isMasterKeyValid(req) {
  const expected = String(process.env.MASTER_KEY || '').trim();
  const provided = String(req.headers['x-master-key'] || '').trim();
  if (!expected || !provided || expected.length !== provided.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
  } catch (_) {
    return false;
  }
}

function registerLocalUplinkRoutes(app) {
  const authorizeUplink = (req, res, next) => {
    if (isMasterKeyValid(req) || req.user?.id || req.user?.uid) return next();
    const h = String(req.headers.authorization || '').trim();
    const token = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '';
    if (token) {
      const payload = auth.verifyToken(token);
      if (payload?.uid) {
        const u = auth.getUserById(payload.uid);
        if (u) { req.user = u; return next(); }
      }
    }
    if (process.env.NODE_ENV !== 'production') return next();
    return res.status(401).json({ ok: false, error: 'Authentication or X-Master-Key required for lead uplink.' });
  };

  app.get('/api/local-uplink/status', authorizeUplink, (req, res) => {
    res.json({ ok: true, mode: 'lead_only_ingest', maxBatch: 100 });
  });

  app.post('/api/local-uplink/authorize-scrape', (req, res) => {
    try {
      if (!searchUsage.isStrictQuotaActive?.()) {
        return res.json({ ok: true, bypass: true });
      }
      const h = String(req.headers.authorization || '').trim();
      const token = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : String(req.body?.bearerToken || '').trim();
      const payload = token ? auth.verifyToken(token) : null;
      const user = payload?.uid ? auth.getUserById(payload.uid) : null;
      if (!user) {
        return res.status(401).json({ ok: false, error: 'Authentication required to start a scrape.', reason: 'unauthenticated' });
      }
      const edition = (req.body?.scope === 'district' || req.body?.scope === 'state' || req.body?.edition === 'master') ? 'master' : 'client';
      const idempotencyKey = String(req.body?.idempotencyKey || `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).trim();
      const deviceMeta = {
        deviceId: req.headers['x-device-id'] || req.body?.deviceId,
        systemSig: req.headers['x-system-sig'] || req.body?.systemSig,
        phone: user.phone || req.headers['x-phone'] || req.body?.phone || req.body?.phoneNumber,
        ip: req.ip,
        userAgent: req.headers['user-agent']
      };
      const reservation = searchUsage.reserve(user, { edition, idempotencyKey, deviceMeta });
      searchUsage.complete(user.id, reservation.idempotencyKey || idempotencyKey, { source: 'local_engine' });
      return res.json({ ok: true, userId: user.id, allowance: { edition, remaining: reservation.remaining, trial: reservation.trial } });
    } catch (err) {
      return res.status(err.statusCode || 403).json({
        ok: false,
        error: err.message,
        reason: err.reason || 'upgrade_required',
        upgradeRequired: Boolean(err.upgradeRequired)
      });
    }
  });

  app.post('/api/local-uplink/session-start', authorizeUplink, (req, res) => {
    try {
      const b = req.body || {};
      const ownerId = String(req.user?.id || req.user?.uid || b.ownerUserId || 'default').trim();
      const cc = assertCountryEnabled(b.country || 'IN');
      const sid = String(b.sessionId || `uplink_${Date.now()}`).trim();
      const query = String(b.query || 'Businesses').trim();
      const city = String(b.city || 'City').trim();
      const folder = folderStore.startFolder({
        sessionId: sid,
        folderId: String(b.folderId || '').trim(),
        query,
        city,
        country: cc,
        totalZones: Math.max(1, Number(b.totalZones || 1)),
        completedZones: 0,
        isMaster: Boolean(b.isMaster),
        scope: b.isMaster ? 'district' : 'city',
        ownerUserId: ownerId
      });
      res.json({ ok: true, sessionId: sid, folderId: folder?.id || '' });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/local-uplink/leads', authorizeUplink, (req, res) => {
    try {
      const items = Array.isArray(req.body?.leads) ? req.body.leads.slice(0, 100) : [];
      const prog = req.body?.progress && typeof req.body.progress === 'object' ? req.body.progress : null;
      const ownerId = String(req.user?.id || req.user?.uid || items[0]?.ownerUserId || 'default').trim();
      const fallbackSid = String(prog?.sessionId || req.body?.sessionId || items[0]?.sessionId || `uplink_${Date.now()}`).trim();

      let ingested = 0;
      for (const raw of items) {
        if (!raw || !raw.name) continue;
        const saved = store.saveVendor({ ...raw, ownerUserId: raw.ownerUserId || ownerId }, raw.sessionId || fallbackSid);
        if (saved?.lead) ingested += 1;
      }

      if (prog && prog.sessionId) {
        folderStore.updateFolderProgress(prog.sessionId, {
          completedZones: Number.isFinite(Number(prog.completedZones)) ? Number(prog.completedZones) : undefined,
          totalZones: Number.isFinite(Number(prog.totalZones)) ? Number(prog.totalZones) : undefined,
          status: prog.status || undefined
        });
      }

      res.json({ ok: true, ingested, sessionId: fallbackSid });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });
}

module.exports = { registerLocalUplinkRoutes };
