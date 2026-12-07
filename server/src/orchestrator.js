'use strict';

/**
 * server/src/orchestrator.js
 * Parallel Zone-Worker & Multi-Engine Batch Coordinator.
 * Launches Wave-0 city bursts at t=0 and runs calibrated parallel zone workers where
 * each zone executes single-process batched Gosom (-input + -c), Directory/JustDial/YP,
 * QLever OSM POI, SERP, and Social Dorks simultaneously.
 */

const { resolveZonesAsync, isWithinCityBounds } = require('./geo');
const { getSubvectorsForQuery } = require('./taxonomy');
const { classifyQuery, passesUniversalPurityGate } = require('./taxonomy/classifier');
const { expandCompoundSearchPhrases, normalizeScrapeIntent, disambiguateEntity } = require('./services/queryNormalizer');
const { runGosomZoneBatch } = require('./engines/gosom');
const { scrapeDirectGoogleMapsBatch } = require('./engines/gmapDirect');
const { scrapeSovereignDirectory, scrapeSovereignSingleZone } = require('./engines/directories');
const { prewarmNcatIds } = require('./engines/justdial');
const { scrapeSocialDorks } = require('./engines/socialDork');
const { scrapeDeepWebSerp } = require('./engines/serp');
const { scrapeSovereignRegistries } = require('./engines/registries');
const { queueLeadEnrichment, drainPhoneRescue, drainSessionEnrichment, abortSessionEnrichment, getEnricherStats } = require('./services/leadEnricher');
const { normalizeLead } = require('./engines/contract');
const { parseAddress } = require('./services/addressParser');
const HardwareSafetyEngine = require('./services/hardwareSafety');
const { applyResourceProfile, cloudSweepGate } = require('./services/concurrency');
const { createSweepEtaTracker } = require('./services/sweepEta');
const { pumpMatchingVaultLeadsOrganic } = require('./services/vaultPrePump');
const folderStore = require('./folderStore');
const store = require('./store');
const sse = require('./sse');
const { assertCountryEnabled } = require('./countryRegistry');

class PolyglotOrchestrator {
  constructor() {
    this.activeSessions = new Map();
    sse.registerTelemetryProvider(() => {
      const running = Array.from(this.activeSessions.values()).filter((s) => s.status === 'running');
      const activeZoneWorkers = running.reduce((sum, s) => sum + (Number(s.zoneConcurrency) || 0), 0);
      return HardwareSafetyEngine.getLiveTelemetry({
        activeSessions: running.length,
        activeZoneWorkers,
        ...getEnricherStats()
      });
    });
  }

  getActiveSession(sessionId) {
    if (!sessionId) {
      const entries = Array.from(this.activeSessions.values());
      return entries[entries.length - 1] || null;
    }
    return this.activeSessions.get(sessionId) || null;
  }

  stopSweep(sessionId, { ownerUserId = null, isAdmin = false, isMaster = null } = {}) {
    const requestedId = String(sessionId || '').trim();
    const ownerId = String(ownerUserId || 'default');
    let session = requestedId ? this.activeSessions.get(requestedId) : null;

    if (!requestedId) {
      session = Array.from(this.activeSessions.values())
        .filter((candidate) => candidate.status === 'running')
        .filter((candidate) => isAdmin || String(candidate.ownerUserId || 'default') === ownerId)
        .filter((candidate) => isMaster === null || Boolean(candidate.isMaster) === Boolean(isMaster))
        .sort((a, b) => Number(b.startTime || 0) - Number(a.startTime || 0))[0] || null;
      if (!session) return { ok: true, status: 'idle', alreadyTerminal: true };
    }

    if (!session) return { ok: false, statusCode: 404, error: 'No active session found' };
    if (!isAdmin && String(session.ownerUserId || 'default') !== ownerId) {
      return { ok: false, statusCode: 403, error: 'This sweep belongs to another workspace.' };
    }
    if (isMaster !== null && Boolean(session.isMaster) !== Boolean(isMaster)) {
      return { ok: false, statusCode: 404, error: 'No active session found in this workspace.' };
    }
    if (session.status !== 'running') {
      return { ok: true, status: session.status || 'complete', sessionId: session.id, alreadyTerminal: true };
    }

    session.abortController.abort();
    session.status = 'stopped';
    session.stopReason = 'user_stopped';
    session.activeWorkers = {};
    abortSessionEnrichment(session.id);
    folderStore.updateFolderProgress(session.id, {
      completedZones: session.completedSteps,
      status: 'stopped',
      totalZones: session.totalSteps
    });
    if (session.companionSessionId) {
      folderStore.updateFolderProgress(session.companionSessionId, {
        completedZones: session.completedSteps,
        status: 'stopped',
        totalZones: session.totalSteps
      });
    }
    sse.broadcastProgress({
      sessionId: session.id,
      status: 'stopped',
      stopReason: 'user_stopped',
      message: 'Sweep paused by user',
      stoppedAtZoneIndex: session.completedSteps,
      overallCompletedMandals: session.completedSteps,
      totalMandalsAcrossAll: session.totalSteps,
      activeWorkers: [],
      vendorsFound: session.leadsHarvested
    }, session.id);

    return { ok: true, status: 'stopped', sessionId: session.id, stoppedAtZoneIndex: session.completedSteps };
  }

  async startSweep({
    query,
    location,
    country = 'IN',
    subcategories,
    zoneMode = 'smart',
    selectedZones,
    resumeSessionId,
    resumeFolderId = '',
    maxLeads = 0,
    depth = 6,
    extractEmails = true,
    startZoneIndex = 0,
    geoOverride = null,
    locationMeta = null,
    leadFilters = {},
    webhookUrl = '',
    webhookSecret = '',
    crmConnectionId = '',
    ownerUserId = 'default'
  }) {
    const rawQuery = String(query || '').trim();
    const rawLocation = String(location || '').trim();
    if (!rawQuery || !rawLocation) {
      throw new Error('Both query and location are required to start a sweep.');
    }
    const rawCcRequested = assertCountryEnabled(country || 'IN');
    const normalizedIntent = normalizeScrapeIntent({ query: rawQuery, location: rawLocation, country: rawCcRequested });
    const metaCountry = locationMeta?.country ? String(locationMeta.country).toUpperCase() : '';
    const ccRequested = assertCountryEnabled(metaCountry || normalizedIntent.country || rawCcRequested);
    const cleanQuery = normalizedIntent.query || rawQuery;
    const cleanLocation = normalizedIntent.location || rawLocation;
    const isIncomingMaster = Boolean(geoOverride?.isMaster);
    const cleanOwnerId = String(ownerUserId || 'default').replace(/[^a-zA-Z0-9_@.-]/g, '') || 'default';

    // Prune completed sessions older than 60 minutes to keep activeSessions bounded
    const nowTs = Date.now();
    for (const [sid, sess] of this.activeSessions.entries()) {
      if (sess.status !== 'running' && (nowTs - (sess.startTime || 0)) > 3600000 && this.activeSessions.size > 20) {
        this.activeSessions.delete(sid);
      } else if (sess.status === 'running' && Boolean(sess.isMaster) === isIncomingMaster && String(sess.ownerUserId || 'default') === cleanOwnerId) {
        sess.abortController.abort();
        sess.status = 'stopped';
        abortSessionEnrichment(sess.id);
        folderStore.updateFolderProgress(sess.id, {
          completedZones: sess.completedSteps,
          status: 'stopped',
          totalZones: sess.totalSteps
        });
        if (sess.companionSessionId) {
          folderStore.updateFolderProgress(sess.companionSessionId, {
            completedZones: sess.completedSteps,
            status: 'stopped',
            totalZones: sess.totalSteps
          });
        }
      }
    }

    let safeResumeSid = resumeSessionId && !String(resumeSessionId).startsWith('fld_') ? resumeSessionId : '';
    const lookupKey = String(resumeFolderId || safeResumeSid || '').trim();
    let existingDetail = lookupKey ? folderStore.getFolderDetail(lookupKey) : null;
    let existingFolder = existingDetail?.folder || null;
    if (!existingFolder && !lookupKey && !process.env.RAILWAY_ENVIRONMENT && process.env.NODE_ENV !== 'production') {
      const autoInterrupted = folderStore.findInterruptedMatchingFolder({
        query: cleanQuery,
        city: cleanLocation,
        country: ccRequested,
        ownerUserId: cleanOwnerId,
        isMaster: isIncomingMaster
      });
      if (autoInterrupted) {
        existingFolder = autoInterrupted;
        const sids = Array.isArray(autoInterrupted.sessionIds) ? autoInterrupted.sessionIds : [];
        if (sids.length > 0) safeResumeSid = sids[sids.length - 1];
      }
    }
    const reuseFolderId = existingFolder?.id || (String(resumeFolderId || '').startsWith('fld_') ? String(resumeFolderId) : '') || folderStore.getFolderIdForSession(safeResumeSid || '');
    const isResuming = Boolean(reuseFolderId || safeResumeSid);

    // Always mint a fresh live sessionId when resuming an interrupted run so activeSessions & SSE never collide
    const sessionId = `sweep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const searchSandboxId = existingFolder?.searchSandboxId || `sbx_${sessionId}`;
    const abortController = new AbortController();
    const { signal } = abortController;

    let geoData = geoOverride;
    if (!geoData) {
      // Always resolve the full city zone graph (or reuse saved zonesSnapshot when resuming).
      geoData = await resolveZonesAsync(cleanLocation, ccRequested, { zoneMode: existingFolder?.zoneMode || zoneMode, locationMeta });
      if (isResuming && Array.isArray(existingFolder?.zonesSnapshot) && existingFolder.zonesSnapshot.length > 0) {
        geoData = { ...geoData, zones: existingFolder.zonesSnapshot, totalAllPlaces: existingFolder.zonesSnapshot.length };
      } else {
        const pinLat = Number(locationMeta?.lat);
        const pinLng = Number(locationMeta?.lng);
        if (Number.isFinite(pinLat) && Number.isFinite(pinLng) && Array.isArray(geoData.zones) && geoData.zones.length > 1) {
          const distToPin = (z) => {
            const zLat = Number(z.lat);
            const zLng = Number(z.lng);
            if (!Number.isFinite(zLat) || !Number.isFinite(zLng)) return Number.MAX_VALUE;
            const dLat = (zLat - pinLat) * 111;
            const dLng = (zLng - pinLng) * 111 * Math.cos((pinLat * Math.PI) / 180);
            return Math.sqrt(dLat * dLat + dLng * dLng);
          };
          geoData = { ...geoData, zones: [...geoData.zones].sort((a, b) => distToPin(a) - distToPin(b)) };
        }
      }
    }

    // Canonicalise the bounds shape once. City geo uses {minLat,maxLat,minLng,maxLng};
    // older suggestion payloads used {north,south,east,west}. A mismatch silently
    // disables the geo guard, so both shapes are normalised here.
    if (geoData && geoData.bounds) {
      const b = geoData.bounds;
      const minLat = Number(b.minLat ?? b.south);
      const maxLat = Number(b.maxLat ?? b.north);
      const minLng = Number(b.minLng ?? b.west);
      const maxLng = Number(b.maxLng ?? b.east);
      geoData = {
        ...geoData,
        bounds: [minLat, maxLat, minLng, maxLng].every((n) => Number.isFinite(n))
          ? { minLat, maxLat, minLng, maxLng }
          : null
      };
    }
    const cc = String(geoData?.country || ccRequested).toUpperCase();
    let zones =
      geoData.zones?.length > 0
        ? geoData.zones
        : [{ name: cleanLocation, lat: geoData.center.lat, lng: geoData.center.lng, radiusKm: 3.0 }];

    if (Array.isArray(selectedZones) && selectedZones.length > 0) {
      const picked = selectedZones
        .map((z) => (typeof z === 'string' ? zones.find((w) => w.name.toLowerCase() === z.toLowerCase()) : z))
        .filter((z) => z && z.name && Number.isFinite(Number(z.lat)) && Number.isFinite(Number(z.lng)));
      if (picked.length > 0) zones = picked;
    }

    const specificity = classifyQuery(cleanQuery, cc);
    const isLeafMode = specificity?.expansionMode === 'leaf';
    const defaultSubvectors = getSubvectorsForQuery(cleanQuery, cc);
    const activeSubvectors =
      Array.isArray(subcategories) && subcategories.length > 0
        ? subcategories.map((s) => String(s || '').trim()).filter(Boolean)
        : defaultSubvectors;

    const expandedPhrases = expandCompoundSearchPhrases(cleanQuery);
    const queriesToRun = Array.from(new Set(
      (isLeafMode && (!Array.isArray(subcategories) || subcategories.length === 0)
        ? [cleanQuery, ...expandedPhrases]
        : [...expandedPhrases, ...activeSubvectors]
      ).map((s) => String(s || '').trim()).filter(Boolean)
    ));
    const safetyProfile = HardwareSafetyEngine.getProfile();
    applyResourceProfile(safetyProfile);
    cloudSweepGate.setLimit(cloudSweepGate.resolveLimitForProfile(safetyProfile));
    // Zero floors: emergency/container profiles must not be overridden by a speed minimum.
    const isLocalTurboTier = String(safetyProfile.tier || '').startsWith('local_');
    const zoneConcurrency = Math.min(zones.length || 1, Math.max(1, Number(safetyProfile.zoneConcurrency) || 1));
    const gosomSubConcurrency = Math.max(1, Math.min(isLocalTurboTier ? 16 : 8, Number(safetyProfile.gosomConcurrency) || 1));
    const gmapDirectConcurrency = Math.max(1, Math.min(isLocalTurboTier ? 12 : 6, Number(safetyProfile.gmapDirectConcurrency) || 1));
    const rawPriorLeads = isResuming
      ? (existingFolder?.sessionIds?.length
        ? store.getVendorsBySessionIds(existingFolder.sessionIds)
        : (safeResumeSid ? store.getVendorsBySession(safeResumeSid) : []))
      : [];
    const readSpec = specificity ? { ...specificity, strictFilterRe: null } : null;
    const priorLeads = readSpec
      ? rawPriorLeads.filter((l) => passesUniversalPurityGate({ ...l, query: cleanQuery }, readSpec))
      : rawPriorLeads;
    const { completedZoneSet, pendingZoneIndices, reopenedSparseZones } = computePendingResumePlan({
      zones,
      existingFolder,
      priorLeads,
      startZoneIndex,
      isResuming
    });
    const resolvedCity = geoData.cityName || cleanLocation;
    const etaTracker = createSweepEtaTracker({
      totalZones: zones.length,
      zoneConcurrency,
      completedZones: completedZoneSet.size
    });

    const seedStats = { phonesFound: 0, mobilesFound: 0, landlinesFound: 0, emailsFound: 0 };
    for (const pl of priorLeads) {
      if (pl?.mobilePhone || pl?.isMobile) { seedStats.mobilesFound++; seedStats.phonesFound++; }
      else if (pl?.phone || pl?.landlinePhone) { seedStats.landlinesFound++; seedStats.phonesFound++; }
      if (pl?.email || (Array.isArray(pl?.emails) && pl.emails.length > 0)) seedStats.emailsFound++;
    }
    const sessionSeenDocIds = new Set();

    const session = {
      id: sessionId,
      folderId: reuseFolderId || '',
      searchSandboxId,
      ownerUserId: cleanOwnerId,
      isMaster: Boolean(geoData?.isMaster),
      query: cleanQuery,
      location: resolvedCity,
      country: cc,
      status: 'running',
      startTime: Date.now(),
      totalSteps: zones.length,
      completedSteps: completedZoneSet.size,
      leadsHarvested: priorLeads.length,
      verifiedLeadsHarvested: 0,
      maxLeads: Number(maxLeads) || 0,
      targetReached: false,
      stopReason: '',
      subcategoriesCount: queriesToRun.length,
      zoneMode: geoData.mode || zoneMode,
      hardwareTier: safetyProfile.tier,
      zoneConcurrency,
      engineCounts: {},
      stats: seedStats,
      activeWorkers: {},
      recentZones: [],
      abortController
    };
    this.activeSessions.set(sessionId, session);
    store.markSessionActive?.(sessionId, true);

    const isMasterSweep = Boolean(geoData?.isMaster);
    const sseAudience = { isMaster: isMasterSweep, ownerUserId: cleanOwnerId };

    // Resume appends to the same folder; every fresh search gets its own folder.
    const startedFolder = folderStore.startFolder({
      sessionId, query: cleanQuery, city: resolvedCity, country: cc,
      totalZones: zones.length, completedZones: completedZoneSet.size,
      completedZoneIndices: Array.from(completedZoneSet),
      zonesSnapshot: zones,
      zoneMode: geoData.mode || zoneMode,
      subcategoriesPlanned: queriesToRun,
      isMaster: isMasterSweep, scope: geoData?.scope || (isMasterSweep ? 'district' : 'city'),
      ownerUserId: cleanOwnerId, searchSandboxId, folderId: reuseFolderId
    });
    if (startedFolder?.id) session.folderId = startedFolder.id;
    if (reopenedSparseZones) {
      folderStore.updateFolderProgress(sessionId, {
        completedZones: completedZoneSet.size,
        completedZoneIndices: Array.from(completedZoneSet),
        resetCompletedIndices: true,
        status: 'running',
        totalZones: zones.length
      });
    }

    // Dual-Harvest Multi-Folder Auto-Segregation:
    // If the search is in a dual-entity vertical (medical, creative, investment),
    // automatically register the companion folder so establishments and individual practitioners
    // are segregated into dedicated folders side-by-side!
    const entityInfo = disambiguateEntity(cleanQuery);
    let companionQuery = '';
    if (entityInfo.vertical === 'medical') {
      if (/dental|dentist|orthodont|endodont/i.test(cleanQuery)) {
        companionQuery = entityInfo.isIndividual ? 'Dental Clinics' : 'Dental Doctors';
      } else if (/hospital/i.test(cleanQuery)) {
        companionQuery = entityInfo.isIndividual ? 'Hospitals' : 'Doctors';
      } else {
        companionQuery = entityInfo.isIndividual ? 'Clinics' : 'Doctors';
      }
    } else if (entityInfo.vertical === 'creative') {
      companionQuery = entityInfo.isIndividual ? 'Photography Studios' : 'Photographers';
    } else if (entityInfo.vertical === 'investment') {
      companionQuery = entityInfo.isIndividual ? 'Venture Capital Firms' : 'Angel Investors';
    }

    if (companionQuery) {
      const companionSessionId = `${sessionId}_companion`;
      folderStore.startFolder({
        sessionId: companionSessionId, query: companionQuery, city: resolvedCity, country: cc,
        totalZones: zones.length, completedZones: completedZoneSet.size,
        completedZoneIndices: Array.from(completedZoneSet),
        subcategoriesPlanned: [companionQuery],
        isMaster: isMasterSweep, scope: geoData?.scope || (isMasterSweep ? 'district' : 'city'),
        ownerUserId: cleanOwnerId, searchSandboxId,
        folderId: (reuseFolderId || startedFolder?.id) ? `${reuseFolderId || startedFolder.id}__companion` : ''
      });
      session.companionSessionId = companionSessionId;
      session.companionQuery = companionQuery;
      session.companionIsIndividual = !entityInfo.isIndividual;
    }

    const gateSnapshot = cloudSweepGate.stats();
    const initialQueuePos = gateSnapshot.active >= gateSnapshot.limit ? gateSnapshot.queued + 1 : 0;
    const startPayload = {
      sessionId, folderId: session.folderId || reuseFolderId || '', status: 'running', query: cleanQuery, location: resolvedCity, country: cc,
      totalMandalsAcrossAll: zones.length, overallCompletedMandals: completedZoneSet.size,
      vendorsFound: session.leadsHarvested, subcatTotal: queriesToRun.length, zoneConcurrency,
      maxLeads: session.maxLeads,
      queuedPosition: initialQueuePos,
      companionSessionId: session.companionSessionId || null,
      hardwareTier: safetyProfile.tier, zones,
      ...etaTracker.snapshot(),
      message: initialQueuePos > 0
        ? `Queued (#${initialQueuePos} in cloud queue) — auto-starting as soon as active slot frees...`
        : `Parallel sweep (${zoneConcurrency} zones live): ${queriesToRun.length} sub-categories across ${zones.length} zones in ${resolvedCity}`
    };
    sse.broadcastStatus(startPayload, sessionId, sseAudience);
    sse.broadcastProgress(startPayload, sessionId, sseAudience);

    // Strictly NO server-wide old lead caching/pumping across searches:
    // ONLY geographic zone/place trees (geo_cache / master_geo_cache) and this folder's
    // own checkpointed prior leads on explicit resume are retained.
    // Every Client & Master sweep runs live zone-to-zone across all pending zones.

    const NON_HEALTHCARE_CAT_RE = /\b(furniture|manufacturer|hardware|restaurant|bakery|cafe|salon|beauty\s*parlo?ur|jewel|boutique|clothing|grocery|supermarket|real\s*estate|property|school|college|temple|church|mosque|petrol|fuel|car\s*wash|auto\s*repair|tire|tyre|atm|bank)\b/i;
    const HEALTHCARE_FAMILIES = new Set(['hospital', 'hospital_specific', 'clinics', 'dental', 'eye', 'ortho', 'maternity', 'pediatric', 'cardiac', 'oncology', 'ent']);

    // Observable drop accounting: every rejected lead is counted by reason so nothing is lost silently.
    const dropCounts = { invalid: 0, closed: 0, outOfBounds: 0, purity: 0, domainMismatch: 0, relevance: 0, error: 0, duplicate: 0, filtered: 0 };

    // Repeating-phone circuit breaker: block/strip any phone suffix repeating across > 5 unrelated business names in this sweep
    const sessionPhoneSeenNames = new Map();
    const blockedSessionLast7 = new Set();
    const stripBadLast7 = (targetLead, badLast7) => {
      if (!targetLead || !badLast7) return false;
      let changed = false;
      if (targetLead.landlinePhone && String(targetLead.landlinePhone).replace(/\D/g, '').endsWith(badLast7)) {
        targetLead.landlinePhone = '';
        targetLead.isLandline = false;
        changed = true;
      }
      if (Array.isArray(targetLead.phones)) {
        const nextPhones = targetLead.phones.filter((p) => !String(p || '').replace(/\D/g, '').endsWith(badLast7));
        if (nextPhones.length !== targetLead.phones.length) {
          targetLead.phones = nextPhones;
          changed = true;
        }
      }
      if (targetLead.phone && String(targetLead.phone).replace(/\D/g, '').endsWith(badLast7)) {
        targetLead.phone = targetLead.mobilePhone || targetLead.phones?.[0] || '';
        changed = true;
      }
      return changed;
    };
    const guardRepeatingLeadPhones = (targetLead) => {
      const nameStem = String(targetLead?.name || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
      if (!nameStem) return;
      const candPhones = [targetLead.landlinePhone, ...(Array.isArray(targetLead.phones) ? targetLead.phones : [])].filter(Boolean);
      for (const rawPh of candPhones) {
        if (targetLead.mobilePhone && String(rawPh).replace(/\D/g, '').slice(-10) === String(targetLead.mobilePhone).replace(/\D/g, '').slice(-10)) {
          continue;
        }
        const digits = String(rawPh).replace(/\D/g, '');
        if (digits.length < 9) continue;
        const last7 = digits.slice(-7);
        if (blockedSessionLast7.has(last7)) {
          stripBadLast7(targetLead, last7);
          continue;
        }
        let stems = sessionPhoneSeenNames.get(last7);
        if (!stems) {
          stems = new Set();
          sessionPhoneSeenNames.set(last7, stems);
        }
        stems.add(nameStem);
        if (stems.size > 5) {
          blockedSessionLast7.add(last7);
          stripBadLast7(targetLead, last7);
          for (const prevLead of store.getVendorsBySession(sessionId)) {
            if (stripBadLast7(prevLead, last7)) {
              store.persistVendorUpdate(prevLead);
            }
          }
        }
      }
    };

    const resolveCanonicalSubcategory = (targetLead, spec, qClean, mSub) => {
      if (spec?.expansionMode === 'leaf') return qClean;
      let current = String(mSub || targetLead.matchedSubcategory || targetLead.subcategory || '').trim();
      current = current.replace(/\s+(?:Centers?|Companies|Services|Specialists|Agencies)$/i, '').trim();
      const isBare = !current || current.toLowerCase() === qClean.toLowerCase() || current.toLowerCase() === String(spec?.key || '').toLowerCase()
        || /photographers?,\s*studios?\s*&\s*videographers?/i.test(current);
      if (!isBare) return current;
      if (!spec?.subvectors || spec.subvectors.length === 0) return current || qClean;
      const combined = `${targetLead.name || ''} ${targetLead.category || ''} ${current}`.toLowerCase();
      if (spec.key === 'schools') {
        if (/montessori|preschool|kindergarten|play\s*school|nursery|daycare|kids\b/i.test(combined)) {
          return spec.subvectors.find((s) => /montessori|preschool/i.test(s)) || spec.subvectors[4] || spec.subvectors[0];
        }
        if (/cbse|icse|ib\b|international|cambridge/i.test(combined)) {
          return spec.subvectors.find((s) => /cbse|international/i.test(s)) || spec.subvectors[0];
        }
        if (/primary|elementary/i.test(combined)) {
          return spec.subvectors.find((s) => /primary|elementary/i.test(s)) || spec.subvectors[3] || spec.subvectors[0];
        }
        if (/high\s*school|secondary|higher\s*secondary/i.test(combined)) {
          return spec.subvectors.find((s) => /high|secondary/i.test(s)) || spec.subvectors[2] || spec.subvectors[0];
        }
        if (/convent|residential|public\s*school|grammar/i.test(combined)) {
          return spec.subvectors.find((s) => /grammar|public|convent/i.test(s)) || spec.subvectors[1] || spec.subvectors[0];
        }
        return spec.subvectors[0];
      }
      for (const sv of spec.subvectors) {
        const svTokens = sv.toLowerCase().split(/\s*&\s*|\s+/).filter((t) => t.length > 3);
        if (svTokens.some((t) => combined.includes(t))) return sv;
      }
      return spec.subvectors[0];
    };

    const processAndStoreLead = async (rawLead, zoneName = '', matchedSubcat = '', zoneMeta = null) => {
      if (!rawLead || !rawLead.name || signal.aborted || (maxLeads > 0 && session.verifiedLeadsHarvested >= maxLeads)) {
        dropCounts.invalid += 1;
        return false;
      }
      if (String(rawLead.businessStatus || rawLead.business_status || '').toUpperCase() === 'CLOSED_PERMANENTLY') {
        dropCounts.closed += 1;
        return false;
      }
      const lead = normalizeLead({ ...rawLead, searchZone: rawLead.searchZone || zoneName }, rawLead.source || 'polyglot');
      if (geoData?.isMaster && geoData.bounds) {
        const lat = Number(lead.latitude || lead.lat);
        const lng = Number(lead.longitude || lead.lng);
        if (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)) {
          const { minLat, maxLat, minLng, maxLng } = geoData.bounds;
          if (lat < minLat - 0.1 || lat > maxLat + 0.1 || lng < minLng - 0.1 || lng > maxLng + 0.1) {
            dropCounts.outOfBounds += 1;
            return false;
          }
        }
      } else if (!isWithinCityBounds(lead, cleanLocation, geoData)) {
        dropCounts.outOfBounds += 1;
        return false;
      }
      if (!passesUniversalPurityGate(lead, specificity)) {
        dropCounts.purity += 1;
        return false;
      }

      const rawNameClean = String(lead.name || '').trim().toLowerCase();
      if (/^(?:hospital|hospitals|clinic|clinics|medical\s*shop|pet\s*clinic)$/i.test(rawNameClean) && !lead.phone && !lead.website) {
        dropCounts.invalid += 1;
        return false;
      }

      if (HEALTHCARE_FAMILIES.has(specificity.categoryFamily)) {
        if (/\b(?:pet\s*clinic|veterinary|animal\s*hospital)\b/i.test(`${lead.name} ${lead.category || ''}`)) {
          dropCounts.domainMismatch += 1;
          return false;
        }
        if (lead.category && NON_HEALTHCARE_CAT_RE.test(lead.category)) {
          dropCounts.domainMismatch += 1;
          return false;
        }
      }

      if (rawLead.entityType === 'individual' || rawLead.entityType === 'doctor' || lead.entityType === 'individual') {
        lead.entityType = /^dr\.?\s+/i.test(lead.name) ? 'doctor' : 'individual';
      } else if (/^dr\.?\s+/i.test(lead.name) && !/\b(?:hospital|hospitals|institute|centre|center|nursing\s*home)\b/i.test(lead.name)) {
        lead.entityType = 'doctor';
      } else {
        const entityProbe = `${lead.name || ''} ${lead.category || ''}`;
        if (/\b(hospital|nursing\s*home|medicity|medical\s*cent(?:er|re))\b/i.test(entityProbe)) lead.entityType = 'hospital';
        else if (/\b(clinic|polyclinic|dental\s*care|eye\s*care)\b/i.test(entityProbe)) lead.entityType = 'clinic';
        else if (/\b(diagnostic|pathology|scan\s*cent|imaging|lab)\b/i.test(entityProbe)) lead.entityType = 'diagnostic_center';
        else if (/\b(school|college|university|academy)\b/i.test(entityProbe)) lead.entityType = 'school_college';
        else lead.entityType = 'establishment';
      }

      lead.query = cleanQuery;
      lead.businessModel = specificity.businessModelLabel || lead.businessModel || 'Service';
      lead.intentType = specificity.intentType || 'service';
      const canonicalSub = resolveCanonicalSubcategory(lead, specificity, cleanQuery, matchedSubcat);
      lead.matchedSubcategory = canonicalSub;
      lead.subcategory = canonicalSub;
      lead.searchZone = zoneName || lead.searchZone || '';
      const authLocality = lead.locality || lead.area || (lead.address ? parseAddress(lead.address, cc, resolvedCity).area : '');
      lead.locality = authLocality || lead.locality || zoneName || resolvedCity;
      lead.zone = zoneName || lead.searchZone || authLocality || lead.locality || resolvedCity;
      if (!lead.city || /\bcolony\b/i.test(lead.city)) {
        lead.city = zoneMeta?.searchLocation || resolvedCity;
      }
      if ((!lead.state || !lead.pincode) && lead.address) {
        const reParsed = parseAddress(lead.address, cc, resolvedCity);
        if (!lead.state && reParsed.state) lead.state = reParsed.state;
        if (!lead.pincode && reParsed.postalCode) {
          lead.pincode = reParsed.postalCode;
          lead.postalCode = reParsed.postalCode;
        }
      }
      if (!lead.state && cc === 'GB') {
        lead.state = /london/i.test(`${lead.city} ${lead.address || ''}`) ? 'Greater London' : 'England';
      }
      if (zoneMeta?.districtName) lead.district = zoneMeta.districtName;
      if (zoneMeta?.stage) lead.adminStage = zoneMeta.stage;
      if (geoData?.isMaster) lead.isMaster = true;
      lead.country = cc;
      lead.ownerUserId = cleanOwnerId;
      lead.searchSandboxId = searchSandboxId;
      guardRepeatingLeadPhones(lead);

      if (leadFilters?.phonesOnly && !(lead.phone || lead.mobilePhone || lead.landlinePhone)) {
        dropCounts.filtered += 1;
        return false;
      }
      if (leadFilters?.websiteOnly && !lead.website) {
        dropCounts.filtered += 1;
        return false;
      }

      const saveResult = store.saveVendor(lead, sessionId, { specificity });
      if (session.companionSessionId) {
        const isInd = lead.entityType === 'individual' || lead.entityType === 'doctor';
        if ((isInd && session.companionIsIndividual) || (!isInd && !session.companionIsIndividual)) {
          store.saveVendor(lead, session.companionSessionId, { specificity });
        }
      }
      if (saveResult && saveResult.isNewForSession) {
        session.leadsHarvested++;
        const targetLead = saveResult.lead || lead;
        const muted = Boolean(targetLead.suppressed);
        if (muted) session.lowRelevanceCount = (session.lowRelevanceCount || 0) + 1;
        const srcKey = lead.source || targetLead.source || 'polyglot';
        session.engineCounts[srcKey] = (session.engineCounts[srcKey] || 0) + 1;
        const srcForVerify = String(targetLead.source || srcKey || '');
        if (targetLead.phone || targetLead.mobilePhone || /maps|gmap|justdial|yellowpages/i.test(srcForVerify)) {
          session.verifiedLeadsHarvested++;
        }
        if (maxLeads > 0 && session.verifiedLeadsHarvested >= maxLeads && !session.targetReached) {
          session.targetReached = true;
          session.stopReason = 'target_reached';
          if (!signal.aborted) abortController.abort();
        }
        if (muted) return true;
        if (targetLead.mobilePhone || targetLead.isMobile) {
          session.stats.mobilesFound += 1;
          session.stats.phonesFound += 1;
        } else if (targetLead.phone || targetLead.landlinePhone) {
          session.stats.landlinesFound += 1;
          session.stats.phonesFound += 1;
        }
        if (targetLead.email || (Array.isArray(targetLead.emails) && targetLead.emails.length > 0)) {
          session.stats.emailsFound += 1;
        }
        const { phonesFound, mobilesFound, landlinesFound, emailsFound } = session.stats;
        sse.broadcastVendor(targetLead, sessionId, sseAudience);
        sse.broadcastProgress({
          sessionId, status: 'running', currentZone: targetLead.zone,
          overallCompletedMandals: session.completedSteps, totalMandalsAcrossAll: zones.length,
          vendorsFound: session.leadsHarvested, verifiedLeadsFound: session.verifiedLeadsHarvested,
          maxLeads: session.maxLeads, phonesFound, mobilesFound, landlinesFound, emailsFound,
          engineCounts: session.engineCounts, activeWorkers: Object.values(session.activeWorkers)
        }, sessionId, sseAudience);
        queueLeadEnrichment(targetLead, sessionId, cc);
        return true;
      }
      if (saveResult && !saveResult.isNewForSession && saveResult.enriched && passesUniversalPurityGate(saveResult.lead, specificity)) {
        sse.broadcastVendor(saveResult.lead, sessionId, sseAudience);
      }
      return false;
    };

    // Every engine callback goes through this funnel: a single bad lead can never
    // reject out of an engine loop and take the sweep (or the process) down.
    const safeOnLead = async (rawLead, zoneName = '', matchedSubcat = '', zoneMeta = null) => {
      try {
        return await processAndStoreLead(rawLead, zoneName, matchedSubcat, zoneMeta);
      } catch (err) {
        dropCounts.error += 1;
        if (dropCounts.error <= 5) {
          console.error('[orchestrator] lead ingest failed:', err?.message || err);
        }
        return false;
      }
    };
    session.dropCounts = dropCounts;

    (async () => {
      let sweepSlot = null;
      try {
        sweepSlot = await cloudSweepGate.acquire({
          signal,
          onPosition: (pos) => {
            if (signal.aborted) return;
            session.queuedPosition = pos;
            sse.broadcastProgress({
              sessionId, status: 'running', queuedPosition: pos,
              overallCompletedMandals: session.completedSteps, totalMandalsAcrossAll: zones.length,
              vendorsFound: session.leadsHarvested, activeWorkers: [],
              message: `Queued (#${pos} in cloud queue) — waiting for available server RAM slot...`
            }, sessionId, sseAudience);
          }
        });
        if (!sweepSlot?.acquired || signal.aborted) {
          session.status = 'stopped';
          session.stopReason = session.stopReason || 'user_stopped';
          return;
        }
        session.queuedPosition = 0;

        // Prewarm Indian JustDial ncatid cache in parallel (non-blocking)
        if (cc === 'IN') {
          prewarmNcatIds(queriesToRun.slice(0, 12), resolvedCity).catch(() => { });
        }

        const cleanPhrases = expandCompoundSearchPhrases(cleanQuery);
        const primarySplit = cleanPhrases.length > 1 ? cleanPhrases[1] : (cleanPhrases[0] || cleanQuery);
        const wave0City = geoData?.isMaster && geoData?.hqCity ? geoData.hqCity : resolvedCity;
        const cityCenterZone = { name: wave0City, lat: geoData.center?.lat || zones[0]?.lat || 0, lng: geoData.center?.lng || zones[0]?.lng || 0, radiusKm: 12 };
        const compact512Wave = Number(safetyProfile.totalGb) <= 0.85;
        const extraMasterHqs = (isMasterSweep && Array.isArray(geoData?.districts) && geoData.districts.length > 1)
          ? Array.from(new Set(
              geoData.districts
                .map((d) => String(d?.hq || d?.name || '').trim())
                .filter((h) => h && h.toLowerCase() !== wave0City.toLowerCase())
            )).slice(0, (safetyProfile.isThrottled || compact512Wave) ? 1 : 3)
          : [];
        const masterHqSeeds = extraMasterHqs.flatMap((hq) => ([
          scrapeSovereignDirectory({
            country: cc,
            ownerUserId: cleanOwnerId,
            category: primarySplit,
            subcategories: queriesToRun.slice(0, 4),
            city: hq,
            district: hq,
            zones: [],
            bounds: geoData.bounds || null,
            intentType: specificity.intentType || 'service',
            signal,
            onLead: (raw) => safeOnLead(raw, raw.locality || hq, raw.matchedSubcategory || primarySplit)
          }).catch(() => null),
          scrapeSocialDorks({
            category: primarySplit,
            location: hq,
            countryCode: cc,
            maxPages: 1,
            signal,
            onLead: (raw) => safeOnLead(raw, hq, primarySplit)
          }).catch(() => null)
        ]));
        // Wave-0 Lightweight City/District Burst: Runs directories, SERP, registries & primary Maps seeds.
        // On <= 512MB compact containers, defer Gosom to serialized zone workers so two Go binaries never overlap.
        const wave0Promise = Promise.allSettled([
          ...masterHqSeeds,
          compact512Wave
            ? Promise.resolve([])
            : runGosomZoneBatch({
                queries: queriesToRun.slice(0, 2),
                zone: cityCenterZone,
                baseCity: wave0City,
                countryCode: cc,
                radius: 18000,
                depth: 8,
                concurrency: gosomSubConcurrency,
                extractEmail: false,
                timeoutMs: 18000,
                signal
              }).then(async (cityLeads) => {
                for (const l of cityLeads) {
                  if (signal.aborted) break;
                  await safeOnLead(l, l.locality || wave0City, l.matchedSubcategory || primarySplit);
                }
              }),
          scrapeDirectGoogleMapsBatch({
            queries: queriesToRun.slice(0, 3),
            zone: cityCenterZone,
            baseCity: wave0City,
            countryCode: cc,
            radius: 18000,
            maxPages: 3,
            secondaryMaxPages: 2,
            concurrency: gmapDirectConcurrency,
            signal,
            onLead: (raw) => safeOnLead(raw, raw.locality || wave0City, raw.matchedSubcategory || primarySplit)
          }),
          scrapeSovereignDirectory({
            country: cc,
            ownerUserId: cleanOwnerId,
            category: primarySplit,
            subcategories: queriesToRun,
            city: wave0City,
            district: geoData?.district || '',
            zones,
            bounds: geoData.bounds || null,
            intentType: specificity.intentType || 'service',
            signal,
            onLead: (raw) => safeOnLead(raw, raw.locality || wave0City, raw.matchedSubcategory || primarySplit)
          }),
          scrapeSocialDorks({
            category: primarySplit,
            location: wave0City,
            countryCode: cc,
            maxPages: 3,
            signal,
            onLead: (raw) => safeOnLead(raw, wave0City, primarySplit)
          }),
          scrapeDeepWebSerp({
            category: primarySplit,
            city: wave0City,
            country: cc,
            maxPages: 3,
            signal,
            onLead: (raw) => safeOnLead(raw, wave0City, primarySplit)
          }),
          scrapeSovereignRegistries({
            category: cleanQuery,
            city: wave0City,
            countryCode: cc,
            maxResults: 60,
            signal,
            onLead: (raw) => safeOnLead(raw, raw.locality || wave0City, raw.matchedSubcategory || primarySplit)
          })
        ]);

        // Parallel Zone Worker Pool: execute ONLY uncompleted zone indices with worker-barrier coordination
        // so sibling workers never exit while tail retries are queued and every processed zone settles cleanly.
        let queuePos = 0;
        let inFlightWorkers = 0;
        let completedZonesCount = completedZoneSet.size;
        const zoneRetryCounts = new Map();

        const runSingleZoneWorker = async (workerId) => {
          while (!signal.aborted && !(maxLeads > 0 && session.verifiedLeadsHarvested >= maxLeads)) {
            if (queuePos >= pendingZoneIndices.length) {
              if (inFlightWorkers > 0) {
                await new Promise((r) => setTimeout(r, 80));
                continue;
              }
              break;
            }
            const zIdx = pendingZoneIndices[queuePos];
            queuePos += 1;
            inFlightWorkers += 1;

            const zone = zones[zIdx];
            const zoneBaseLoc = zone.searchLocation || resolvedCity;
            const zoneStart = Date.now();
            etaTracker.begin(`zone_${zIdx}`);
            try {
            await HardwareSafetyEngine.enforceSafetyPause();
            const etaAtStart = etaTracker.snapshot();

            let zoneLeadsHarvested = 0;
            const zoneOnLead = async (raw, mSub) => {
              const saved = await safeOnLead(raw, zone.name, mSub, zone);
              if (saved) {
                zoneLeadsHarvested += 1;
                if (session.activeWorkers[workerId]) {
                  session.activeWorkers[workerId].leadsInZone = zoneLeadsHarvested;
                }
              }
              return saved;
            };

            const emitPoint = (ptData) => {
              if (ptData?.name) session.currentZone = ptData.name;
              session.activeWorkers[workerId] = {
                workerId,
                name: zone.name,
                zoneIndex: zIdx + 1,
                totalZones: zones.length,
                activeSubcategory: ptData.activeSubcategory,
                stage: ptData.stage || 'Scanning',
                leadsInZone: zoneLeadsHarvested,
                startedAt: zoneStart
              };
              sse.broadcastActivePoint({
                ...ptData,
                activeWorkers: Object.values(session.activeWorkers),
                recentZones: session.recentZones,
                completedZones: completedZonesCount,
                totalZones: zones.length
              }, sessionId, sseAudience);
            };

            emitPoint({
              workerId, name: zone.name, lat: zone.lat, lng: zone.lng, city: resolvedCity,
              zoneIndex: zIdx + 1, totalZones: zones.length, subcatIndex: 1, subcatTotal: queriesToRun.length,
              activeSubcategory: queriesToRun[0],
              stage: `Zone ${zIdx + 1}/${zones.length}: ${zone.name} · Blitzing Maps & Directories`,
              ...etaAtStart, zoneEtaSec: etaAtStart.zoneAvgSec, cityEtaSec: etaAtStart.etaSec, activeSubvectors: queriesToRun
            });

            const zonePlan = buildZoneExecutionPlan({
              zonesCount: zones.length,
              zoneIndex: zIdx,
              zoneStage: zone.stage,
              zoneMode,
              allQueries: queriesToRun && queriesToRun.length > 0 ? queriesToRun : [cleanQuery],
              effectiveGb: Number(safetyProfile.totalGb) || 1,
              isMaster: Boolean(geoOverride?.isMaster)
            });
            const {
              isVillageZone,
              isMasterCoreZone,
              isMasterMandalZone,
              compactContainer,
              zoneDeadlineMs,
              tier1Queries,
              gmapZoneQueries,
              categoryChunks,
              gmapPages,
              gmapSecondaryPages,
              enableGosomPrimary
            } = zonePlan;
            const zoneAbort = new AbortController();
            const zoneSignal = zoneAbort.signal;
            const onParentAbort = () => zoneAbort.abort();
            if (signal.aborted) zoneAbort.abort();
            else signal.addEventListener('abort', onParentAbort, { once: true });

            // Blazing Streaming Multi-Category Zone Harvest with strict per-zone deadline & low-RAM chunking:
            const zoneRadiusM = Math.max(2500, Math.round((zone.radiusKm || 2.2) * 1400));

            const runFastGosomWave = async () => {
              if (zoneSignal.aborted || tier1Queries.length === 0) return;
              const leads = await runGosomZoneBatch({
                queries: tier1Queries,
                zone,
                baseCity: zoneBaseLoc,
                countryCode: cc,
                radius: zoneRadiusM,
                depth: isVillageZone ? 3 : 4,
                concurrency: Math.min(8, gosomSubConcurrency + 2),
                extractEmail: false,
                timeoutMs: isVillageZone ? 8000 : 10000,
                signal: zoneSignal
              });
              for (const lead of leads) {
                if (zoneSignal.aborted) break;
                await zoneOnLead(lead, lead.matchedSubcategory || tier1Queries[0] || cleanQuery);
              }
            };

            const runAllCategoryChunks = async () => {
              const rawChunks = Array.isArray(categoryChunks) && categoryChunks.length > 0
                ? categoryChunks
                : [gmapZoneQueries];
              const chunks = isVillageZone ? rawChunks.slice(0, 1) : rawChunks;
              const chunkStride = isVillageZone ? 1 : (compactContainer ? 2 : 3);
              for (let startIdx = 0; startIdx < chunks.length; startIdx += chunkStride) {
                if (zoneSignal.aborted || signal.aborted) break;
                if (startIdx > 0) await HardwareSafetyEngine.enforceSafetyPause();
                const burstTasks = [];
                for (let offset = 0; offset < chunkStride && (startIdx + offset) < chunks.length; offset++) {
                  const cIdx = startIdx + offset;
                  const chunkQueries = chunks[cIdx];
                  if (!chunkQueries || chunkQueries.length === 0) continue;

                  burstTasks.push(
                    scrapeDirectGoogleMapsBatch({
                      queries: chunkQueries,
                      zone,
                      baseCity: zoneBaseLoc,
                      countryCode: cc,
                      radius: Math.max(4000, zoneRadiusM),
                      maxPages: cIdx === 0 ? gmapPages : Math.max(1, gmapSecondaryPages),
                      secondaryMaxPages: gmapSecondaryPages,
                      concurrency: gmapDirectConcurrency,
                      signal: zoneSignal,
                      onLead: (raw) => zoneOnLead(raw, raw.matchedSubcategory || chunkQueries[0] || cleanQuery)
                    })
                  );

                  if (cIdx === 0) {
                    burstTasks.push(
                      scrapeSovereignSingleZone({
                        country: cc,
                        ownerUserId: cleanOwnerId,
                        category: chunkQueries[0] || cleanQuery,
                        city: zoneBaseLoc,
                        district: geoData?.district || '',
                        zoneName: zone.name,
                        zone,
                        zoneIndex: zIdx,
                        intentType: specificity.intentType || 'service',
                        subcategories: queriesToRun.slice(0, 8),
                        signal: zoneSignal,
                        sessionSeenDocIds,
                        onLead: (raw) => zoneOnLead(raw, raw.matchedSubcategory || chunkQueries[0] || cleanQuery)
                      })
                    );
                    if (enableGosomPrimary) {
                      burstTasks.unshift(runFastGosomWave());
                    }
                  } else if (cc === 'US' || cc === 'GB' || cc === 'AU' || cc === 'AE') {
                    burstTasks.push(
                      scrapeSovereignSingleZone({
                        country: cc,
                        ownerUserId: cleanOwnerId,
                        category: chunkQueries[0] || cleanQuery,
                        city: zoneBaseLoc,
                        district: geoData?.district || '',
                        zoneName: zone.name,
                        zone: null,
                        zoneIndex: zIdx,
                        intentType: specificity.intentType || 'service',
                        subcategories: chunkQueries,
                        signal: zoneSignal,
                        sessionSeenDocIds,
                        onLead: (raw) => zoneOnLead(raw, raw.matchedSubcategory || chunkQueries[0] || cleanQuery)
                      })
                    );
                  }

                  // Run Social Dorks for high-value non-village chunks only
                  if (!isVillageZone && (cIdx === 0 || (cIdx === 1 && zIdx < 20))) {
                    const socialQuery = chunkQueries[zIdx % chunkQueries.length] || chunkQueries[0] || cleanQuery;
                    burstTasks.push(
                      scrapeSocialDorks({
                        category: socialQuery,
                        location: `${zone.name}, ${zoneBaseLoc}`,
                        countryCode: cc,
                        maxPages: cIdx === 0 && zIdx < 15 ? 2 : 1,
                        signal: zoneSignal,
                        onLead: (raw) => zoneOnLead(raw, socialQuery)
                      }).catch(() => null)
                    );
                  }
                }
                await Promise.allSettled(burstTasks);
              }
              if (!isVillageZone && !enableGosomPrimary && !zoneSignal.aborted && !signal.aborted && zoneLeadsHarvested < 5) {
                await Promise.race([
                  runFastGosomWave(),
                  new Promise((resolve) => setTimeout(resolve, 6500))
                ]);
              }
            };

            let zoneTimer;
            let zoneTimedOut = false;
            try {
              await Promise.race([
                runAllCategoryChunks(),
                new Promise((resolve) => {
                  zoneTimer = setTimeout(() => {
                    zoneTimedOut = true;
                    zoneAbort.abort();
                    resolve();
                  }, zoneDeadlineMs);
                })
              ]);
            } finally {
              clearTimeout(zoneTimer);
              signal.removeEventListener('abort', onParentAbort);
              delete session.activeWorkers[workerId];
            }
            if (signal.aborted && !session.targetReached) break;

            // Automatic tail retry (1 pass) if a zone timed out with 0 leads before finalizing
            if (zoneTimedOut && zoneLeadsHarvested === 0 && (zoneRetryCounts.get(zIdx) || 0) < 1) {
              zoneRetryCounts.set(zIdx, 1);
              pendingZoneIndices.push(zIdx);
              continue;
            }

            // Proactive SQLite eviction + journal compaction every 3 zones on 512MB cloud (25 zones under 6-10GB local turbo)
            const compactStride = isLocalTurboTier ? 25 : ((Number(safetyProfile.totalGb) || 1) <= 0.8 ? 3 : 5);
            if (completedZonesCount > 0 && completedZonesCount % compactStride === 0) {
              store.evictOverflowLeads?.();
              store.compactJournal();
              if (sessionSeenDocIds.size > (isLocalTurboTier ? 100000 : 25000)) sessionSeenDocIds.clear();
            }
            if (completedZonesCount > 0 && completedZonesCount % compactStride === 0 && global.gc) {
              const gcThresholdBytes = (Number(safetyProfile.totalGb) || 1) <= 0.8
                ? 165 * 1024 * 1024
                : (safetyProfile.tier === 'local_10gb_ultraturbo'
                  ? 7200 * 1024 * 1024
                  : (isLocalTurboTier ? 4200 * 1024 * 1024 : 300 * 1024 * 1024));
              if (process.memoryUsage().rss > gcThresholdBytes) {
                try { global.gc(); } catch (_) {}
              }
            }

            const zoneDurSec = Math.max(1, Math.round((Date.now() - zoneStart) / 1000));
            etaTracker.finish(`zone_${zIdx}`, zoneDurSec);
            completedZoneSet.add(zIdx);
            completedZonesCount = completedZoneSet.size;
            session.completedSteps = completedZonesCount;
            session.completedZoneIndices = Array.from(completedZoneSet).sort((a, b) => a - b);
            session.recentZones = [
              { name: zone.name, zoneIndex: zIdx + 1, leads: zoneLeadsHarvested, durationSec: zoneDurSec, completedAt: Date.now() },
              ...(Array.isArray(session.recentZones) ? session.recentZones : [])
            ].slice(0, 12);

            const eta = etaTracker.snapshot();

            folderStore.updateFolderProgress(sessionId, {
              completedZones: completedZonesCount,
              completedZoneIndex: zIdx,
              status: signal.aborted ? (session.targetReached ? 'complete' : 'stopped') : 'running',
              stopReason: signal.aborted ? (session.targetReached ? 'target_reached' : (session.stopReason || 'user_stopped')) : '',
              totalZones: zones.length
            });
            folderStore.scheduleSave?.(true);
            if (typeof store.flushAdminVaultSync === 'function') store.flushAdminVaultSync().catch(() => {});
            if (session.companionSessionId) {
              folderStore.updateFolderProgress(session.companionSessionId, {
                completedZones: completedZonesCount,
                completedZoneIndex: zIdx,
                status: signal.aborted ? (session.targetReached ? 'complete' : 'stopped') : 'running',
                totalZones: zones.length
              });
            }
            if (!signal.aborted) {
              sse.broadcastProgress({
                sessionId, status: 'running', currentZone: zone.name,
                overallCompletedMandals: completedZonesCount, totalMandalsAcrossAll: zones.length,
                vendorsFound: session.leadsHarvested, verifiedLeadsFound: session.verifiedLeadsHarvested,
                maxLeads: session.maxLeads,
                zoneEtaSec: eta.zoneAvgSec, cityEtaSec: eta.etaSec,
                etaLowSec: eta.etaLowSec, etaHighSec: eta.etaHighSec,
                etaConfidence: eta.etaConfidence, etaBasis: eta.etaBasis,
                etaUpdatedAt: eta.etaUpdatedAt, activeZones: eta.activeZones,
                activeWorkers: Object.values(session.activeWorkers),
                recentZones: session.recentZones,
                lastZoneDurationSec: zoneDurSec
              }, sessionId, sseAudience);
            }
            } catch (zoneErr) {
              delete session.activeWorkers[workerId];
              console.warn(`[Orchestrator] Zone ${zIdx} (${zone?.name || 'zone'}) error: ${zoneErr?.message || zoneErr}`);
              if (!signal.aborted && (zoneRetryCounts.get(zIdx) || 0) < 1) {
                zoneRetryCounts.set(zIdx, 1);
                pendingZoneIndices.push(zIdx);
              } else if (!signal.aborted) {
                completedZoneSet.add(zIdx);
                completedZonesCount = completedZoneSet.size;
                session.completedSteps = completedZonesCount;
              }
            } finally {
              inFlightWorkers = Math.max(0, inFlightWorkers - 1);
            }
          }
        };

        const workers = Array.from({ length: zoneConcurrency }, (_, idx) => runSingleZoneWorker(idx));
        await Promise.allSettled(workers);
        session.activeWorkers = {};
        sessionSeenDocIds.clear();
        const isTargetStop = Boolean(session.targetReached);

        // Drain Wave-0 and lead enrichment quickly so completion UI responds without hanging.
        if (!signal.aborted || isTargetStop) {
          let wave0Timer;
          await Promise.race([
            wave0Promise,
            new Promise((r) => { wave0Timer = setTimeout(r, isTargetStop ? 1500 : 5000); })
          ]);
          clearTimeout(wave0Timer);
          if (!isTargetStop) {
            sse.broadcastProgress({
              sessionId, status: 'enriching',
              overallCompletedMandals: session.completedSteps, totalMandalsAcrossAll: zones.length,
              vendorsFound: session.leadsHarvested, activeWorkers: [], recentZones: session.recentZones,
              cityEtaSec: 0, etaSec: 0, etaConfidence: 'done', etaBasis: 'enrichment',
              message: 'Zones complete. Finalizing contact enrichment...'
            }, sessionId, sseAudience);
          }
          await drainSessionEnrichment(sessionId, isTargetStop ? 1500 : 2500);
        }

        const wasUserStopped = signal.aborted && !isTargetStop;
        const allZonesActuallyDone = !wasUserStopped && !isTargetStop && completedZoneSet.size >= zones.length;
        session.completedSteps = allZonesActuallyDone ? zones.length : completedZoneSet.size;
        session.status = allZonesActuallyDone ? 'complete' : (isTargetStop ? 'complete' : 'stopped');
        session.stopReason = isTargetStop
          ? 'target_reached'
          : (allZonesActuallyDone ? 'completed' : (wasUserStopped ? (session.stopReason || 'user_stopped') : 'partial_interrupted'));
        store.compactJournal();
        const persistedZoneIndices = Array.from(completedZoneSet).sort((a, b) => a - b);
        folderStore.updateFolderProgress(sessionId, {
          completedZones: session.completedSteps,
          completedZoneIndices: persistedZoneIndices,
          resetCompletedIndices: !allZonesActuallyDone,
          status: session.status,
          stopReason: session.stopReason,
          totalZones: zones.length
        });
        if (session.companionSessionId) {
          folderStore.updateFolderProgress(session.companionSessionId, {
            completedZones: session.completedSteps,
            completedZoneIndices: persistedZoneIndices,
            resetCompletedIndices: !allZonesActuallyDone,
            status: session.status,
            stopReason: session.stopReason,
            totalZones: zones.length
          });
        }
        sse.broadcastProgress({
          sessionId, status: session.status, serverConfirmed: true,
          autoStopped: isTargetStop, stopReason: session.stopReason,
          overallCompletedMandals: session.completedSteps, totalMandalsAcrossAll: zones.length,
          vendorsFound: session.leadsHarvested, verifiedLeadsFound: session.verifiedLeadsHarvested,
          maxLeads: session.maxLeads, engineCounts: session.engineCounts,
          activeWorkers: [], recentZones: session.recentZones,
          cityEtaSec: 0, etaSec: 0, etaConfidence: 'done', etaBasis: session.status === 'complete' ? 'complete' : 'paused',
          message: isTargetStop
            ? `Auto-stopped at target: ${session.verifiedLeadsHarvested} verified leads across ${session.completedSteps}/${zones.length} zones.`
            : (session.status === 'stopped'
              ? `Sweep paused (${session.completedSteps}/${zones.length} zones): ${session.leadsHarvested} leads saved — click Resume to finish remaining zones.`
              : `Sweep completed: ${session.leadsHarvested} leads across ${session.completedSteps}/${zones.length} zones.`)
        }, sessionId, sseAudience);

        if (session.status === 'complete') {
          try {
            const crmService = require('./services/crmService');
            const finalLeads = store.getVendorsBySession(sessionId);
            if (finalLeads.length > 0) {
              const autoConns = crmService.listConnections(cleanOwnerId, false).filter((c) => c.autoSync || (crmConnectionId && c.id === crmConnectionId));
              for (const c of autoConns) {
                crmService.pushLeads({ connectionId: c.id, ownerUserId: cleanOwnerId, leads: finalLeads, meta: { query: cleanQuery, city: resolvedCity, country: cc } }).catch(() => {});
              }
              if (webhookUrl) {
                const payload = { event: 'sweep.completed', jobId: sessionId, query: cleanQuery, city: resolvedCity, country: cc, count: finalLeads.length, leads: finalLeads.slice(0, 500) };
                const { body, signature } = crmService.signWebhookPayload(payload, webhookSecret);
                const hdrs = { 'Content-Type': 'application/json' };
                if (signature) hdrs['X-Scraper-Signature'] = signature;
                fetch(webhookUrl, { method: 'POST', headers: hdrs, body }).catch(() => {});
              }
            }
          } catch (_) {}
        }
      } catch (fatalErr) {
        session.status = 'error';
        folderStore.updateFolderProgress(sessionId, { status: 'error', totalZones: zones.length });
        if (session?.companionSessionId) {
          folderStore.updateFolderProgress(session.companionSessionId, { status: 'error', totalZones: zones.length });
        }
        sse.broadcastProgress({ sessionId, status: 'error', error: fatalErr.message }, sessionId, sseAudience);
      } finally {
        try { sweepSlot?.release?.(); } catch (_) {}
        store.markSessionActive?.(sessionId, false);
      }
    })();

    return {
      ok: true, sessionId, folderId: session.folderId || reuseFolderId || '', status: 'running', cityName: resolvedCity,
      query: cleanQuery, country: cc,
      totalZones: zones.length, completedZones: completedZoneSet.size,
      completedZoneIndices: Array.from(completedZoneSet),
      existingLeadsCount: priorLeads.length,
      totalAllPlaces: geoData.totalAllPlaces || zones.length,
      zones, subcategories: queriesToRun, hardwareTier: safetyProfile.tier, concurrency: zoneConcurrency
    };
  }
}

function buildZoneExecutionPlan({
  zonesCount = 1,
  zoneIndex = 0,
  zoneStage = '',
  zoneMode = 'all',
  allQueries = [],
  effectiveGb = 1,
  isMaster = false
} = {}) {
  const isVillageZone = zoneStage === 'villages';
  const isMasterCoreZone = Boolean(isMaster) && (zoneStage === 'hq_wards' || zoneStage === 'towns');
  const isMasterMandalZone = Boolean(isMaster) && zoneStage === 'mandals';
  const isDenseUrbanGrid = Number(zonesCount) >= 120 && !isVillageZone && !isMasterMandalZone;
  const compactContainer = Number(effectiveGb || 1) <= 1.2;

  const list = Array.isArray(allQueries) && allQueries.length > 0 ? allQueries : [];
  let maxTier1 = 4;
  if (isVillageZone) maxTier1 = 2;
  else if (isDenseUrbanGrid) maxTier1 = compactContainer ? 2 : (zoneIndex < 25 ? 3 : 2);
  else if (isMasterCoreZone) maxTier1 = 4;
  else if (isMasterMandalZone) maxTier1 = 3;
  else maxTier1 = compactContainer ? 3 : 5;

  // Preserve full category coverage via sequential micro-batches per zone (or 6-wide bursts on >=12GB local machines)
  const chunkSize = isVillageZone ? 2 : (compactContainer && isDenseUrbanGrid ? 2 : (Number(effectiveGb || 1) >= 12 ? 6 : 3));
  const fullList = list.slice(0, compactContainer ? 9 : 12);
  const categoryChunks = [];
  for (let i = 0; i < fullList.length; i += chunkSize) {
    categoryChunks.push(fullList.slice(i, i + chunkSize));
  }
  const tier1Queries = list.slice(0, maxTier1);
  const tier2Queries = (!isVillageZone && !isDenseUrbanGrid && (zoneIndex === 0 || zoneIndex === 4)) ? list.slice(3, 5) : [];
  const gmapZoneQueries = fullList.length > 0 ? fullList : tier1Queries;

  // Give Master zones equal Client-grade Google Maps depth across all 5 sovereign countries
  const gmapPages = !compactContainer && !isVillageZone
    ? ((zoneMode === 'all' || isMaster) ? 4 : 3)
    : (isMasterCoreZone ? 3 : (isVillageZone ? 2 : (isMasterMandalZone ? 3 : 2)));
  const gmapSecondaryPages = (!compactContainer && !isVillageZone) ? 2 : 1;

  const zoneDeadlineMs = isVillageZone
    ? (compactContainer ? 7500 : 9000)
    : (isDenseUrbanGrid
      ? (compactContainer ? 13000 : 14000)
      : (isMasterCoreZone ? 16000 : (isMasterMandalZone ? 13000 : (zoneMode === 'all' ? 18000 : 14000))));

  const gosomHubCutoff = compactContainer ? 12 : 25;
  const enableGosomPrimary = !isVillageZone && (!isDenseUrbanGrid || zoneIndex < gosomHubCutoff);

  return {
    isVillageZone,
    isMasterCoreZone,
    isMasterMandalZone,
    isDenseUrbanGrid,
    compactContainer,
    zoneDeadlineMs,
    tier1Queries,
    tier2Queries,
    gmapZoneQueries,
    categoryChunks,
    gmapPages,
    gmapSecondaryPages,
    enableGosomPrimary
  };
}

function computePendingResumePlan({ zones = [], existingFolder = null, priorLeads = [], startZoneIndex = 0, isResuming = false } = {}) {
  const initialZIdx = Math.max(0, parseInt(startZoneIndex, 10) || 0);
  const completedZoneSet = new Set();
  if (isResuming) {
    if (Array.isArray(existingFolder?.completedZoneIndices) && existingFolder.completedZoneIndices.length > 0) {
      for (const idx of existingFolder.completedZoneIndices) {
        if (Number.isInteger(idx) && idx >= 0 && idx < zones.length) completedZoneSet.add(idx);
      }
    } else if (initialZIdx > 0 && initialZIdx < zones.length) {
      for (let i = 0; i < Math.min(zones.length, initialZIdx); i++) completedZoneSet.add(i);
    }
  }
  const pendingZoneIndices = [];
  for (let i = 0; i < zones.length; i++) {
    if (!completedZoneSet.has(i)) pendingZoneIndices.push(i);
  }

  // Self-heal explicit Resume on folders previously saved with false "complete" or empty tail zones
  let reopenedSparseZones = false;
  if (isResuming && pendingZoneIndices.length === 0 && zones.length > 1) {
    const zoneLeadCounts = new Array(zones.length).fill(0);
    const zoneNames = zones.map((z) => String(z?.name || '').toLowerCase().trim());
    for (const l of (Array.isArray(priorLeads) ? priorLeads : [])) {
      const zName = String(l?.zone || l?.zoneName || l?.locality || '').toLowerCase().trim();
      const lat = Number(l?.lat);
      const lng = Number(l?.lng);
      for (let i = 0; i < zones.length; i++) {
        if (zName && zoneNames[i] && (zName === zoneNames[i] || zName.includes(zoneNames[i]))) {
          zoneLeadCounts[i] += 1;
          break;
        }
        const zLat = Number(zones[i]?.lat);
        const zLng = Number(zones[i]?.lng);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(zLat) && Number.isFinite(zLng)) {
          const maxKm = Math.max(3, (Number(zones[i]?.radiusKm) || 2.5) * 1.4);
          const dLat = (lat - zLat) * 111;
          const dLng = (lng - zLng) * 111 * Math.cos((zLat * Math.PI) / 180);
          if (Math.hypot(dLat, dLng) <= maxKm) {
            zoneLeadCounts[i] += 1;
            break;
          }
        }
      }
    }
    for (let i = 0; i < zones.length; i++) {
      if (zoneLeadCounts[i] < 2) {
        completedZoneSet.delete(i);
        pendingZoneIndices.push(i);
      }
    }
    if (pendingZoneIndices.length === 0) {
      const keepStart = (priorLeads?.length || 0) === 0 ? 0 : Math.min(zones.length - 1, Math.floor(zones.length * 0.25));
      for (let i = keepStart; i < zones.length; i++) {
        completedZoneSet.delete(i);
        pendingZoneIndices.push(i);
      }
    }
    reopenedSparseZones = pendingZoneIndices.length > 0;
  }

  return { completedZoneSet, pendingZoneIndices, reopenedSparseZones };
}

const orchestratorInstance = new PolyglotOrchestrator();
orchestratorInstance.findActiveSessionForUser = function findActiveSessionForUser(ownerUserId) {
  const cleanId = String(ownerUserId || '').trim();
  if (!cleanId) return null;
  for (const s of this.activeSessions.values()) {
    if (s && s.status === 'running' && String(s.ownerUserId || '') === cleanId) {
      return s;
    }
  }
  return null;
};
orchestratorInstance.buildZoneExecutionPlan = buildZoneExecutionPlan;
orchestratorInstance.computePendingResumePlan = computePendingResumePlan;
module.exports = orchestratorInstance;
