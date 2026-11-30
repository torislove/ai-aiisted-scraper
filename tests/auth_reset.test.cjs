'use strict';
/**
 * Auth hardening regression test:
 *  - public registration cannot escalate plan
 *  - reset codes are 6 digits, hashed, single-use, attempt-limited
 *  - dev bypass token is dead unless explicitly enabled
 *  - logout-all revokes older tokens
 *  - minimum password length is 8
 *
 * Runs against an isolated temp storage root; no real data is touched.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const storage = path.join(os.tmpdir(), `scraper-auth-test-${process.pid}-${Date.now()}`);
process.env.STORAGE_ROOT = storage;
process.env.NODE_ENV = 'development';
delete process.env.ALLOW_DEV_AUTO_AUTH;
process.env.JWT_SECRET = 'test-secret-'.padEnd(40, 'x');

const auth = require('../server/src/auth');

try {
  // 1. Public registration cannot elevate plan, even with the old body field.
  const reg = auth.register({
    name: 'Test User',
    email: 'test@example.com',
    password: 'password123',
    plan: 'pro',
    allowAdminPlan: true,
    remember: true
  });
  assert.strictEqual(reg.user.plan, 'starter', 'public registration must always be starter');
  assert.strictEqual(reg.user.credits, 5000);

  // 2. Reset code is six digits.
  const resetReq = auth.requestPasswordReset('test@example.com');
  assert.match(String(resetReq.devCode || ''), /^\d{6}$/, 'reset code must be 6 digits');

  // 3. Wrong code fails and consumes an attempt.
  assert.throws(
    () => auth.resetPasswordWithCode('test@example.com', '000000', 'newpassword123'),
    /invalid or expired/i
  );

  // 4. Correct code works once.
  const reset = auth.resetPasswordWithCode('test@example.com', resetReq.devCode, 'newpassword123');
  assert(reset.token, 'reset should issue a session');
  assert(auth.verifyToken(reset.token), 'reset token should verify');

  // 5. Reuse fails.
  assert.throws(
    () => auth.resetPasswordWithCode('test@example.com', resetReq.devCode, 'anotherpass123'),
    /invalid or expired/i
  );

  // 6. Dev bypass is dead without ALLOW_DEV_AUTO_AUTH.
  assert.strictEqual(auth.verifyToken('dev-local-bypass-token'), null);

  // 7. Logout-all revokes existing sessions.
  const login = auth.login({ email: 'test@example.com', password: 'newpassword123' });
  assert(auth.verifyToken(login.token));
  auth.logoutAll(login.user.id);
  assert.strictEqual(auth.verifyToken(login.token), null);

  // 8. Password policy.
  assert.throws(
    () => auth.register({ name: 'Short', email: 'short@example.com', password: '1234567' }),
    /at least 8 characters/
  );

  console.log('âœ” All auth hardening tests passed!');
} finally {
  try { fs.rmSync(storage, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}
