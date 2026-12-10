'use strict';

/**
 * server/src/routes/masterSwarmRoutes.js
 * Lightweight Multi-PC Zone-to-Zone Coordinator for Localhost Master Fleet.
 * Connects PC #1 + PC #2 + any PC running join_master.ps1 over LAN/browser.
 * Preserves 512MB cloud production isolation (inactive in production).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const store = require('../store');
const folderStore = require('../folderStore');
const sse = require('../sse');
const { computeQualityScore } = require('../services/goldenMerger');
const { resolveMasterTerritoryAsync } = require('../master/masterGeoEngine');
const { UMBRELLA_REGISTRY, resolveUmbrella } = require('../taxonomy/umbrellas');
const inTaxonomy = require('../taxonomy/international/in');

let BetterSqlite3 = null;
try { BetterSqlite3 = require('better-sqlite3'); } catch (_) { BetterSqlite3 = null; }

const ORDERED_INDIAN_STATES = [
  'Andhra Pradesh', 'Telangana', 'Karnataka', 'Tamil Nadu', 'Maharashtra',
  'Delhi', 'Gujarat', 'Uttar Pradesh', 'West Bengal', 'Rajasthan',
  'Kerala', 'Odisha', 'Punjab', 'Haryana', 'Madhya Pradesh', 'Bihar',
  'Jharkhand', 'Assam', 'Chhattisgarh', 'Uttarakhand', 'Goa', 'Himachal Pradesh'
];

const MASTER_VAULT_DB = process.env.MASTER_VAULT_DB || (
  fs.existsSync('E:\\ScraperArchiveVault') ? 'E:\\ScraperArchiveVault\\master_leads.db' : path.resolve(__dirname, '../../db/master_leads.db')
);

let swarmDb = null;
const peers = new Map();
let paused = false;
let activeStateIdx = 0;
let seedingLock = false;
const trainerState = { status: 'idle', startedAt: 0, finishedAt: 0, lastLog: '', exitCode: null };
let trainerProc = null;

function isLocalSwarmEnabled() {
  return !process.env.RAILWAY_ENVIRONMENT && process.env.NODE_ENV !== 'production';
}

const PRIORITY_1_KEYS = new Set(['banquet_halls', 'events', 'tent_house', 'catering', 'photography', 'salons', 'hotels']);
const PRIORITY_2_KEYS = new Set(['hospitals', 'clinics', 'dental', 'diagnostics', 'pharmacies', 'veterinary']);

function getAllInCategories() {
  const out = [];
  const seen = new Set();
  const pushCat = (name, priority) => {
    const clean = String(name || '').trim();
    const low = clean.toLowerCase();
    if (clean && !seen.has(low)) {
      seen.add(low);
      out.push({ category: clean, priority });
    }
  };
  for (const prioSet of [PRIORITY_1_KEYS, PRIORITY_2_KEYS]) {
    const pNum = prioSet === PRIORITY_1_KEYS ? 1 : 2;
    for (const u of UMBRELLA_REGISTRY || []) {
      if (!prioSet.has(u.key)) continue;
      const res = resolveUmbrella(u.key, 'IN');
      for (const s of res?.subvectors || []) pushCat(s, pNum);
      pushCat(u.label, pNum);
    }
  }
  for (const u of UMBRELLA_REGISTRY || []) {
    if (PRIORITY_1_KEYS.has(u.key) || PRIORITY_2_KEYS.has(u.key)) continue;
    const res = resolveUmbrella(u.key, 'IN');
    for (const s of res?.subvectors || []) pushCat(s, 3);
    pushCat(u.label, 3);
  }
  const sectors = inTaxonomy?.sectors || {};
  for (const [secName, sectorObj] of Object.entries(sectors)) {
    const pNum = /food|hospitality/i.test(secName) ? 1 : (/healthcare|medical/i.test(secName) ? 2 : 3);
    for (const list of Object.values(sectorObj || {})) {
      if (!Array.isArray(list)) continue;
      for (const item of list) pushCat(item, pNum);
    }
  }
  out.sort((a, b) => a.priority - b.priority);
  return out;
}

function ensureSwarmDb() {
  if (swarmDb) return swarmDb;
  if (!BetterSqlite3) return null;
  try {
    const dir = path.dirname(MASTER_VAULT_DB);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    swarmDb = new BetterSqlite3(MASTER_VAULT_DB);
    swarmDb.pragma('journal_mode = WAL');
    swarmDb.pragma('synchronous = NORMAL');
    swarmDb.pragma('busy_timeout = 8000');
    swarmDb.exec(`
      CREATE TABLE IF NOT EXISTS leads (
        id TEXT PRIMARY KEY, dedupe_key TEXT UNIQUE NOT NULL,
        country TEXT NOT NULL DEFAULT 'IN', state TEXT NOT NULL DEFAULT '',
        district TEXT NOT NULL DEFAULT '', zone TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '', pincode TEXT NOT NULL DEFAULT '',
        place_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '', phone_normalized TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '', lat REAL, lng REAL,
        source_engine TEXT NOT NULL DEFAULT '', quality_score REAL NOT NULL DEFAULT 0.0,
        raw_json TEXT NOT NULL DEFAULT '{}', updated_at REAL NOT NULL DEFAULT 0.0
      );
      CREATE TABLE IF NOT EXISTS swarm_jobs (
        id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        district TEXT NOT NULL DEFAULT '',
        zone TEXT NOT NULL,
        lat REAL DEFAULT 0,
        lng REAL DEFAULT 0,
        radius_km REAL DEFAULT 6,
        category TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 3,
        status TEXT NOT NULL DEFAULT 'pending',
        assigned_pc TEXT DEFAULT '',
        leads_found INTEGER DEFAULT 0,
        leased_at REAL DEFAULT 0,
        updated_at REAL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_swarm_jobs_status ON swarm_jobs(status, state, zone);
      UPDATE swarm_jobs SET status='pending', assigned_pc='' WHERE status='running';
    `);
    try { swarmDb.exec('ALTER TABLE swarm_jobs ADD COLUMN priority INTEGER NOT NULL DEFAULT 3;'); } catch (_) {}
    swarmDb.exec('CREATE INDEX IF NOT EXISTS idx_swarm_jobs_lease ON swarm_jobs(status, priority, state);');
    swarmDb.exec('CREATE INDEX IF NOT EXISTS idx_swarm_jobs_stat ON swarm_jobs(status);');
    return swarmDb;
  } catch (err) {
    console.warn('[MasterSwarm] SQLite init skipped:', err.message);
    return null;
  }
}

async function seedStateQueue(stateName, { forceExpand = false } = {}) {
  const db = ensureSwarmDb();
  if (!db || seedingLock) return 0;
  seedingLock = true;
  try {
    if (!forceExpand) {
      const existingTier1 = db.prepare("SELECT COUNT(*) AS c FROM swarm_jobs WHERE state = ? AND priority = 1 AND status IN ('pending','running')").get(stateName)?.c || 0;
      if (existingTier1 > 0) return db.prepare("SELECT COUNT(*) AS c FROM swarm_jobs WHERE state = ? AND status IN ('pending','running')").get(stateName)?.c || existingTier1;
    }
    const territory = await resolveMasterTerritoryAsync(stateName, 'IN', { instantStateFast: true }).catch(() => null);
    const zones = Array.isArray(territory?.zones) && territory.zones.length ? territory.zones : [{ name: stateName, lat: 16.3, lng: 80.4, radiusKm: 15 }];
    const categories = getAllInCategories();
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO swarm_jobs (id, state, district, zone, lat, lng, radius_km, category, priority, status, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `);
    const now = Date.now() / 1000;
    const insertChunk = db.transaction((itemsChunk, prio, cat) => {
      let n = 0;
      for (const z of itemsChunk) {
        const zName = String(z.name || '').trim();
        if (!zName) continue;
        const jid = crypto.createHash('sha1').update(`${stateName}|${zName}|${cat}`).digest('hex').slice(0, 16);
        const info = stmt.run(jid, stateName, String(z.districtName || ''), zName, Number(z.lat) || 0, Number(z.lng) || 0, Number(z.radiusKm) || 6, cat, prio, now);
        n += info.changes || 0;
      }
      return n;
    });
    let totalInserted = 0;
    for (const item of categories) {
      for (let i = 0; i < zones.length; i += 2500) {
        totalInserted += insertChunk(zones.slice(i, i + 2500), item.priority, item.category);
        await new Promise((r) => setImmediate(r));
      }
    }
    return totalInserted;
  } finally {
    seedingLock = false;
  }
}

function registerMasterSwarmRoutes(app) {
  if (!isLocalSwarmEnabled()) {
    app.get('/api/master-swarm/status', (_req, res) => res.json({ ok: true, localOnly: true, nodes: [] }));
    return;
  }

  ensureSwarmDb();
  setTimeout(() => { seedStateQueue('Andhra Pradesh').catch(() => {}); }, 1500).unref();

  app.get('/api/master-swarm/status', (_req, res) => {
    const db = ensureSwarmDb();
    const now = Date.now();
    // Reclaim stale running leases (> 180s without renewal)
    if (db) {
      db.prepare("UPDATE swarm_jobs SET status='pending', assigned_pc='' WHERE status='running' AND leased_at < ?").run((now / 1000) - 180);
    }
    const nodes = [];
    for (const [id, p] of peers.entries()) {
      const ageSec = (now - (p.lastSeenMs || 0)) / 1000;
      nodes.push({ ...p, pcId: id, online: ageSec < 35, lastSeenSec: Math.round(ageSec) });
    }
    nodes.sort((a, b) => (a.isMaster === b.isMaster ? a.pcId.localeCompare(b.pcId) : a.isMaster ? -1 : 1));
    const counts = db ? db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM leads) AS masterLeads,
        (SELECT COUNT(*) FROM swarm_jobs WHERE status='completed') AS jobsDone,
        (SELECT COUNT(*) FROM swarm_jobs WHERE status='running') AS jobsRunning,
        (SELECT COUNT(*) FROM swarm_jobs WHERE status='pending') AS jobsPending
    `).get() : { masterLeads: 0, jobsDone: 0, jobsRunning: 0, jobsPending: 0 };
    const activeStateRow = db ? db.prepare("SELECT state FROM swarm_jobs WHERE status IN ('running','pending') ORDER BY rowid ASC LIMIT 1").get() : null;
    const stats = store.getStoreStats();
    res.json({
      ok: true,
      paused,
      activeState: activeStateRow?.state || ORDERED_INDIAN_STATES[activeStateIdx] || 'Andhra Pradesh',
      orderedStates: ORDERED_INDIAN_STATES,
      masterLanUrl: `http://${Object.values(os.networkInterfaces()).flat().find((x) => x && x.family === 'IPv4' && !x.internal && !String(x.address).startsWith('172.'))?.address || '127.0.0.1'}:${process.env.PORT || 5002}`,
      nodes,
      totals: {
        masterLeads: counts.masterLeads || 0,
        coldLeads: stats.coldLeads || 0,
        jobsDone: counts.jobsDone || 0,
        jobsRunning: counts.jobsRunning || 0,
        jobsPending: counts.jobsPending || 0
      },
      trainer: trainerState
    });
  });

  app.post('/api/master-swarm/heartbeat', (req, res) => {
    const b = req.body || {};
    const pcId = String(b.pcId || req.ip || 'pc_worker').slice(0, 64);
    const prev = peers.get(pcId) || {};
    peers.set(pcId, {
      ...prev,
      pcId,
      pcName: String(b.pcName || pcId).slice(0, 64),
      ip: req.ip,
      isMaster: Boolean(b.isMaster),
      cpuPct: Number(b.cpuPct || 0),
      freeRamGb: Number(b.freeRamGb || 0),
      gpuName: String(b.gpuName || '').slice(0, 64),
      leadsPerMin: Number(b.leadsPerMin || 0),
      activeState: String(b.activeState || ''),
      activeZone: String(b.activeZone || ''),
      activeCategory: String(b.activeCategory || ''),
      leadsContributed: Number(prev.leadsContributed || 0),
      lastSeenMs: Date.now()
    });
    res.json({ ok: true, paused, activeState: ORDERED_INDIAN_STATES[activeStateIdx] || 'Andhra Pradesh' });
  });

  app.post('/api/master-swarm/start', async (req, res) => {
    paused = false;
    const target = String(req.body?.state || '').trim();
    if (target) {
      const idx = ORDERED_INDIAN_STATES.findIndex((s) => s.toLowerCase() === target.toLowerCase());
      if (idx >= 0) activeStateIdx = idx;
    }
    const stName = target || ORDERED_INDIAN_STATES[activeStateIdx] || 'Andhra Pradesh';
    const count = await seedStateQueue(stName);
    res.json({ ok: true, paused, state: stName, queuedJobs: count });
  });

  app.post('/api/master-swarm/pause', (_req, res) => { paused = true; res.json({ ok: true, paused }); });
  app.post('/api/master-swarm/resume', (_req, res) => { paused = false; res.json({ ok: true, paused }); });

  app.post('/api/master-swarm/lease', async (req, res) => {
    if (paused) return res.json({ ok: true, paused: true, job: null });
    const db = ensureSwarmDb();
    if (!db) return res.status(503).json({ ok: false, error: 'SQLite unavailable' });
    const pcId = String(req.body?.pcId || req.ip || 'pc_worker').slice(0, 64);
    let job = db.prepare("SELECT * FROM swarm_jobs WHERE status='pending' ORDER BY CASE WHEN state='Andhra Pradesh' THEN 0 ELSE 1 END ASC, priority ASC, rowid ASC LIMIT 1").get();
    if (!job) {
      const stName = ORDERED_INDIAN_STATES[activeStateIdx % ORDERED_INDIAN_STATES.length];
      await seedStateQueue(stName);
      job = db.prepare("SELECT * FROM swarm_jobs WHERE status='pending' ORDER BY CASE WHEN state='Andhra Pradesh' THEN 0 ELSE 1 END ASC, priority ASC, rowid ASC LIMIT 1").get();
      if (!job) {
        activeStateIdx = (activeStateIdx + 1) % ORDERED_INDIAN_STATES.length;
        await seedStateQueue(ORDERED_INDIAN_STATES[activeStateIdx]);
        job = db.prepare("SELECT * FROM swarm_jobs WHERE status='pending' ORDER BY CASE WHEN state='Andhra Pradesh' THEN 0 ELSE 1 END ASC, priority ASC, rowid ASC LIMIT 1").get();
      }
    }
    if (job) {
      const now = Date.now() / 1000;
      db.prepare("UPDATE swarm_jobs SET status='running', assigned_pc=?, leased_at=?, updated_at=? WHERE id=?").run(pcId, now, now, job.id);
    }
    res.json({ ok: true, paused, job: job || null });
  });

  app.post('/api/master-swarm/submit', (req, res) => {
    const b = req.body || {};
    const pcId = String(b.pcId || req.ip || 'pc_worker').slice(0, 64);
    const jobId = String(b.jobId || '');
    const leads = Array.isArray(b.leads) ? b.leads : [];
    const meta = b.meta || {};
    const sid = `master_${String(meta.state || 'in').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    let savedCount = 0;

    if (leads.length > 0) {
      folderStore.startFolder({
        sessionId: sid,
        query: String(meta.category || 'All Categories'),
        city: String(meta.state || 'Andhra Pradesh'),
        country: 'IN',
        totalZones: 100,
        isMaster: true,
        scope: 'state',
        ownerUserId: 'default'
      });
    }

    const db = ensureSwarmDb();
    const insertLead = db ? db.prepare(`
      INSERT INTO leads (id, dedupe_key, country, state, district, zone, category, pincode, place_id, name, phone, phone_normalized, email, website, address, lat, lng, source_engine, quality_score, raw_json, updated_at)
      VALUES (?, ?, 'IN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(dedupe_key) DO UPDATE SET
        phone = COALESCE(NULLIF(excluded.phone, ''), leads.phone),
        email = COALESCE(NULLIF(excluded.email, ''), leads.email),
        website = COALESCE(NULLIF(excluded.website, ''), leads.website),
        quality_score = MAX(leads.quality_score, excluded.quality_score),
        updated_at = excluded.updated_at
    `) : null;

    const tx = db && insertLead ? db.transaction(() => {
      const now = Date.now() / 1000;
      for (const raw of leads) {
        if (!raw || !raw.name) continue;
        const phone = String(raw.mobilePhone || raw.phone || '').trim();
        const digits = phone.replace(/\D+/g, '');
        const phN = digits.length >= 10 ? digits.slice(-10) : digits;
        const pid = String(raw.placeId || raw.place_id || '').trim();
        const zone = String(raw.zone || meta.zone || '').trim();
        const dk = pid ? `pid:${pid}` : (phN.length >= 10 ? `ph:${phN}` : `nz:${raw.name.toLowerCase().replace(/[^a-z0-9]+/g, '')}_${zone.toLowerCase().replace(/[^a-z0-9]+/g, '')}`);
        const lid = `lead_${crypto.createHash('sha1').update(dk).digest('hex').slice(0, 16)}`;
        const qScore = Number(raw.qualityScore || computeQualityScore?.(raw) || 0);
        const enriched = { ...raw, id: lid, state: raw.state || meta.state || '', district: raw.district || meta.district || '', zone, category: raw.category || meta.category || 'Commercial', country: 'IN', sessionId: sid };
        const resSave = store.saveVendor(enriched, sid);
        if (resSave?.lead) {
          savedCount += 1;
        }
        insertLead.run(
          lid, dk, enriched.state, enriched.district, enriched.zone, enriched.category,
          String(raw.pincode || raw.postalCode || ''), pid, String(raw.name || '').slice(0, 240),
          phone, phN, String(raw.email || ''), String(raw.website || ''), String(raw.address || '').slice(0, 400),
          Number(raw.lat) || null, Number(raw.lng) || null, String(raw.source || 'master_worker'),
          qScore, JSON.stringify(enriched), now
        );
      }
      if (jobId && b.completed !== false) {
        db.prepare("UPDATE swarm_jobs SET status='completed', leads_found=?, updated_at=? WHERE id=?").run(leads.length, now, jobId);
      }
    }) : null;

    if (tx) tx();
    if (savedCount > 0) {
      folderStore.updateFolderProgress(sid, { status: 'running' });
    }
    const p = peers.get(pcId);
    if (p) {
      p.leadsContributed = Number(p.leadsContributed || 0) + leads.length;
      p.lastSeenMs = Date.now();
    }
    res.json({ ok: true, ingested: savedCount || leads.length });
  });

  app.post('/api/master-swarm/train', (_req, res) => {
    if (trainerProc && trainerState.status === 'running') {
      return res.json({ ok: true, alreadyRunning: true, trainer: trainerState });
    }
    const script = path.resolve(__dirname, '../../../trainer/train_pipeline.py');
    if (!fs.existsSync(script)) {
      return res.status(404).json({ ok: false, error: 'trainer/train_pipeline.py not found' });
    }
    trainerState.status = 'running';
    trainerState.startedAt = Date.now();
    trainerState.lastLog = 'Building clean Parquet corpus from master_leads.db...';
    trainerState.exitCode = null;
    trainerProc = spawn('python', ['-u', script], { cwd: path.resolve(__dirname, '../../..'), windowsHide: true });
    trainerProc.stdout?.on('data', (d) => {
      const txt = String(d || '').trim().split(/\r?\n/).pop();
      if (txt) trainerState.lastLog = txt.slice(0, 220);
    });
    trainerProc.stderr?.on('data', (d) => {
      const txt = String(d || '').trim().split(/\r?\n/).pop();
      if (txt) trainerState.lastLog = txt.slice(0, 220);
    });
    trainerProc.on('exit', (code) => {
      trainerState.status = code === 0 ? 'completed' : 'failed';
      trainerState.finishedAt = Date.now();
      trainerState.exitCode = code;
      trainerProc = null;
    });
    res.json({ ok: true, trainer: trainerState });
  });
}

module.exports = { registerMasterSwarmRoutes };
