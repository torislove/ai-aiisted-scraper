import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, KeyRound, ArrowRight, Lock, CheckCircle2, AlertCircle } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { adminFetch } from '../apiConfig';

export default function AdminLogin({ onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await adminFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password: password.trim() })
      });
      const data = await res.json();

      if ((data.ok || data.success) && data.token && data.user?.role === 'admin') {
        try {
          localStorage.setItem('scraper_auth_token', data.token);
          localStorage.setItem('admin_user', JSON.stringify(data.user));
        } catch (_) {}
        if (typeof onLoginSuccess === 'function') {
          onLoginSuccess(data.user, data.token);
        }
      } else if (data.user && data.user.role !== 'admin') {
        setError('Forbidden: This account does not have administrator privileges.');
      } else {
        setError(data.message || data.error || 'Invalid administrator credentials');
      }
    } catch (err) {
      setError('Unable to reach Sovereign Engine (port 5002). Start the server and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        width: '100%',
        background: 'radial-gradient(ellipse at 50% 20%, #1c1917 0%, #090d16 65%, #030712 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px 14px',
        position: 'relative',
        overflowX: 'hidden',
        overflowY: 'auto',
        boxSizing: 'border-box'
      }}
    >
      {/* Subtle background glow */}
      <div
        style={{
          position: 'fixed',
          width: 420,
          height: 420,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(217, 119, 6, 0.14) 0%, transparent 70%)',
          top: '15%',
          left: '50%',
          transform: 'translateX(-50%)',
          pointerEvents: 'none',
          filter: 'blur(60px)'
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        style={{
          width: '100%',
          maxWidth: 420,
          background: 'rgba(15, 23, 42, 0.88)',
          backdropFilter: 'blur(24px)',
          border: '1px solid rgba(217, 119, 6, 0.38)',
          borderRadius: 20,
          padding: 'clamp(22px, 5vw, 36px) clamp(18px, 5vw, 30px)',
          boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.7), inset 0 1px 1px rgba(255, 255, 255, 0.14)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          position: 'relative',
          zIndex: 10
        }}
      >
        <div style={{ marginBottom: 16 }}>
          <BrandLogo size={44} />
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 12px', borderRadius: 999, background: 'rgba(217, 119, 6, 0.15)', border: '1px solid rgba(217, 119, 6, 0.4)', color: '#fbbf24', fontSize: 11, fontWeight: 800, marginBottom: 12 }}>
          <Shield size={12} />
          <span>SOVEREIGN COMMAND CONSOLE</span>
        </div>

        <h1 style={{ fontFamily: '"Space Grotesk", sans-serif', fontSize: 22, fontWeight: 800, color: '#f8fafc', margin: '0 0 6px', letterSpacing: '-0.02em', textAlign: 'center' }}>
          Administrator Authentication
        </h1>
        <p style={{ fontSize: 12.5, color: '#94a3b8', margin: '0 0 24px', textAlign: 'center', lineHeight: 1.5 }}>
          Access distributed telemetry, real-time lead feeds, and permanent vault governance.
        </p>

        {error && (
          <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 10, background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#fca5a5', fontSize: 12, fontWeight: 600, marginBottom: 18 }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 750, color: '#cbd5e1', marginBottom: 6, letterSpacing: '0.04em' }}>
              ADMINISTRATOR EMAIL
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@scraper.co.in"
                required
                style={{
                  width: '100%',
                  minHeight: 46,
                  padding: '11px 14px',
                  borderRadius: 10,
                  background: 'rgba(30, 41, 59, 0.7)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#f8fafc',
                  fontSize: 16,
                  outline: 'none',
                  boxSizing: 'border-box',
                  transition: 'border-color 0.15s ease'
                }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 750, color: '#cbd5e1', marginBottom: 6, letterSpacing: '0.04em' }}>
              MASTER ACCESS KEY / PASSWORD
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                required
                style={{
                  width: '100%',
                  minHeight: 46,
                  padding: '11px 14px',
                  borderRadius: 10,
                  background: 'rgba(30, 41, 59, 0.7)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#f8fafc',
                  fontSize: 16,
                  outline: 'none',
                  boxSizing: 'border-box',
                  transition: 'border-color 0.15s ease'
                }}
              />
            </div>
          </div>

          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={loading}
            style={{
              marginTop: 6,
              width: '100%',
              padding: '12px 18px',
              borderRadius: 11,
              background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
              border: '1px solid rgba(251, 191, 36, 0.4)',
              color: '#ffffff',
              fontSize: 13,
              fontWeight: 800,
              cursor: loading ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: '0 4px 18px rgba(217, 119, 6, 0.35)'
            }}
          >
            {loading ? (
              <span>AUTHENTICATING ACCESS...</span>
            ) : (
              <>
                <span>ENTER COMMAND CONSOLE</span>
                <ArrowRight size={15} />
              </>
            )}
          </motion.button>
        </form>

        <div style={{ marginTop: 22, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: '#64748b', fontSize: 11, fontWeight: 700 }}>
          <Lock size={12} />
          <span>Sovereign End-to-End Enterprise Vault Protection</span>
        </div>
      </motion.div>
    </div>
  );
}
