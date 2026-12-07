'use strict';

/**
 * auth.js
 * Production-Grade Authentication & User Management Engine.
 * Zero external heavy dependencies — uses Node built-in crypto.
 * Supports:
 * - Backward-compatible OWASP 310k PBKDF2-SHA256 password hashing (auto-upgrades legacy 1k hashes)
 * - Email/Password Registration & Login
 * - Cryptographically verified Firebase RS256 ID Token Bridge (Google x509 certs)
 * - Constant-time HMAC-SHA256 Signed Bearer Tokens + Revocation List
 * - User Credit Tracking & Role-based Access Control
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { starterTrialFields, ensureStarterTrialFields, STARTER_CLIENT_SEARCHES, STARTER_MASTER_SAMPLES } = require('./services/planAccess');
const deviceTrialLock = require('./services/deviceTrialLock');

const IS_PROD = process.env.NODE_ENV === 'production';
if (IS_PROD && !process.env.JWT_SECRET) {
  console.error('[FATAL] JWT_SECRET environment variable is strictly required in production!');
  process.exit(1);
}

const STORAGE_DIR = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT)
  : path.resolve(__dirname, '../data');
const USERS_FILE = path.join(STORAGE_DIR, 'users.json');
const REVOKED_FILE = path.join(STORAGE_DIR, 'revoked_tokens.json');
const TOKEN_SECRET = process.env.JWT_SECRET || crypto.createHash('sha256').update(`dev-secret:${STORAGE_DIR}`).digest('hex');
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'scraper-37c72';
const FIREBASE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const PBKDF2_ITERATIONS = 310000;
const LEGACY_PBKDF2_ITERATIONS = 1000;

// In-memory users map (id -> user), persisted revoked token hashes (sha256 -> expMs), reset codes & 60s SSO tickets
const users = new Map();
const revokedTokens = new Map();
const resetCodes = new Map();
const ssoTickets = new Map();
let firebaseCertCache = { certs: null, expiresAt: 0 };

function loadRevokedTokens() {
  try {
    if (!fs.existsSync(REVOKED_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(REVOKED_FILE, 'utf8'));
    const now = Date.now();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item?.digest && item?.exp > now) revokedTokens.set(item.digest, item.exp);
      }
    }
  } catch (_) {}
}

function persistRevokedTokens() {
  try {
    if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
    const now = Date.now();
    const list = [];
    for (const [digest, exp] of revokedTokens.entries()) {
      if (exp > now) list.push({ digest, exp });
      else revokedTokens.delete(digest);
    }
    const tmp = `${REVOKED_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list), 'utf8');
    fs.renameSync(tmp, REVOKED_FILE);
  } catch (_) {}
}

function hashPassword(password, salt, iterations = PBKDF2_ITERATIONS) {
  return crypto.pbkdf2Sync(String(password || ''), salt, iterations, 32, 'sha256').toString('hex');
}

function timingSafeHexEqual(aHex, bHex) {
  if (!aHex || !bHex || typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  try {
    const a = Buffer.from(aHex, 'utf8');
    const b = Buffer.from(bHex, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

function verifyPasswordForUser(password, user) {
  if (!user || !user.salt || !user.passwordHash || !password) return false;
  const userIter = Number(user.hashIterations) || LEGACY_PBKDF2_ITERATIONS;
  const computed = hashPassword(password, user.salt, userIter);
  if (!timingSafeHexEqual(computed, user.passwordHash)) return false;

  // Transparently upgrade legacy 1,000-iteration hashes to OWASP 310,000 on login
  if (userIter < PBKDF2_ITERATIONS) {
    const newSalt = crypto.randomBytes(16).toString('hex');
    user.salt = newSalt;
    user.hashIterations = PBKDF2_ITERATIONS;
    user.passwordHash = hashPassword(password, newSalt, PBKDF2_ITERATIONS);
  }
  return true;
}

function tokenDigest(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function revokeToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  let exp = Date.now() + 30 * 86400000;
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload?.exp) exp = Number(payload.exp);
    } catch (_) {}
  }
  revokedTokens.set(tokenDigest(token), exp);
  if (revokedTokens.size > 2000) {
    const now = Date.now();
    for (const [k, v] of revokedTokens.entries()) {
      if (v < now) revokedTokens.delete(k);
    }
  }
  persistRevokedTokens();
  return true;
}

function generateToken(payload, expiresInMs) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Date.now() + expiresInMs;
  const jti = crypto.randomBytes(12).toString('hex');
  const body = Buffer.from(JSON.stringify({ ...payload, exp, jti })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return {
    token: `${header}.${body}.${signature}`,
    expiresAt: new Date(exp).toISOString()
  };
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;

  // Local Dev Bypass Token Support — only when explicitly opted in, never in production
  if (!IS_PROD && process.env.ALLOW_DEV_AUTO_AUTH === '1' && token === 'dev-local-bypass-token') {
    const admin = Array.from(users.values()).find(u => u.role === 'admin') || {
      id: 'usr_admin_001',
      name: 'System Administrator',
      email: 'admin@scraper.co.in',
      role: 'admin',
      plan: 'enterprise',
      credits: 999999
    };
    return {
      uid: admin.id,
      email: admin.email,
      role: admin.role,
      plan: admin.plan
    };
  }

  if (revokedTokens.has(tokenDigest(token))) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');

  if (!timingSafeHexEqual(signature, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Date.now()) return null;
    if (payload.uid) {
      const user = users.get(payload.uid);
      if (user && payload.tv != null && Number(payload.tv) !== Number(user.tokenVersion || 1)) {
        return null;
      }
    }
    return payload;
  } catch (_) {
    return null;
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, salt, searchReservations, termsAcceptedIp, termsAcceptedUa, ...safe } = user;
  const isPrivilegedOrPaid = safe.role === 'admin' || safe.role === 'superadmin' || (safe.plan && safe.plan !== 'starter');
  return {
    ...safe,
    planSelected: Boolean(isPrivilegedOrPaid || safe.planSelected === true)
  };
}

const DEFAULT_LEGAL_VERSION = '2026-12';

function applyTermsConsent(user, { acceptedTerms, termsVersion, deviceMeta } = {}) {
  if (!user || acceptedTerms !== true) return;
  const cleanVersion = String(termsVersion || DEFAULT_LEGAL_VERSION).trim().slice(0, 32) || DEFAULT_LEGAL_VERSION;
  user.termsAcceptedVersion = cleanVersion;
  user.termsAcceptedAt = new Date().toISOString();
  if (deviceMeta?.ip) user.termsAcceptedIp = String(deviceMeta.ip).slice(0, 64);
  if (deviceMeta?.userAgent) user.termsAcceptedUa = String(deviceMeta.userAgent).slice(0, 240);
}

function saveUsersToDisk() {
  try {
    if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
    const list = Array.from(users.values());
    const tmp = `${USERS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, USERS_FILE);
  } catch (err) {
    console.error('[Auth] Failed to persist users:', err.message);
  }
}

function initUsers() {
  try {
    if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
    if (fs.existsSync(USERS_FILE)) {
      const data = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
      for (const u of data) {
        if (u && u.id) {
          if (u.role !== 'admin' && u.role !== 'superadmin' && u.plan) {
            u.plan = normalizePlanChoice(u.plan, u.plan !== 'standard');
          }
          ensureStarterTrialFields(u);
          if (u.deviceTrialBlocked) {
            u.clientSearchesRemaining = 0;
            u.masterSampleSearchesRemaining = 0;
          }
          users.set(u.id, u);
        }
      }
    }
  } catch (_) {}

  const seed = (id, email, username, name, role, plan, credits, pass, company) => {
    if (!pass) return;
    if (!Array.from(users.values()).some(u => u.email === email)) {
      const salt = crypto.randomBytes(16).toString('hex');
      users.set(id, {
        id, name, email, username, role, plan, credits, salt,
        hashIterations: PBKDF2_ITERATIONS,
        passwordHash: hashPassword(pass, salt, PBKDF2_ITERATIONS),
        company,
        createdAt: new Date().toISOString()
      });
    }
  };

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@scraper.co.in';
  const hasAdmin = Array.from(users.values()).some((u) => u.role === 'admin');

  if (IS_PROD && !hasAdmin) {
    const bootstrapPass = String(process.env.ADMIN_PASSWORD || '');
    if (bootstrapPass.length < 12) {
      throw new Error(
        '[Auth] Production bootstrap refused: set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) before first start. ' +
        'No default admin password is ever generated or printed.'
      );
    }
    seed('usr_admin_001', adminEmail, 'admin', 'System Administrator', 'admin', 'enterprise', 999999, bootstrapPass, 'Scraper');
  } else if (!IS_PROD) {
    seed('usr_admin_001', adminEmail, 'admin', 'System Administrator', 'admin', 'enterprise', 999999, process.env.ADMIN_PASSWORD || 'admin123', 'Scraper');
  }

  if (!IS_PROD) {
    seed('usr_demo_002', 'demo@scraper.co.in', 'demo', 'Demo User', 'user', 'pro', 50000, 'demo123', 'Demo Agency');
  }

  // Sync admin password when ADMIN_PASSWORD env var is newly set/changed without clobbering UI changes on later boots
  const configuredAdminPass = String(process.env.ADMIN_PASSWORD || '');
  if (configuredAdminPass.length >= 8) {
    const syncMarkerFile = path.join(STORAGE_DIR, '.admin_env_pw.sha256');
    const desiredDigest = crypto.createHash('sha256').update(configuredAdminPass).digest('hex');
    let lastSyncedDigest = '';
    try {
      if (fs.existsSync(syncMarkerFile)) lastSyncedDigest = fs.readFileSync(syncMarkerFile, 'utf8').trim();
    } catch (_) {}
    if (lastSyncedDigest !== desiredDigest) {
      const adminUser = Array.from(users.values()).find((u) => u.role === 'admin');
      if (adminUser) {
        const newSalt = crypto.randomBytes(16).toString('hex');
        adminUser.email = adminEmail;
        adminUser.salt = newSalt;
        adminUser.hashIterations = PBKDF2_ITERATIONS;
        adminUser.passwordHash = hashPassword(configuredAdminPass, newSalt, PBKDF2_ITERATIONS);
        adminUser.tokenVersion = (adminUser.tokenVersion || 1) + 1;
        adminUser.updatedAt = new Date().toISOString();
      }
      try { fs.writeFileSync(syncMarkerFile, desiredDigest, 'utf8'); } catch (_) {}
    }
  }

  loadRevokedTokens();
  saveUsersToDisk();
}

initUsers();

function issueTokenForUser(user, remember = true) {
  if (!user || !user.id) throw new Error('Invalid user for token issuance');
  const durationMs = remember ? 30 * 86400000 : 7 * 86400000;
  const tokenData = generateToken({ uid: user.id, email: user.email, role: user.role, tv: user.tokenVersion || 1 }, durationMs);
  return {
    success: true,
    token: tokenData.token,
    expiresAt: tokenData.expiresAt,
    user: sanitizeUser(user)
  };
}

function changePassword(userId, currentPassword, newPassword) {
  const user = users.get(userId);
  if (!user) throw new Error('User not found');
  if (!newPassword || newPassword.length < 8) throw new Error('New password must be at least 8 characters');
  if (!verifyPasswordForUser(currentPassword, user)) {
    throw new Error('Current password is incorrect');
  }
  const newSalt = crypto.randomBytes(16).toString('hex');
  user.salt = newSalt;
  user.hashIterations = PBKDF2_ITERATIONS;
  user.passwordHash = hashPassword(newPassword, newSalt, PBKDF2_ITERATIONS);
  user.tokenVersion = (user.tokenVersion || 1) + 1;
  user.updatedAt = new Date().toISOString();
  saveUsersToDisk();
  return issueTokenForUser(user, true);
}

function isQuotaEnforced() {
  if (process.env.ENFORCE_LOCAL_QUOTA === '0') return false;
  return Boolean(process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT || process.env.ENFORCE_LOCAL_QUOTA === '1');
}

function enforceDeviceTrialOnUser(user, deviceMeta) {
  if (!isQuotaEnforced()) return;
  if (!user || user.role === 'admin' || user.role === 'superadmin') return;
  if (String(user.plan || 'starter').toLowerCase() !== 'starter') return;
  const mergedMeta = { ...(deviceMeta || {}), phone: user.phone || deviceMeta?.phone || '' };
  const claim = deviceTrialLock.checkAndClaimFreeTrial(user.id, mergedMeta);
  if (!claim.allowed) {
    user.deviceTrialBlocked = true;
    user.clientSearchesRemaining = 0;
    user.masterSampleSearchesRemaining = 0;
  }
}

function login({ email, username, password, remember = true, acceptedTerms, termsVersion }, options = {}) {
  const idStr = String(email || username || '').toLowerCase().trim();
  if (!idStr || !password) throw new Error('Email and password are required');
  if (acceptedTerms === false) {
    throw new Error('You must accept the Terms of Service and Privacy Policy to sign in.');
  }
  const user = Array.from(users.values()).find(
    u => u.email.toLowerCase() === idStr || (u.username && u.username.toLowerCase() === idStr)
  );
  if (!verifyPasswordForUser(password, user)) {
    throw new Error('Invalid email or password');
  }
  enforceDeviceTrialOnUser(user, options.deviceMeta);
  applyTermsConsent(user, { acceptedTerms, termsVersion, deviceMeta: options.deviceMeta });
  const durationMs = remember ? 30 * 86400000 : 7 * 86400000;
  const tokenData = generateToken({ uid: user.id, email: user.email, role: user.role, tv: user.tokenVersion || 1 }, durationMs);
  user.lastLogin = new Date().toISOString();
  saveUsersToDisk();
  return { success: true, token: tokenData.token, expiresAt: tokenData.expiresAt, user: sanitizeUser(user) };
}

function uniqueUsername(baseName) {
  const base = String(baseName || 'user').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32) || 'user';
  const taken = new Set(Array.from(users.values()).map(u => String(u.username || '').toLowerCase()));
  if (!taken.has(base)) return base;
  return `${base}_${crypto.randomBytes(2).toString('hex')}`;
}

function normalizePlanChoice(plan, allowElevated = false) {
  const raw = String(plan || 'starter').toLowerCase().trim();
  const mapped = raw === 'standard' ? 'starter' : raw === 'dedicated' ? 'pro' : raw === 'unlimited' ? 'enterprise' : raw;
  if (!allowElevated) return 'starter';
  return [
    'starter', 'hourly', 'pass_1h', 'sprint_5h', 'pass_5h', 'weekly', 'pass_1w',
    'pro', 'enterprise', 'premium_server', 'pack_5_scrapes', 'pack_20_scrapes', 'pack_100_scrapes'
  ].includes(mapped) ? mapped : 'starter';
}

function register({ name, email, password, phone = '', company = '', plan = 'starter', remember = true, acceptedTerms, termsVersion }, options = {}) {
  if (acceptedTerms === false) {
    throw new Error('You must accept the Terms of Service, Privacy Policy, Acceptable Use Policy, Refund Policy, and DPA to create an account.');
  }
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Valid email address is required');
  }
  if (!password || String(password).length < 8) {
    throw new Error('Password must be at least 8 characters');
  }
  if (Array.from(users.values()).some(u => u.email.toLowerCase() === cleanEmail)) {
    throw new Error('An account with this email already exists');
  }
  const allowElevated = options.allowElevated === true;
  const safePlan = normalizePlanChoice(plan, allowElevated);
  const creditsByPlan = { starter: 5000, pro: 50000, enterprise: 500000 };
  const salt = crypto.randomBytes(16).toString('hex');
  const userId = `usr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const cleanPhone = String(phone || options.deviceMeta?.phone || '').trim().slice(0, 32);
  let trialFields = safePlan === 'starter' ? starterTrialFields() : {};
  let deviceTrialBlocked = false;
  if (isQuotaEnforced() && safePlan === 'starter' && (options.deviceMeta || cleanPhone)) {
    const claim = deviceTrialLock.checkAndClaimFreeTrial(userId, { ...(options.deviceMeta || {}), phone: cleanPhone });
    if (!claim.allowed) {
      deviceTrialBlocked = true;
      trialFields = { ...trialFields, clientSearchesRemaining: 0, masterSampleSearchesRemaining: 0 };
    }
  }
  const newUser = {
    ...trialFields,
    ...(deviceTrialBlocked ? { deviceTrialBlocked: true } : {}),
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    id: userId,
    name: String(name || cleanEmail.split('@')[0]).trim().slice(0, 80),
    email: cleanEmail,
    username: uniqueUsername(cleanEmail.split('@')[0]),
    role: 'user',
    plan: safePlan,
    planSelected: safePlan !== 'starter',
    credits: creditsByPlan[safePlan] || 5000,
    tokenVersion: 1,
    salt,
    hashIterations: PBKDF2_ITERATIONS,
    passwordHash: hashPassword(password, salt, PBKDF2_ITERATIONS),
    company: String(company || '').trim().slice(0, 120),
    createdAt: new Date().toISOString()
  };
  applyTermsConsent(newUser, { acceptedTerms, termsVersion, deviceMeta: options.deviceMeta });
  users.set(newUser.id, newUser);
  saveUsersToDisk();
  const durationMs = remember ? 30 * 86400000 : 7 * 86400000;
  const tokenData = generateToken({ uid: newUser.id, email: newUser.email, role: newUser.role, tv: 1 }, durationMs);
  return { success: true, token: tokenData.token, expiresAt: tokenData.expiresAt, user: sanitizeUser(newUser) };
}

function createAdminProvisionedClient({ name, email, password, company = '', plan = 'enterprise' }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Client name is required');
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'client';
  const cleanEmail = String(email || `${slug}.${crypto.randomBytes(2).toString('hex')}@workspace.scraper.local`).toLowerCase().trim();
  const generatedPassword = !password ? crypto.randomBytes(9).toString('base64url') : String(password);
  const created = register({
    name: cleanName,
    email: cleanEmail,
    password: generatedPassword,
    company: company || cleanName,
    plan
  }, { allowElevated: true });
  return {
    ...created,
    tempPassword: password ? undefined : generatedPassword
  };
}

async function fetchFirebaseCerts() {
  if (firebaseCertCache.certs && Date.now() < firebaseCertCache.expiresAt) {
    return firebaseCertCache.certs;
  }
  const res = await fetch(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Failed to fetch Google public keys (${res.status})`);
  const certs = await res.json();
  const ccHeader = String(res.headers.get('cache-control') || '');
  const maxAgeMatch = ccHeader.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60000, Number(maxAgeMatch[1]) * 1000) : 3600000;
  firebaseCertCache = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Firebase idToken is required');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Firebase ID token');

  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (_) {
    throw new Error('Invalid Firebase token encoding');
  }

  if (header?.alg !== 'RS256' || !header?.kid) {
    throw new Error('Unsupported Firebase token algorithm');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Firebase token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Firebase token issuer mismatch');
  }
  if (!payload.exp || Number(payload.exp) <= nowSec) {
    throw new Error('Firebase token has expired');
  }
  if (!payload.iat || Number(payload.iat) > nowSec + 300) {
    throw new Error('Firebase token issued in the future');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Firebase token missing subject');
  }

  const certs = await fetchFirebaseCerts();
  const certPem = certs[header.kid];
  if (!certPem) throw new Error('Unknown Firebase signing key ID');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sigBuf = Buffer.from(parts[2], 'base64url');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid Firebase token signature');
  }

  if (!payload.email) throw new Error('Firebase account has no verified email');
  return payload;
}

const FOUNDER_ADMIN_EMAILS = new Set([
  'manojkadiyala8@gmail.com',
  'admin@scraper.co.in',
  ...String(process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
]);

function isFounderAdminEmail(email) {
  return FOUNDER_ADMIN_EMAILS.has(String(email || '').trim().toLowerCase());
}

async function loginWithFirebase({ idToken, name, company = '', plan = 'starter', remember = true, acceptedTerms, termsVersion }, options = {}) {
  if (acceptedTerms === false) {
    throw new Error('You must accept the Terms of Service and Privacy Policy to continue.');
  }
  const payload = await verifyFirebaseIdToken(idToken);
  const email = String(payload.email || '').toLowerCase().trim();
  const displayName = String(payload.name || name || email.split('@')[0]).trim().slice(0, 80);
  const founderAdmin = payload.email_verified === true && isFounderAdminEmail(email);

  let user = Array.from(users.values()).find(u => u.email.toLowerCase() === email);
  // Prevent account takeover of ANY existing local account unless email is verified by Firebase
  if (user && payload.email_verified !== true) {
    throw new Error('Firebase login requires verified email ownership for existing accounts');
  }

  if (!user) {
    const safePlan = founderAdmin ? 'premium_server' : normalizePlanChoice(plan, false);
    const salt = crypto.randomBytes(16).toString('hex');
    const newId = `usr_fb_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    let trialFields = !founderAdmin && safePlan === 'starter' ? starterTrialFields() : starterTrialFields();
    let deviceTrialBlocked = false;
    if (!founderAdmin && safePlan === 'starter' && options.deviceMeta) {
      const claim = deviceTrialLock.checkAndClaimFreeTrial(newId, options.deviceMeta);
      if (!claim.allowed) {
        deviceTrialBlocked = true;
        trialFields = { ...trialFields, clientSearchesRemaining: 0, masterSampleSearchesRemaining: 0 };
      }
    }
    user = {
      ...trialFields,
      ...(deviceTrialBlocked ? { deviceTrialBlocked: true } : {}),
      id: newId,
      name: displayName,
      email,
      username: uniqueUsername(email.split('@')[0]),
      role: founderAdmin ? 'admin' : 'user',
      plan: safePlan,
      planSelected: Boolean(founderAdmin || safePlan !== 'starter'),
      credits: founderAdmin ? 999999 : 5000,
      tokenVersion: 1,
      salt,
      hashIterations: PBKDF2_ITERATIONS,
      passwordHash: hashPassword(crypto.randomBytes(24).toString('hex'), salt, PBKDF2_ITERATIONS),
      company: String(company || '').trim().slice(0, 120),
      createdAt: new Date().toISOString()
    };
    users.set(user.id, user);
  } else if (founderAdmin && (user.role !== 'admin' || user.plan !== 'premium_server')) {
    user.role = 'admin';
    user.plan = 'premium_server';
  } else {
    enforceDeviceTrialOnUser(user, options.deviceMeta);
  }
  applyTermsConsent(user, { acceptedTerms, termsVersion, deviceMeta: options.deviceMeta });
  user.lastLogin = new Date().toISOString();
  saveUsersToDisk();

  const durationMs = remember ? 30 * 86400000 : 7 * 86400000;
  const tokenData = generateToken({ uid: user.id, email: user.email, role: user.role, tv: user.tokenVersion || 1 }, durationMs);
  return { success: true, token: tokenData.token, expiresAt: tokenData.expiresAt, user: sanitizeUser(user) };
}

function selectPlanForUser(userId, planId = 'starter') {
  const user = users.get(userId);
  if (!user) throw new Error('User not found');
  const cleanPlan = String(planId || 'starter').toLowerCase().trim();
  if (cleanPlan === 'starter') {
    user.plan = 'starter';
    user.planSelected = true;
    ensureStarterTrialFields(user);
    if (user.deviceTrialBlocked) {
      user.clientSearchesRemaining = 0;
      user.masterSampleSearchesRemaining = 0;
    }
    saveUsersToDisk();
    return sanitizeUser(user);
  }
  // Paid plans are recorded as requested until checkout / admin activation completes
  user.requestedPlan = cleanPlan;
  saveUsersToDisk();
  return sanitizeUser(user);
}

function getUserById(id) {
  const user = users.get(id);
  return user ? sanitizeUser(user) : null;
}

function getAllUsers() {
  return Array.from(users.values()).map(sanitizeUser);
}

function deleteUser(id) {
  const target = users.get(id);
  if (!target) return false;
  if (target.role === 'admin') {
    const adminCount = Array.from(users.values()).filter(u => u.role === 'admin').length;
    if (adminCount <= 1) {
      throw new Error('Cannot delete the last remaining system administrator');
    }
  }
  const existed = users.delete(id);
  if (existed) saveUsersToDisk();
  return existed;
}

function hashResetCode(code, userId) {
  return crypto.createHash('sha256').update(`${userId}:${String(code)}:${TOKEN_SECRET}`).digest('hex');
}

function findUserByEmail(email) {
  const clean = String(email || '').toLowerCase().trim();
  if (!clean) return null;
  return Array.from(users.values()).find((u) => String(u.email || '').toLowerCase() === clean) || null;
}

function issueResetCode(userId) {
  const user = users.get(userId);
  if (!user) return null;
  const code = String(crypto.randomInt(100000, 1000000));
  resetCodes.set(user.id, {
    hash: hashResetCode(code, user.id),
    email: user.email,
    expiresAt: Date.now() + 15 * 60 * 1000,
    attempts: 0
  });
  return code;
}

function requestPasswordReset(email) {
  const generic = {
    success: true,
    message: 'If the account exists, a reset code has been generated.'
  };
  const user = findUserByEmail(email);
  if (!user) return generic;
  const code = issueResetCode(user.id);
  if (IS_PROD) return generic;
  return {
    success: true,
    devCode: code,
    message: 'Reset code generated. Enter the 6-digit code and a new password.'
  };
}

function redeemResetCode(email, code, newPassword) {
  const user = findUserByEmail(email);
  const clean = String(code || '').trim();
  if (!user) throw new Error('Invalid or expired reset code');

  const entry = resetCodes.get(user.id);
  if (!entry || entry.expiresAt < Date.now()) {
    resetCodes.delete(user.id);
    throw new Error('Reset code is invalid or expired');
  }
  if (entry.attempts >= 5) {
    resetCodes.delete(user.id);
    throw new Error('Too many invalid attempts. Request a new code.');
  }
  if (!/^\d{6}$/.test(clean) || !timingSafeHexEqual(hashResetCode(clean, user.id), entry.hash)) {
    entry.attempts += 1;
    throw new Error('Invalid or expired reset code');
  }
  if (!newPassword || String(newPassword).length < 8) {
    throw new Error('New password must be at least 8 characters');
  }

  const newSalt = crypto.randomBytes(16).toString('hex');
  user.salt = newSalt;
  user.hashIterations = PBKDF2_ITERATIONS;
  user.passwordHash = hashPassword(newPassword, newSalt, PBKDF2_ITERATIONS);
  user.tokenVersion = (user.tokenVersion || 1) + 1;
  user.updatedAt = new Date().toISOString();
  resetCodes.delete(user.id);
  saveUsersToDisk();
  return issueTokenForUser(user, true);
}

function resetPasswordWithCode(email, code, newPassword) {
  return redeemResetCode(email, code, newPassword);
}

function logoutAll(userId) {
  const user = users.get(userId);
  if (!user) return false;
  user.tokenVersion = (user.tokenVersion || 1) + 1;
  saveUsersToDisk();
  return true;
}

function updateUser(id, updates = {}) {
  const user = users.get(id);
  if (!user) return null;
  if (updates.name && typeof updates.name === 'string') user.name = updates.name.trim().slice(0, 80);
  if (updates.credits !== undefined && Number.isFinite(Number(updates.credits)) && Number(updates.credits) >= 0) {
    user.credits = Math.floor(Number(updates.credits));
  }
  if (updates.plan) user.plan = normalizePlanChoice(updates.plan, true);
  if (updates.role && ['user', 'admin'].includes(updates.role)) user.role = updates.role;
  if (updates.requestedPlan && ['hourly', 'pro', 'enterprise'].includes(String(updates.requestedPlan).toLowerCase())) user.requestedPlan = String(updates.requestedPlan).toLowerCase();
  if (updates.pricingCountry && ['IN', 'US', 'GB', 'AU', 'AE'].includes(String(updates.pricingCountry).toUpperCase())) user.pricingCountry = String(updates.pricingCountry).toUpperCase();
  if (updates.lastPlanRequestAt) user.lastPlanRequestAt = String(updates.lastPlanRequestAt);
  if (updates.trialStartedAt) user.trialStartedAt = String(updates.trialStartedAt);
  if (updates.trialExpiresAt) user.trialExpiresAt = String(updates.trialExpiresAt);
  if (updates.clientSearchesRemaining !== undefined && Number.isFinite(Number(updates.clientSearchesRemaining))) {
    user.clientSearchesRemaining = Math.max(0, Math.floor(Number(updates.clientSearchesRemaining)));
  }
  if (updates.masterSampleSearchesRemaining !== undefined && Number.isFinite(Number(updates.masterSampleSearchesRemaining))) {
    user.masterSampleSearchesRemaining = Math.max(0, Math.floor(Number(updates.masterSampleSearchesRemaining)));
  }
  if (updates.scrapesRemaining !== undefined && Number.isFinite(Number(updates.scrapesRemaining))) {
    user.scrapesRemaining = Math.max(0, Math.floor(Number(updates.scrapesRemaining)));
  }
  if (updates.planExpiresAt !== undefined) user.planExpiresAt = String(updates.planExpiresAt || '');
  if (updates.planSelected !== undefined) user.planSelected = Boolean(updates.planSelected);
  if (updates.deviceTrialBlocked !== undefined) user.deviceTrialBlocked = Boolean(updates.deviceTrialBlocked);
  if (updates.requestedPlan === '') user.requestedPlan = '';
  saveUsersToDisk();
  return sanitizeUser(user);
}

function ensurePlanState(userId) {
  const user = users.get(String(userId || ''));
  if (!user) return null;
  if (ensureStarterTrialFields(user)) saveUsersToDisk();
  return sanitizeUser(user);
}

function reserveSearchAllowance(userId, { edition = 'client', idempotencyKey = '' } = {}) {
  const user = users.get(String(userId || ''));
  if (!user) throw Object.assign(new Error('User not found'), { statusCode: 401 });
  if (ensureStarterTrialFields(user)) saveUsersToDisk();
  const lane = String(edition || 'client').toLowerCase() === 'master' ? 'master' : 'client';
  const key = String(idempotencyKey || '').trim().slice(0, 120);
  if (!key) throw Object.assign(new Error('A search idempotency key is required.'), { statusCode: 400 });
  user.searchReservations = Array.isArray(user.searchReservations) ? user.searchReservations : [];
  const existing = user.searchReservations.find((item) => item.key === key);
  if (existing?.status === 'accepted') return { ...existing, duplicate: true };
  if (existing?.status === 'pending') throw Object.assign(new Error('This search request is already being accepted.'), { statusCode: 409 });
  if (existing?.status === 'released') user.searchReservations = user.searchReservations.filter((item) => item.key !== key);
  const plan = String(user.plan || 'starter').toLowerCase();
  let remaining = null;
  const bypass = user.role === 'admin' || user.role === 'superadmin' || (lane === 'master' && plan === 'enterprise') || (lane === 'client' && ['hourly', 'pro', 'enterprise'].includes(plan));
  if (!bypass) {
    if (plan !== 'starter') throw Object.assign(new Error(lane === 'master' ? 'Master execution requires an Enterprise plan.' : 'This plan is not active for Client searches.'), { statusCode: 403, reason: 'upgrade_required', upgradeRequired: true });
    const field = lane === 'master' ? 'masterSampleSearchesRemaining' : 'clientSearchesRemaining';
    remaining = Number.isFinite(Number(user[field])) ? Math.max(0, Number(user[field])) : (lane === 'master' ? STARTER_MASTER_SAMPLES : STARTER_CLIENT_SEARCHES);
    if (remaining <= 0) throw Object.assign(new Error(lane === 'master' ? 'Your 1 free Master scrape is used. Go with a plan to continue.' : 'Your 5 free Client city scrapes are used. Go with a plan to continue.'), { statusCode: 403, reason: lane === 'master' ? 'master_samples_exhausted' : 'client_searches_exhausted', upgradeRequired: true });
    user[field] = remaining - 1;
  }
  const reservation = { key, edition: lane, status: 'pending', createdAt: new Date().toISOString(), trial: remaining !== null };
  user.searchReservations.push(reservation);
  user.searchReservations = user.searchReservations.slice(-100);
  saveUsersToDisk();
  return { ...reservation, remaining: remaining === null ? null : remaining - 1 };
}

function completeSearchAllowance(userId, idempotencyKey, result = {}) {
  const user = users.get(String(userId || ''));
  const item = (user?.searchReservations || []).find((entry) => entry.key === String(idempotencyKey || ''));
  if (!item) return null;
  item.status = 'accepted';
  item.sessionId = String(result.sessionId || result.runId || '').slice(0, 120);
  item.acceptedAt = new Date().toISOString();
  item.result = { ok: Boolean(result.ok), sessionId: item.sessionId, isMaster: Boolean(result.isMaster), sample: Boolean(result.sample) };
  saveUsersToDisk();
  return { ...item };
}

function releaseSearchAllowance(userId, idempotencyKey) {
  const user = users.get(String(userId || ''));
  const item = (user?.searchReservations || []).find((entry) => entry.key === String(idempotencyKey || ''));
  if (!item || item.status !== 'pending') return false;
  if (item.trial) {
    const field = item.edition === 'master' ? 'masterSampleSearchesRemaining' : 'clientSearchesRemaining';
    const max = item.edition === 'master' ? STARTER_MASTER_SAMPLES : STARTER_CLIENT_SEARCHES;
    user[field] = Math.min(max, (Number(user[field]) || 0) + 1);
  }
  item.status = 'released';
  item.releasedAt = new Date().toISOString();
  saveUsersToDisk();
  return true;
}

function requestPlan(userId, plan, country) {
  const user = users.get(String(userId || ''));
  const safePlan = String(plan || '').toLowerCase();
  const safeCountry = String(country || '').toUpperCase();
  if (!user) throw Object.assign(new Error('User not found'), { statusCode: 401 });
  if (!['hourly', 'pro', 'enterprise'].includes(safePlan)) throw Object.assign(new Error('Choose Hourly, Pro, or Enterprise.'), { statusCode: 400 });
  if (!['IN', 'US', 'GB', 'AU', 'AE'].includes(safeCountry)) throw Object.assign(new Error('Pricing is currently available only for IN, US, GB, AU, and AE.'), { statusCode: 400 });
  user.requestedPlan = safePlan;
  user.pricingCountry = safeCountry;
  user.lastPlanRequestAt = new Date().toISOString();
  saveUsersToDisk();
  return sanitizeUser(user);
}

function issueSsoTicket(userId) {
  const user = users.get(userId);
  if (!user) return null;
  const now = Date.now();
  for (const [k, v] of ssoTickets.entries()) {
    if (!v || v.expiresAt < now) ssoTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('base64url');
  ssoTickets.set(ticket, { userId: user.id, expiresAt: now + 60 * 1000 });
  return ticket;
}

function redeemSsoTicket(ticket) {
  const clean = String(ticket || '').trim();
  const entry = clean ? ssoTickets.get(clean) : null;
  if (clean) ssoTickets.delete(clean); // single-use
  if (!entry || entry.expiresAt < Date.now()) {
    throw new Error('SSO handoff ticket invalid or expired');
  }
  const user = users.get(entry.userId);
  if (!user) throw new Error('User not found');
  return issueTokenForUser(user, true);
}

module.exports = {
  login,
  register,
  createAdminProvisionedClient,
  loginWithFirebase,
  selectPlanForUser,
  verifyFirebaseIdToken,
  verifyToken,
  revokeToken,
  issueTokenForUser,
  issueSsoTicket,
  redeemSsoTicket,
  issueResetCode,
  requestPasswordReset,
  resetPasswordWithCode,
  redeemResetCode,
  logoutAll,
  changePassword,
  getUserById,
  getAllUsers,
  deleteUser,
  updateUser,
  ensurePlanState,
  reserveSearchAllowance,
  completeSearchAllowance,
  releaseSearchAllowance,
  requestPlan,
  sanitizeUser
};
