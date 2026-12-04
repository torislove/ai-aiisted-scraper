'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { STARTER_CLIENT_SEARCHES, STARTER_MASTER_SAMPLES } = require('./planAccess');
const deviceTrialLock = require('./deviceTrialLock');

const root = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, String(process.env.SANDBOX_USER_ID || 'default'), 'db')
  : path.resolve(__dirname, '../../db');
fs.mkdirSync(root, { recursive: true });
const db = new Database(path.join(root, 'search_usage.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.exec(`
  CREATE TABLE IF NOT EXISTS search_allowances (
    user_id TEXT PRIMARY KEY,
    client_remaining INTEGER NOT NULL,
    master_remaining INTEGER NOT NULL,
    trial_started_at TEXT NOT NULL,
    trial_expires_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS search_reservations (
    user_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    edition TEXT NOT NULL,
    status TEXT NOT NULL,
    trial INTEGER NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    limits_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, idempotency_key)
  );
  CREATE TABLE IF NOT EXISTS search_reservation_sessions (
    user_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, session_id),
    FOREIGN KEY (user_id, idempotency_key) REFERENCES search_reservations(user_id, idempotency_key)
  );
  CREATE TABLE IF NOT EXISTS plan_quotas (
    user_id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    remaining_scrapes INTEGER NOT NULL,
    expires_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS search_resume_requests (
    user_id TEXT NOT NULL,
    source_session_id TEXT NOT NULL,
    edition TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, source_session_id, edition)
  );
`);

function ensureColumn(table, name, declaration) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((column) => column.name === name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${declaration}`);
  }
}

ensureColumn('search_reservations', 'limits_json', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('search_reservations', 'result_json', "TEXT NOT NULL DEFAULT '{}'");

function parseJson(value) {
  try { return JSON.parse(String(value || '{}')); } catch (_) { return {}; }
}

function mapReservation(row) {
  if (!row) return null;
  return {
    userId: row.user_id,
    idempotencyKey: row.idempotency_key,
    edition: row.edition,
    status: row.status,
    trial: Boolean(row.trial),
    sessionId: row.session_id || '',
    limits: parseJson(row.limits_json),
    result: parseJson(row.result_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function countFromUser(value, fallback) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.min(fallback, Math.max(0, Math.floor(count))) : fallback;
}

const PAID_PLAN_SPECS = {
  hourly: { scrapes: 5, durationMs: 3600_000 },
  pass_1h: { scrapes: 5, durationMs: 3600_000 },
  sprint_5h: { scrapes: 20, durationMs: 5 * 3600_000 },
  pass_5h: { scrapes: 20, durationMs: 5 * 3600_000 },
  weekly: { scrapes: 80, durationMs: 7 * 86400_000 },
  pass_1w: { scrapes: 80, durationMs: 7 * 86400_000 },
  pro: { scrapes: 40, durationMs: 30 * 86400_000 },
  enterprise: { scrapes: 150, durationMs: 30 * 86400_000 },
  premium_server: { scrapes: 500, durationMs: 30 * 86400_000 },
  pack_5_scrapes: { scrapes: 5, durationMs: 0 },
  pack_20_scrapes: { scrapes: 20, durationMs: 0 },
  pack_100_scrapes: { scrapes: 100, durationMs: 0 }
};

function getStarterFreeLimits() {
  try {
    const siteConfigStore = require('./siteConfigStore');
    const fq = siteConfigStore.getSiteConfig()?.pricing?.freeQuota;
    return {
      client: Math.max(0, Math.floor(Number(fq?.clientScrapes ?? STARTER_CLIENT_SEARCHES))),
      master: Math.max(0, Math.floor(Number(fq?.masterScrapes ?? STARTER_MASTER_SAMPLES)))
    };
  } catch (_) {
    return { client: STARTER_CLIENT_SEARCHES, master: STARTER_MASTER_SAMPLES };
  }
}

function isStrictQuotaActive() {
  if (process.env.ENFORCE_LOCAL_QUOTA === '0') return false;
  if (process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT || process.env.ENFORCE_LOCAL_QUOTA === '1') {
    return true;
  }
  try {
    const siteConfigStore = require('./siteConfigStore');
    return siteConfigStore.getSiteConfig()?.pricing?.strictQuotaMode !== false;
  } catch (_) {
    return true;
  }
}

const PAID_PLANS = new Set(Object.keys(PAID_PLAN_SPECS));

function reserve(user, { edition = 'client', idempotencyKey = '', deviceMeta = null } = {}) {
  const userId = String(user?.id || user?.uid || '').trim();
  const lane = String(edition || 'client').toLowerCase() === 'master' ? 'master' : 'client';
  const key = String(idempotencyKey || '').trim().slice(0, 120);
  if (!userId) throw Object.assign(new Error('Authentication required.'), { statusCode: 401 });
  if (!key) throw Object.assign(new Error('A search idempotency key is required.'), { statusCode: 400 });

  const now = new Date().toISOString();
  const plan = String(user.plan || 'starter').toLowerCase();
  const admin = user.role === 'admin' || user.role === 'superadmin';
  const localDevUnlimited = !isStrictQuotaActive();
  const paid = PAID_PLANS.has(plan) || localDevUnlimited;
  const trial = !admin && !paid;
  const strictPaid = !admin && !localDevUnlimited && PAID_PLANS.has(plan);
  if (trial && deviceMeta) {
    const claim = deviceTrialLock.checkAndClaimFreeTrial(userId, deviceMeta);
    if (!claim.allowed) {
      throw Object.assign(new Error('Free trial already used on this computer (one free trial account per system). Go with a paid plan to continue.'), {
        statusCode: 403, reason: 'device_trial_exhausted', upgradeRequired: true
      });
    }
  }
  const allowance = db.prepare('SELECT * FROM search_allowances WHERE user_id=?').get(userId);
  const start = Date.parse(user.trialStartedAt || allowance?.trial_started_at || now);
  const expires = NaN;

  const transaction = db.transaction(() => {
    const prior = db.prepare('SELECT * FROM search_reservations WHERE user_id=? AND idempotency_key=?').get(userId, key);
    if (prior?.status === 'accepted') return { ...mapReservation(prior), duplicate: true, remaining: null };
    if (prior?.status === 'pending') {
      throw Object.assign(new Error('This search request is already being accepted.'), { statusCode: 409 });
    }
    const freeLimits = getStarterFreeLimits();
    if (prior?.status === 'released' && prior.trial) {
      const previousField = prior.edition === 'master' ? 'master_remaining' : 'client_remaining';
      const previousCeiling = prior.edition === 'master' ? freeLimits.master : freeLimits.client;
      db.prepare(`UPDATE search_allowances SET ${previousField}=MIN(?, ${previousField}+1), updated_at=? WHERE user_id=?`)
        .run(previousCeiling, now, userId);
    }

    if (trial && plan !== 'starter') {
      throw Object.assign(new Error(lane === 'master' ? 'Master execution requires an Enterprise plan.' : 'This plan is not active for Client searches.'), {
        statusCode: 403, reason: 'upgrade_required', upgradeRequired: true
      });
    }

    let remaining = null;
    if (trial) {
      const startedIso = Number.isFinite(start) ? new Date(start).toISOString() : now;
      const expiresIso = '';
      const userClientInit = user.deviceTrialBlocked ? 0 : countFromUser(user.clientSearchesRemaining, freeLimits.client);
      const userMasterInit = user.deviceTrialBlocked ? 0 : countFromUser(user.masterSampleSearchesRemaining, freeLimits.master);
      db.prepare(`INSERT OR IGNORE INTO search_allowances
        (user_id, client_remaining, master_remaining, trial_started_at, trial_expires_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(userId, userClientInit, userMasterInit, startedIso, expiresIso, now);

      const row = db.prepare('SELECT client_remaining, master_remaining FROM search_allowances WHERE user_id=?').get(userId);
      const field = lane === 'master' ? 'master_remaining' : 'client_remaining';
      const rawRem = Number(row?.[field]);
      remaining = Number.isFinite(rawRem) ? Math.max(0, Math.floor(rawRem)) : 0;
      if (remaining <= 0) {
        const reason = user.deviceTrialBlocked
          ? 'device_trial_exhausted'
          : (lane === 'master' ? 'master_samples_exhausted' : 'client_searches_exhausted');
        const msg = user.deviceTrialBlocked
          ? 'Free trial already used on this computer (one free trial account per system). Go with a paid plan to continue.'
          : (lane === 'master'
            ? `Your ${freeLimits.master} free Master scrape(s) are used. Upgrade or apply a promo code to continue.`
            : `Your ${freeLimits.client} free Client city scrapes are used. Upgrade or apply a promo code to continue.`);
        throw Object.assign(new Error(msg), { statusCode: 403, reason, upgradeRequired: true });
      }
      db.prepare(`UPDATE search_allowances SET ${field}=?, updated_at=? WHERE user_id=?`).run(remaining - 1, now, userId);
      try {
        const authPath = require.resolve('../auth');
        const authMod = require.cache[authPath]?.exports;
        const userField = lane === 'master' ? 'masterSampleSearchesRemaining' : 'clientSearchesRemaining';
        if (typeof authMod?.updateUser === 'function') {
          authMod.updateUser(userId, { [userField]: remaining - 1 });
        }
      } catch (_) {}
    } else if (strictPaid) {
      const spec = PAID_PLAN_SPECS[plan];
      const existing = db.prepare('SELECT * FROM plan_quotas WHERE user_id=?').get(userId);
      const defaultExp = spec.durationMs > 0 ? new Date(Date.now() + spec.durationMs).toISOString() : '';
      let qRow = existing;
      if (!qRow || qRow.plan_id !== plan) {
        const initRem = Number.isFinite(Number(user.scrapesRemaining)) ? Math.max(0, Number(user.scrapesRemaining)) : spec.scrapes;
        const initExp = user.planExpiresAt || defaultExp;
        db.prepare(`INSERT INTO plan_quotas(user_id, plan_id, remaining_scrapes, expires_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id, remaining_scrapes=excluded.remaining_scrapes, expires_at=excluded.expires_at, updated_at=excluded.updated_at`)
          .run(userId, plan, initRem, initExp, now);
        qRow = db.prepare('SELECT * FROM plan_quotas WHERE user_id=?').get(userId);
      }
      if (qRow.expires_at && Date.parse(qRow.expires_at) <= Date.now()) {
        throw Object.assign(new Error(`Your ${plan.replace(/_/g, ' ')} window has expired. Renew or upgrade your plan to continue.`), {
          statusCode: 403, reason: 'plan_expired', upgradeRequired: true
        });
      }
      remaining = Math.max(0, Number(qRow.remaining_scrapes || 0));
      if (remaining <= 0) {
        throw Object.assign(new Error(`You have used all ${spec.scrapes} scrapes in your ${plan.replace(/_/g, ' ')} allowance.`), {
          statusCode: 403, reason: 'plan_scrapes_exhausted', upgradeRequired: true
        });
      }
      db.prepare('UPDATE plan_quotas SET remaining_scrapes=?, updated_at=? WHERE user_id=?').run(remaining - 1, now, userId);
      try {
        const authPath = require.resolve('../auth');
        const authMod = require.cache[authPath]?.exports;
        if (typeof authMod?.updateUser === 'function') {
          authMod.updateUser(userId, { scrapesRemaining: remaining - 1 });
        }
      } catch (_) {}
    }

    db.prepare(`INSERT INTO search_reservations
      (user_id, idempotency_key, edition, status, trial, session_id, limits_json, result_json, created_at, updated_at)
      VALUES (?, ?, ?, 'pending', ?, '', '{}', '{}', ?, ?)
      ON CONFLICT(user_id, idempotency_key) DO UPDATE SET edition=excluded.edition,
      status='pending', trial=excluded.trial, session_id='', limits_json='{}', result_json='{}', updated_at=excluded.updated_at`)
      .run(userId, key, lane, trial ? 1 : 0, now, now);

    return {
      userId, idempotencyKey: key, edition: lane, status: 'pending', trial,
      remaining: remaining === null ? null : remaining - 1, duplicate: false
    };
  });
  return transaction.immediate();
}

function reserveResume(user, { edition = 'client', idempotencyKey = '', sourceSessionId = '', sourceFolder = null, isSessionLive = false } = {}) {
  const userId = String(user?.id || user?.uid || '').trim();
  const lane = String(edition || 'client').toLowerCase() === 'master' ? 'master' : 'client';
  const baseKey = String(idempotencyKey || '').trim().slice(0, 90);
  const sourceId = String(sourceSessionId || '').trim().slice(0, 120);
  if (!userId) throw Object.assign(new Error('Authentication required.'), { statusCode: 401 });
  if (!baseKey || (!sourceId && !sourceFolder)) throw Object.assign(new Error('A source sweep and idempotency key are required to resume.'), { statusCode: 400 });
  const plan = String(user?.plan || 'starter').toLowerCase();
  const admin = user?.role === 'admin' || user?.role === 'superadmin';
  const localDevUnlimited = !isStrictQuotaActive();
  const bypassStrictResume = admin || PAID_PLANS.has(plan) || localDevUnlimited;
  const folderOwnerOk = sourceFolder && (bypassStrictResume || String(sourceFolder.ownerUserId || 'default') === userId);
  let source = sourceId ? findAcceptedBySession(userId, sourceId, lane) : null;
  if (!source && Array.isArray(sourceFolder?.sessionIds)) {
    for (const sid of sourceFolder.sessionIds) {
      source = findAcceptedBySession(userId, sid, lane);
      if (source) break;
    }
  }
  if (!source && (bypassStrictResume || folderOwnerOk)) {
    source = { trial: !bypassStrictResume && plan === 'starter', limits: {} };
  }
  if (!source) throw Object.assign(new Error('Only a previously accepted sweep in this workspace can be resumed.'), { statusCode: 403 });
  const now = new Date().toISOString();
  const transaction = db.transaction(() => {
    const prior = db.prepare('SELECT * FROM search_reservations WHERE user_id=? AND idempotency_key=?').get(userId, baseKey);
    if (prior?.status === 'accepted' && isSessionLive) return { ...mapReservation(prior), duplicate: true, remaining: null };
    if (prior?.status === 'pending' && isSessionLive) throw Object.assign(new Error('This resume request is already being accepted.'), { statusCode: 409 });
    // Ongoing incomplete folder resumes NEVER consume extra scrape quota (1 complete scrape = 1 credit total).
    const key = prior ? `${baseKey}:r${Date.now().toString(36)}` : baseKey;
    db.prepare(`INSERT INTO search_reservations
      (user_id, idempotency_key, edition, status, trial, session_id, limits_json, result_json, created_at, updated_at)
      VALUES (?, ?, ?, 'pending', 0, '', ?, '{}', ?, ?)
      ON CONFLICT(user_id, idempotency_key) DO UPDATE SET edition=excluded.edition,
      status='pending', trial=0, session_id='', limits_json=excluded.limits_json, result_json='{}', updated_at=excluded.updated_at`)
      .run(userId, key, lane, JSON.stringify(source.limits || {}), now, now);
    db.prepare(`INSERT INTO search_resume_requests(user_id, source_session_id, edition, idempotency_key, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, source_session_id, edition) DO UPDATE SET idempotency_key=excluded.idempotency_key, created_at=excluded.created_at`)
      .run(userId, sourceId || sourceFolder?.id || key, lane, key, now);
    return {
      userId, idempotencyKey: key, edition: lane, status: 'pending', trial: source.trial,
      remaining: null, duplicate: false, resume: true, limits: source.limits || {}, sourceSessionId: sourceId || sourceFolder?.id || ''
    };
  });
  return transaction.immediate();
}

function setLimits(userId, key, limits = {}) {
  const safeLimits = {};
  for (const [name, value] of Object.entries(limits || {})) {
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) safeLimits[name] = Math.floor(number);
  }
  const result = db.prepare(`UPDATE search_reservations SET limits_json=?, updated_at=?
    WHERE user_id=? AND idempotency_key=? AND status='pending'`)
    .run(JSON.stringify(safeLimits), new Date().toISOString(), String(userId || '').trim(), String(key || '').trim());
  return result.changes > 0;
}

function getReservation(userId, key) {
  return mapReservation(db.prepare('SELECT * FROM search_reservations WHERE user_id=? AND idempotency_key=?')
    .get(String(userId || '').trim(), String(key || '').trim()));
}

function complete(userId, key, result = {}) {
  const cleanId = String(userId || '').trim();
  const cleanKey = String(key || '').trim();
  const sessionId = String(result.sessionId || result.runId || '').slice(0, 120);
  const now = new Date().toISOString();
  const resultJson = JSON.stringify({
    ok: Boolean(result.ok),
    sessionId,
    runId: String(result.runId || result.sessionId || '').slice(0, 120),
    isMaster: Boolean(result.isMaster),
    sample: Boolean(result.sample),
    status: String(result.status || 'accepted')
  });
  const transaction = db.transaction(() => {
    const update = db.prepare(`UPDATE search_reservations SET status='accepted', session_id=?, result_json=?, updated_at=?
      WHERE user_id=? AND idempotency_key=? AND status='pending'`)
      .run(sessionId, resultJson, now, cleanId, cleanKey);
    const row = db.prepare('SELECT * FROM search_reservations WHERE user_id=? AND idempotency_key=?').get(cleanId, cleanKey);
    if (update.changes && sessionId) {
      db.prepare('INSERT OR IGNORE INTO search_reservation_sessions(user_id, session_id, idempotency_key, created_at) VALUES (?, ?, ?, ?)')
        .run(cleanId, sessionId, cleanKey, now);
    }
    return mapReservation(row);
  });
  return transaction.immediate();
}

function release(userId, key) {
  const cleanId = String(userId || '').trim();
  const cleanKey = String(key || '').trim();
  const transaction = db.transaction(() => {
    const row = db.prepare('SELECT * FROM search_reservations WHERE user_id=? AND idempotency_key=?').get(cleanId, cleanKey);
    if (!row || row.status !== 'pending') return false;
    if (row.trial) {
      const field = row.edition === 'master' ? 'master_remaining' : 'client_remaining';
      const ceiling = row.edition === 'master' ? STARTER_MASTER_SAMPLES : STARTER_CLIENT_SEARCHES;
      db.prepare(`UPDATE search_allowances SET ${field}=MIN(?, ${field}+1), updated_at=? WHERE user_id=?`)
        .run(ceiling, new Date().toISOString(), cleanId);
    } else {
      db.prepare('UPDATE plan_quotas SET remaining_scrapes=remaining_scrapes+1, updated_at=? WHERE user_id=?')
        .run(new Date().toISOString(), cleanId);
    }
    db.prepare("UPDATE search_reservations SET status='released', updated_at=? WHERE user_id=? AND idempotency_key=?")
      .run(new Date().toISOString(), cleanId, cleanKey);
    db.prepare('DELETE FROM search_resume_requests WHERE user_id=? AND idempotency_key=?').run(cleanId, cleanKey);
    return true;
  });
  return transaction.immediate();
}

function getUsage(userId, user = null) {
  const uid = String(userId || '').trim();
  const row = db.prepare('SELECT * FROM search_allowances WHERE user_id=?').get(uid);
  if (row) return row;
  if (!user || String(user.plan || 'starter').toLowerCase() !== 'starter') return null;
  const started = Date.parse(user.trialStartedAt || '');
  const expires = Date.parse(user.trialExpiresAt || '');
  if (!Number.isFinite(started) || !Number.isFinite(expires)) return null;
  return {
    user_id: uid,
    client_remaining: countFromUser(user.clientSearchesRemaining, STARTER_CLIENT_SEARCHES),
    master_remaining: countFromUser(user.masterSampleSearchesRemaining, STARTER_MASTER_SAMPLES),
    trial_started_at: new Date(started).toISOString(),
    trial_expires_at: new Date(expires).toISOString()
  };
}

function findAcceptedBySession(userId, sessionId, edition = '') {
  const row = db.prepare(`SELECT r.* FROM search_reservations r
    LEFT JOIN search_reservation_sessions s ON s.user_id=r.user_id AND s.idempotency_key=r.idempotency_key
    WHERE r.user_id=? AND (r.session_id=? OR s.session_id=?) AND r.status='accepted'
      AND (?='' OR r.edition=?) ORDER BY r.updated_at DESC LIMIT 1`)
    .get(String(userId || '').trim(), String(sessionId || '').trim(), String(sessionId || '').trim(), String(edition || '').trim(), String(edition || '').trim());
  return mapReservation(row);
}

function linkSession(userId, key, sessionId) {
  const cleanId = String(userId || '').trim();
  const cleanKey = String(key || '').trim();
  const cleanSession = String(sessionId || '').trim().slice(0, 120);
  if (!cleanId || !cleanKey || !cleanSession) return false;
  const result = db.prepare(`INSERT OR IGNORE INTO search_reservation_sessions(user_id, session_id, idempotency_key, created_at)
    SELECT user_id, ?, idempotency_key, ? FROM search_reservations
    WHERE user_id=? AND idempotency_key=? AND status='accepted'`)
    .run(cleanSession, new Date().toISOString(), cleanId, cleanKey);
  return result.changes > 0 || Boolean(findAcceptedBySession(cleanId, cleanSession));
}

function grantBonusScrapes(userId, { clientScrapes = 0, masterScrapes = 0 } = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return null;
  const addC = Math.max(0, Math.floor(Number(clientScrapes) || 0));
  const addM = Math.max(0, Math.floor(Number(masterScrapes) || 0));
  const freeLimits = getStarterFreeLimits();
  const now = new Date().toISOString();
  db.prepare(`INSERT OR IGNORE INTO search_allowances
    (user_id, client_remaining, master_remaining, trial_started_at, trial_expires_at, updated_at)
    VALUES (?, ?, ?, ?, '', ?)`).run(cleanId, freeLimits.client, freeLimits.master, now, now);
  db.prepare(`UPDATE search_allowances
    SET client_remaining = client_remaining + ?, master_remaining = master_remaining + ?, updated_at = ?
    WHERE user_id = ?`).run(addC, addM, now, cleanId);
  return db.prepare('SELECT * FROM search_allowances WHERE user_id=?').get(cleanId);
}

function activatePaidPlan(userId, planId) {
  const cleanId = String(userId || '').trim();
  const cleanPlan = String(planId || '').toLowerCase().trim();
  const spec = PAID_PLAN_SPECS[cleanPlan];
  if (!cleanId || !spec) return null;
  const now = new Date().toISOString();
  const expiresAt = spec.durationMs > 0 ? new Date(Date.now() + spec.durationMs).toISOString() : '';
  const existing = db.prepare('SELECT * FROM plan_quotas WHERE user_id=?').get(cleanId);
  const nextScrapes = (!existing || existing.plan_id !== cleanPlan || spec.durationMs > 0)
    ? spec.scrapes
    : (Number(existing.remaining_scrapes || 0) + spec.scrapes);
  db.prepare(`INSERT INTO plan_quotas(user_id, plan_id, remaining_scrapes, expires_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id, remaining_scrapes=excluded.remaining_scrapes, expires_at=excluded.expires_at, updated_at=excluded.updated_at`)
    .run(cleanId, cleanPlan, nextScrapes, expiresAt, now);
  return db.prepare('SELECT * FROM plan_quotas WHERE user_id=?').get(cleanId);
}

module.exports = { reserve, reserveResume, getReservation, setLimits, complete, release, getUsage, findAcceptedBySession, linkSession, grantBonusScrapes, activatePaidPlan, isStrictQuotaActive };
