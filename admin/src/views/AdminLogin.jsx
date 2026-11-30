import React, { useEffect, useState } from 'react';
import {
  Activity, AlertCircle, ArrowRight, CheckCircle2, Database, Eye, EyeOff, Globe2,
  KeyRound, Lock, Mail, RefreshCw, Shield, ShieldCheck, WifiOff
} from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { adminFetch } from '../apiConfig';
import './adminLogin.css';

async function engineIsOnline() {
  try {
    const res = await adminFetch('/api/health');
    return res.ok;
  } catch (_) {
    return false;
  }
}

export default function AdminLogin({ onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [engine, setEngine] = useState('checking');
  const [probing, setProbing] = useState(false);

  useEffect(() => {
    let alive = true;
    const probe = async () => {
      const online = await engineIsOnline();
      if (alive) setEngine(online ? 'online' : 'offline');
    };
    probe();
    const timer = window.setInterval(probe, 8000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  const retryEngine = async () => {
    setProbing(true);
    const online = await engineIsOnline();
    setEngine(online ? 'online' : 'offline');
    setProbing(false);
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await adminFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password })
      });
      const data = await res.json().catch(() => ({}));
      if (data.backendOffline || res.status === 502) {
        setEngine('offline');
        setError('Backend engine is offline on port 5002. Start the full stack with node dev.js, then retry.');
        return;
      }
      if ((data.ok || data.success) && data.token && data.user?.role === 'admin') {
        setEngine('online');
        try {
          localStorage.setItem('scraper_auth_token', data.token);
          localStorage.setItem('admin_user', JSON.stringify(data.user));
        } catch (_) {}
        if (typeof onLoginSuccess === 'function') onLoginSuccess(data.user, data.token);
        return;
      }
      if (data.user && data.user.role !== 'admin') {
        setError('This account does not have administrator privileges.');
        return;
      }
      setError(data.message || data.error || 'Invalid administrator credentials.');
    } catch (_) {
      setEngine('offline');
      setError('Backend engine is offline on port 5002. Start the full stack with node dev.js, then retry.');
    } finally {
      setLoading(false);
    }
  };

  const engineOnline = engine === 'online';
  const engineOffline = engine === 'offline';

  return (
    <div className="al-page">
      <span className="al-aurora al-aurora--one" aria-hidden="true" />
      <span className="al-aurora al-aurora--two" aria-hidden="true" />
      <span className="al-grid" aria-hidden="true" />

      <main className="al-shell">
        <section className="al-story" aria-label="Sovereign admin console">
          <BrandLogo size={44} onDark />
          <div className="al-story-copy">
            <span className="al-eyebrow"><Shield size={13} /> Sovereign command console</span>
            <h1>Run every lead,<br /><em>from one screen.</em></h1>
            <p>Live intake, five markets, client access and the permanent vault — one role-protected control room for the entire engine.</p>
          </div>
          <div className="al-proof">
            <div><span><Activity size={15} /></span><strong>Live telemetry</strong><small>SSE feed with 5s failover</small></div>
            <div><span><Database size={15} /></span><strong>Zero-loss vault</strong><small>Records survive deletion</small></div>
            <div><span><Globe2 size={15} /></span><strong>Five markets</strong><small>IN · US · GB · AU · AE</small></div>
          </div>
          <div className="al-story-foot"><ShieldCheck size={14} /> Enterprise vault protection · role-gated access</div>
        </section>

        <section className="al-panel" aria-labelledby="al-title">
          <div className="al-mobile-brand"><BrandLogo size={36} /></div>
          <div className="al-panel-top">
            <span className="al-lock"><Lock size={18} /></span>
            <span><strong>Administrator access</strong><small>Client, Master and Admin · one identity</small></span>
          </div>

          <h2 id="al-title">Welcome back</h2>
          <p className="al-subtitle">Sign in to open the command console.</p>

          <div className={'al-engine is-' + engine} role="status" aria-live="polite">
            <span className="al-engine-icon">
              {engineOnline ? <CheckCircle2 size={15} /> : engineOffline ? <WifiOff size={15} /> : <RefreshCw size={15} className="al-spin" />}
            </span>
            <span className="al-engine-copy">
              <strong>{engineOnline ? 'All services connected' : engineOffline ? 'Engine offline' : 'Checking connection…'}</strong>
              <small>{engineOnline ? 'Backend healthy on 127.0.0.1:5002' : engineOffline ? 'Waiting for the API on 127.0.0.1:5002' : 'Pinging the backend engine'}</small>
            </span>
            {engineOffline ? (
              <button type="button" onClick={retryEngine} disabled={probing}>{probing ? 'Checking…' : 'Retry'}</button>
            ) : (
              <span className="al-engine-port">:5002</span>
            )}
          </div>

          {error ? (
            <div className="al-alert" role="alert"><AlertCircle size={16} /><span>{error}</span></div>
          ) : null}

          <form className="al-form" onSubmit={handleLogin}>
            <label className="al-field">
              <span>Administrator email</span>
              <span className="al-input">
                <Mail size={16} aria-hidden="true" />
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="admin@scraper.co.in"
                  autoComplete="username"
                  inputMode="email"
                  required
                  autoFocus
                />
              </span>
            </label>

            <label className="al-field">
              <span>Master access key</span>
              <span className="al-input">
                <KeyRound size={16} aria-hidden="true" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button type="button" className="al-eye" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>

            <button type="submit" className="al-submit" disabled={loading}>
              <span className="al-submit-sheen" aria-hidden="true" />
              <span>{loading ? 'Authenticating access…' : 'Enter command console'}</span>
              {loading ? <RefreshCw size={17} className="al-spin" /> : <ArrowRight size={17} />}
            </button>
          </form>

          <div className="al-panel-foot">
            <span><Lock size={12} /> Encrypted admin session</span>
            <span>Access by invitation only</span>
          </div>
        </section>
      </main>

      <footer className="al-footer">
        <span>Scraper.co.in · sovereign lead infrastructure</span>
        <span>Admin console v2</span>
      </footer>
    </div>
  );
}
