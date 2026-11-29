'use strict';

/**
 * server/src/middleware/security.js
 * Zero-dependency Security Headers, Strict CORS Origin Validator, and Sliding-Window Rate Limiter.
 */

const IS_PROD = process.env.NODE_ENV === 'production';

const DEFAULT_DEV_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(?::\d+)?$/i;

function getAllowedOriginsSet() {
  const raw = [
    process.env.CLIENT_URL,
    process.env.MASTER_URL,
    process.env.ADMIN_URL,
    ...(String(process.env.ALLOWED_ORIGINS || '').split(','))
  ];
  return new Set(raw.map((s) => String(s || '').trim().replace(/\/+$/, '')).filter(Boolean));
}

function isOriginAllowed(origin) {
  if (!origin) return true; // Non-browser / same-origin / server-to-server
  const normalized = String(origin).trim().replace(/\/+$/, '');
  const allowSet = getAllowedOriginsSet();
  if (allowSet.has(normalized)) return true;
  if (DEFAULT_DEV_ORIGIN_RE.test(normalized)) {
    return !IS_PROD || allowSet.size === 0 || normalized.startsWith('http://localhost') || normalized.startsWith('http://127.0.0.1');
  }
  if (!IS_PROD && /^chrome-extension:\/\//i.test(normalized)) return true;
  if (process.env.EXTENSION_ID && normalized === `chrome-extension://${process.env.EXTENSION_ID}`) return true;
  return false;
}

function buildCorsOptions() {
  return {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(new Error(`CORS origin denied: ${origin}`), false);
    },
    credentials: true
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

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 30, message = 'Too many requests, please try again later.' } = {}) {
  const hits = new Map();
  let lastPrune = Date.now();

  return (req, res, next) => {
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
  buildCorsOptions,
  securityHeaders,
  createRateLimiter
};
