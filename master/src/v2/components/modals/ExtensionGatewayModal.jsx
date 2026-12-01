import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  Zap
} from 'lucide-react';
import { API_URL } from '../../../apiConfig';
import { useExtension } from '../../context/extensionState';
import { HARDWARE_TIERS } from '../../utils/deviceRamEngine';
import { isMobileDevice } from '@shared/utils/deviceDetect';
import MobilePwaModeCard from '@shared/ui/MobilePwaModeCard';

export default function ExtensionGatewayModal() {
  const ctx = useExtension();
  const [ramMode, setRamMode] = useState('auto');
  const [serverStats, setServerStats] = useState(null);

  React.useEffect(() => {
    if (!ctx?.gatewayOpen) return undefined;
    let active = true;
    fetch(`${API_URL}/scrape/hardware`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.ok) return;
        if (d.ramMode) setRamMode(d.ramMode);
        setServerStats(d);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [ctx?.gatewayOpen]);

  const applyRamMode = async (mode) => {
    setRamMode(mode);
    try {
      const res = await fetch(`${API_URL}/scrape/hardware`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      const d = await res.json();
      if (d?.ok) setServerStats(d);
    } catch (_) {}
  };

  if (!ctx || !ctx.gatewayOpen) return null;

  const {
    ready,
    connected,
    checking,
    version,
    relayed,
    lastError,
    hardware,
    policy,
    isMaster,
    gatewayMode,
    closeGateway,
    completeProceed,
    userBrowser
  } = ctx;

  const browserInfo = userBrowser || {
    name: 'Microsoft Edge',
    slug: 'edge',
    storeName: 'Microsoft Edge Add-ons',
    storeUrl: 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm',
    hasDirectStore: true,
    badge: 'Edge'
  };

  const showTelemetry = gatewayMode === 'telemetry' && ready;
  const handleContinueOnWeb = () => {
    if (ctx.skipAndRunLocal) ctx.skipAndRunLocal();
    else completeProceed();
  };

  return (
    <div
      className="lx-ext-gateway-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Master Cockpit Accelerator Gateway"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeGateway();
      }}
    >
      <motion.div
        className="lx-ext-gateway-card"
        initial={{ opacity: 0, scale: 0.96, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        <header className="lx-ext-gateway-header">
          <div className="lx-ext-gateway-brand">
            <span className={`lx-ext-bezel-tag ${isMaster ? 'is-master' : ''}`}>
              {browserInfo.name.toUpperCase()} MASTER COCKPIT COMPANION
            </span>
            <div className="lx-ext-head-row">
              <div className="lx-ext-icon-orb">
                <Cpu size={22} color="#059669" />
              </div>
              <div>
                <h2>{showTelemetry ? 'Local PC & Server Policy Monitor' : 'Accelerate Master Cockpit with Local PC RAM'}</h2>
                <p>
                  {showTelemetry
                    ? 'Connected strictly to your Master Cockpit under real-time server policy.'
                    : `Optional ${browserInfo.name} companion for faster local resource execution inside the Master Cockpit.`}
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="lx-ext-close-btn"
            onClick={closeGateway}
            aria-label="Close gateway modal"
            title="Close"
          >
            <X size={18} />
          </button>
        </header>

        <div className={`lx-ext-status-bar ${ready ? 'is-connected' : 'is-pending'}`}>
          <div className="lx-ext-status-info">
            <span className={`cb-led ${ready ? 'is-live' : 'is-warn'}`} />
            <b>
              {ready
                ? `Cockpit Accelerator · v${version || '2.1.0'} · ${connected ? 'Policy Synced' : 'Bridge Ready'}`
                : checking
                  ? 'Detecting Browser Bridge…'
                  : 'Official Browser Companion Available'}
            </b>
          </div>
          {ready ? (
            <span className="lx-ext-badge-green">
              <CheckCircle2 size={13} /> Active · {relayed || 0} synced
            </span>
          ) : (
            <span className="lx-ext-badge-green">100% Free · Cockpit Only</span>
          )}
        </div>

        {showTelemetry ? (
          <div className="lx-ext-telemetry-view">
            <div className="lx-ext-hw-grid">
              <div className="lx-ext-hw-tile is-best">
                <span>DETECTED RAM</span>
                <b>{hardware.ramGb} GB RAM</b>
                <small>{hardware.osLabel || 'Desktop PC'}</small>
              </div>
              <div className="lx-ext-hw-tile">
                <span>CPU &amp; LANES</span>
                <b>{hardware.cpuCores} Cores</b>
                <small>{hardware.parallelZones}x Server-Governed Lanes</small>
              </div>
              <div className="lx-ext-hw-tile">
                <span>POLICY STATUS</span>
                <b>{policy?.enabled === false ? 'Paused' : 'Active'}</b>
                <small>{policy?.pausedReason || `Max ${policy?.maxLanes ?? hardware.parallelZones} lanes`}</small>
              </div>
            </div>

            <div className="lx-ext-tiers-row">
              {HARDWARE_TIERS.map((req) => (
                <div key={req.tier} className={`lx-ext-tier-pill ${req.tier === hardware.tier ? 'is-current' : ''}`}>
                  <b>{req.badge} ({req.ram})</b>
                  <span>{req.parallelZones} Lanes · {req.speed}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, margin: '8px 0 4px', padding: '8px 10px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 11 }}>
              <span style={{ fontWeight: 700, color: '#0f172a' }}>
                RAM Mode{serverStats?.swap?.compressedRows || serverStats?.swap?.coldRows ? ` · Zstd ${serverStats.swap.compressionRatio || 1}x` : ''}:
              </span>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {[
                  { id: 'auto', label: 'Auto' },
                  { id: 'eco8', label: '8 GB Safe' },
                  { id: 'balanced16', label: '16 GB Fast' },
                  { id: 'turbo32', label: '32 GB Ultra' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyRamMode(opt.id)}
                    style={{
                      padding: '3px 8px',
                      borderRadius: 6,
                      border: ramMode === opt.id ? '1.5px solid #059669' : '1px solid #cbd5e1',
                      background: ramMode === opt.id ? '#ecfdf5' : '#ffffff',
                      color: ramMode === opt.id ? '#065f46' : '#475569',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {lastError && (
              <div className="lx-ext-note is-error">Status note: {lastError}</div>
            )}

            <button
              type="button"
              className="lx-btn lx-btn-primary lx-ext-proceed-btn"
              onClick={closeGateway}
            >
              <Activity size={15} />
              <span>Done · Back to Master Cockpit</span>
            </button>
          </div>
        ) : ready ? (
          <div className="lx-ext-connected-view">
            <div className="lx-ext-success-banner">
              <Sparkles size={28} color="#059669" />
              <div>
                <h3>Master Cockpit Accelerator Connected</h3>
                <p>
                  Active on your local device ({hardware.ramGb} GB RAM · {hardware.parallelZones} Lanes).
                </p>
              </div>
            </div>
            <button
              type="button"
              className="lx-btn lx-btn-primary lx-ext-proceed-btn"
              onClick={completeProceed}
            >
              <span>Proceed to Master Cockpit</span>
              <ArrowRight size={16} />
            </button>
          </div>
        ) : isMobileDevice() ? (
          <MobilePwaModeCard hardware={hardware} onContinueMobile={handleContinueOnWeb} />
        ) : (
          <div className="lx-ext-setup-flow">
            <div className="lx-ext-benefit-grid">
              <div className="lx-ext-benefit-card">
                <div className="lx-ext-benefit-icon">
                  <Zap size={18} color="#059669" />
                </div>
                <b>User-RAM Execution</b>
                <p>Scales automatically to {hardware.parallelZones} local hardware lanes bounded by live server policy.</p>
              </div>

              <div className="lx-ext-benefit-card">
                <div className="lx-ext-benefit-icon">
                  <ShieldCheck size={18} color="#059669" />
                </div>
                <b>Cockpit Only</b>
                <p>Runs strictly inside Client &amp; Master Command Center Cockpits with zero background UI clutter.</p>
              </div>

              <div className="lx-ext-benefit-card">
                <div className="lx-ext-benefit-icon">
                  <Lock size={18} color="#0284c7" />
                </div>
                <b>Zero-Footprint Bridge</b>
                <p>No browsing history stored and automatic compliance with server-side controls.</p>
              </div>
            </div>

            <div className="lx-ext-actions-cluster">
              {browserInfo.storeUrl && (
                <a
                  href={browserInfo.storeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lx-ext-store-primary-btn"
                >
                  <div className="lx-ext-btn-inner">
                    <ExternalLink size={18} />
                    <span>Add to {browserInfo.name}</span>
                  </div>
                  <small>Free · Official {browserInfo.storeName}</small>
                </a>
              )}

              <button
                type="button"
                className="lx-ext-web-fallback-btn"
                onClick={handleContinueOnWeb}
              >
                <Zap size={15} color="#047857" />
                <span>Continue Directly in Cockpit (No Install Needed)</span>
                <ArrowRight size={14} />
              </button>
            </div>

            <div className="lx-ext-auto-detect-footer">
              <div className="lx-ext-radar-orb">
                <span className="lx-ext-radar-ping" />
                <RefreshCw size={13} className="lx-ext-spin" color="#059669" />
              </div>
              <div className="lx-ext-radar-text">
                <span>Listening inside Master Cockpit for {browserInfo.name} extension…</span>
                <small>Links automatically once added.</small>
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
