'use strict';

/**
 * server/src/routes/paymentRoutes.js
 * Strict server-verified Razorpay (IN/Global) & Stripe (US/GB/AU/AE/Global) payment gateways.
 * Paid plans, time passes, and scrape packs ONLY activate after cryptographic signature/webhook verification.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const auth = require('../auth');
const siteConfigStore = require('../services/siteConfigStore');
const searchUsage = require('../services/searchUsage');
const { getPaymentProviderForCountry, PAYMENT_PROVIDERS_BY_COUNTRY } = require('../services/paymentConfig');

const dbRoot = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, String(process.env.SANDBOX_USER_ID || 'default'), 'db')
  : path.resolve(__dirname, '../../db');
fs.mkdirSync(dbRoot, { recursive: true });
const db = new Database(path.join(dbRoot, 'payments.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.exec(`
  CREATE TABLE IF NOT EXISTS payment_orders (
    order_id TEXT PRIMARY KEY,
    gateway TEXT NOT NULL,
    user_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    country TEXT NOT NULL,
    currency TEXT NOT NULL,
    amount_minor INTEGER NOT NULL,
    promo_code TEXT DEFAULT '',
    status TEXT NOT NULL,
    payment_id TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id);
`);

function findPlanCatalogEntry(planId) {
  const cleanId = String(planId || '').trim().toLowerCase();
  if (!cleanId || cleanId === 'starter') return null;
  const pricing = siteConfigStore.getSiteConfig()?.pricing || {};
  const pools = [
    ...(Array.isArray(pricing.plans) ? pricing.plans : []),
    ...(Array.isArray(pricing.timePasses) ? pricing.timePasses : []),
    ...(Array.isArray(pricing.payPerScrapePacks) ? pricing.payPerScrapePacks : []),
    ...(Array.isArray(pricing.apiPlans) ? pricing.apiPlans : [])
  ];
  return pools.find((p) => String(p?.id || '').trim().toLowerCase() === cleanId) || null;
}

function resolvePlanOrderAmount(planId, country = 'IN', promoCode = '') {
  const plan = findPlanCatalogEntry(planId);
  if (!plan) throw Object.assign(new Error(`Unknown or non-billable plan: ${planId}`), { statusCode: 400 });
  const cc = String(country || 'IN').toUpperCase().trim();
  const provider = getPaymentProviderForCountry(cc);
  const rawPrice = plan.prices?.[cc] ?? plan.prices?.IN ?? plan.prices?.US ?? Object.values(plan.prices || {})[0];
  const numericPrice = typeof rawPrice === 'object' && rawPrice !== null ? Number(rawPrice.amount) : Number(rawPrice);
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    throw Object.assign(new Error(`Pricing not configured for ${planId} in ${cc}.`), { statusCode: 400 });
  }
  let baseAmount = numericPrice;
  const currency = String((typeof rawPrice === 'object' && rawPrice?.currency) || provider.currency || 'INR').toUpperCase();
  let appliedPromo = '';
  const cleanPromo = String(promoCode || '').trim().toUpperCase();
  if (cleanPromo) {
    const promos = siteConfigStore.getSiteConfig()?.pricing?.promoCodes || [];
    const match = promos.find((pr) =>
      pr.active !== false &&
      String(pr.code || '').trim().toUpperCase() === cleanPromo &&
      (String(pr.country || 'ALL').toUpperCase() === 'ALL' || String(pr.country || '').toUpperCase() === cc) &&
      (!pr.expiresAt || Date.parse(pr.expiresAt) > Date.now())
    );
    if (match && Number(match.discountPct || 0) > 0) {
      const pct = Math.min(90, Math.max(0, Number(match.discountPct)));
      baseAmount = Math.max(1, Math.round(baseAmount * (1 - pct / 100) * 100) / 100);
      appliedPromo = cleanPromo;
    }
  }
  return {
    planId: String(plan.id),
    planName: String(plan.name || plan.id),
    country: cc,
    currency,
    amountMajor: baseAmount,
    amountMinor: Math.max(100, Math.round(baseAmount * 100)),
    promoCode: appliedPromo
  };
}

function verifyRazorpaySignature({ orderId, paymentId, signature, secret }) {
  const key = String(secret || process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!key || !orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', key).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature).trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyRazorpayWebhookSignature(rawBody, signature, secret) {
  const key = String(secret || process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!key || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha256', key).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature).trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyStripeSignature(rawBody, sigHeader, secret) {
  const key = String(secret || process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!key || !rawBody || !sigHeader) return false;
  const parts = Object.fromEntries(
    String(sigHeader).split(',').map((kv) => kv.trim().split('=')).filter(([k, v]) => k && v)
  );
  if (!parts.t || !parts.v1) return false;
  const expected = crypto.createHmac('sha256', key).update(`${parts.t}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(parts.v1).trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function activatePaidPlanForUser(userId, planId, orderId = '', paymentId = '') {
  const cleanUserId = String(userId || '').trim();
  const cleanPlanId = String(planId || '').trim().toLowerCase();
  if (!cleanUserId || !cleanPlanId) return null;
  const quotaState = searchUsage.activatePaidPlan(cleanUserId, cleanPlanId);
  const updated = auth.updateUser(cleanUserId, {
    plan: cleanPlanId,
    planSelected: true,
    requestedPlan: '',
    deviceTrialBlocked: false,
    scrapesRemaining: quotaState?.remaining_scrapes ?? undefined,
    planExpiresAt: quotaState?.expires_at ?? undefined
  });
  if (orderId) {
    db.prepare('UPDATE payment_orders SET status=?, payment_id=?, updated_at=? WHERE order_id=?')
      .run('paid', String(paymentId || ''), new Date().toISOString(), String(orderId));
  }
  return updated;
}

function registerPaymentRoutes(app, { requireAuth } = {}) {
  app.get('/api/payments/config', (req, res) => {
    const rzpKey = String(process.env.RAZORPAY_KEY_ID || '').trim();
    const rzpSecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    const stripeSecret = String(process.env.STRIPE_SECRET_KEY || '').trim();
    res.json({
      ok: true,
      razorpayEnabled: Boolean(rzpKey && rzpSecret),
      razorpayKeyId: rzpKey && rzpSecret ? rzpKey : '',
      stripeEnabled: Boolean(stripeSecret),
      providers: PAYMENT_PROVIDERS_BY_COUNTRY
    });
  });

  app.post('/api/payments/razorpay/create-order', requireAuth, async (req, res) => {
    try {
      const rzpKey = String(process.env.RAZORPAY_KEY_ID || '').trim();
      const rzpSecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
      if (!rzpKey || !rzpSecret) {
        return res.status(503).json({ ok: false, error: 'Razorpay gateway is not configured on this server (missing RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).' });
      }
      const { planId, country = 'IN', promoCode = '' } = req.body || {};
      const quote = resolvePlanOrderAmount(planId, country, promoCode);
      const authHeader = `Basic ${Buffer.from(`${rzpKey}:${rzpSecret}`).toString('base64')}`;
      const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: quote.amountMinor,
          currency: quote.currency,
          receipt: `rcpt_${Date.now()}_${req.user.id.slice(-6)}`,
          notes: { userId: req.user.id, planId: quote.planId, country: quote.country, promoCode: quote.promoCode }
        }),
        signal: AbortSignal.timeout(10000)
      });
      const order = await rzpResp.json().catch(() => ({}));
      if (!rzpResp.ok || !order.id) {
        return res.status(502).json({ ok: false, error: order?.error?.description || 'Failed to create Razorpay order.' });
      }
      const now = new Date().toISOString();
      db.prepare(`INSERT OR REPLACE INTO payment_orders
        (order_id, gateway, user_id, plan_id, country, currency, amount_minor, promo_code, status, payment_id, created_at, updated_at)
        VALUES (?, 'razorpay', ?, ?, ?, ?, ?, ?, 'created', '', ?, ?)`)
        .run(order.id, req.user.id, quote.planId, quote.country, quote.currency, quote.amountMinor, quote.promoCode, now, now);
      return res.json({
        ok: true,
        gateway: 'razorpay',
        keyId: rzpKey,
        orderId: order.id,
        amount: quote.amountMinor,
        currency: quote.currency,
        planId: quote.planId,
        planName: quote.planName
      });
    } catch (err) {
      return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/payments/razorpay/verify', requireAuth, (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!verifyRazorpaySignature({ orderId: razorpay_order_id, paymentId: razorpay_payment_id, signature: razorpay_signature })) {
      return res.status(403).json({ ok: false, error: 'Invalid Razorpay payment signature.' });
    }
    const order = db.prepare('SELECT * FROM payment_orders WHERE order_id=?').get(String(razorpay_order_id));
    if (!order || order.user_id !== req.user.id) {
      return res.status(404).json({ ok: false, error: 'Payment order not found for this account.' });
    }
    if (order.status === 'paid') {
      return res.json({ ok: true, verified: true, alreadyActive: true, user: auth.getUserById(order.user_id) });
    }
    if (order.status !== 'created') {
      return res.status(409).json({ ok: false, error: 'This payment order is no longer available for verification.' });
    }
    const updated = activatePaidPlanForUser(order.user_id, order.plan_id, order.order_id, razorpay_payment_id);
    return res.json({ ok: true, verified: true, user: updated });
  });

  app.post('/api/payments/razorpay/webhook', (req, res) => {
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
    if (!verifyRazorpayWebhookSignature(rawBody, req.headers['x-razorpay-signature'])) {
      return res.status(403).json({ ok: false, error: 'Invalid webhook signature.' });
    }
    const ev = req.body || {};
    if (ev.event === 'payment.captured') {
      const entity = ev.payload?.payment?.entity || {};
      const order = entity.order_id ? db.prepare('SELECT * FROM payment_orders WHERE order_id=?').get(String(entity.order_id)) : null;
      if (order && order.status !== 'paid') {
        activatePaidPlanForUser(order.user_id, order.plan_id, order.order_id, entity.id || '');
      }
    }
    return res.json({ ok: true });
  });

  app.post('/api/payments/stripe/create-session', requireAuth, async (req, res) => {
    try {
      const stripeSecret = String(process.env.STRIPE_SECRET_KEY || '').trim();
      if (!stripeSecret) {
        return res.status(503).json({ ok: false, error: 'Stripe gateway is not configured on this server (missing STRIPE_SECRET_KEY).' });
      }
      const { planId, country = 'US', promoCode = '', successUrl = '', cancelUrl = '' } = req.body || {};
      const quote = resolvePlanOrderAmount(planId, country, promoCode);
      const origin = String(req.headers.origin || 'https://scraper.co.in').replace(/\/+$/, '');
      const params = new URLSearchParams({
        mode: 'payment',
        success_url: successUrl || `${origin}/pricing?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: cancelUrl || `${origin}/pricing?payment=cancelled`,
        'line_items[0][price_data][currency]': quote.currency.toLowerCase(),
        'line_items[0][price_data][product_data][name]': quote.planName,
        'line_items[0][price_data][unit_amount]': String(quote.amountMinor),
        'line_items[0][quantity]': '1',
        'metadata[userId]': req.user.id,
        'metadata[planId]': quote.planId,
        'metadata[country]': quote.country
      });
      const stResp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params.toString(),
        signal: AbortSignal.timeout(10000)
      });
      const session = await stResp.json().catch(() => ({}));
      if (!stResp.ok || !session.id || !session.url) {
        return res.status(502).json({ ok: false, error: session?.error?.message || 'Failed to create Stripe checkout session.' });
      }
      const now = new Date().toISOString();
      db.prepare(`INSERT OR REPLACE INTO payment_orders
        (order_id, gateway, user_id, plan_id, country, currency, amount_minor, promo_code, status, payment_id, created_at, updated_at)
        VALUES (?, 'stripe', ?, ?, ?, ?, ?, ?, 'created', '', ?, ?)`)
        .run(session.id, req.user.id, quote.planId, quote.country, quote.currency, quote.amountMinor, quote.promoCode, now, now);
      return res.json({ ok: true, gateway: 'stripe', sessionId: session.id, url: session.url, amount: quote.amountMinor, currency: quote.currency });
    } catch (err) {
      return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/payments/stripe/webhook', (req, res) => {
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
    if (!verifyStripeSignature(rawBody, req.headers['stripe-signature'])) {
      return res.status(403).json({ ok: false, error: 'Invalid Stripe webhook signature.' });
    }
    const ev = req.body || {};
    if (ev.type === 'checkout.session.completed') {
      const sess = ev.data?.object || {};
      const order = sess.id ? db.prepare('SELECT * FROM payment_orders WHERE order_id=?').get(String(sess.id)) : null;
      const paid = sess.payment_status === 'paid' ||
        (Number(order?.amount_minor) === 0 && sess.payment_status === 'no_payment_required');
      if (order && paid && order.status === 'created') {
        activatePaidPlanForUser(order.user_id, order.plan_id, sess.id, sess.payment_intent || '');
      }
    }
    return res.json({ ok: true });
  });
}

module.exports = {
  registerPaymentRoutes,
  resolvePlanOrderAmount,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
  verifyStripeSignature,
  activatePaidPlanForUser
};
