'use strict';

/**
 * local-engine/worker.js
 * Lightweight HTTP/2 Multi-Engine Scraper Worker for PC #1 and any extra PC.
 * Connects over LAN to PC #1 (:5002), leases zone+category packets cleanly
 * (Andhra Pradesh first, then state-by-state), and streams verified leads back.
 */

const os = require('os');
const { getLocalSystemRamProfile } = require('./hardwareProfile');
const { applyResourceProfile } = require('../server/src/services/concurrency');
const { scrapeDirectGoogleMapsBatch } = require('../server/src/engines/gmapDirect');
const { scrapeSovereignSingleZone } = require('../server/src/engines/directories');
const { scrapeSocialDorks } = require('../server/src/engines/socialDork');
const { enrichBatchLeads } = require('../server/src/services/leadEnricher');

function parseArgs(argv) {
  const out = { master: process.env.MASTER_URL || 'http://127.0.0.1:5002', pcId: '', isMaster: false };
  for (const a of argv) {
    if (a.startsWith('--master=')) out.master = a.slice(9).replace(/\/+$/, '');
    if (a.startsWith('--pc-id=')) out.pcId = a.slice(8);
    if (a === '--is-master') out.isMaster = true;
  }
  if (!out.pcId) out.pcId = `${os.hostname()}_${out.isMaster ? 'PC1' : 'WORKER'}`;
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function postJson(url, body, timeoutMs = 8000) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  return r.json();
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2));
  const profile = getLocalSystemRamProfile();
  applyResourceProfile({
    ...profile,
    totalGb: String(profile.osTotalGb),
    tier: profile.heapTargetMb >= 8192 ? 'local_10gb_ultraturbo' : 'local_6gb_ultraturbo'
  });

  const leadTimestamps = [];
  const state = { activeState: '', activeZone: '', activeCategory: '' };

  const sendHeartbeat = async () => {
    const now = Date.now();
    while (leadTimestamps.length && now - leadTimestamps[0] > 60000) leadTimestamps.shift();
    const freeGb = Number((os.freemem() / (1024 ** 3)).toFixed(2));
    try {
      await postJson(`${cfg.master}/api/master-swarm/heartbeat`, {
        pcId: cfg.pcId,
        pcName: cfg.isMaster ? `PC #1 (${os.hostname()})` : os.hostname(),
        isMaster: cfg.isMaster,
        freeRamGb: freeGb,
        cpuPct: Math.min(99, Math.round((os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100)),
        leadsPerMin: leadTimestamps.length,
        activeState: state.activeState,
        activeZone: state.activeZone,
        activeCategory: state.activeCategory
      }, 4000);
    } catch (_) { /* retry next heartbeat */ }
  };

  setInterval(sendHeartbeat, 5000).unref();
  await sendHeartbeat();
  console.log(`[Worker ${cfg.pcId}] Connected to ${cfg.master} (${profile.tier})`);

  while (true) {
    try {
      const leaseRes = await postJson(`${cfg.master}/api/master-swarm/lease`, { pcId: cfg.pcId }, 30000);
      if (leaseRes?.paused || !leaseRes?.job) {
        state.activeState = leaseRes?.paused ? 'Paused' : '';
        state.activeZone = '';
        state.activeCategory = '';
        await sleep(3000);
        continue;
      }

      const job = leaseRes.job;
      state.activeState = job.state;
      state.activeZone = job.zone;
      state.activeCategory = job.category;

      const collected = [];
      const seen = new Set();
      const onLead = (raw) => {
        if (!raw || !raw.name) return;
        const k = raw.placeId || `${String(raw.name).toLowerCase()}::${String(raw.mobilePhone || raw.phone || '')}`;
        if (seen.has(k)) return;
        seen.add(k);
        leadTimestamps.push(Date.now());
        collected.push({ ...raw, state: job.state, district: job.district, zone: raw.zone || job.zone, category: job.category, country: 'IN' });
      };

      const signal = AbortSignal.timeout(22000);
      const zObj = { name: job.zone, lat: job.lat || 0, lng: job.lng || 0, radiusKm: job.radius_km || 6 };
      await Promise.allSettled([
        scrapeDirectGoogleMapsBatch({
          queries: [job.category],
          zone: zObj,
          baseCity: `${job.zone}, ${job.state}`,
          countryCode: 'IN',
          maxPages: 2,
          concurrency: Math.min(4, profile.gmapDirectConcurrency || 3),
          signal,
          onLead
        }),
        scrapeSovereignSingleZone({
          country: 'IN',
          category: job.category,
          city: job.state,
          zoneName: job.zone,
          zone: zObj,
          subcategories: [job.category],
          signal,
          onLead
        }),
        scrapeSocialDorks({
          category: job.category,
          location: `${job.zone}, ${job.state}`,
          countryCode: 'IN',
          maxPages: 1,
          signal,
          onLead
        }).catch(() => null)
      ]);

      if (collected.length > 0) {
        try {
          await enrichBatchLeads(collected.slice(0, 20), { maxConcurrency: 4, timeoutMs: 5000 });
        } catch (_) { /* submit unenriched batch cleanly */ }
      }

      await postJson(`${cfg.master}/api/master-swarm/submit`, {
        pcId: cfg.pcId,
        jobId: job.id,
        leads: collected,
        completed: true,
        meta: { state: job.state, district: job.district, zone: job.zone, category: job.category }
      }, 60000);
      console.log(`[Worker ${cfg.pcId}] ${job.state} / ${job.zone} / ${job.category} -> +${collected.length} leads`);
    } catch (err) {
      console.warn(`[Worker ${cfg.pcId}] Cycle wait:`, err.message);
      await sleep(4000);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
