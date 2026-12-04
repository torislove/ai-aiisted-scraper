'use strict';

/**
 * local-engine/zoneRunner.js
 * Isolated 6-10 GB System-RAM scraping runner. Executes heavy crawls strictly
 * on the local machine using pre-warmed 11-country zone atlases & keep-alive sockets,
 * streaming ONLY clean leads via leadUplink to the remote server.
 */

const EventEmitter = require('events');
const { getLocalSystemRamProfile } = require('./hardwareProfile');
const { createLeadUplink } = require('./leadUplink');

class LocalZoneRunner extends EventEmitter {
  constructor() {
    super();
    this.sessions = new Map();
  }

  async startSweep({
    query,
    location,
    country = 'IN',
    scope = 'auto',
    zoneMode = 'all',
    subcategories = [],
    maxZones = 0,
    targetServerUrl = '',
    masterKey = '',
    bearerToken = '',
    ownerUserId = 'default'
  } = {}) {
    if (!query || !location) throw new Error('query and location are required.');

    const profile = getLocalSystemRamProfile();
    const { applyResourceProfile } = require('../server/src/services/concurrency');
    applyResourceProfile({
      ...profile,
      totalGb: String(profile.osTotalGb),
      tier: profile.heapTargetMb >= 8192 ? 'local_10gb_ultraturbo' : 'local_6gb_ultraturbo'
    });

    const { prepareCategoryZoneDispatch } = require('../server/src/services/dispatchPlanner');
    const { scrapeDirectGoogleMapsBatch } = require('../server/src/engines/gmapDirect');
    const { scrapeSovereignSingleZone } = require('../server/src/engines/directories');
    const { scrapeSocialDorks } = require('../server/src/engines/socialDork');
    const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');

    const dispatchPlan = await prepareCategoryZoneDispatch({
      query, subcategories, location, country, scope, zoneMode, maxZones
    });

    const sessionId = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const abortController = new AbortController();
    const { signal } = abortController;
    const uplink = createLeadUplink({
      serverUrl: targetServerUrl,
      masterKey,
      bearerToken,
      batchSize: 50,
      onStats: (st) => this.emit('event', { type: 'uplink', sessionId, ...st })
    });

    const specificity = classifyQuery(dispatchPlan.query || query, dispatchPlan.country);
    const session = {
      id: sessionId,
      status: 'running',
      ownerUserId: String(ownerUserId || 'default').trim(),
      profile,
      query: dispatchPlan.query,
      location: dispatchPlan.locationName,
      country: dispatchPlan.country,
      scope: dispatchPlan.scope,
      totalZones: dispatchPlan.totalZones,
      completedZones: 0,
      leadsFound: 0,
      abortController,
      uplink,
      startedAt: Date.now()
    };
    this.sessions.set(sessionId, session);

    uplink.initRemoteSession({
      sessionId,
      query: session.query,
      city: session.location,
      country: session.country,
      isMaster: dispatchPlan.scope === 'state' || dispatchPlan.scope === 'district',
      totalZones: dispatchPlan.totalZones,
      ownerUserId
    }).catch(() => {});

    const seenKeys = new Set();
    const emitLead = (raw, zoneName) => {
      if (!raw || !raw.name) return;
      const lead = { ...raw, sessionId, zone: raw.zone || zoneName, city: raw.city || session.location, country: session.country, ownerUserId };
      if (!passesUniversalPurityGate(lead, specificity)) return;
      const key = lead.placeId || `${String(lead.name).toLowerCase()}::${String(lead.mobilePhone || lead.phone || '')}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      session.leadsFound += 1;
      uplink.enqueueLead(lead);
      this.emit('event', { type: 'vendor', sessionId, vendor: lead });
    };

    const packets = dispatchPlan.dispatchPackets || [];
    let qPos = 0;
    const workersCount = Math.min(packets.length || 1, profile.zoneConcurrency);

    const runWorker = async () => {
      while (!signal.aborted && qPos < packets.length) {
        const idx = qPos++;
        const pkt = packets[idx];
        const zSignal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
        try {
          const zObj = { name: pkt.zoneName, lat: pkt.lat, lng: pkt.lng, radiusKm: pkt.radiusKm };
          const tasks = [
            scrapeDirectGoogleMapsBatch({
              queries: pkt.categoryChunks[0] || dispatchPlan.queriesToRun.slice(0, 3),
              zone: zObj,
              baseCity: session.location,
              countryCode: session.country,
              maxPages: pkt.gmapPages,
              secondaryMaxPages: pkt.gmapSecondaryPages,
              concurrency: profile.gmapDirectConcurrency,
              signal: zSignal,
              onLead: (r) => emitLead(r, pkt.zoneName)
            }),
            scrapeSovereignSingleZone({
              country: session.country,
              ownerUserId,
              category: dispatchPlan.queriesToRun[0] || session.query,
              city: session.location,
              zoneName: pkt.zoneName,
              zone: zObj,
              zoneIndex: idx,
              intentType: dispatchPlan.specificity?.intentType || 'service',
              subcategories: dispatchPlan.queriesToRun.slice(0, 8),
              signal: zSignal,
              onLead: (r) => emitLead(r, pkt.zoneName)
            }),
            scrapeSocialDorks({
              category: dispatchPlan.queriesToRun[idx % Math.max(1, dispatchPlan.queriesToRun.length)] || session.query,
              location: `${pkt.zoneName}, ${session.location}`,
              countryCode: session.country,
              maxPages: 1,
              signal: zSignal,
              onLead: (r) => emitLead(r, pkt.zoneName)
            }).catch(() => null)
          ];
          await Promise.allSettled(tasks);
        } catch (_) {}
        session.completedZones += 1;
        this.emit('event', {
          type: 'progress',
          sessionId,
          status: 'running',
          currentZone: pkt.zoneName,
          completedZones: session.completedZones,
          totalZones: session.totalZones,
          leadsFound: session.leadsFound,
          uplink: uplink.getStats()
        });
      }
    };

    (async () => {
      await Promise.allSettled(Array.from({ length: workersCount }, () => runWorker()));
      session.status = signal.aborted ? 'stopped' : 'complete';
      const flushRes = await uplink.flush({
        progress: { sessionId, status: session.status, completedZones: session.completedZones, totalZones: session.totalZones }
      });
      this.emit('event', {
        type: 'status',
        sessionId,
        status: session.status,
        completedZones: session.completedZones,
        totalZones: session.totalZones,
        leadsFound: session.leadsFound,
        uplink: flushRes?.stats || uplink.getStats()
      });
    })();

    return {
      ok: true,
      sessionId,
      mode: 'local_system_ram',
      profile: { tier: profile.tier, heapTargetMb: profile.heapTargetMb, zoneConcurrency: workersCount },
      totalZones: session.totalZones,
      categoriesCount: dispatchPlan.categoriesCount,
      uplinkEnabled: uplink.getStats().enabled
    };
  }

  stopSweep(sessionId) {
    const s = this.sessions.get(sessionId);
    if (!s) return { ok: false, error: 'Session not found' };
    s.abortController.abort();
    s.status = 'stopped';
    return { ok: true, sessionId, status: 'stopped', completedZones: s.completedZones, leadsFound: s.leadsFound };
  }

  findActiveSessionForUser(ownerUserId) {
    const cleanId = String(ownerUserId || '').trim();
    if (!cleanId) return null;
    for (const s of this.sessions.values()) {
      if (s && s.status === 'running' && String(s.ownerUserId || '') === cleanId) return s;
    }
    return null;
  }

  getStatus(sessionId) {
    const s = this.sessions.get(sessionId);
    if (!s) return null;
    return {
      sessionId: s.id,
      status: s.status,
      query: s.query,
      location: s.location,
      country: s.country,
      completedZones: s.completedZones,
      totalZones: s.totalZones,
      leadsFound: s.leadsFound,
      uplink: s.uplink.getStats()
    };
  }
}

module.exports = { LocalZoneRunner };
