'use strict';

/**
 * server/src/master/masterRoutes.js
 * Isolated HTTP API routes for Master Fleet (/api/master/geo/* & /api/master/scrape/*).
 * Completely separate from Client /api/geo/* routes.
 */

const {
  validateMasterLocationAsync,
  suggestMasterLocations,
  resolveMasterTerritoryAsync,
  startMasterSweep
} = require('./masterOrchestrator');
const { MASTER_ADMIN_PACK, getCountryAdminLabels } = require('./adminRegistry');
const { assertCountryEnabled, getEnabledCountryCodes, isCountryEnabled } = require('../countryRegistry');
const { disambiguateLocation } = require('../geo/locationDisambiguator');
const { normalizeScrapeIntent } = require('../services/queryNormalizer');
const auth = require('../auth');
const folderStore = require('../folderStore');
const searchUsage = require('../services/searchUsage');
const {
  STARTER_MASTER_MAX_LEADS,
  STARTER_MASTER_MAX_DISTRICTS
} = require('../services/planAccess');

function registerMasterRoutes(app, orchestrator) {
  app.get('/api/master/geo/labels', (req, res) => {
    const cc = String(req.query.country || 'IN').toUpperCase();
    res.json({ ok: true, country: cc, labels: getCountryAdminLabels(cc) });
  });

  app.get('/api/master/geo/suggest', async (req, res) => {
    try {
      const rawQ = String(req.query.q || '').trim();
      const cc = assertCountryEnabled(req.query.country || 'IN');
      const limit = Math.min(25, Math.max(1, Number(req.query.limit || 12)));
      const norm = normalizeScrapeIntent({ query: rawQ, country: cc });
      const q = norm.rawLocation || norm.location || rawQ;
      const categoryHead = norm.location ? norm.query : '';

      let suggestions = suggestMasterLocations(q, cc, limit).map((s) => ({
        ...s,
        category: categoryHead || undefined,
        autoSwitchCountry: false
      }));
      let detectedCountryMismatch = null;

      if (q.length >= 2) {
        const seen = new Set(suggestions.map((s) => `${s.name}:${s.country}`.toLowerCase()));
        const disambig = await disambiguateLocation(q, cc);
        for (const d of disambig) {
          const dCc = String(d.country || cc).toUpperCase();
          if (!isCountryEnabled(dCc)) continue;
          const labels = getCountryAdminLabels(dCc);
          // Enforce Master rule: ONLY emit canonical Level 2 District/County/LGA or Level 1 State/Emirate (never bare cities!)
          const hasDist = Boolean(d.district && d.district !== d.state);
          if (!hasDist && !d.state) continue;
          const canonicalName = hasDist ? d.district : d.state;
          const canonicalTarget = hasDist
            ? `${d.district}${d.state ? `, ${d.state}` : ''}`
            : d.state;
          const key = `${canonicalName}:${d.state || ''}:${dCc}`.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          suggestions.push({
            name: canonicalName,
            displayName: canonicalTarget,
            state: d.state || '',
            stateName: d.state || '',
            district: d.district || '',
            country: dCc,
            scope: hasDist ? 'district' : 'state',
            category: categoryHead || undefined,
            coordinates: Number.isFinite(d.lat) ? { lat: d.lat, lng: d.lng } : undefined,
            isDisambiguated: true,
            autoSwitchCountry: dCc !== cc,
            badge: hasDist ? `${labels.level2} · ${dCc}` : `${labels.level1} · ${dCc}`,
            subtitle: d.name && d.name.toLowerCase() !== canonicalName.toLowerCase()
              ? `Includes ${d.name} · ${canonicalTarget} · ${hasDist ? labels.level2 : labels.level1} Sweep`
              : `${canonicalTarget} · ${hasDist ? labels.level2 : labels.level1} Sweep`
          });
        }
      }

      if (suggestions.length === 0 && q.length >= 2) {
        const globalHits = [];
        for (const market of getEnabledCountryCodes()) {
          if (market === cc) continue;
          for (const hit of suggestMasterLocations(q, market, limit)) {
            globalHits.push({ ...hit, category: categoryHead || undefined, autoSwitchCountry: true });
          }
        }
        if (globalHits.length > 0) {
          suggestions = globalHits.slice(0, limit);
        }
      }

      if (suggestions.length > 0 && suggestions[0].country && suggestions[0].country !== cc) {
        const topCc = suggestions[0].country;
        detectedCountryMismatch = { detectedCountry: topCc, matchedPlace: suggestions[0].city || suggestions[0].name };
      }

      res.json({
        ok: true,
        country: detectedCountryMismatch?.detectedCountry || cc,
        detectedCountryMismatch,
        labels: getCountryAdminLabels(detectedCountryMismatch?.detectedCountry || cc),
        suggestions: suggestions.slice(0, limit)
      });
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/master/geo/validate', async (req, res) => {
    try {
      const location = String(req.query.location || req.query.q || '').trim();
      const cc = assertCountryEnabled(req.query.country || 'IN');
      const out = await validateMasterLocationAsync(location, cc);
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/master/geo/resolve', async (req, res) => {
    try {
      const location = String(req.query.location || req.query.city || '').trim();
      const cc = assertCountryEnabled(req.query.country || 'IN');
      const maxStateDistricts = req.query.maxDistricts ? Math.min(100, Math.max(1, Number(req.query.maxDistricts))) : 0;
      const instantStateFast = req.query.instant !== '0';
      const out = await resolveMasterTerritoryAsync(location, cc, { maxStateDistricts, instantStateFast });
      if (out?.ok && (req.query.onlyZones === '1' || req.query.onlyZones === 'true')) {
        return res.json({
          ok: true,
          scope: out.scope,
          country: cc,
          locationName: out.locationName,
          stateName: out.stateName,
          totalZones: out.zones?.length || 0,
          cached: Boolean(out.cached),
          progressiveHydrating: Boolean(out.progressiveHydrating),
          zones: out.zones || []
        });
      }
      res.status(out.ok ? 200 : 400).json(out);
    } catch (err) {
      res.status(err.statusCode || 400).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/master/geo/catalog', (req, res) => {
    const enabledSet = new Set(getEnabledCountryCodes());
    const cc = String(req.query.country || '').toUpperCase();
    if (cc) {
      if (!enabledSet.has(cc)) {
        return res.status(400).json({ ok: false, error: `Country "${cc}" is currently disabled.` });
      }
      if (MASTER_ADMIN_PACK[cc]) {
        return res.json({ ok: true, country: cc, labels: getCountryAdminLabels(cc), ...MASTER_ADMIN_PACK[cc] });
      }
    }
    res.json({ ok: true, countries: Object.keys(MASTER_ADMIN_PACK).filter((c) => enabledSet.has(c)) });
  });

  app.post('/api/master/scrape/start', async (req, res) => {
    let reservation = null;
    const uid = req.user?.id || req.user?.uid || '';
    let key = '';
    try {
      const body = req.body || {};
      const metaCountry = body.locationMeta?.country && isCountryEnabled(body.locationMeta.country)
        ? String(body.locationMeta.country).toUpperCase()
        : '';
      const resolvedCountry = assertCountryEnabled(metaCountry || body.country || 'IN');
      const rawLocation = String(body.location || body.city || '').trim();
      const rawQuery = String(body.query || body.category || '').trim();
      if (!rawQuery || !rawLocation) {
        return res.status(400).json({ ok: false, error: 'Both query and a District, County, LGA, Emirate, or State location are required.' });
      }
      // Validate District / State ONLY BEFORE reserving quota or starter allowance
      const precheck = await validateMasterLocationAsync(rawLocation, resolvedCountry);
      if (!precheck.ok) {
        return res.status(400).json({
          ok: false,
          code: precheck.code || 'CITY_NOT_ALLOWED_IN_MASTER',
          error: precheck.error,
          suggestedLocation: precheck.suggestedLocation || '',
          suggestions: precheck.suggestions || [],
          labels: precheck.labels || getCountryAdminLabels(resolvedCountry)
        });
      }

      const isResume = Boolean(body.resumeFolderId || body.resumeSessionId);
      key = String(req.get?.('Idempotency-Key') || body.idempotencyKey || '').trim();
      if (!key && isResume) key = `master-resume:${body.resumeFolderId || body.resumeSessionId}`;
      if (!key && body.sessionId) key = `master-start:${String(body.sessionId).trim().slice(0, 100)}`;
      if (!key && req.user) {
        return res.status(400).json({ ok: false, error: 'A search idempotency key is required.' });
      }
      const resumeFolder = isResume ? folderStore.getFolderDetail(body.resumeFolderId || body.resumeSessionId || body.sessionId)?.folder : null;
      const lastMasterSid = Array.isArray(resumeFolder?.sessionIds) && resumeFolder.sessionIds.length
        ? resumeFolder.sessionIds[resumeFolder.sessionIds.length - 1]
        : (body.resumeSessionId || body.sessionId);
      const isMasterLive = Boolean(isResume && lastMasterSid && orchestrator.getActiveSession(lastMasterSid)?.status === 'running');
      if (isMasterLive) {
        const active = orchestrator.getActiveSession(lastMasterSid);
        return res.json({ ok: true, isMaster: true, sessionId: active.id, runId: active.id, folderId: resumeFolder?.id || '', status: 'running', duplicate: true, totalZones: active.totalSteps, completedZones: active.completedSteps });
      }
      if (req.user && req.user.role !== 'admin' && req.user.role !== 'superadmin' && !req.user.isLocalDev) {
        const runningForUser = orchestrator.findActiveSessionForUser?.(uid);
        if (runningForUser && (!isResume || runningForUser.id !== lastMasterSid)) {
          return res.status(409).json({
            ok: false,
            error: `Only one active scrape per account is allowed at a time ("${runningForUser.query} · ${runningForUser.location}" is still running). Stop or finish it first.`,
            reason: 'active_scrape_in_progress',
            activeSessionId: runningForUser.id,
            folderId: runningForUser.folderId || '',
            query: runningForUser.query,
            location: runningForUser.location
          });
        }
      }
      const isProdStrict = process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT) || process.env.ENFORCE_LOCAL_QUOTA === '1' || process.env.ENFORCE_LOCAL_AUTH === '1';
      if (!req.user || (req.user.isLocalDev && isProdStrict && searchUsage.isStrictQuotaActive?.())) {
        return res.status(401).json({ ok: false, error: 'Authentication required for Master execution.', reason: 'unauthenticated', upgradeRequired: true });
      }
      if (req.user) {
        const deviceMeta = {
          deviceId: req.headers['x-device-id'] || body?.deviceId,
          systemSig: req.headers['x-system-sig'] || body?.systemSig,
          phone: req.user?.phone || req.headers['x-phone'] || body?.phone || body?.phoneNumber,
          ip: req.ip,
          userAgent: req.headers['user-agent']
        };
        reservation = isResume
          ? searchUsage.reserveResume(req.user, { edition: 'master', idempotencyKey: key, sourceSessionId: lastMasterSid, sourceFolder: resumeFolder, isSessionLive: false })
          : searchUsage.reserve(req.user, { edition: 'master', idempotencyKey: key, deviceMeta });
        key = reservation.idempotencyKey || key;
        if (reservation.duplicate) {
          return res.json({ ...(reservation.result || {}), ok: true, sessionId: reservation.sessionId, runId: reservation.sessionId, duplicate: true, allowance: { edition: 'master', remaining: null, trial: reservation.trial, duplicate: true } });
        }
      }
      const isSample = Boolean(reservation?.trial);

      const requestedMaxLeads = Number(body.targetLeads || body.maxLeads || 0);
      const maxLeads = (isSample && STARTER_MASTER_MAX_LEADS > 0)
        ? Math.min(requestedMaxLeads || STARTER_MASTER_MAX_LEADS, STARTER_MASTER_MAX_LEADS)
        : (requestedMaxLeads || 0);
      const maxStateDistricts = isSample
        ? Math.min(Number(body.maxStateDistricts || STARTER_MASTER_MAX_DISTRICTS), STARTER_MASTER_MAX_DISTRICTS)
        : (body.maxStateDistricts || 20);
      if (reservation) {
        const sourceLimits = reservation.limits || {};
        const limits = isSample ? {
          ...(STARTER_MASTER_MAX_LEADS > 0 ? { maxLeads: Math.min(requestedMaxLeads || STARTER_MASTER_MAX_LEADS, STARTER_MASTER_MAX_LEADS) } : {}),
          maxStateDistricts: Math.min(Number(body.maxStateDistricts || STARTER_MASTER_MAX_DISTRICTS), STARTER_MASTER_MAX_DISTRICTS)
        } : (reservation.resume ? sourceLimits : {});
        searchUsage.setLimits(uid, key, limits);
      }
      const result = await startMasterSweep({
        query: rawQuery,
        location: precheck.canonicalName || rawLocation,
        country: precheck.country || resolvedCountry,
        subcategories: body.subcategories,
        selectedZones: body.selectedZones,
        resumeSessionId: body.resumeSessionId || body.sessionId,
        resumeFolderId: body.resumeFolderId || '',
        maxLeads,
        depth: body.depth || 6,
        extractEmails: body.extractEmails !== false,
        startZoneIndex: body.startZoneIndex || 0,
        maxStateDistricts,
        ownerUserId: req.user?.id || req.user?.uid || 'default'
      });
      const response = { ...result, sample: isSample };
      if (reservation) {
        const accepted = searchUsage.complete(uid, key, response);
        response.allowance = { edition: 'master', remaining: reservation.remaining, trial: reservation.trial };
        if (reservation.resume && reservation.sourceSessionId) searchUsage.linkSession(uid, key, reservation.sourceSessionId);
        if (reservation.resume && accepted) searchUsage.linkSession(uid, key, accepted.sessionId);
      }
      res.json(response);
    } catch (err) {
      if (reservation && !reservation.duplicate) searchUsage.release(uid, key);
      res.status(err.statusCode || 500).json({
        ok: false,
        error: err.message,
        reason: err.reason,
        upgradeRequired: Boolean(err.upgradeRequired),
        suggestions: err.suggestions || []
      });
    }
  });

  app.post('/api/master/scrape/stop', (req, res) => {
    const out = orchestrator.stopSweep(req.body?.sessionId, {
      ownerUserId: req.user?.id || req.user?.uid,
      isAdmin: req.user?.role === 'admin' || req.user?.role === 'superadmin',
      isMaster: true
    });
    res.status(out.statusCode || 200).json(out);
  });
}

module.exports = { registerMasterRoutes };
