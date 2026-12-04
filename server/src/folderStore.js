'use strict';

/**
 * server/src/folderStore.js
 * Hierarchical Index with 1 Root Folder per Search Run.
 * Every new sweep gets its own folder (own sandbox); explicit resume of a run
 * appends to that same run's folder. Inside every Folder: Sub-Categories,
 * Wards/Zones, Contact Segments, and Sweep Runs.
 */

const fs = require('fs');
const path = require('path');
const store = require('./store');
const { normalizeCategory, normalizeLocation } = require('./services/queryNormalizer');

const SANDBOX_SLUG = String(process.env.SANDBOX_USER_ID || '').replace(/[^a-zA-Z0-9_-]/g, '');
const DB_DIR = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, SANDBOX_SLUG || 'default', 'db')
  : path.resolve(__dirname, '../db');
const FOLDERS_FILE = path.join(DB_DIR, 'scrape_folders.json');

const foldersMap = new Map();       // canonical folderId -> folder record
const sessionToFolder = new Map();  // sessionId -> canonical folderId
const summaryCache = new Map();
let saveTimer = null;

function cleanLabel(raw, fallback = 'General') {
  return String(raw || '').replace(/\s+/g, ' ').trim() || fallback;
}

function titleCase(str) {
  return String(str || '').split(/\s+/).filter(Boolean)
    .map((w) => (w.length <= 3 && w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1))).join(' ');
}

function slugKey(str) {
  return String(str || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
}

function makeCanonicalFolderId(query, city, country = 'IN', ownerUserId = '', runKey = '') {
  const qNorm = normalizeCategory(query || 'leads').value || String(query || 'leads');
  const cNorm = normalizeLocation(city || 'city').value || String(city || 'city');
  const cc = String(country || 'IN').toUpperCase();
  const owner = String(ownerUserId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const base = `fld_${slugKey(qNorm)}__${slugKey(cNorm)}__${cc.toLowerCase()}`;
  const ownerPart = owner && owner !== 'default' ? `__${owner.toLowerCase()}` : '';
  const runPart = runKey ? `__run_${slugKey(runKey).slice(-28)}` : '';
  return `${base}${ownerPart}${runPart}`;
}

function getFolderIdForSession(sessionId) {
  if (!sessionId) return '';
  return sessionToFolder.get(String(sessionId)) || '';
}

function makeFolderTitle(query, city, country) {
  return `${titleCase(cleanLabel(query, 'Leads'))} — ${titleCase(cleanLabel(city, 'Target City'))} (${String(country || 'IN').toUpperCase()})`;
}

function flushToDisk() {
  saveTimer = null;
  let tmp = '';
  try {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
    const list = Array.from(foldersMap.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    tmp = `${FOLDERS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 2, folders: list }, null, 2), 'utf8');
    fs.renameSync(tmp, FOLDERS_FILE);
    tmp = '';
  } catch (_) {
  } finally {
    if (tmp) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) { }
    }
  }
}

function scheduleSave(immediate = false) {
  if (immediate) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    flushToDisk();
    return;
  }
  if (!saveTimer) saveTimer = setTimeout(flushToDisk, 350);
}

const hasMobile = (l) => Boolean(l?.mobilePhone || l?.isMobile);
const hasWhatsapp = (l) => Boolean(l?.whatsappLink || l?.whatsappAvailable || hasMobile(l));
const hasEmail = (l) => Boolean(l?.email || (Array.isArray(l?.emails) && l.emails.length > 0));
const leadSubcatLabel = (l, fb) => titleCase(cleanLabel(l?.matchedSubcategory || l?.subcategory || l?.category || fb, cleanLabel(fb, 'General')));
const leadSublocLabel = (l, fb) => cleanLabel(l?.zone || l?.zoneName || l?.locality || l?.suburb || fb, cleanLabel(fb, 'Central Zone'));

function resolveFolder(idOrSession) {
  if (!idOrSession) return null;
  if (foldersMap.has(idOrSession)) return foldersMap.get(idOrSession);
  const mappedId = sessionToFolder.get(idOrSession);
  return mappedId ? foldersMap.get(mappedId) || null : null;
}

function sanitizeZonesSnapshot(zones) {
  if (!Array.isArray(zones)) return [];
  return zones
    .filter((z) => z && z.name)
    .map((z) => ({
      name: String(z.name),
      lat: Number(z.lat) || 0,
      lng: Number(z.lng) || 0,
      radiusKm: Number(z.radiusKm) || 3,
      stage: z.stage || undefined,
      searchLocation: z.searchLocation || undefined,
      districtName: z.districtName || undefined,
      rawUnitName: z.rawUnitName || undefined
    }));
}

function mergeCompletedIndices(existingList = [], incomingSingle = null, incomingList = null) {
  const set = new Set(Array.isArray(existingList) ? existingList.filter((n) => Number.isInteger(n) && n >= 0) : []);
  if (Number.isInteger(incomingSingle) && incomingSingle >= 0) set.add(incomingSingle);
  if (Array.isArray(incomingList)) {
    for (const n of incomingList) {
      if (Number.isInteger(n) && n >= 0) set.add(n);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

function attachSessionToFolder({ folderId, sessionId, query, city, country, totalZones = 1, completedZones = 0, completedZoneIndices = null, zonesSnapshot = null, zoneMode = '', subcategoriesPlanned = [], status = 'complete', isMaster = false, scope = '', ownerUserId = 'default', searchSandboxId = '', ts = Date.now() }) {
  const existing = foldersMap.get(folderId);
  const planned = Array.isArray(subcategoriesPlanned) ? subcategoriesPlanned.filter(Boolean) : [];
  if (existing) {
    if (sessionId && !existing.sessionIds.includes(sessionId)) existing.sessionIds.push(sessionId);
    if (planned.length > 0 && status === 'running') {
      existing.subcategoriesPlanned = Array.from(new Set(planned));
    } else if (planned.length > 0) {
      existing.subcategoriesPlanned = Array.from(new Set([...(existing.subcategoriesPlanned || []), ...planned]));
    }
    existing.totalZones = Math.max(existing.totalZones || 1, Number(totalZones || 1));
    existing.completedZoneIndices = mergeCompletedIndices(existing.completedZoneIndices, null, completedZoneIndices);
    existing.completedZones = Math.max(existing.completedZones || 0, existing.completedZoneIndices.length, Number(completedZones || 0));
    if (Array.isArray(zonesSnapshot) && zonesSnapshot.length > 0 && (!Array.isArray(existing.zonesSnapshot) || existing.zonesSnapshot.length < zonesSnapshot.length)) {
      existing.zonesSnapshot = sanitizeZonesSnapshot(zonesSnapshot);
    }
    if (zoneMode && !existing.zoneMode) existing.zoneMode = zoneMode;
    if (isMaster) existing.isMaster = true;
    if (scope && !existing.scope) existing.scope = scope;
    if (ownerUserId && (!existing.ownerUserId || existing.ownerUserId === 'default')) existing.ownerUserId = ownerUserId;
    if (searchSandboxId) existing.searchSandboxId = searchSandboxId;
    if (status === 'running') {
      existing.status = 'running';
      existing.interrupted = false;
    }
    existing.updatedAt = Math.max(existing.updatedAt || 0, ts);
  } else {
    const mergedIndices = mergeCompletedIndices([], null, completedZoneIndices);
    foldersMap.set(folderId, {
      id: folderId,
      title: makeFolderTitle(query, city, country),
      query: cleanLabel(normalizeCategory(query).value || query, 'Leads'),
      city: cleanLabel(normalizeLocation(city).value || city, 'City'),
      country: String(country || 'IN').toUpperCase(),
      isMaster: Boolean(isMaster),
      scope: scope || (isMaster ? 'district' : 'city'),
      zoneMode: zoneMode || '',
      ownerUserId: ownerUserId || 'default',
      searchSandboxId: searchSandboxId || (sessionId ? `sbx_${sessionId}` : ''),
      sessionIds: sessionId ? [sessionId] : [],
      runsMeta: {},
      status,
      interrupted: status === 'stopped',
      stopReason: '',
      totalZones: Math.max(1, Number(totalZones || 1)),
      completedZones: Math.max(mergedIndices.length, Number(completedZones || 0)),
      completedZoneIndices: mergedIndices,
      zonesSnapshot: sanitizeZonesSnapshot(zonesSnapshot),
      subcategoriesPlanned: planned,
      createdAt: ts,
      updatedAt: ts
    });
  }
  const f = foldersMap.get(folderId);
  if (sessionId) {
    sessionToFolder.set(sessionId, folderId);
    f.runsMeta = f.runsMeta || {};
    if (!f.runsMeta[sessionId]) {
      f.runsMeta[sessionId] = { sessionId, startedAt: ts, totalZones: Number(totalZones || 1), completedZones: Number(completedZones || 0) };
    }
  }
  summaryCache.delete(folderId);
  return f;
}

function backfillFromStore() {
  let changed = false;
  for (const sid of store.getSessionIds()) {
    if (!sid || sessionToFolder.has(sid)) continue;
    const leads = store.getVendorsBySession(sid);
    if (!leads.length) continue;
    const sample = leads[0] || {};
    const query = cleanLabel(sample.query || sample.category, 'Business Leads');
    const city = cleanLabel(sample.city || sample.locality, 'Target City');
    const country = String(sample.country || 'IN').toUpperCase();
    const fid = makeCanonicalFolderId(query, city, country);
    const ts = Number(sample.createdAt || sample.timestamp || Date.now());
    const zoneCount = Math.max(1, new Set(leads.map((l) => leadSublocLabel(l, city))).size);
    attachSessionToFolder({ folderId: fid, sessionId: sid, query, city, country, totalZones: zoneCount, completedZones: zoneCount, status: 'complete', ts });
    changed = true;
  }

  // Group orphan leads missing sessionId into canonical folder & bind into store index
  const orphanIds = new Map();
  const orphanMeta = new Map();
  for (const l of store.getAllVendors()) {
    if (l.sessionId) continue;
    const query = cleanLabel(l.query || l.category, 'Leads');
    const city = cleanLabel(l.city || l.locality, 'Global');
    const country = String(l.country || 'IN').toUpperCase();
    const sid = `legacy_${slugKey(query)}_${slugKey(city)}_${country.toLowerCase()}`;
    l.sessionId = sid;
    if (!orphanMeta.has(sid)) orphanMeta.set(sid, { query, city, country });
    if (!orphanIds.has(sid)) orphanIds.set(sid, []);
    if (l.id) orphanIds.get(sid).push(l.id);
  }
  for (const [sid, meta] of orphanMeta.entries()) {
    const ids = orphanIds.get(sid) || [];
    if (ids.length > 0 && typeof store.bindLeadsToSession === 'function') {
      store.bindLeadsToSession(sid, ids);
    }
    const fid = makeCanonicalFolderId(meta.query, meta.city, meta.country);
    attachSessionToFolder({ folderId: fid, sessionId: sid, ...meta, status: 'complete' });
    changed = true;
  }

  // Prune only structurally empty folder records (no runs attached). A folder
  // with a run that produced zero leads is still a real, resumable record.
  for (const [fid, f] of Array.from(foldersMap.entries())) {
    if (!Array.isArray(f.sessionIds) || f.sessionIds.length === 0) {
      foldersMap.delete(fid);
      summaryCache.delete(fid);
      changed = true;
    }
  }
  if (changed) scheduleSave(true);
}

function initFolderStore() {
  try {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
    try {
      for (const name of fs.readdirSync(DB_DIR)) {
        if (name.startsWith('scrape_folders.json.') && name.endsWith('.tmp')) {
          try { fs.unlinkSync(path.join(DB_DIR, name)); } catch (_) { }
        }
      }
    } catch (_) { }
    if (fs.existsSync(FOLDERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FOLDERS_FILE, 'utf8'));
      const list = Array.isArray(parsed?.folders) ? parsed.folders : [];
      for (const f of list) {
        if (!f || !f.query) continue;
        // Keep run-scoped folder ids stable across restarts; only legacy records
        // without a usable id are re-keyed to the canonical query/city id.
        const fid = (f.id && String(f.id).startsWith('fld_'))
          ? String(f.id)
          : makeCanonicalFolderId(f.query, f.city, f.country);
        const sids = Array.isArray(f.sessionIds) && f.sessionIds.length ? f.sessionIds : (f.id && !f.id.startsWith('fld_') ? [f.id] : []);
        const totalZ = Number(f.totalZones || 0);
        const doneZ = Math.max(Number(f.completedZones || 0), Array.isArray(f.completedZoneIndices) ? f.completedZoneIndices.length : 0);
        const wasInterruptedRunning = f.status === 'running' && (totalZ <= 0 || doneZ < totalZ);
        const status = f.status === 'running' ? (wasInterruptedRunning ? 'stopped' : 'complete') : (f.status || 'complete');
        if (sids.length === 0) continue;
        for (const sid of sids) {
          const restored = attachSessionToFolder({
            folderId: fid, sessionId: sid, query: f.query, city: f.city, country: f.country,
            totalZones: f.totalZones, completedZones: doneZ,
            completedZoneIndices: f.completedZoneIndices, zonesSnapshot: f.zonesSnapshot,
            zoneMode: f.zoneMode || '',
            subcategoriesPlanned: f.subcategoriesPlanned,
            isMaster: Boolean(f.isMaster), scope: f.scope || '',
            ownerUserId: f.ownerUserId || 'default',
            searchSandboxId: f.searchSandboxId || '',
            status, ts: f.updatedAt || f.createdAt || Date.now()
          });
          if (restored && wasInterruptedRunning) {
            restored.interrupted = true;
            restored.stopReason = 'server_restarted';
          }
          if (restored && f.runsMeta && typeof f.runsMeta === 'object') {
            restored.runsMeta = { ...(restored.runsMeta || {}), ...f.runsMeta };
          }
          if (restored && f.userArchived) {
            restored.userArchived = true;
            restored.archivedAt = f.archivedAt || f.updatedAt || Date.now();
          }
        }
      }
    }
  } catch (_) { }

  backfillFromStore();
  scheduleSave(true);
  const lastInvalidated = new Map();
  store.registerChangeListener((sessionIds) => {
    const now = Date.now();
    for (const sid of sessionIds) {
      const fid = sessionToFolder.get(sid) || sid;
      if (!fid) continue;
      const folder = foldersMap.get(fid);
      const prev = lastInvalidated.get(fid) || 0;
      if (!folder || folder.status !== 'running' || (now - prev) >= 2000) {
        summaryCache.delete(fid);
        lastInvalidated.set(fid, now);
      }
    }
  });
}

function startFolder({ sessionId, query, city, country, totalZones = 1, completedZones = 0, completedZoneIndices = null, zonesSnapshot = null, zoneMode = '', subcategoriesPlanned = [], isMaster = false, scope = '', ownerUserId = 'default', searchSandboxId = '', folderId = '' }) {
  if (!sessionId) return null;
  // One folder per search run unless the caller explicitly resumes an existing folder.
  const fid = folderId || makeCanonicalFolderId(query, city, country, ownerUserId, sessionId);
  const folder = attachSessionToFolder({
    folderId: fid, sessionId, query, city, country, totalZones, completedZones, completedZoneIndices, zonesSnapshot, zoneMode, subcategoriesPlanned, isMaster, scope, ownerUserId, searchSandboxId, status: 'running', ts: Date.now()
  });
  scheduleSave(true);
  return folder;
}

function updateFolderProgress(sessionIdOrFolderId, { completedZones, completedZoneIndex = null, completedZoneIndices = null, resetCompletedIndices = false, status, totalZones, stopReason = '', zonesSnapshot = null, zoneMode = '' } = {}) {
  const folder = resolveFolder(sessionIdOrFolderId);
  if (!folder) return null;
  const runSid = folder.runsMeta?.[sessionIdOrFolderId]
    ? sessionIdOrFolderId
    : (Array.isArray(folder.sessionIds) && folder.sessionIds.length ? folder.sessionIds[folder.sessionIds.length - 1] : null);
  folder.completedZoneIndices = resetCompletedIndices && Array.isArray(completedZoneIndices)
    ? mergeCompletedIndices([], completedZoneIndex, completedZoneIndices)
    : mergeCompletedIndices(folder.completedZoneIndices, completedZoneIndex, completedZoneIndices);
  const effectiveDone = resetCompletedIndices
    ? folder.completedZoneIndices.length
    : Math.max(folder.completedZones || 0, folder.completedZoneIndices.length, Number.isFinite(completedZones) ? Number(completedZones) : 0);
  if (runSid && folder.runsMeta?.[runSid]) {
    folder.runsMeta[runSid].completedZones = effectiveDone;
  }
  folder.completedZones = effectiveDone;
  if (Number.isFinite(totalZones)) folder.totalZones = Math.max(folder.totalZones || 1, Number(totalZones));
  if (Array.isArray(zonesSnapshot) && zonesSnapshot.length > 0) folder.zonesSnapshot = sanitizeZonesSnapshot(zonesSnapshot);
  if (zoneMode) folder.zoneMode = zoneMode;
  if (status) {
    folder.status = status;
    folder.interrupted = status === 'stopped' || status === 'error';
  }
  if (stopReason) folder.stopReason = String(stopReason);
  folder.updatedAt = Date.now();
  summaryCache.delete(folder.id);
  scheduleSave(status === 'complete' || status === 'stopped' || status === 'error' || Number.isInteger(completedZoneIndex));
  return folder;
}

function matchesSegment(l, segment) {
  if (!segment || segment === 'all') return true;
  if (segment === 'mobile') return hasMobile(l);
  if (segment === 'whatsapp') return hasWhatsapp(l);
  if (segment === 'email') return hasEmail(l);
  if (segment === 'website') return Boolean(l?.website);
  if (segment === 'no_website') return !l?.website;
  return true;
}

function buildTreeBuckets(folder, leads, { subcategory = '', sublocation = '', segment = '', runSessionId = '' } = {}) {
  const subcatFilter = slugKey(subcategory);
  const sublocFilter = slugKey(sublocation);

  let filtered = leads;
  if (subcategory) filtered = filtered.filter((l) => slugKey(leadSubcatLabel(l, folder.query)) === subcatFilter);
  if (sublocation) filtered = filtered.filter((l) => slugKey(leadSublocLabel(l, folder.city)) === sublocFilter);
  if (segment) filtered = filtered.filter((l) => matchesSegment(l, segment));
  if (runSessionId) filtered = filtered.filter((l) => l.sessionId === runSessionId || (Array.isArray(l.sessionIds) && l.sessionIds.includes(runSessionId)));

  const subcats = new Map();
  for (const planned of folder.subcategoriesPlanned || []) {
    const label = titleCase(cleanLabel(planned, ''));
    const k = slugKey(label);
    if (label && !subcats.has(k)) subcats.set(k, { key: k, name: label, leadCount: 0, mobileCount: 0, whatsappCount: 0, emailCount: 0 });
  }
  for (const l of (sublocation ? leads.filter((x) => slugKey(leadSublocLabel(x, folder.city)) === sublocFilter) : leads)) {
    const label = leadSubcatLabel(l, folder.query);
    const k = slugKey(label);
    const b = subcats.get(k) || { key: k, name: label, leadCount: 0, mobileCount: 0, whatsappCount: 0, emailCount: 0 };
    b.leadCount += 1;
    if (hasMobile(l)) b.mobileCount += 1;
    if (hasWhatsapp(l)) b.whatsappCount += 1;
    if (hasEmail(l)) b.emailCount += 1;
    subcats.set(k, b);
  }

  const sublocs = new Map();
  for (const l of (subcategory ? leads.filter((x) => slugKey(leadSubcatLabel(x, folder.query)) === subcatFilter) : leads)) {
    const label = leadSublocLabel(l, folder.city);
    const k = slugKey(label);
    const b = sublocs.get(k) || { key: k, name: label, leadCount: 0, mobileCount: 0, whatsappCount: 0, emailCount: 0 };
    b.leadCount += 1;
    if (hasMobile(l)) b.mobileCount += 1;
    if (hasWhatsapp(l)) b.whatsappCount += 1;
    if (hasEmail(l)) b.emailCount += 1;
    sublocs.set(k, b);
  }

  const segments = [
    { key: 'mobile', name: 'Direct Mobiles', leadCount: leads.filter((l) => hasMobile(l)).length },
    { key: 'whatsapp', name: 'WhatsApp Ready', leadCount: leads.filter((l) => hasWhatsapp(l)).length },
    { key: 'email', name: 'Verified Emails', leadCount: leads.filter((l) => hasEmail(l)).length },
    { key: 'website', name: 'Official Websites', leadCount: leads.filter((l) => Boolean(l?.website)).length },
    { key: 'no_website', name: 'No Website (Prospects)', leadCount: leads.filter((l) => !l?.website).length }
  ];

  const runs = (folder.sessionIds || []).map((sid, idx) => {
    const runLeads = store.getVendorsBySession(sid);
    const meta = folder.runsMeta?.[sid] || {};
    return {
      key: sid,
      name: `Sweep Run #${idx + 1}`,
      sessionId: sid,
      startedAt: meta.startedAt || folder.createdAt,
      leadCount: runLeads.length,
      mobileCount: runLeads.filter((l) => hasMobile(l)).length,
      whatsappCount: runLeads.filter((l) => hasWhatsapp(l)).length
    };
  }).filter((r) => r.leadCount > 0 || folder.status === 'running').reverse();

  const sortBuckets = (m) => Array.from(m.values()).sort((a, b) => b.leadCount - a.leadCount || a.name.localeCompare(b.name));
  return { filteredLeads: filtered, subcategories: sortBuckets(subcats), sublocations: sortBuckets(sublocs), segments, runs };
}

function getFilteredFolderLeads(folder) {
  const raw = store.getVendorsBySessionIds(folder?.sessionIds || []);
  if (!raw.length || !folder?.query) return raw;
  try {
    const { classifyQuery, passesUniversalPurityGate } = require('./taxonomy/classifier');
    const spec = classifyQuery(folder.query, folder.country || 'IN');
    if (!spec) return raw;
    // On read/resume of existing folders, strip cross-domain medical/unsafe/rejected contamination
    // while keeping strictFilterRe lenient ONLY if name/category wasn't contaminated, so legacy synthetic rows stay safe.
    const readSpec = { ...spec, strictFilterRe: null };
    return raw.filter((l) => passesUniversalPurityGate({ ...l, query: folder.query }, readSpec));
  } catch (_) {
    return raw;
  }
}

function summarizeFolder(folder) {
  if (!folder) return null;
  if (summaryCache.has(folder.id)) return summaryCache.get(folder.id);

  const leads = getFilteredFolderLeads(folder);
  const tree = buildTreeBuckets(folder, leads);
  let mobileCount = 0; let whatsappCount = 0; let emailCount = 0;
  for (const l of leads) {
    if (hasMobile(l)) mobileCount += 1;
    if (hasWhatsapp(l)) whatsappCount += 1;
    if (hasEmail(l)) emailCount += 1;
  }

  const summary = {
    ...folder,
    totalLeads: leads.length,
    leadCount: leads.length,
    count: leads.length,
    phoneCount: mobileCount,
    mobileCount,
    whatsappCount,
    emailCount,
    subcategoriesCount: tree.subcategories.length,
    sublocationsCount: tree.sublocations.length,
    runsCount: tree.runs.length,
    subcategories: tree.subcategories,
    sublocations: tree.sublocations,
    segments: tree.segments,
    runs: tree.runs
  };
  summaryCache.set(folder.id, summary);
  return summary;
}

function canAccessFolder(folder, viewerUserId = null, isAdmin = false) {
  if (!folder) return false;
  if (isAdmin) return true;
  const uid = String(viewerUserId || '').trim();
  if (!uid || uid === 'default' || uid === '__unowned__') return false;
  const folderOwner = String(folder.ownerUserId || '').trim();
  if (!folderOwner || folderOwner === 'default') return false;
  return folderOwner === uid;
}

function canAccessFolderById(idOrSession, viewerUserId = null, isAdmin = false) {
  return canAccessFolder(resolveFolder(idOrSession), viewerUserId, isAdmin);
}

function listFolders(viewerUserId = null, isAdmin = false) {
  backfillFromStore();
  const uid = String(viewerUserId || '').trim();
  return Array.from(foldersMap.values())
    .filter((f) => !f.userArchived)
    .filter((f) => canAccessFolder(f, uid, isAdmin))
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
    .map(summarizeFolder)
    .filter((f) => f && (f.totalLeads > 0 || f.status === 'running'));
}

function listAllFoldersForAdmin() {
  backfillFromStore();
  return Array.from(foldersMap.values())
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
    .map((f) => {
      const summary = summarizeFolder(f);
      return summary ? { ...summary, userArchived: Boolean(f.userArchived) } : null;
    })
    .filter(Boolean);
}

function getFolderDetail(idOrSession, filters = {}) {
  const folder = resolveFolder(idOrSession);
  if (!folder) return null;
  const leads = getFilteredFolderLeads(folder);
  const tree = buildTreeBuckets(folder, leads, filters);
  return {
    folder: summarizeFolder(folder),
    activeFilter: {
      subcategory: filters.subcategory || null,
      sublocation: filters.sublocation || null,
      segment: filters.segment || null,
      runSessionId: filters.runSessionId || null
    },
    subcategories: tree.subcategories,
    sublocations: tree.sublocations,
    segments: tree.segments,
    runs: tree.runs,
    leads: tree.filteredLeads
  };
}

function deleteFolder(idOrSession) {
  const folder = resolveFolder(idOrSession);
  if (!folder) return null;
  const meta = {
    deleted: true,
    folderId: folder.id,
    query: folder.query,
    city: folder.city,
    country: folder.country,
    sessionIds: [...(folder.sessionIds || [])]
  };
  // Hide from Client/Master cockpit & replay immediately, retain metadata for Admin vault unless purged
  folder.userArchived = true;
  folder.archivedAt = Date.now();
  folder.status = 'archived';
  for (const sid of meta.sessionIds) {
    store.deleteSession(sid);
  }
  summaryCache.delete(folder.id);
  scheduleSave(true);
  return meta;
}

function purgeFoldersByQuery(rawQuery, { forcePermanentDelete = false } = {}) {
  if (!forcePermanentDelete && process.env.ALLOW_DESTRUCTIVE_PURGE !== '1') return 0;
  const qTarget = String(rawQuery || '').trim().toLowerCase();
  if (!qTarget) return 0;
  let removed = 0;
  for (const [fid, f] of Array.from(foldersMap.entries())) {
    const fq = String(f?.query || '').trim().toLowerCase();
    if (fq === qTarget || fq.includes(qTarget) || fid.includes(slugKey(qTarget))) {
      for (const sid of f.sessionIds || []) sessionToFolder.delete(sid);
      summaryCache.delete(fid);
      foldersMap.delete(fid);
      removed += 1;
    }
  }
  if (removed > 0) flushToDisk();
  return removed;
}

function resetAllFolders({ forcePermanentDelete = false } = {}) {
  if (!forcePermanentDelete && process.env.NODE_ENV === 'production') return;
  foldersMap.clear();
  sessionToFolder.clear();
  summaryCache.clear();
  try { if (fs.existsSync(FOLDERS_FILE)) fs.unlinkSync(FOLDERS_FILE); } catch (_) { }
}

function listRestartInterruptedFolders() {
  return Array.from(foldersMap.values())
    .filter((f) => {
      if (!f || f.userArchived || f.status === 'complete' || f.status === 'completed') return false;
      const done = Math.max(Number(f.completedZones || 0), Array.isArray(f.completedZoneIndices) ? f.completedZoneIndices.length : 0);
      const total = Math.max(1, Number(f.totalZones || 1));
      return f.stopReason === 'server_restarted' && done < total;
    })
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

function findInterruptedMatchingFolder({ query, city, country = 'IN', ownerUserId = 'default', isMaster = false, maxAgeMs = 24 * 3600 * 1000 } = {}) {
  const qNorm = cleanLabel(normalizeCategory(query || '').value || query, '').toLowerCase();
  const cNorm = cleanLabel(normalizeLocation(city || '').value || city, '').toLowerCase();
  const cc = String(country || 'IN').toUpperCase();
  const own = String(ownerUserId || 'default');
  if (!qNorm || !cNorm) return null;
  const now = Date.now();
  return Array.from(foldersMap.values())
    .filter((f) => {
      if (!f || f.userArchived || f.status === 'complete' || f.status === 'completed') return false;
      if (Boolean(f.isMaster) !== Boolean(isMaster)) return false;
      if (String(f.country || 'IN').toUpperCase() !== cc) return false;
      if (String(f.ownerUserId || 'default') !== own) return false;
      if (now - Number(f.updatedAt || f.createdAt || 0) > maxAgeMs) return false;
      if (f.stopReason !== 'server_restarted' && f.stopReason !== 'partial_interrupted') return false;
      const done = Math.max(Number(f.completedZones || 0), Array.isArray(f.completedZoneIndices) ? f.completedZoneIndices.length : 0);
      const total = Math.max(1, Number(f.totalZones || 1));
      if (done >= total) return false;
      return String(f.query || '').toLowerCase() === qNorm && String(f.city || '').toLowerCase() === cNorm;
    })
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))[0] || null;
}

function firstUncompletedZoneIndex(folder) {
  const total = Math.max(1, Number(folder?.totalZones || folder?.zonesSnapshot?.length || 1));
  const indices = Array.isArray(folder?.completedZoneIndices) ? folder.completedZoneIndices : [];
  if (indices.length > 0) {
    const doneSet = new Set(indices.filter((n) => Number.isInteger(n) && n >= 0 && n < total));
    for (let i = 0; i < total; i++) {
      if (!doneSet.has(i)) return i;
    }
    return 0;
  }
  return Math.min(Math.max(0, Number(folder?.completedZones || 0)), Math.max(0, total - 1));
}

initFolderStore();

module.exports = {
  startFolder,
  updateFolderProgress,
  firstUncompletedZoneIndex,
  listRestartInterruptedFolders,
  findInterruptedMatchingFolder,
  scheduleSave,
  listFolders,
  listAllFoldersForAdmin,
  canAccessFolder,
  canAccessFolderById,
  getFolderDetail,
  deleteFolder,
  purgeFoldersByQuery,
  resetAllFolders,
  makeCanonicalFolderId,
  getFolderIdForSession,
  slugKey
};
