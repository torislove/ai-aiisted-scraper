'use strict';

/**
 * server/src/services/deviceTrialLock.js
 * Enforces a strict limit of 1 free-trial account per computer/system.
 * Uses hashed persistent browser device ID + hardware system signature in SQLite.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const root = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, String(process.env.SANDBOX_USER_ID || 'default'), 'db')
  : path.resolve(__dirname, '../../db');
fs.mkdirSync(root, { recursive: true });

const db = new Database(path.join(root, 'device_trials.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.exec(`
  CREATE TABLE IF NOT EXISTS device_trial_claims (
    key_hash TEXT PRIMARY KEY,
    key_kind TEXT NOT NULL,
    owner_user_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_device_trial_owner ON device_trial_claims(owner_user_id);
`);

function cleanToken(val) {
  const s = String(val || '').trim();
  if (!s || s === 'null' || s === 'undefined' || s.length < 8) return '';
  return s.slice(0, 160);
}

function hashKey(kind, raw) {
  return crypto.createHash('sha256').update(`${kind}:${raw}`).digest('hex');
}

function cleanPhone(val) {
  const digits = String(val || '').replace(/\D/g, '');
  if (digits.length < 8) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function extractDeviceKeys(source = {}) {
  const headers = source?.headers || {};
  const body = source?.body || {};
  const deviceId = cleanToken(source?.deviceId || headers['x-device-id'] || body?.deviceId);
  const systemSig = cleanToken(source?.systemSig || headers['x-system-sig'] || body?.systemSig);
  const phone = cleanPhone(source?.phone || source?.phoneNumber || headers['x-phone'] || body?.phone || body?.phoneNumber);
  const keys = [];
  if (deviceId) keys.push({ kind: 'device', hash: hashKey('device', deviceId) });
  if (systemSig) keys.push({ kind: 'system', hash: hashKey('system', systemSig) });
  if (phone) keys.push({ kind: 'phone', hash: hashKey('phone', phone) });
  if (keys.length === 0) {
    const ip = String(source?.ip || headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ua = String(source?.userAgent || headers['user-agent'] || '').trim();
    if (ip && ua && ua.length >= 8) {
      keys.push({ kind: 'ipua', hash: hashKey('ipua', `${ip}::${ua.slice(0, 120)}`) });
    }
  }
  return keys;
}

const findClaimStmt = db.prepare('SELECT key_hash, owner_user_id FROM device_trial_claims WHERE key_hash = ?');
const insertClaimStmt = db.prepare(`
  INSERT OR IGNORE INTO device_trial_claims (key_hash, key_kind, owner_user_id, created_at)
  VALUES (?, ?, ?, ?)
`);

const checkAndClaimTx = db.transaction((cleanUserId, keys) => {
  for (const item of keys) {
    const existing = findClaimStmt.get(item.hash);
    if (existing && existing.owner_user_id !== cleanUserId) {
      return {
        allowed: false,
        claimed: false,
        reason: 'device_trial_exhausted',
        ownerUserId: existing.owner_user_id
      };
    }
  }
  const now = new Date().toISOString();
  for (const item of keys) {
    insertClaimStmt.run(item.hash, item.kind, cleanUserId, now);
  }
  return { allowed: true, claimed: true, ownerUserId: cleanUserId };
});

function checkAndClaimFreeTrial(userId, source = {}) {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return { allowed: true, claimed: false };
  const keys = extractDeviceKeys(source);
  if (keys.length === 0) return { allowed: true, claimed: false };
  return checkAndClaimTx.immediate(cleanUserId, keys);
}

function isDeviceClaimedByOther(userId, source = {}) {
  const cleanUserId = String(userId || '').trim();
  const keys = extractDeviceKeys(source);
  for (const item of keys) {
    const existing = findClaimStmt.get(item.hash);
    if (existing && (!cleanUserId || existing.owner_user_id !== cleanUserId)) {
      return { blocked: true, ownerUserId: existing.owner_user_id };
    }
  }
  return { blocked: false };
}

module.exports = {
  extractDeviceKeys,
  checkAndClaimFreeTrial,
  isDeviceClaimedByOther
};
