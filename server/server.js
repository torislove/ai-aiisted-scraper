'use strict';

/**
 * server/server.js
 * Clean, Production-Grade Express Server Entrypoint.
 * Ultra-low RAM footprint, Zero Chromium instances.
 * Powers client (:5173), master (:5174), and admin (:5175).
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const express = require('express');
const cors = require('cors');
const sse = require('./src/sse');
const store = require('./src/store');
const geo = require('./src/geo');
const { geoStatus } = require('./src/geo/geoFetch');
const taxonomy = require('./src/taxonomy');
const folderStore = require('./src/folderStore');
const orchestrator = require('./src/orchestrator');
const auth = require('./src/auth');
const planAccess = require('./src/services/planAccess');
const searchUsage = require('./src/services/searchUsage');
const HardwareSafetyEngine = require('./src/services/hardwareSafety');
const { enrichVendor, enrichBatchLeads, getEnricherStats } = require('./src/services/leadEnricher');
const { getEngineHealth } = require('./src/services/engineHealth');
const { computeQualityScore } = require('./src/services/goldenMerger');
const countryRegistry = require('./src/countryRegistry');
const {
  securityHeaders,
  buildCorsOptions,
  createRateLimiter,
  isRealLoopback,
  safeContentDispositionFilename
} = require('./src/middleware/security');

const app = express();
const PORT = process.env.PORT || 5002;

process.on('unhandledRejection', (reason) => {
  console.error('[Process Safety] Unhandled Rejection intercepted:', reason?.stack || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Process Safety] Uncaught Exception intercepted:', err?.stack || err);
});

app.disable('x-powered-by');
app.set('etag', false);
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});
const corsMiddleware = cors(buildCorsOptions());
app.use(securityHeaders);
app.use(corsMiddleware);
app.options('*', corsMiddleware);
app.use(express.json({
  limit: '16mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.includes('/api/payments/')) {
      req.rawBody = buf.toString('utf8');
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '16mb' }));

if (typeof sse.registerActiveSessionResolver === 'function') {
  sse.registerActiveSessionResolver((sid) => orchestrator.getActiveSession(sid));
}

const authRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120, message: 'Too many authentication attempts. Wait a few minutes.' });

// Helper to extract Bearer token from header, optional query (SSE/export), or shared HttpOnly scraper_sid cookie
function parseSessionCookie(req) {
  const raw = String(req.headers.cookie || '');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === 'scraper_sid') {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function setSessionCookie(res, req, token) {
  if (!token) return;
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  res.cookie('scraper_sid', token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: Boolean(isHttps),
    path: '/',
    maxAge: 30 * 24 * 3600 * 1000
  });
}

function clearSessionCookie(res, req) {
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  res.clearCookie('scraper_sid', {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: Boolean(isHttps),
    path: '/'
  });
}

function getBearerToken(req, { allowQuery = false } = {}) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  if (allowQuery && req.query?.token) return String(req.query.token).trim();
  return parseSessionCookie(req);
}

const LOCAL_DEV_USER = Object.freeze({
  id: 'local_dev_owner',
  email: 'local@scraper.co.in',
  name: 'Local Developer',
  role: 'admin',
  plan: 'premium_server',
  isLocalDev: true
});

function isLocalDevBypass(req) {
  return process.env.NODE_ENV !== 'production'
    && process.env.ENFORCE_LOCAL_AUTH !== '1'
    && isRealLoopback(req);
}

function requireAuth(req, res, next) {
  const fullUrl = String(req.originalUrl || req.url || '');
  const allowQuery = fullUrl.includes('/stream') || fullUrl.includes('/export');
  const token = getBearerToken(req, { allowQuery });
  const localBypass = isLocalDevBypass(req);
  if (token) {
    const payload = auth.verifyToken(token);
    if (!payload || !payload.uid) {
      if (localBypass) {
        req.user = { ...LOCAL_DEV_USER };
        return next();
      }
      return res.status(401).json({ ok: false, success: false, message: 'Invalid or expired session token' });
    }
    const user = auth.getUserById(payload.uid);
    if (!user) {
      if (localBypass) {
        req.user = { ...LOCAL_DEV_USER };
        return next();
      }
      return res.status(401).json({ ok: false, success: false, message: 'User not found' });
    }
    const allowDevUnlimited = localBypass && process.env.ENFORCE_LOCAL_QUOTA !== '1';
    req.user = allowDevUnlimited ? { ...user, role: 'admin', plan: 'premium_server', isLocalDev: true } : user;
    return next();
  }

  // Localhost dev entity: zero auth/pricing walls on true loopback when NODE_ENV !== 'production'
  if (localBypass) {
    req.user = { ...LOCAL_DEV_USER };
    return next();
  }
  return res.status(401).json({ ok: false, success: false, message: 'Authentication required' });
}

// -----------------------------------------------------------------------------
// Tenant boundary helpers. Every non-admin read/write is scoped to req.user.id.
// Legacy records without an owner belong to the admin vault only.
// -----------------------------------------------------------------------------
function requesterId(req) {
  const id = String(req.user?.id || req.user?.uid || '').trim();
  if (id) return id;
  return process.env.NODE_ENV !== 'production' ? 'default' : '';
}

function hasAdminRole(req) {
  return req.user?.role === 'admin' || req.user?.role === 'superadmin';
}

function tenantFilters(req, extra = {}) {
  const filters = { ...extra };
  if (!hasAdminRole(req)) filters.ownerUserId = requesterId(req) || '__unowned__';
  return filters;
}

function ownsLead(req, lead) {
  if (!lead) return false;
  if (hasAdminRole(req)) return true;
  const uid = requesterId(req);
  return Boolean(uid) && String(lead.ownerUserId || '') === uid;
}

// -----------------------------------------------------------------------------
// 1. System Health & Diagnostics
// -----------------------------------------------------------------------------
const { registerPublicRoutes } = require('./src/routes/publicApi');
const { registerFolderRoutes } = require('./src/routes/folderRoutes');
const { registerGeoRoutes } = require('./src/routes/geoRoutes');
const { registerMasterRoutes } = require('./src/master/masterRoutes');
const { registerExtensionRoutes } = require('./src/routes/extensionRoutes');

// Protect operational & data routes cleanly before sub-routers mount
app.use([
  '/api/scrape/start', '/api/sweep/start', '/api/scrape/omni', '/api/scrape/auto',
  '/api/scrape/jobs', '/api/auto', '/api/omni', '/api/start',
  '/api/scrape/stop', '/api/sweep/stop', '/api/stop', '/api/scrape/resume',
  '/api/scrape/extension-sync-offline',
  '/api/scrape/zone-plan', '/api/scrape/client-ingest',
  '/api/master/scrape',
  '/api/folders', '/api/shares', '/api/crm', '/api/workspace/api-keys', '/api/vendors', '/api/leads', '/api/export', '/api/sessions',
  '/api/deep-profile/vendor',
  '/api/logs/stream', '/api/live/stream', '/api/scrape/stream', '/api/sweep/stream'
], requireAuth);

registerPublicRoutes(app, orchestrator);
registerFolderRoutes(app, orchestrator);
registerGeoRoutes(app);
registerMasterRoutes(app, orchestrator);
registerExtensionRoutes(app);
require('./src/routes/shareRoutes').registerShareRoutes(app, { requireAuth });
require('./src/routes/crmRoutes').registerCrmRoutes(app);
require('./src/routes/googleSheetsRoutes').registerGoogleSheetsRoutes(app);
require('./src/routes/localUplinkRoutes').registerLocalUplinkRoutes(app);
require('./src/routes/masterSwarmRoutes').registerMasterSwarmRoutes(app);
require('./src/routes/paymentRoutes').registerPaymentRoutes(app, { requireAuth });

app.get('/api/health', async (req, res) => {
  let healthy;
  try {
    const engineHealth = await getEngineHealth();
    healthy = Boolean(engineHealth?.healthy);
  } catch {
    healthy = false;
  }
  // Stealth public health: never expose internal engines, RAM, OS, or worker queues
  res.json({
    ok: true,
    healthy,
    status: healthy ? 'online' : 'unhealthy',
    timestamp: Date.now()
  });
});

app.get('/api/deep-profile/health', (req, res) => {
  res.json({ ok: true, healthy: true, status: 'healthy', timestamp: Date.now() });
});
function geoModeDetail() {
  const info = geoStatus();
  const scope = info.countries.join(', ');
  if (info.mode === 'self-hosted') return 'Self-hosted · ' + scope + ' · no public rate limit';
  return 'Public Nominatim/Photon · ' + scope + ' · 1 req/s policy enforced';
}

app.get('/api/diagnostics/selftest', requireAdmin, async (req, res) => {
  let health;
  try {
    health = await getEngineHealth();
  } catch (err) {
    health = { healthy: false, engines: {}, labels: {}, error: err.message };
  }
  const checks = [
    { id: 'gosom', ok: Boolean(health.engines?.gosom?.ok), label: 'Native Google Maps engine', detail: health.labels?.gosom || 'unknown' },
    { id: 'tlsSidecar', ok: Boolean(health.engines?.tlsSidecar?.ok), label: 'TLS directory sidecar', detail: health.labels?.tlsSidecar || 'unknown' },
    { id: 'gmapDirect', ok: Boolean(health.engines?.gmapDirect?.ok), label: 'Google Maps Direct RPC', detail: health.labels?.gmapDirect || 'unknown' },
    { id: 'justdial', ok: Boolean(health.engines?.justdial?.ok), label: 'JustDial mobile JSON + free-text', detail: health.labels?.justdial || 'ready' },
    { id: 'sulekha', ok: Boolean(health.engines?.sulekha?.ok), label: 'Sulekha India directory', detail: health.labels?.sulekha || 'unknown' },
    { id: 'directories', ok: Boolean(health.engines?.directories?.ok), label: '11-Nation YellowPages / Local directories', detail: health.labels?.directories || 'unknown' },
    { id: 'osmPoi', ok: Boolean(health.engines?.osmPoi?.ok), label: 'OSM Commercial POIs (QLever + Overpass)', detail: health.labels?.osmPoi || 'ready' },
    { id: 'serp', ok: Boolean(health.engines?.serp?.ok), label: 'Deep Web SERP + Social Dorks', detail: health.labels?.serp || 'ready' },
    { id: 'registries', ok: Boolean(health.engines?.registries?.ok), label: 'Sovereign Practitioner & Angel Registries', detail: health.labels?.registries || 'ready' },
    { id: 'lightpanda', ok: health.engines?.lightpanda?.ok !== false, label: 'Lightpanda renderer', detail: health.labels?.lightpanda || 'optional' },
    {
      id: 'geocoder',
      ok: true,
      label: 'Zone & address geocoder',
      detail: geoModeDetail()
    },
    { id: 'store', ok: typeof store.getAllVendors === 'function', label: 'Lead store', detail: 'journal + city index' },
    { id: 'folders', ok: typeof folderStore.listFolders === 'function', label: 'Folder store', detail: 'persistent' }
  ];
  res.json({
    ok: checks.every((c) => c.ok),
    status: checks.every((c) => c.ok) ? 'pass' : 'degraded',
    keyless: true,
    apiKeysRequired: 0,
    geo: geoStatus(),
    checks
  });
});

// -----------------------------------------------------------------------------
// 2. Authentication System (Client, Master, Admin)
// -----------------------------------------------------------------------------
app.get('/api/auth/config', (req, res) => {
  const rzpReady = Boolean(String(process.env.RAZORPAY_KEY_ID || '').trim() && String(process.env.RAZORPAY_KEY_SECRET || '').trim());
  const stripeReady = Boolean(String(process.env.STRIPE_SECRET_KEY || '').trim());
  const strictQuota = searchUsage.isStrictQuotaActive();
  res.json({
    authRequired: true,
    allowSelfSignup: true,
    firebaseAuthEnabled: true,
    googleEnabled: false,
    freeTrialDays: planAccess.STARTER_TRIAL_DAYS,
    paymentRequired: strictQuota,
    paymentEnabled: rzpReady || stripeReady
  });
});

app.get('/api/auth/plan', requireAuth, (req, res) => {
  if (req.user?.isLocalDev) {
    return res.json({ ok: true, user: req.user, usage: null, paymentEnabled: false, isLocalDev: true });
  }
  const user = auth.ensurePlanState(requesterId(req));
  const usage = searchUsage.getUsage(requesterId(req), user);
  const currentUser = usage ? {
    ...user,
    clientSearchesRemaining: usage.client_remaining,
    masterSampleSearchesRemaining: usage.master_remaining
  } : user;
  const rzpReady = Boolean(String(process.env.RAZORPAY_KEY_ID || '').trim() && String(process.env.RAZORPAY_KEY_SECRET || '').trim());
  const stripeReady = Boolean(String(process.env.STRIPE_SECRET_KEY || '').trim());
  res.json({ ok: true, user: currentUser, usage, paymentEnabled: rzpReady || stripeReady });
});

app.post('/api/auth/plan-request', requireAuth, (req, res) => {
  try {
    const user = auth.requestPlan(requesterId(req), req.body?.plan, req.body?.country);
    res.json({ ok: true, requested: true, user, message: 'Request saved. Paid access is not activated automatically.' });
  } catch (err) {
    res.status(err.statusCode || 400).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/login', authRateLimiter, (req, res) => {
  try {
    const deviceMeta = {
      deviceId: req.headers['x-device-id'] || req.body?.deviceId,
      systemSig: req.headers['x-system-sig'] || req.body?.systemSig,
      phone: req.headers['x-phone'] || req.body?.phone || req.body?.phoneNumber,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };
    const result = auth.login(req.body, { deviceMeta });
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(401).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/register', authRateLimiter, (req, res) => {
  try {
    const {
      name, email, password, phone, phoneNumber, company, remember,
      deviceId, systemSig, acceptedTerms, termsVersion
    } = req.body || {};
    const deviceMeta = {
      deviceId: req.headers['x-device-id'] || deviceId,
      systemSig: req.headers['x-system-sig'] || systemSig,
      phone: req.headers['x-phone'] || phone || phoneNumber,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };
    const result = auth.register({
      name,
      email,
      password,
      phone: phone || phoneNumber,
      company,
      remember,
      plan: 'starter',
      acceptedTerms,
      termsVersion
    }, { deviceMeta });
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/firebase', authRateLimiter, async (req, res) => {
  try {
    const deviceMeta = {
      deviceId: req.headers['x-device-id'] || req.body?.deviceId,
      systemSig: req.headers['x-system-sig'] || req.body?.systemSig,
      phone: req.headers['x-phone'] || req.body?.phone || req.body?.phoneNumber,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };
    const result = await auth.loginWithFirebase(req.body, { deviceMeta });
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(401).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/sso-ticket', (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ success: false, message: 'Authorization required' });
  const payload = auth.verifyToken(token);
  if (!payload || !payload.uid) return res.status(401).json({ success: false, message: 'Invalid session' });
  const ticket = auth.issueSsoTicket(payload.uid);
  if (!ticket) return res.status(401).json({ success: false, message: 'User not found' });
  res.json({ success: true, ticket });
});

app.post('/api/auth/sso-exchange', authRateLimiter, (req, res) => {
  try {
    const result = auth.redeemSsoTicket(req.body?.ticket);
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(401).json({ success: false, message: err.message });
  }
});

app.get('/api/auth/me', (req, res) => {
  const isSoft = String(req.query?.soft || '') === '1' || String(req.query?.soft || '').toLowerCase() === 'true';
  const token = getBearerToken(req);
  if (!token) {
    // Auto-auth permitted only when explicitly opted in during non-production dev on true loopback
    const allowAutoDev = process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_AUTO_AUTH === '1';
    if (allowAutoDev && isRealLoopback(req)) {
      const admin = auth.getAllUsers().find(u => u.role === 'admin') || auth.getUserById('usr_admin_001');
      return res.json({ success: true, authenticated: true, user: admin, isDevAutoAuth: true });
    }
    if (isSoft) {
      return res.json({ success: true, authenticated: false, user: null });
    }
    return res.status(401).json({ success: false, message: 'Authorization token required' });
  }
  const payload = auth.verifyToken(token);
  if (!payload || !payload.uid) {
    if (isSoft) {
      return res.json({ success: true, authenticated: false, user: null });
    }
    return res.status(401).json({ success: false, message: 'Invalid or expired session token' });
  }
  const user = auth.getUserById(payload.uid);
  if (!user) {
    if (isSoft) {
      return res.json({ success: true, authenticated: false, user: null });
    }
    return res.status(401).json({ success: false, message: 'User not found' });
  }
  res.json({ success: true, authenticated: true, user, token, expiresAt: payload.exp ? new Date(payload.exp).toISOString() : undefined });
});

// Local-only dev password vault (strictly disabled when NODE_ENV === 'production')
const LOCAL_DEV_AUTH_FILE = path.join(__dirname, 'data', 'local_dev_auth.json');
function readLocalDevPassword() {
  try {
    if (fs.existsSync(LOCAL_DEV_AUTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_DEV_AUTH_FILE, 'utf8'));
      if (typeof parsed?.password === 'string' && parsed.password.length > 0) return parsed.password;
    }
  } catch { /* ignore invalid local dev auth file */ }
  return String(process.env.LOCAL_DEV_PASSWORD || 'dev1234');
}

app.get('/api/local-dev/status', (req, res) => {
  if (!isLocalDevBypass(req)) return res.status(404).json({ ok: false, error: 'Not available' });
  res.json({
    ok: true,
    enabled: true,
    email: LOCAL_DEV_USER.email,
    hasCustomPassword: fs.existsSync(LOCAL_DEV_AUTH_FILE),
    role: LOCAL_DEV_USER.role,
    plan: LOCAL_DEV_USER.plan
  });
});

app.post('/api/local-dev/login', (req, res) => {
  if (!isLocalDevBypass(req)) return res.status(404).json({ ok: false, error: 'Not available' });
  const supplied = String(req.body?.password ?? '');
  const expected = readLocalDevPassword();
  if (supplied !== expected) {
    return res.status(401).json({ ok: false, success: false, message: 'Incorrect local dev password.' });
  }
  const admin = auth.getAllUsers().find((u) => u.role === 'admin') || LOCAL_DEV_USER;
  const issued = typeof auth.issueTokenForUser === 'function'
    ? auth.issueTokenForUser({ ...admin, role: 'admin', plan: 'premium_server' }, true)
    : { token: 'local-dev-token', expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), user: LOCAL_DEV_USER };
  setSessionCookie(res, req, issued.token);
  res.json({ ok: true, success: true, ...issued, user: { ...(issued.user || LOCAL_DEV_USER), role: 'admin', plan: 'premium_server', isLocalDev: true } });
});

app.post('/api/local-dev/change-password', (req, res) => {
  if (!isLocalDevBypass(req)) return res.status(404).json({ ok: false, error: 'Not available' });
  const newPassword = String(req.body?.newPassword ?? '');
  if (!newPassword.length) {
    return res.status(400).json({ ok: false, error: 'Enter any password (no length or complexity restrictions on localhost).' });
  }
  fs.mkdirSync(path.dirname(LOCAL_DEV_AUTH_FILE), { recursive: true });
  fs.writeFileSync(LOCAL_DEV_AUTH_FILE, JSON.stringify({ password: newPassword, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
  res.json({ ok: true, success: true, message: 'Local dev password updated (no restrictions applied).' });
});

app.post('/api/auth/select-plan', requireAuth, (req, res) => {
  try {
    if (req.user?.isLocalDev) {
      return res.json({ ok: true, success: true, user: { ...req.user, planSelected: true } });
    }
    const cleanPlan = String(req.body?.planId || 'starter').toLowerCase().trim();
    if (cleanPlan !== 'starter' && searchUsage.isStrictQuotaActive()) {
      auth.selectPlanForUser(req.user.id, cleanPlan);
      return res.status(402).json({
        ok: false,
        success: false,
        paymentRequired: true,
        message: 'Paid plans require verified checkout through Razorpay or Stripe.'
      });
    }
    const updated = auth.selectPlanForUser(req.user.id, cleanPlan);
    res.json({ ok: true, success: true, user: updated });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, message: err.message });
  }
});

app.get('/api/admin/monitor/live', requireAdmin, async (req, res) => {
  try {
    const telemetry = HardwareSafetyEngine.getLiveTelemetry(getEnricherStats());
    const engineHealth = await getEngineHealth().catch(() => ({ healthy: false, status: 'degraded', labels: {} }));
    const allUsers = auth.getAllUsers();
    const byPlan = {};
    for (const u of allUsers) {
      const p = String(u.plan || 'starter').toLowerCase();
      byPlan[p] = (byPlan[p] || 0) + 1;
    }
    const runningSessions = Array.from(orchestrator.activeSessions.values()).filter((s) => s.status === 'running');
    res.json({
      ok: true,
      timestamp: Date.now(),
      uptimeSec: Math.round(process.uptime()),
      ramMb: telemetry.serverRamMb,
      telemetry,
      engineHealth,
      sseClients: sse.getClientStats(),
      activeSweeps: runningSessions.map((s) => ({
        id: s.id,
        query: s.query,
        location: s.location,
        country: s.country,
        leadsHarvested: s.leadsHarvested || 0,
        status: s.status
      })),
      usersSummary: { total: allUsers.length, byPlan }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/refresh', (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ success: false, message: 'Token required' });
  const payload = auth.verifyToken(token);
  if (!payload || !payload.uid) return res.status(401).json({ success: false, message: 'Session expired' });
  const user = auth.getUserById(payload.uid);
  if (!user) return res.status(401).json({ success: false, message: 'User not found' });

  // Issue new token via dedicated token refresh engine
  const refreshed = auth.issueTokenForUser(user, true);
  setSessionCookie(res, req, refreshed.token);
  res.json(refreshed);
});

app.post('/api/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) auth.revokeToken(token);
  clearSessionCookie(res, req);
  res.json({ success: true, message: 'Logged out successfully' });
});

app.post('/api/auth/change-password', authRateLimiter, (req, res) => {
  const token = getBearerToken(req);
  if (!token) return res.status(401).json({ success: false, message: 'Token required' });
  const payload = auth.verifyToken(token);
  if (!payload || !payload.uid) return res.status(401).json({ success: false, message: 'Session expired' });
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ success: false, message: 'currentPassword and newPassword are required' });
  }
  try {
    const result = auth.changePassword(payload.uid, currentPassword, newPassword);
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/forgot-password', authRateLimiter, (req, res) => {
  try {
    const result = auth.requestPasswordReset(req.body?.email);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/reset-password', authRateLimiter, (req, res) => {
  const { email, code, newPassword } = req.body || {};
  try {
    const result = auth.resetPasswordWithCode(email, code, newPassword);
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/auth/logout-all', (req, res) => {
  const token = getBearerToken(req);
  const payload = token ? auth.verifyToken(token) : null;
  if (!payload?.uid) return res.status(401).json({ success: false, message: 'Authentication required' });
  auth.logoutAll(payload.uid);
  clearSessionCookie(res, req);
  res.json({ success: true, message: 'All sessions revoked.' });
});

app.post('/api/auth/reset-with-code', authRateLimiter, (req, res) => {
  const { email, code, newPassword } = req.body || {};
  try {
    const result = auth.resetPasswordWithCode(email, code, newPassword);
    setSessionCookie(res, req, result.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// -----------------------------------------------------------------------------
// 3. Taxonomy & Categorization
// -----------------------------------------------------------------------------
app.get('/api/taxonomy', (req, res) => {
  const country = req.query.country || 'IN';
  res.json(taxonomy.getAllCategoriesForCountry(country));
});
app.get('/api/taxonomy/countries', (req, res) => {
  res.json(taxonomy.exportFullTaxonomyManifest());
});
app.get('/api/taxonomy/expand', (req, res) => {
  const { q, country = 'IN' } = req.query;
  const subvectors = taxonomy.getSubvectorsForQuery(q, country);
  res.json({ query: q, country, subvectors });
});

// -----------------------------------------------------------------------------
// 4. Location & Search Suggestions
// -----------------------------------------------------------------------------
const searchSuggest = require('./src/services/searchSuggest');
const { normalizeScrapeIntent } = require('./src/services/queryNormalizer');

app.get(['/api/search/suggest', '/api/search/suggestions'], async (req, res) => {
  const q = String(req.query.q || req.query.query || '');
  const requestedCc = String(req.query.country || 'IN').toUpperCase();
  if (!countryRegistry.isCountryEnabled(requestedCc)) {
    return res.status(400).json({ ok: false, error: `Country "${requestedCc}" is not enabled. Enable it in Admin Panel first.` });
  }
  const suggestResult = await searchSuggest.suggest({
    q,
    country: requestedCc,
    isMaster: req.query.isMaster === '1' || req.query.isMaster === 'true',
    skipGeo: req.query.skipGeo === '1' || req.query.skipGeo === 'true',
    limit: Number(req.query.limit || 12)
  });
  res.json(suggestResult);
});

app.get('/api/locations/suggest', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const list = [];
  for (const [, conf] of Object.entries(geo.KNOWN_CITIES)) {
    if (!q || conf.city.toLowerCase().includes(q) || conf.state.toLowerCase().includes(q)) {
      list.push({
        id: conf.city.toLowerCase(),
        name: conf.city,
        city: conf.city,
        state: conf.state,
        country: conf.country,
        label: `${conf.city}, ${conf.state}, ${conf.country}`,
        zonesCount: conf.zones ? conf.zones.length : 1
      });
    }
  }
  res.json(list.slice(0, 10));
});

// -----------------------------------------------------------------------------
// 5. Scrape Control Endpoints
// -----------------------------------------------------------------------------
const handleStartScrape = async (req, res) => {
  try {
    const rawQuery = String(req.body?.query || req.body?.q || req.body?.category || '').trim();
    const rawLocation = String(req.body?.location || req.body?.city || req.body?.place || '').trim();
    const bodyLocationMeta = req.body?.locationMeta && typeof req.body.locationMeta === 'object' ? req.body.locationMeta : null;
    const rawCountry = countryRegistry.assertCountryEnabled(
      bodyLocationMeta?.country || req.body?.country || req.body?.countryCode || 'IN'
    );
    const normalized = normalizeScrapeIntent({ query: rawQuery, location: rawLocation, country: rawCountry });
    const query = String(normalized.query || rawQuery || '').trim();
    const location = String(normalized.location || rawLocation || '').trim();
    const country = countryRegistry.isCountryEnabled(normalized.country) ? normalized.country : rawCountry;
    const {
      targetLeads,
      limit,
      depth,
      extractEmails = true,
      startZoneIndex = 0,
      subcategories,
      zoneMode = 'all',
      selectedZones,
      resumeSessionId,
      resumeFolderId,
      sessionId,
      locationMeta
    } = req.body || {};

    if (!query || !location) {
      return res.status(400).json({ ok: false, error: 'Both query and city/location are required' });
    }

    const requestedMax = (targetLeads === 'all' || targetLeads === 0 || targetLeads === '0')
      ? 0
      : Number(targetLeads || limit || 0);
    const directiveTarget = Number(normalized.directives?.target || 0);

    const usageUserId = requesterId(req);
    const usageUser = req.user || (usageUserId ? auth.ensurePlanState(usageUserId) : null);
    const isProdStrict = process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT) || process.env.ENFORCE_LOCAL_QUOTA === '1' || process.env.ENFORCE_LOCAL_AUTH === '1';
    if (!usageUser || (usageUser.isLocalDev && isProdStrict && searchUsage.isStrictQuotaActive?.())) {
      return res.status(401).json({ ok: false, error: 'Authentication required to start a scrape.', reason: 'unauthenticated' });
    }
    const resumeSid = String(resumeSessionId || '').trim();
    const resumeRequested = Boolean(resumeSid || resumeFolderId);
    const resumeFolder = resumeRequested ? folderStore.getFolderDetail(resumeFolderId || resumeSid)?.folder : null;
    const lastRunSid = Array.isArray(resumeFolder?.sessionIds) && resumeFolder.sessionIds.length
      ? resumeFolder.sessionIds[resumeFolder.sessionIds.length - 1]
      : resumeSid;
    const activeResumeSess = resumeRequested && lastRunSid ? orchestrator.getActiveSession(lastRunSid) : null;
    if (activeResumeSess && activeResumeSess.status === 'running') {
      return res.json({
        ok: true,
        sessionId: activeResumeSess.id,
        runId: activeResumeSess.id,
        folderId: resumeFolder?.id || '',
        status: 'running',
        totalZones: activeResumeSess.totalSteps,
        completedZones: activeResumeSess.completedSteps,
        duplicate: true,
        normalizedQuery: query,
        normalizedLocation: location
      });
    }
    if (!hasAdminRole(req) && !usageUser?.isLocalDev && usageUserId) {
      const runningForUser = orchestrator.findActiveSessionForUser?.(usageUserId);
      if (runningForUser && (!resumeRequested || runningForUser.id !== lastRunSid)) {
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
    let usageKey = String(req.get('Idempotency-Key') || req.body?.idempotencyKey ||
      (resumeRequested ? `client-resume:${resumeFolderId || resumeSid}:${Number(startZoneIndex || 0)}` : '')).trim();
    const deviceMeta = {
      deviceId: req.headers['x-device-id'] || req.body?.deviceId,
      systemSig: req.headers['x-system-sig'] || req.body?.systemSig,
      phone: usageUser?.phone || req.headers['x-phone'] || req.body?.phone || req.body?.phoneNumber,
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };
    const reservation = usageUser
      ? (resumeRequested
        ? searchUsage.reserveResume(usageUser, { edition: 'client', idempotencyKey: usageKey, sourceSessionId: lastRunSid, sourceFolder: resumeFolder, isSessionLive: false })
        : searchUsage.reserve(usageUser, { edition: 'client', idempotencyKey: usageKey, deviceMeta }))
      : null;
    if (reservation?.idempotencyKey) usageKey = reservation.idempotencyKey;
    if (reservation?.duplicate) {
      const prior = reservation.result || {};
      return res.json({
        ok: true,
        sessionId: reservation.sessionId || prior.sessionId,
        runId: prior.runId || reservation.sessionId,
        status: prior.status || 'running',
        duplicate: true,
        allowance: { edition: 'client', remaining: null, trial: reservation.trial, duplicate: true },
        normalizedQuery: query,
        normalizedLocation: location
      });
    }
    if (reservation?.trial && !reservation.resume) searchUsage.setLimits(usageUserId, usageKey, {});
    const sourceLimits = reservation?.resume ? reservation.limits || {} : {};
    try {
      const result = await orchestrator.startSweep({
        query,
        location,
        country,
        subcategories: Array.isArray(subcategories) ? subcategories : undefined,
        zoneMode,
        selectedZones: Array.isArray(selectedZones) ? selectedZones : undefined,
        resumeSessionId: resumeSessionId || sessionId,
        resumeFolderId: typeof resumeFolderId === 'string' ? resumeFolderId : '',
        maxLeads: reservation?.resume && Number.isFinite(Number(sourceLimits.maxLeads))
          ? Math.min(requestedMax > 0 ? requestedMax : Number(sourceLimits.maxLeads), Number(sourceLimits.maxLeads))
          : (requestedMax > 0 ? requestedMax : (directiveTarget > 0 ? directiveTarget : 0)),
        depth: Number(depth || 6),
        extractEmails: extractEmails !== false,
        startZoneIndex: Number(startZoneIndex || 0),
        locationMeta: locationMeta && typeof locationMeta === 'object' ? locationMeta : undefined,
        leadFilters: {
          phonesOnly: Boolean(normalized.directives?.phonesOnly),
          websiteOnly: Boolean(normalized.directives?.websiteOnly)
        },
        ownerUserId: usageUserId || 'default'
      });
      if (reservation) {
        const accepted = searchUsage.complete(usageUserId, usageKey, result);
        if (reservation.resume && resumeSid) searchUsage.linkSession(usageUserId, usageKey, resumeSid);
        if (reservation.resume && accepted?.sessionId) searchUsage.linkSession(usageUserId, usageKey, accepted.sessionId);
      }
      res.json({
        ...result,
        country: result.country || country,
        allowance: reservation ? { edition: 'client', remaining: reservation.remaining, trial: reservation.trial } : undefined,
        normalizedQuery: query,
        normalizedLocation: location,
        correctedQuery: normalized.correctedQuery,
        correctedLocation: normalized.correctedLocation
      });
    } catch (err) {
      if (reservation) searchUsage.release(usageUserId, usageKey);
      throw err;
    }
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message, reason: err.reason, upgradeRequired: err.upgradeRequired });
  }
};

app.post('/api/scrape/start', handleStartScrape);
app.post('/api/sweep/start', handleStartScrape);
app.post('/api/scrape/omni', handleStartScrape);
app.post('/api/scrape/auto', handleStartScrape);
app.post('/api/scrape/jobs/auto', handleStartScrape);
app.post('/api/scrape/jobs', handleStartScrape);
app.post('/api/auto', handleStartScrape);
app.post('/api/omni', handleStartScrape);
app.post('/api/start', handleStartScrape);

const handleStopScrape = (req, res) => {
  const sessionId = req.body?.sessionId || req.query?.sessionId;
  const result = orchestrator.stopSweep(sessionId, {
    ownerUserId: requesterId(req),
    isAdmin: hasAdminRole(req),
    isMaster: String(req.body?.edition || req.headers['x-scraper-edition'] || 'client').toLowerCase() === 'master'
  });
  res.status(result.statusCode || 200).json(result);
};

app.post('/api/scrape/jobs/stop-all', handleStopScrape);
app.post('/api/scrape/stop', handleStopScrape);
app.post('/api/sweep/stop', handleStopScrape);
app.post('/api/stop', handleStopScrape);

const handleGetScrapeJob = (req, res) => {
  const sid = String(req.params?.sessionId || req.query?.sessionId || '').trim();
  const uid = requesterId(req);
  const isAdmin = hasAdminRole(req);
  const formatSession = (s) => {
    const totalZones = Math.max(1, Number(s.totalSteps || s.totalZones || 1));
    const completedZones = Math.min(totalZones, Math.max(0, Number(s.completedSteps ?? s.completedZones ?? 0)));
    const elapsedSec = Math.max(0, Math.round((Date.now() - (s.startTime || Date.now())) / 1000));
    const activeWorkers = s.activeWorkers ? Object.values(s.activeWorkers) : [];
    const avgPerZone = completedZones > 0 ? elapsedSec / completedZones : 4;
    const etaSec = s.status === 'running' ? Math.max(0, Math.round(Math.max(0, totalZones - completedZones) * avgPerZone)) : 0;
    return {
      ok: true,
      sessionId: s.id,
      folderId: s.folderId || '',
      isMaster: Boolean(s.isMaster),
      status: s.status,
      autoStopped: Boolean(s.targetReached),
      stopReason: s.stopReason || '',
      query: s.query,
      location: s.location,
      country: s.country || 'IN',
      currentZone: s.currentZone || activeWorkers[0]?.name || '',
      overallCompletedMandals: completedZones,
      totalMandalsAcrossAll: totalZones,
      completedZones,
      totalZones,
      vendorsFound: Number(s.leadsHarvested || 0),
      verifiedLeadsFound: Number(s.verifiedLeadsHarvested || 0),
      maxLeads: Number(s.maxLeads || 0),
      activeWorkers,
      recentZones: Array.isArray(s.recentZones) ? s.recentZones : [],
      engineCounts: s.engineCounts || {},
      elapsedSec,
      cityEtaSec: etaSec
    };
  };

  if (sid) {
    const s = orchestrator.activeSessions.get(sid);
    if (s) {
      if (!isAdmin && String(s.ownerUserId || 'default') !== String(uid)) {
        return res.status(403).json({ ok: false, error: 'Forbidden' });
      }
      return res.json(formatSession(s));
    }
    const f = folderStore.getFolderDetail(sid)?.folder;
    if (f) {
      if (!folderStore.canAccessFolder(f, uid, isAdmin)) {
        return res.status(403).json({ ok: false, error: 'Forbidden' });
      }
      return res.json({
        ok: true,
        sessionId: sid,
        status: f.status === 'completed' ? 'complete' : (f.status || 'complete'),
        query: f.query,
        location: f.city,
        country: f.country || 'IN',
        overallCompletedMandals: Number(f.completedZones || 0),
        totalMandalsAcrossAll: Number(f.totalZones || 0),
        completedZones: Number(f.completedZones || 0),
        totalZones: Number(f.totalZones || 0),
        vendorsFound: Number(f.totalLeads || 0),
        activeWorkers: []
      });
    }
    return res.status(404).json({ ok: false, error: 'Job not found' });
  }

  const jobs = Array.from(orchestrator.activeSessions.values())
    .filter((s) => isAdmin || String(s.ownerUserId || 'default') === String(uid))
    .map(formatSession);
  return res.json({ ok: true, jobs });
};

app.get(['/api/scrape/jobs', '/api/scrape/jobs/:sessionId'], handleGetScrapeJob);

app.post('/api/scrape/resume', async (req, res) => {
  try {
    const sid = req.body?.sessionId || req.query?.sessionId;
    if (!sid) return res.status(400).json({ ok: false, error: 'sessionId is required' });
    const detail = folderStore.getFolderDetail(sid);
    if (!detail?.folder) return res.status(404).json({ ok: false, error: 'Session or folder not found' });
    const f = detail.folder;
    if (!folderStore.canAccessFolder(f, requesterId(req), hasAdminRole(req))) {
      return res.status(403).json({ ok: false, error: 'This sweep belongs to another workspace.' });
    }
    countryRegistry.assertCountryEnabled(f.country || 'IN');
    const nextZone = folderStore.firstUncompletedZoneIndex(f);
    const lastRunSid = Array.isArray(f.sessionIds) && f.sessionIds.length ? f.sessionIds[f.sessionIds.length - 1] : undefined;
    const liveSess = lastRunSid ? orchestrator.getActiveSession(lastRunSid) : null;
    if (liveSess && liveSess.status === 'running') {
      return res.json({
        ok: true,
        sessionId: liveSess.id,
        runId: liveSess.id,
        folderId: f.id,
        isMaster: Boolean(f.isMaster),
        status: 'running',
        totalZones: liveSess.totalSteps || f.totalZones || 1,
        completedZones: liveSess.completedSteps || f.completedZones || 0,
        existingLeadsCount: detail.leads?.length || 0,
        duplicate: true
      });
    }
    const usageUserId = requesterId(req);
    const usageUser = req.user || (usageUserId ? auth.ensurePlanState(usageUserId) : null);
    const isProdStrict = process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT) || process.env.ENFORCE_LOCAL_QUOTA === '1' || process.env.ENFORCE_LOCAL_AUTH === '1';
    if (!usageUser || (usageUser.isLocalDev && isProdStrict && searchUsage.isStrictQuotaActive?.())) {
      return res.status(401).json({ ok: false, error: 'Authentication required to start a scrape.', reason: 'unauthenticated' });
    }
    if (!hasAdminRole(req) && !usageUser?.isLocalDev && usageUserId) {
      const runningForUser = orchestrator.findActiveSessionForUser?.(usageUserId);
      if (runningForUser && runningForUser.id !== lastRunSid) {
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
    const isResumeMaster = Boolean(f.isMaster);
    let resumeKey = `${isResumeMaster ? 'master' : 'client'}-resume:${f.id}:${nextZone}`;
    const reservation = usageUser
      ? searchUsage.reserveResume(usageUser, { edition: isResumeMaster ? 'master' : 'client', idempotencyKey: resumeKey, sourceSessionId: lastRunSid || sid, sourceFolder: f, isSessionLive: false })
      : null;
    if (reservation?.idempotencyKey) resumeKey = reservation.idempotencyKey;
    if (reservation?.duplicate) return res.json({ ...(reservation.result || {}), ok: true, sessionId: reservation.sessionId, runId: reservation.sessionId, duplicate: true });
    try {
      const limits = reservation?.limits || {};
      const payload = {
        query: f.query, location: f.city, country: f.country,
        subcategories: f.subcategoriesPlanned?.length ? f.subcategoriesPlanned : undefined,
        zoneMode: f.zoneMode || undefined,
        startZoneIndex: nextZone, resumeFolderId: f.id,
        resumeSessionId: lastRunSid, ownerUserId: usageUserId || 'default',
        maxLeads: Number.isFinite(Number(limits.maxLeads)) ? Number(limits.maxLeads) : 0,
        maxStateDistricts: Number.isFinite(Number(limits.maxStateDistricts)) ? Number(limits.maxStateDistricts) : undefined
      };
      const result = isResumeMaster ? await require('./src/master/masterOrchestrator').startMasterSweep(payload) : await orchestrator.startSweep(payload);
      if (reservation) {
        const accepted = searchUsage.complete(usageUserId, resumeKey, result);
        if (lastRunSid) searchUsage.linkSession(usageUserId, resumeKey, lastRunSid);
        if (accepted?.sessionId) searchUsage.linkSession(usageUserId, resumeKey, accepted.sessionId);
      }
      res.json({ ...result, existingLeads: detail.leads || [], existingLeadsCount: (detail.leads || []).length });
    } catch (err) {
      if (reservation) searchUsage.release(usageUserId, resumeKey);
      throw err;
    }
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// 5b. Hardware Telemetry (Extension endpoints handled in src/routes/extensionRoutes.js)
// -----------------------------------------------------------------------------

app.all('/api/scrape/hardware', (req, res) => {
  const profile = HardwareSafetyEngine.getProfile();
  const telemetry = HardwareSafetyEngine.getLiveTelemetry(getEnricherStats());
  res.json({
    ok: true,
    ramMode: profile.tier,
    totalSlots: profile.totalSlots,
    zoneConcurrency: profile.zoneConcurrency,
    freeGb: (os.freemem() / (1024 ** 3)).toFixed(1),
    totalGb: profile.totalGb,
    ramMb: telemetry.serverRamMb,
    browsersActive: 0
  });
});

// -----------------------------------------------------------------------------
// 6. Server-Sent Events (SSE) Live Feed
// -----------------------------------------------------------------------------
const handleSseStream = (req, res) => {
  sse.addClient(req, res);
};
app.get('/api/logs/stream', handleSseStream);
app.get('/api/live/stream', handleSseStream);
app.get('/api/scrape/stream', handleSseStream);
app.get('/api/sweep/stream', handleSseStream);
// Path-style session stream (legacy clients): fold the path param into the query.
const handleSseSessionStream = (req, res) => {
  if (!req.query.sessionId && req.params?.sessionId) req.query.sessionId = req.params.sessionId;
  sse.addClient(req, res);
};
app.get('/api/logs/stream/:sessionId', handleSseSessionStream);
app.get('/api/scrape/stream/:sessionId', handleSseSessionStream);
app.get('/api/sweep/stream/:sessionId', handleSseSessionStream);

// -----------------------------------------------------------------------------
// 7. Vendor Leads & CSV Export
// -----------------------------------------------------------------------------
app.get(['/api/vendors', '/api/leads'], (req, res) => {
  const list = store.getAllVendors(tenantFilters(req, req.query));
  if (req.query?.format === 'object' || req.path === '/api/leads') {
    return res.json({
      ok: true,
      total: list.length,
      leads: list,
      vendors: list
    });
  }
  res.json(list);
});

// Backfill emails + all contact details for existing leads (any country/category).
app.post(['/api/enrich/backfill-emails', '/api/enrich/emails'], async (req, res) => {
  try {
    const { backfillEmails } = require('./src/services/emailBackfill');
    const body = req.body || {};
    const result = await backfillEmails({
      country: String(body.country || '').toUpperCase(),
      query: String(body.query || ''),
      city: String(body.city || ''),
      ownerUserId: hasAdminRole(req) ? '' : (requesterId(req) || '__unowned__'),
      limit: Number(body.limit ?? 500),
      concurrency: Number(body.concurrency ?? 8),
      dryRun: Boolean(body.dryRun),
      emailsOnly: body.emailsOnly !== false
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post(['/api/vendors/:id/deep-enrich', '/api/deep-profile/vendor/:id', '/api/vendors/:id/enrich'], async (req, res) => {
  try {
    const lead = store.getVendorById(req.params.id);
    if (!lead) return res.status(404).json({ ok: false, error: 'Lead not found' });
    if (!ownsLead(req, lead)) return res.status(403).json({ ok: false, error: 'This lead belongs to another workspace.' });
    const result = await enrichVendor(req.params.id, req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/leads/deep-enrich-batch', async (req, res) => {
  try {
    const requestedIds = req.body?.ids ?? req.body?.vendorIds;
    if (!Array.isArray(requestedIds)) {
      return res.status(400).json({ ok: false, error: 'ids must be an array' });
    }
    const ids = requestedIds;
    if (ids.length === 0) return res.json({ ok: true, results: [], enriched: 0, total: 0 });
    const denied = ids.filter((id) => !ownsLead(req, store.getVendorById(id)));
    if (denied.length > 0) {
      return res.status(403).json({ ok: false, error: 'One or more leads belong to another workspace.' });
    }
    const sessionId = req.body?.sessionId || null;
    const result = await enrichBatchLeads(ids, sessionId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get(['/api/export/csv', '/api/sessions/export'], (req, res) => {
  const sessionId = req.query.sessionId || null;
  const csvData = store.exportCsv(sessionId, tenantFilters(req, req.query || {}));
  const filename = safeContentDispositionFilename(`leads_${sessionId || 'export'}_${Date.now()}.csv`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvData);
});

// -----------------------------------------------------------------------------
// 8. Admin Panel Endpoints (:5175)
// -----------------------------------------------------------------------------
const SUBSCRIPTION_PLANS = {
  starter: { id: 'starter', name: 'Starter Tier', credits: 5000, price: '$0 (Early Access)', maxConcurrent: 2 },
  pro: { id: 'pro', name: 'Professional Tier', credits: 50000, price: '$0 (Early Access)', maxConcurrent: 8 },
  enterprise: { id: 'enterprise', name: 'Enterprise Fleet', credits: 500000, price: '$0 (Early Access)', maxConcurrent: 24 }
};

// -----------------------------------------------------------------------------
// Admin Protection & Authorization Middleware
// -----------------------------------------------------------------------------
function requireAdmin(req, res, next) {
  const masterKey = String(process.env.MASTER_KEY || '').trim();
  const suppliedMaster = String(req.headers['x-master-key'] || '').trim();
  const pathOnly = String(req.originalUrl || req.url || '').split('?')[0];
  const isVaultIngest = req.method === 'POST' && pathOnly === '/api/admin/vault/ingest';
  if (isVaultIngest && masterKey && suppliedMaster && masterKey.length === suppliedMaster.length) {
    try {
      if (require('crypto').timingSafeEqual(Buffer.from(masterKey), Buffer.from(suppliedMaster))) {
        req.adminUser = { id: 'usr_admin_vault_sync', role: 'admin', name: 'Sandbox Vault Sync' };
        return next();
      }
    } catch { /* ignore invalid HMAC comparison */ }
  }
  const isDev = process.env.NODE_ENV !== 'production';
  const allowQuery = String(req.originalUrl || req.url || '').includes('/stream');
  // Only allow unauthenticated bypass if explicitly enabled via ALLOW_DEV_AUTO_AUTH=1 on real loopback
  if (isDev && isRealLoopback(req) && process.env.ALLOW_DEV_AUTO_AUTH === '1' && !getBearerToken(req, { allowQuery })) {
    req.adminUser = auth.getAllUsers().find(u => u.role === 'admin') || auth.getUserById('usr_admin_001');
    return next();
  }
  const token = getBearerToken(req, { allowQuery });
  if (!token) {
    return res.status(401).json({ ok: false, success: false, message: 'Admin authentication required' });
  }
  const payload = auth.verifyToken(token);
  if (!payload || !payload.uid) {
    return res.status(401).json({ ok: false, success: false, message: 'Invalid or expired token' });
  }
  const user = auth.getUserById(payload.uid);
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ ok: false, success: false, message: 'Forbidden: Admin access required' });
  }
  req.adminUser = user;
  next();
}

function resolveMacroFamily(lead) {
  const text = `${lead.commercialFamily || ''} ${lead.category || ''} ${lead.matchedSubcategory || ''} ${lead.query || ''}`.toLowerCase();
  if (/hospital|clinic|dental|dentist|doctor|physician|medical|pharmac|chemist|diagnostic|eye\s*care|ayurved|health/.test(text)) {
    return { family: 'Healthcare & Medical', icon: '🏥' };
  }
  if (/photo|studio|videograph|cinematograph|media|film|drone/.test(text)) {
    return { family: 'Photography, Studios & Media', icon: '📸' };
  }
  if (/angel|investor|venture|capital|equity|fund|lawyer|advocate|attorney|accountant|cpa|architect|software|realtor|real\s*estate/.test(text)) {
    return { family: 'Corporate & Professional', icon: '💼' };
  }
  if (/wholesal|manufactur|agricult|turmeric|spice|chilli|rice\s*mill|oil\s*mill|steel|packagin|distributor|trader/.test(text)) {
    return { family: 'B2B Wholesale & Agriculture', icon: '🌾' };
  }
  if (/hotel|restaurant|cafe|bakery|banquet|wedding|event|cater|resort/.test(text)) {
    return { family: 'Hospitality & Events', icon: '🏨' };
  }
  if (/plumb|electr|hvac|roof|clean|pest|paint|carpent|contractor|repair|garage|salon|fitness/.test(text)) {
    return { family: 'Home & Commercial Services', icon: '🔨' };
  }
  return { family: 'General Commercial', icon: '🏢' };
}

function shapeVaultLead(l) {
  const fam = resolveMacroFamily(l);
  const phone = l.mobilePhone || l.phone || l.landlinePhone || '';
  const hasWhatsApp = Boolean(l.whatsappLink || l.whatsappAvailable || l.isMobile || l.mobilePhone || l.mobileVerified === 'Yes');
  const qScore = Number.isFinite(Number(l.qualityScore)) && Number(l.qualityScore) > 0
    ? Number(l.qualityScore)
    : computeQualityScore(l);
  return {
    ...l,
    phone,
    family: fam.family,
    familyIcon: fam.icon,
    scraperSource: l.isMaster ? 'master' : 'client',
    subVector: l.matchedSubcategory || l.subcategory || l.zone || l.locality || l.city || '',
    hasWhatsApp,
    qualityScore: qScore
  };
}

app.use('/api/admin', requireAdmin);

app.get('/api/admin/overview', (req, res) => {
  const mem = process.memoryUsage();
  const vault = store.getVaultSummary({ recentLimit: 0 });
  const runningSessions = Array.from(orchestrator.activeSessions.values()).filter(s => s.status === 'running');
  const allSessions = Array.from(orchestrator.activeSessions.values());
  const users = auth.getAllUsers();

  const payload = {
    ok: true,
    success: true,
    totalLeads: vault.totalLeads,
    activeSessions: runningSessions.length,
    registeredClients: users.length,
    ramMb: Math.round(mem.rss / (1024 * 1024)),
    uptime: Math.round(process.uptime()),
    metrics: {
      totalLeads: vault.totalLeads,
      totalPhones: vault.totalPhones,
      phoneRate: vault.phoneRate,
      whatsappCount: vault.whatsappCount,
      emailCount: vault.emailCount,
      activeSessions: runningSessions.length,
      ramMb: Math.round(mem.rss / (1024 * 1024)),
      uptime: Math.round(process.uptime())
    },
    fleet: {
      masterScraper: {
        status: 'online',
        activeSessions: runningSessions.filter(s => s.isMaster).length,
        totalSessions: allSessions.filter(s => s.isMaster).length,
        targetCountries: countryRegistry.getEnabledCountryCodes().length,
        activeCountryCodes: countryRegistry.getEnabledCountryCodes(),
        engine: 'gmap_direct_rpc + tls_sidecar'
      },
      clientScrapers: {
        status: 'online',
        activeCount: runningSessions.filter(s => !s.isMaster).length,
        registeredClients: users.length
      },
      engines: {
        tlsSidecar: { port: 5003, status: 'operational' },
        nodeEngine: { port: 5002, status: 'operational' },
        osmPoi: { status: 'operational' },
        gmapDirect: { status: 'operational' },
        gosom: { status: 'standby' },
        lightpanda: { status: 'standby' }
      }
    }
  };
  res.json(payload);
});

app.get('/api/admin/clients', (req, res) => {
  const users = auth.getAllUsers().map(u => ({
    id: u.id,
    name: u.name,
    loginEmail: u.email,
    email: u.email,
    plan: u.plan || 'enterprise',
    requestedPlan: u.requestedPlan || '',
    pricingCountry: u.pricingCountry || '',
    lastPlanRequestAt: u.lastPlanRequestAt || '',
    credits: u.credits ?? 50000,
    role: u.role || 'client',
    createdAt: u.createdAt || new Date().toISOString()
  }));
  res.json({
    ok: true,
    success: true,
    clients: users,
    plans: SUBSCRIPTION_PLANS
  });
});

app.post('/api/admin/clients', (req, res) => {
  try {
    const created = auth.createAdminProvisionedClient(req.body || {});
    res.json({ ok: true, success: true, client: created.user, tempPassword: created.tempPassword });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, message: err.message });
  }
});

app.patch('/api/admin/clients/:id', (req, res) => {
  try {
    const updated = auth.updateUser(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ ok: false, success: false, message: 'Client not found' });
    res.json({ ok: true, success: true, client: updated });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, message: err.message });
  }
});

app.post('/api/admin/clients/:id/reset-code', (req, res) => {
  const code = auth.issueResetCode(req.params.id);
  if (!code) return res.status(404).json({ ok: false, success: false, message: 'Client not found' });
  res.json({ ok: true, success: true, code, resetCode: code, expiresInMinutes: 15 });
});

app.delete('/api/admin/clients/:id', (req, res) => {
  try {
    const deleted = auth.deleteUser(req.params.id);
    res.json({ ok: true, success: Boolean(deleted) });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, message: err.message });
  }
});

app.get('/api/admin/metrics/countries', (req, res) => {
  const leads = store.getAllVendors();
  const sessions = Array.from(orchestrator.activeSessions.values());
  const counts = {};
  const mobileCounts = {};

  for (const l of leads) {
    const c = (l.country || 'IN').toUpperCase();
    counts[c] = (counts[c] || 0) + 1;
    if (l.mobilePhone || l.isMobile || l.whatsappLink || l.mobileVerified === 'Yes') {
      mobileCounts[c] = (mobileCounts[c] || 0) + 1;
    }
  }

  const managed = countryRegistry.listAllManagedCountries();
  const countries = managed.map(spec => {
    const cLeads = counts[spec.code] || 0;
    const cMobile = mobileCounts[spec.code] || 0;
    const cSessions = sessions.filter(s => (s.country || '').toUpperCase() === spec.code).length;
    return {
      code: spec.code,
      name: spec.name,
      flag: spec.flag,
      dialPrefix: spec.dialPrefix,
      currency: spec.currency,
      isPrimary: Boolean(spec.isPrimary),
      enabled: Boolean(spec.enabled),
      engines: spec.engines || [],
      sessionCount: cSessions,
      leadsCount: cLeads,
      mobileRate: cLeads > 0 ? Math.round((cMobile / cLeads) * 100) : 0,
      activeZones: cSessions > 0 ? cSessions * 6 : 0
    };
  });

  res.json({
    ok: true,
    success: true,
    primaryCodes: countryRegistry.PRIMARY_CODES,
    activeCodes: countryRegistry.getEnabledCountryCodes(),
    metrics: counts,
    countries
  });
});

app.post('/api/admin/countries/:code/toggle', (req, res) => {
  try {
    const code = String(req.params.code || '').toUpperCase();
    const spec = countryRegistry.getCountrySpec(code);
    if (!spec) {
      return res.status(404).json({ ok: false, success: false, message: `Unknown country code: ${code}` });
    }
    const nextEnabled = req.body?.enabled !== undefined
      ? Boolean(req.body.enabled)
      : !countryRegistry.isCountryEnabled(code);
    const activeCodes = countryRegistry.setCountryEnabled(code, nextEnabled);
    res.json({
      ok: true,
      success: true,
      code: spec.code,
      enabled: nextEnabled,
      activeCodes
    });
  } catch (err) {
    res.status(400).json({ ok: false, success: false, message: err.message });
  }
});

app.post('/api/admin/data/purge-query', (req, res) => {
  try {
    const q = String(req.body?.query || '').trim();
    const force = Boolean(req.body?.confirmPermanentPurge === true);
    const clearCaches = req.body?.clearCaches !== false;
    const purged = (q && force) ? store.purgeLeadsByQuery(q, { forcePermanentDelete: true }) : { removedCount: 0, affectedSessions: [] };
    const removedFolders = (q && force && folderStore.purgeFoldersByQuery)
      ? folderStore.purgeFoldersByQuery(q, { forcePermanentDelete: true })
      : 0;
    if (clearCaches) {
      try { require('./src/engines/osmPoi').clearOsmCache?.(); } catch { /* ignore */ }
      try { require('./src/geo/dynamicZones').clearDynamicZoneCache?.(); } catch { /* ignore */ }
      try { require('./src/taxonomy/adaptiveLearner').clearLearnedCategories?.(); } catch { /* ignore */ }
    }
    res.json({ ok: true, success: true, removedLeads: purged.removedCount, removedFolders, clearedCaches: clearCaches });
  } catch (err) {
    res.status(500).json({ ok: false, success: false, message: err.message });
  }
});

app.get('/api/admin/telemetry/live', (req, res) => {
  const sseStats = sse.getClientStats ? sse.getClientStats() : { total: 0 };
  const vault = store.getVaultSummary({ recentLimit: 30 });
  const activeSessions = Array.from(orchestrator.activeSessions.values()).filter(s => s.status === 'running');
  const now = Date.now();

  const activeSweeps = activeSessions.map(s => {
    const elapsedSec = Math.max(1, Math.round((now - (s.startTime || now)) / 1000));
    const harvested = s.leadsHarvested || 0;
    const leadsPerSec = Number((harvested / elapsedSec).toFixed(1));
    const totalZones = s.totalSteps || s.totalZones || 1;
    const completedZones = s.completedSteps ?? s.completedZones ?? 0;
    const progressPct = Math.min(100, Math.round((completedZones / totalZones) * 100));
    const zonesRemaining = Math.max(0, totalZones - completedZones);
    const avgSecPerZone = completedZones > 0 ? elapsedSec / completedZones : 3;
    const etaSec = Math.round(zonesRemaining * avgSecPerZone);
    const workerZone = s.activeWorkers ? Object.values(s.activeWorkers)[0]?.name : '';

    return {
      sessionId: s.id,
      ownerUserId: s.ownerUserId || 'default',
      searchSandboxId: s.searchSandboxId || '',
      query: s.query,
      location: s.location || s.city,
      country: s.country || 'IN',
      currentZone: s.currentZone || workerZone || s.location || 'Active Zone',
      completedZones,
      totalZones,
      progressPct,
      leadsHarvested: harvested,
      leadsPerSec,
      elapsedSec,
      etaSec,
      status: s.status,
      isMaster: Boolean(s.isMaster),
      engines: s.engineCounts || {}
    };
  });

  const liveHw = HardwareSafetyEngine.getLiveTelemetry(getEnricherStats());

  const recentLeads = vault.recentLeads.map(l => ({
    id: l.id,
    name: l.name,
    category: l.matchedSubcategory || l.category || 'General',
    city: l.city || l.locality || 'Global',
    country: l.country || 'IN',
    phone: l.mobilePhone || l.phone || l.landlinePhone || '',
    whatsapp: l.whatsappLink || l.whatsappAvailable || false,
    entityType: l.entityType || 'establishment',
    source: l.source || 'sweep',
    verified: Boolean(l.verified),
    scrapedAt: l.scrapedAt || l.createdAt || now
  }));

  const allFolders = folderStore.listAllFoldersForAdmin ? folderStore.listAllFoldersForAdmin() : [];
  const archivedFoldersCount = allFolders.filter(f => f.userArchived).length;

  res.json({
    ok: true,
    success: true,
    onlineUsers: sseStats.total || 0,
    sseStats,
    ramMb: liveHw.serverRamMb,
    hardwareTelemetry: liveHw,
    activeSweeps,
    recentLeads,
    vaultMetrics: {
      totalLeads: vault.totalLeads,
      totalPhones: vault.totalPhones,
      whatsappCount: vault.whatsappCount,
      emailCount: vault.emailCount,
      countriesCount: vault.countriesCount,
      categoriesCount: vault.categoriesCount,
      totalFolders: allFolders.length,
      archivedFoldersCount
    }
  });
});

app.get('/api/admin/folders/all', (req, res) => {
  let folders = folderStore.listAllFoldersForAdmin ? folderStore.listAllFoldersForAdmin() : [];
  const search = String(req.query.search || req.query.q || '').trim().toLowerCase();
  const country = String(req.query.country || 'ALL').toUpperCase();
  const status = String(req.query.status || 'all').toLowerCase();
  const sort = String(req.query.sort || 'date').toLowerCase();
  const order = String(req.query.order || 'desc').toLowerCase();

  if (search) {
    folders = folders.filter(f =>
      (f.title && f.title.toLowerCase().includes(search)) ||
      (f.query && f.query.toLowerCase().includes(search)) ||
      (f.city && f.city.toLowerCase().includes(search))
    );
  }

  if (country && country !== 'ALL') {
    folders = folders.filter(f => String(f.country || '').toUpperCase() === country);
  }

  if (status === 'active') {
    folders = folders.filter(f => !f.userArchived);
  } else if (status === 'archived') {
    folders = folders.filter(f => Boolean(f.userArchived));
  }

  folders.sort((a, b) => {
    let valA; let valB;
    if (sort === 'leads' || sort === 'count') {
      valA = a.totalLeads || a.leadCount || 0;
      valB = b.totalLeads || b.leadCount || 0;
    } else if (sort === 'mobiles' || sort === 'phone') {
      valA = a.mobileCount || a.phoneCount || 0;
      valB = b.mobileCount || b.phoneCount || 0;
    } else if (sort === 'whatsapp') {
      valA = a.whatsappCount || 0;
      valB = b.whatsappCount || 0;
    } else if (sort === 'city') {
      return order === 'asc' ? String(a.city).localeCompare(String(b.city)) : String(b.city).localeCompare(String(a.city));
    } else if (sort === 'title' || sort === 'query') {
      return order === 'asc' ? String(a.query).localeCompare(String(b.query)) : String(b.query).localeCompare(String(a.query));
    } else {
      valA = a.updatedAt || a.createdAt || 0;
      valB = b.updatedAt || b.createdAt || 0;
    }
    return order === 'asc' ? valA - valB : valB - valA;
  });

  res.json({
    ok: true,
    success: true,
    total: folders.length,
    folders
  });
});

app.get('/api/admin/stream', (req, res) => {
  sse.addClient(req, res, { isAdminMonitor: true });
});

app.get('/api/admin/customers/activity', (req, res) => {
  const activities = Array.from(orchestrator.activeSessions.values()).map(s => ({
    id: s.id,
    query: s.query,
    location: s.location,
    country: s.country,
    status: s.status,
    leadsCount: s.leadsHarvested || 0,
    timestamp: s.startTime || Date.now()
  }));
  res.json({ ok: true, success: true, activity: activities });
});

app.get('/api/admin/data/leads', (req, res) => {
  const queryStr = String(req.query.q || req.query.search || '');
  const sourceFilter = String(req.query.source || 'all').toLowerCase();
  const countryFilter = String(req.query.country || 'ALL');
  const familyFilter = String(req.query.family || 'ALL');
  const hasPhone = req.query.hasPhone === 'true';
  const hasWhatsApp = req.query.hasWhatsApp === 'true';
  const hasWebsite = req.query.hasWebsite === 'true';
  const limit = Math.min(Math.max(1, Number(req.query.limit) || 50), 200);
  const page = Math.max(Number(req.query.page) || 1, 1);
  const offset = req.query.offset !== undefined ? Math.max(0, Number(req.query.offset) || 0) : (page - 1) * limit;

  let leads = store.getAllVendors().map(shapeVaultLead);
  const availableFamilies = {};

  for (const l of leads) {
    availableFamilies[l.family] = (availableFamilies[l.family] || 0) + 1;
  }

  if (sourceFilter === 'master') {
    leads = leads.filter(l => l.scraperSource === 'master');
  } else if (sourceFilter === 'client') {
    leads = leads.filter(l => l.scraperSource !== 'master');
  }

  if (queryStr.trim()) {
    const q = queryStr.trim().toLowerCase();
    leads = leads.filter(l =>
      (l.name && l.name.toLowerCase().includes(q)) ||
      (l.phone && l.phone.includes(q)) ||
      (l.mobilePhone && l.mobilePhone.includes(q)) ||
      (l.city && l.city.toLowerCase().includes(q)) ||
      (l.subVector && l.subVector.toLowerCase().includes(q)) ||
      (l.address && l.address.toLowerCase().includes(q))
    );
  }

  if (countryFilter && countryFilter !== 'ALL') {
    const c = countryFilter.toUpperCase();
    leads = leads.filter(l => (l.country || '').toUpperCase() === c);
  }

  if (familyFilter && familyFilter !== 'ALL') {
    leads = leads.filter(l => l.family === familyFilter);
  }

  if (hasPhone) {
    leads = leads.filter(l => Boolean(l.mobilePhone || l.phone || l.landlinePhone));
  }

  if (hasWhatsApp) {
    leads = leads.filter(l => Boolean(l.hasWhatsApp));
  }

  if (hasWebsite) {
    leads = leads.filter(l => Boolean(l.website));
  }

  const sort = String(req.query.sort || 'newest').toLowerCase();
  const order = String(req.query.order || 'desc').toLowerCase();

  leads.sort((a, b) => {
    let cmp;
    if (sort === 'name') {
      cmp = String(a.name || '').localeCompare(String(b.name || ''));
    } else if (sort === 'city') {
      cmp = String(a.city || '').localeCompare(String(b.city || ''));
    } else if (sort === 'phone' || sort === 'mobile') {
      const aHas = Boolean(a.mobilePhone || a.phone);
      const bHas = Boolean(b.mobilePhone || b.phone);
      cmp = (bHas ? 1 : 0) - (aHas ? 1 : 0);
    } else if (sort === 'whatsapp') {
      const aHas = Boolean(a.hasWhatsApp);
      const bHas = Boolean(b.hasWhatsApp);
      cmp = (bHas ? 1 : 0) - (aHas ? 1 : 0);
    } else if (sort === 'quality') {
      cmp = (b.qualityScore || 0) - (a.qualityScore || 0);
    } else {
      const tsA = a.scrapedAt ? new Date(a.scrapedAt).getTime() : (a.createdAt || 0);
      const tsB = b.scrapedAt ? new Date(b.scrapedAt).getTime() : (b.createdAt || 0);
      cmp = tsB - tsA;
    }
    return order === 'asc' ? -cmp : cmp;
  });

  const total = leads.length;
  const paged = leads.slice(offset, offset + limit);

  res.json({
    ok: true,
    success: true,
    total,
    leads: paged,
    availableFamilies
  });
});

app.post('/api/admin/data/reset-leads', (req, res) => {
  if (req.body?.confirmReset !== 'CONFIRM_RESET') {
    return res.status(400).json({
      ok: false,
      success: false,
      message: 'Explicit confirmReset: "CONFIRM_RESET" confirmation required to purge the permanent vault.'
    });
  }
  store.resetLeads({ forcePermanentDelete: true });
  folderStore.resetAllFolders({ forcePermanentDelete: true });
  res.json({ ok: true, success: true, message: 'Leads database and folders reset successfully' });
});

app.post('/api/admin/vault/ingest', (req, res) => {
  const incoming = Array.isArray(req.body?.leads) ? req.body.leads : [];
  if (incoming.length > 100) {
    return res.status(413).json({ ok: false, success: false, error: 'Vault batches are limited to 100 leads.' });
  }
  let saved = 0;
  for (const raw of incoming) {
    if (!raw || (!raw.name && !raw.title)) continue;
    // This is the central receiver: do not echo records back to a configured sender.
    const out = store.saveVendor(
      raw,
      raw.sessionId || `vault_sync_${raw.sandboxOriginId || 'sandbox'}`,
      { skipVaultSync: true }
    );
    if (out) saved += 1;
  }
  res.json({ ok: true, success: true, received: incoming.length, ingested: saved });
});

app.get('/api/admin/vault/leads', (req, res) => {
  const summary = store.getVaultSummary({ recentLimit: 0 });
  const folders = folderStore.listAllFoldersForAdmin ? folderStore.listAllFoldersForAdmin() : [];
  const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 500);
  const page = Math.max(1, Number(req.query.page) || 1);
  const all = store.getAllVendors().map(shapeVaultLead);
  const start = (page - 1) * limit;
  res.json({
    ok: true,
    success: true,
    summary,
    foldersCount: folders.length,
    total: all.length,
    leads: all.slice(start, start + limit)
  });
});

const { registerSiteConfigRoutes } = require('./src/routes/siteConfigRoutes');
const { registerDeveloperApiRoutes } = require('./src/routes/developerApiRoutes');

registerSiteConfigRoutes(app, { requireAdmin });
registerDeveloperApiRoutes(app, { orchestrator, store, geo, suggestFn: searchSuggest.suggest });
app.get('/api/admin/trends/categories', (req, res) => res.json({ ok: true, success: true, trends: [] }));

// Compatibility Stubs
app.get('/api/sources', (req, res) => res.json({ sources: ['googleMaps', 'gmapDirect', 'justdial', 'yellowpages', 'osmPoi', 'serp', 'socialDork'] }));
app.get(['/api/sessions', '/api/sessions/list'], (req, res) => {
  const uid = requesterId(req);
  const isAdmin = hasAdminRole(req);
  const sessions = folderStore.listFolders(uid, isAdmin).map(f => ({
    id: f.id, name: f.title, query: f.query, location: f.city, city: f.city, country: f.country,
    status: f.status, totalSteps: f.totalZones, completedSteps: f.completedZones,
    leadsHarvested: f.totalLeads, mobileCount: f.mobileCount, startTime: f.createdAt, updatedAt: f.updatedAt,
    searchSandboxId: f.searchSandboxId || ''
  }));
  res.json({ ok: true, sessions });
});
app.delete(['/api/sessions/:id', '/api/sessions'], (req, res) => {
  const id = req.params?.id || req.body?.id;
  if (!id) return res.status(400).json({ ok: false, error: 'Session id is required' });
  const detail = folderStore.getFolderDetail(id);
  if (detail && !folderStore.canAccessFolder(detail.folder, requesterId(req), hasAdminRole(req))) {
    return res.status(403).json({ ok: false, error: 'This session belongs to another workspace.' });
  }
  orchestrator.stopSweep(id, { ownerUserId: requesterId(req), isAdmin: hasAdminRole(req), isMaster: null });
  orchestrator.activeSessions.delete(id);
  folderStore.deleteFolder(id);
  res.json({ ok: true, deleted: id });
});
app.get('/api/deep-profile/fields', (req, res) => res.json({ fields: ['name', 'phone', 'mobilePhone', 'whatsappLink', 'email', 'website', 'rating'] }));
app.get('/api/deep-profile/estimate', (req, res) => res.json({ ok: true, estimate: 200, timeSec: 15 }));
app.get('/api/deep-profile/estimate/deep', (req, res) => res.json({ ok: true, estimate: 200, timeSec: 15 }));

// Auto-boot Python TLS Sidecar (:5003) if standalone server starts without external sidecar
let _spawnedSidecar = null;
function autoBootLocalSidecar(sidecarUrl) {
  if (_spawnedSidecar || process.env.NO_AUTOSPAWN_SIDECAR === '1') return;
  let u;
  try { u = new URL(sidecarUrl); } catch { return; }
  if (!['127.0.0.1', 'localhost'].includes(u.hostname)) return;
  const scriptPath = path.resolve(__dirname, 'python', 'tls_engine.py');
  if (!fs.existsSync(scriptPath)) return;
  const portArg = String(u.port || '5003');
  const candidates = process.platform === 'win32'
    ? [
      { cmd: path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'python.exe'), args: [] },
      { cmd: 'py', args: ['-3.11'] },
      { cmd: 'py', args: ['-3'] },
      { cmd: 'python', args: [] }
    ]
    : [{ cmd: 'python3', args: [] }, { cmd: 'python', args: [] }];
  let chosen = candidates[candidates.length - 1];
  for (const c of candidates) {
    try {
      if (c.cmd.includes(path.sep) && !fs.existsSync(c.cmd)) continue;
      execFileSync(c.cmd, [...c.args, '-c', 'import primp, curl_cffi'], { stdio: 'ignore', windowsHide: true, timeout: 3000 });
      chosen = c;
      break;
    } catch { /* probe next python candidate */ }
  }
  try {
    const child = spawn(chosen.cmd, [...chosen.args, scriptPath, portArg], {
      cwd: path.resolve(__dirname, '..'),
      stdio: 'ignore',
      shell: false,
      windowsHide: true
    });
    _spawnedSidecar = child;
    child.on('exit', () => { if (_spawnedSidecar === child) _spawnedSidecar = null; });
    console.log(`[Server] Auto-started Python TLS Sidecar on ${sidecarUrl}`);
    const flushAndExitCleanup = () => {
      try {
        for (const sess of orchestrator.activeSessions.values()) {
          if (sess?.status === 'running') {
            sess.status = 'stopped';
            sess.stopReason = 'server_restarted';
            folderStore.updateFolderProgress(sess.id, {
              completedZones: sess.completedSteps,
              completedZoneIndices: Array.isArray(sess.completedZoneIndices) ? sess.completedZoneIndices : undefined,
              status: 'stopped',
              stopReason: 'server_restarted',
              totalZones: sess.totalSteps
            });
          }
        }
        folderStore.scheduleSave(true);
      } catch (_) { }
      if (_spawnedSidecar && !_spawnedSidecar.killed) { try { _spawnedSidecar.kill('SIGTERM'); } catch { /* ignore */ } }
    };
    process.once('SIGINT', flushAndExitCleanup);
    process.once('SIGTERM', flushAndExitCleanup);
    if (process.platform === 'win32') process.once('SIGBREAK', flushAndExitCleanup);
    process.once('exit', flushAndExitCleanup);
  } catch (err) {
    console.warn('[Server] Could not auto-start TLS Sidecar:', err?.message || err);
  }
}

app.ensureSidecarRunning = async function ensureSidecarRunning() {
  const sidecarUrl = (process.env.TLS_SIDECAR_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
  const attempts = process.env.NO_AUTOSPAWN_SIDECAR === '1' ? 6 : 3;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const r = await fetch(`${sidecarUrl}/health`, { signal: AbortSignal.timeout(2000) });
      const data = await r.json();
      console.log(`[Server] TLS Sidecar verified on ${sidecarUrl}:`, data?.status || 'ok');
      return;
    } catch (_) {
      if (i + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, 900));
    }
  }
  autoBootLocalSidecar(sidecarUrl);
};

// Structured JSON error handler prevents PayloadTooLargeError / malformed JSON from dropping responses into 502s
app.use((err, req, res, next) => {
  if (!err) return next();
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({ ok: false, success: false, error: 'Request payload too large. Try smaller batch chunks.' });
  }
  const status = Number(err.statusCode || err.status || 500);
  return res.status(status).json({ ok: false, success: false, error: err.message || 'Server error' });
});

// Auto-resume interrupted active sweeps on localhost restarts so scrapes continue seamlessly
async function autoResumeInterruptedOnBoot() {
  if (process.env.AUTO_RESUME_ON_RESTART === '0' || process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV === 'production') return;
  try {
    const candidates = folderStore.listRestartInterruptedFolders();
    if (!candidates || candidates.length === 0) return;
    const pickedClient = candidates.find((f) => !f.isMaster);
    const pickedMaster = candidates.find((f) => f.isMaster);
    for (const f of [pickedClient, pickedMaster].filter(Boolean)) {
      const lastSid = Array.isArray(f.sessionIds) && f.sessionIds.length ? f.sessionIds[f.sessionIds.length - 1] : undefined;
      const nextZone = folderStore.firstUncompletedZoneIndex(f);
      console.log(`[AutoResume] Resuming interrupted ${f.isMaster ? 'Master' : 'Client'} sweep "${f.query}" in "${f.city}" from zone ${nextZone}/${f.totalZones}...`);
      const payload = {
        query: f.query,
        location: f.city,
        country: f.country || 'IN',
        subcategories: f.subcategoriesPlanned?.length ? f.subcategoriesPlanned : undefined,
        zoneMode: f.zoneMode || 'all',
        startZoneIndex: nextZone,
        resumeFolderId: f.id,
        resumeSessionId: lastSid,
        ownerUserId: f.ownerUserId || 'default'
      };
      if (f.isMaster) {
        await require('./src/master/masterOrchestrator').startMasterSweep(payload);
      } else {
        await orchestrator.startSweep(payload);
      }
    }
  } catch (err) {
    console.warn('[AutoResume] Notice:', err?.message || err);
  }
}

// Start server if executed directly
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Clean Polyglot Server listening on http://localhost:${PORT}`);
    app.ensureSidecarRunning().then(() => {
      setTimeout(() => { autoResumeInterruptedOnBoot(); }, 2200).unref();
    });
  });
}

module.exports = app;
