'use strict';

/**
 * server/src/middleware/security.js
 * Zero-dependency Security Headers, Strict CORS Origin Validator,
 * SSRF IP/Host Guard, URL/CSV Sanitizers, and Sliding-Window Rate Limiter.
 */

const net = require('net');
const dns = require('dns').promises;

const IS_PROD = process.env.NODE_ENV === 'production';

const DEFAULT_DEV_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(?::\d+)?$/i;

const DEFAULT_PRODUCTION_ORIGINS = [
  'https://scraper.co.in',
  'https://www.scraper.co.in',
  'https://contacts.scraper.co.in',
  'https://www.contacts.scraper.co.in',
  'https://master.scraper.co.in',
  'https://admin.scraper.co.in',
  'https://scraper-37c72.web.app',
  'https://scraper-37c72.firebaseapp.com',
  'https://scraper-37c72-contacts.web.app',
  'https://scraper-37c72-contacts.firebaseapp.com',
  'https://scraper-37c72-master.web.app',
  'https://scraper-37c72-master.firebaseapp.com',
  'https://scraper-37c72-admin.web.app',
  'https://scraper-37c72-admin.firebaseapp.com'
];

function getAllowedOriginsSet() {
  const raw = [
    ...DEFAULT_PRODUCTION_ORIGINS,
    process.env.CLIENT_URL,
    process.env.MASTER_URL,
    process.env.ADMIN_URL,
    ...(String(process.env.ALLOWED_ORIGINS || '').split(','))
  ];
  return new Set(raw.map((s) => String(s || '').trim().replace(/\/+$/, '')).filter(Boolean));
}

const OFFICIAL_EXTENSION_IDS = [
  'gcmknikiliglejekhghkdplkjgkjjkdm' // Official Microsoft Edge Add-ons CRX ID
];

function getAllowedExtensionIdsSet() {
  const extra = [
    process.env.EXTENSION_ID,
    ...(String(process.env.EXTENSION_IDS || '').split(','))
  ];
  return new Set(
    [...OFFICIAL_EXTENSION_IDS, ...extra]
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );
}

function isOriginAllowed(origin) {
  if (!origin) return true; // Non-browser / same-origin / server-to-server
  const normalized = String(origin).trim().replace(/\/+$/, '');
  const allowSet = getAllowedOriginsSet();
  if (allowSet.has(normalized)) return true;
  if (DEFAULT_DEV_ORIGIN_RE.test(normalized)) {
    // In production with explicit allowlist, do not allow unlisted localhost/LAN origins
    return !IS_PROD || allowSet.size === 0;
  }
  if (/^chrome-extension:\/\//i.test(normalized)) {
    if (!IS_PROD) return true;
    const extId = normalized.replace(/^chrome-extension:\/\//i, '').toLowerCase();
    return getAllowedExtensionIdsSet().has(extId);
  }
  if (/^moz-extension:\/\//i.test(normalized)) {
    // Firefox assigns per-install UUIDs to moz-extension:// origins
    return true;
  }
  return false;
}

function isRealLoopback(req) {
  const addr = String(req?.socket?.remoteAddress || '');
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isPrivateIpAddress(ip) {
  const clean = String(ip || '').replace(/^::ffff:/i, '').trim().toLowerCase();
  if (!clean) return true;
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '::') return true;
  if (/^(fc|fd)[0-9a-f]{2}:/i.test(clean) || /^fe[89ab][0-9a-f]:/i.test(clean)) return true;
  if (!net.isIPv4(clean)) return false;
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateHostOrIp(hostname) {
  const clean = String(hostname || '').replace(/^\[|\]$/g, '').trim().toLowerCase();
  if (!clean) return true;
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(clean)) return isPrivateIpAddress(clean);
  return false;
}

async function resolveSafePublicHost(hostname) {
  if (isPrivateHostOrIp(hostname)) return false;
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!Array.isArray(records) || records.length === 0) return false;
    return records.every((r) => !isPrivateIpAddress(r.address));
  } catch (_) {
    return false;
  }
}

function sanitizeSafeUrl(raw, { whatsappOnly = false } = {}) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^[\s]*(?:javascript|data|vbscript|file):/i.test(s)) return '';
  try {
    const u = new URL(s.startsWith('http://') || s.startsWith('https://') ? s : `https://${s}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (whatsappOnly) {
      const host = u.hostname.toLowerCase();
      if (u.protocol !== 'https:' || !/(?:^|\.)(?:wa\.me|whatsapp\.com)$/i.test(host)) {
        return '';
      }
    }
    return u.toString();
  } catch (_) {
    return '';
  }
}

function sanitizeCsvCell(val) {
  let s = String(val ?? '').replace(/\s*\r?\n+\s*/g, ', ').replace(/,\s*,+/g, ',').replace(/\t+/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function safeContentDispositionFilename(raw, fallback = 'leads_export.csv') {
  const clean = String(raw || '')
    .replace(/[\r\n"\\\/:*?<>|]+/g, '_')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return clean || fallback;
}

function buildCorsOptions() {
  return {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'Cache-Control',
      'x-user-id',
      'x-workspace-scope',
      'x-scraper-extension',
      'x-scraper-edition',
      'x-scraper-source',
      'x-api-key',
      'x-master-key',
      'x-device-id',
      'x-system-sig'
    ],
    optionsSuccessStatus: 204
  };
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 100, message = 'Too many requests, please try again later.' } = {}) {
  const hits = new Map();
  let lastPrune = Date.now();

  return (req, res, next) => {
    if (process.env.NODE_ENV !== 'production') {
      return next();
    }
    const now = Date.now();
    if (now - lastPrune > windowMs) {
      for (const [k, v] of hits.entries()) {
        if (now > v.resetAt) hits.delete(k);
      }
      lastPrune = now;
    }

    const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
    }
    entry.count += 1;
    hits.set(key, entry);

    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        ok: false,
        success: false,
        rateLimited: true,
        retryAfterSec: retryAfter,
        message
      });
    }
    next();
  };
}

module.exports = {
  isOriginAllowed,
  isRealLoopback,
  isPrivateIpAddress,
  isPrivateHostOrIp,
  resolveSafePublicHost,
  sanitizeSafeUrl,
  sanitizeCsvCell,
  safeContentDispositionFilename,
  buildCorsOptions,
  securityHeaders,
  createRateLimiter
};
