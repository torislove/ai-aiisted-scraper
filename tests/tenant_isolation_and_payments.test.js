'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-tenant-pay-'));
process.env.STORAGE_ROOT = TMP_ROOT;
process.env.ENFORCE_LOCAL_QUOTA = '1';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_123';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret_456';

const store = require('../server/src/store');
const folderStore = require('../server/src/folderStore');
const auth = require('../server/src/auth');
const searchUsage = require('../server/src/services/searchUsage');
const { collectMatchingVaultLeads } = require('../server/src/services/vaultPrePump');
const {
  resolvePlanOrderAmount,
  verifyRazorpaySignature,
  verifyStripeSignature,
  activatePaidPlanForUser
} = require('../server/src/routes/paymentRoutes');

async function main() {
  try {
    // 1. Strict Tenant-Only Vault Pre-Pump & Folder Isolation
    const adminLead = store.saveVendor({
      name: 'Admin Only Studio',
      city: 'Bengaluru',
      country: 'IN',
      category: 'photographers',
      phone: '+919800011122',
      ownerUserId: 'usr_admin_vault'
    }, 'sess_admin_1');
    assert.ok(adminLead?.lead, 'Admin lead saved');

    const defaultLead = store.saveVendor({
      name: 'Legacy Default Studio',
      city: 'Bengaluru',
      country: 'IN',
      category: 'photographers',
      phone: '+919800011133',
      ownerUserId: 'default'
    }, 'sess_default_1');
    assert.ok(defaultLead?.lead, 'Default lead saved');

    const userALead = store.saveVendor({
      name: 'User A Own Studio',
      city: 'Bengaluru',
      country: 'IN',
      category: 'photographers',
      phone: '+919800011144',
      ownerUserId: 'usr_tenant_A'
    }, 'sess_userA_1');
    assert.ok(userALead?.lead, 'User A lead saved');

    const pumpedForUserA = collectMatchingVaultLeads({
      query: 'photographers',
      city: 'Bengaluru',
      country: 'IN',
      ownerUserId: 'usr_tenant_A',
      isAdmin: false
    });
    const namesForA = pumpedForUserA.map((m) => m.candidate.name);
    assert.ok(!namesForA.includes('Admin Only Studio'), 'Admin Vault lead must NEVER leak to User A');
    assert.ok(!namesForA.includes('Legacy Default Studio'), 'Default/legacy lead must NEVER leak to User A');
    assert.ok(namesForA.includes('User A Own Studio'), 'User A may see only their own scraped lead');

    const pumpedForDefault = collectMatchingVaultLeads({
      query: 'photographers',
      city: 'Bengaluru',
      country: 'IN',
      ownerUserId: 'default',
      isAdmin: false
    });
    assert.strictEqual(pumpedForDefault.length, 0, 'Unauthenticated/default non-admin must receive 0 vault leads');

    const adminFolder = folderStore.startFolder({
      sessionId: 'sess_admin_f1',
      query: 'photographers',
      city: 'Bengaluru',
      country: 'IN',
      ownerUserId: 'default'
    });
    const userAFolder = folderStore.startFolder({
      sessionId: 'sess_userA_f1',
      query: 'photographers',
      city: 'Bengaluru',
      country: 'IN',
      ownerUserId: 'usr_tenant_A'
    });
    assert.strictEqual(folderStore.canAccessFolder(adminFolder, 'usr_tenant_A', false), false, 'User A cannot access default/admin folder');
    assert.strictEqual(folderStore.canAccessFolder(userAFolder, 'usr_tenant_B', false), false, 'User B cannot access User A folder');
    assert.strictEqual(folderStore.canAccessFolder(userAFolder, 'usr_tenant_A', false), true, 'User A can access own folder');
    assert.strictEqual(folderStore.canAccessFolder(adminFolder, 'usr_admin_001', true), true, 'Admin can access all folders');

    // 2. Payment Gateway Signature Verification & Plan Activation
    const quote = resolvePlanOrderAmount('pro', 'IN', 'WELCOME20');
    assert.strictEqual(quote.currency, 'INR');
    assert.ok(quote.amountMinor > 0, 'Server-side pricing must produce positive minor amount');

    const validSig = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update('order_test_1|pay_test_1').digest('hex');
    assert.strictEqual(verifyRazorpaySignature({ orderId: 'order_test_1', paymentId: 'pay_test_1', signature: validSig }), true);
    assert.strictEqual(verifyRazorpaySignature({ orderId: 'order_test_1', paymentId: 'pay_test_1', signature: 'forged_sig' }), false);

    const ts = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({ type: 'checkout.session.completed' });
    const stripeSig = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
      .update(`${ts}.${payload}`).digest('hex');
    assert.strictEqual(verifyStripeSignature(payload, `t=${ts},v1=${stripeSig}`), true);
    assert.strictEqual(verifyStripeSignature(payload, `t=${ts},v1=deadbeef`), false);

    const reg = auth.register({ name: 'Buyer', email: `buyer_${Date.now()}@test.local`, password: 'Password123!' });
    const activated = activatePaidPlanForUser(reg.user.id, 'pro');
    assert.strictEqual(activated.plan, 'pro');
    assert.strictEqual(activated.scrapesRemaining, 40);
    const res = searchUsage.reserve(activated, { edition: 'master', idempotencyKey: `paid_${Date.now()}` });
    assert.strictEqual(res.trial, false);
    assert.strictEqual(res.remaining, 39);

    // 3. Dev user (isLocalDev/admin) bypasses quota cleanly while production always enforces strict quota + gateways
    const prevQuota = process.env.ENFORCE_LOCAL_QUOTA;
    const prevEnv = process.env.NODE_ENV;
    process.env.ENFORCE_LOCAL_QUOTA = '0';
    assert.strictEqual(searchUsage.isStrictQuotaActive(), false, 'Explicit ENFORCE_LOCAL_QUOTA=0 disables strict quota');
    delete process.env.ENFORCE_LOCAL_QUOTA;
    process.env.NODE_ENV = 'production';
    assert.strictEqual(searchUsage.isStrictQuotaActive(), true, 'Production must strictly enforce quota & payment gateways');
    const devRes = searchUsage.reserve({ id: 'local_dev_owner', role: 'admin', plan: 'premium_server', isLocalDev: true }, { edition: 'client', idempotencyKey: `dev_${Date.now()}` });
    assert.strictEqual(devRes.trial, false, 'Local dev admin/unlimited user must never hit trial limits');
    if (prevQuota !== undefined) process.env.ENFORCE_LOCAL_QUOTA = prevQuota;
    if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv; else delete process.env.NODE_ENV;

    console.log('[PASS] tests/tenant_isolation_and_payments.test.js');
  } finally {
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
