import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, ShieldCheck, Cpu, CheckCircle2, ArrowRight, Sparkles, Radio } from 'lucide-react';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { detectRamExtension } from '../utils/extensionBridge';
import Browser3DEmblem from '../cockpit/Browser3DEmblem';
import SeoHead from '../seo/SeoHead';

function detectVisitorBrowser() {
  if (typeof navigator === 'undefined') return { slug: 'edge', name: 'Microsoft Edge' };
  const brands = Array.isArray(navigator.userAgentData?.brands)
    ? navigator.userAgentData.brands.map((b) => String(b?.brand || '')).join(' ')
    : '';
  const ua = `${brands} ${String(navigator.userAgent || '')}`;
  if (/Microsoft Edge|Edg\//i.test(ua)) return { slug: 'edge', name: 'Microsoft Edge' };
  if (/Firefox\//i.test(ua)) return { slug: 'firefox', name: 'Mozilla Firefox' };
  if (/OPR\/|Opera/i.test(ua)) return { slug: 'opera', name: 'Opera' };
  if (/Brave/i.test(ua) || typeof navigator.brave === 'object') return { slug: 'brave', name: 'Brave' };
  return { slug: 'chrome', name: 'Google Chrome' };
}

export default function ExtensionsPage() {
  const navigate = useNavigate();
  const { config } = useSiteConfig();
  const extCfg = config?.extensions || {};
  const visitor = useMemo(() => detectVisitorBrowser(), []);
  const [detected, setDetected] = useState({ installed: false, version: '', checking: true });

  useEffect(() => {
    let alive = true;
    detectRamExtension(600).then((res) => {
      if (!alive) return;
      setDetected({ installed: Boolean(res?.installed), version: String(res?.version || ''), checking: false });
    });
    const onReady = (ev) => {
      setDetected({ installed: true, version: String(ev?.detail?.version || extCfg.latestVersion || '3.3.1'), checking: false });
    };
    window.addEventListener('scraper-extension-ready', onReady);
    return () => {
      alive = false;
      window.removeEventListener('scraper-extension-ready', onReady);
    };
  }, [extCfg.latestVersion]);

  const ramGb = typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : 8;
  const cores = typeof navigator !== 'undefined' && Number(navigator.hardwareConcurrency) > 0 ? Number(navigator.hardwareConcurrency) : 8;

  const cards = [
    {
      id: 'edge',
      name: 'Microsoft Edge',
      badge: 'Live on Edge Add-ons',
      url: extCfg.edgeUrl || 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm',
      cta: 'Install on Microsoft Edge',
      highlight: visitor.slug === 'edge',
      note: `Official Store Listing · Store ID ${extCfg.edgeStoreId || '0RDCKFNCZHD2'} · Live & Auto-Updating`
    },
    {
      id: 'firefox',
      name: 'Mozilla Firefox',
      badge: 'Firefox Add-ons (AMO)',
      url: extCfg.firefoxUrl || '',
      cta: extCfg.firefoxUrl ? 'Install on Firefox' : 'Set Firefox AMO URL in Admin',
      highlight: visitor.slug === 'firefox',
      note: 'MV3 Gecko Accelerator · scraper-ram-turbo@scraper.co.in'
    },
    {
      id: 'chrome',
      name: 'Chrome / Brave / Opera',
      badge: 'Chromium Compatible',
      url: extCfg.chromeUrl || extCfg.edgeUrl || 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm',
      cta: extCfg.chromeUrl ? 'Install on Chrome Web Store' : 'Open Store Package',
      highlight: ['chrome', 'brave', 'opera'].includes(visitor.slug),
      note: 'Manifest V3 offscreen hardware worker for Chromium browsers'
    }
  ];

  return (
    <div style={{ minHeight: '100dvh', position: 'relative', overflow: 'hidden', background: '#f8fafc' }}>
      <SeoHead
        title="Browser Extensions — Edge & Firefox | Scraper.co.in"
        description="Install the official Scraper.co.in Cockpit Web Accelerator for Microsoft Edge and Mozilla Firefox."
        path="/extensions"
      />

      <div style={{ position: 'relative', overflow: 'hidden', padding: '92px 20px 54px', background: 'linear-gradient(180deg, #060911 0%, #0b111e 100%)' }}>
        <motion.div
          aria-hidden="true"
          animate={{ scale: [1, 1.08, 1], opacity: [0.55, 0.85, 0.55] }}
          transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
          style={{ position: 'absolute', top: -70, left: '50%', transform: 'translateX(-50%)', width: 580, height: 300, borderRadius: '50%', background: 'radial-gradient(circle, rgba(16,185,129,0.22), transparent 70%)', pointerEvents: 'none' }}
        />

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          style={{ maxWidth: 1120, margin: '0 auto', position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 14, color: '#f8fafc' }}
        >
          <Browser3DEmblem browserSlug={visitor.slug} browserName={visitor.name} statusTone={detected.installed ? 'live' : 'standby'} size={82} />

          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 13px', borderRadius: 999, background: detected.installed ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.18)', border: `1px solid ${detected.installed ? 'rgba(52,211,153,0.45)' : 'rgba(251,191,36,0.42)'}`, color: detected.installed ? '#6ee7b7' : '#fde68a', fontSize: 11.5, fontWeight: 800 }}>
            <Radio size={12} />
            {detected.checking
              ? `Auto-Detecting ${visitor.name} Extension...`
              : detected.installed
                ? `Extension Auto-Detected · v${detected.version || extCfg.latestVersion || '3.3.1'} Active`
                : `Auto-Detected Browser: ${visitor.name} · Ready to Install`}
          </span>

          <h1 style={{ fontSize: 'clamp(30px, 4.6vw, 50px)', fontWeight: 900, margin: 0, letterSpacing: '-0.03em' }}>
            Cockpit Browser Extensions
          </h1>
          <p style={{ maxWidth: 660, margin: 0, color: '#cbd5e1', fontSize: 15, lineHeight: 1.6 }}>
            Install once for your Client &amp; Master Command Center Cockpits. Automatically detects your PC hardware, powers the Live Task Manager, and adapts to server policies with zero manual updates.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 4 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 13px', borderRadius: 11, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 12, fontWeight: 750, color: '#e2e8f0' }}>
              <Cpu size={14} color="#34d399" /> Detected PC: {ramGb} GB RAM · {cores} CPU Threads
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 13px', borderRadius: 11, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 12, fontWeight: 750, color: '#e2e8f0' }}>
              <ShieldCheck size={14} color="#fbbf24" /> Cockpit-Only Attachment · Zero Extra UI
            </span>
          </div>
        </motion.div>
      </div>

      <div style={{ maxWidth: 1120, margin: '0 auto', position: 'relative', zIndex: 1, padding: '36px 20px 72px' }}>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 22, marginBottom: 30 }}>
          {cards.map((card, idx) => (
            <motion.article
              key={card.id}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.08, type: 'spring', stiffness: 220, damping: 22 }}
              whileHover={{ y: -7, boxShadow: card.highlight ? '0 26px 56px -18px rgba(16,185,129,0.34)' : '0 22px 46px -18px rgba(15,23,42,0.18)' }}
              style={{
                background: 'rgba(255,255,255,0.96)',
                borderRadius: 24,
                padding: 24,
                border: card.highlight ? '2px solid #10b981' : '1px solid #e2e8f0',
                boxShadow: card.highlight ? '0 22px 50px -18px rgba(16,185,129,0.28)' : '0 10px 26px -14px rgba(15,23,42,0.12)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Browser3DEmblem browserSlug={card.id} browserName={card.name} statusTone="live" size={50} />
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18, fontWeight: 850, color: '#0f172a' }}>{card.name}</h2>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#059669' }}>{card.badge}</div>
                  </div>
                </div>
                {card.highlight && (
                  <span style={{ padding: '3px 9px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontSize: 10.5, fontWeight: 850 }}>
                    <Sparkles size={10} style={{ display: 'inline', marginRight: 3 }} /> DETECTED
                  </span>
                )}
              </div>

              <p style={{ margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.55 }}>{card.note}</p>

              <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {card.url ? (
                  <motion.a
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    href={card.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      padding: '12px 16px',
                      borderRadius: 12,
                      background: card.highlight ? 'linear-gradient(135deg, #059669, #10b981)' : 'linear-gradient(135deg, #0f172a, #1e293b)',
                      color: '#ffffff',
                      textDecoration: 'none',
                      fontSize: 13.5,
                      fontWeight: 800
                    }}
                  >
                    <span>{card.cta}</span>
                    <ExternalLink size={15} />
                  </motion.a>
                ) : (
                  <div style={{ padding: '11px 14px', borderRadius: 12, background: '#f1f5f9', color: '#64748b', textAlign: 'center', fontSize: 12.5, fontWeight: 700 }}>
                    {card.cta}
                  </div>
                )}
              </div>
            </motion.article>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 22, padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, boxShadow: '0 10px 26px -14px rgba(15,23,42,0.1)' }}
        >
          <div style={{ maxWidth: 680 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 800, color: '#059669', marginBottom: 4 }}>
              <CheckCircle2 size={14} /> Latest Release (v{extCfg.latestVersion || '3.3.1'})
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: '#334155', lineHeight: 1.55 }}>
              {extCfg.releaseNotes || 'Cockpit hardware telemetry, zero-recon transport, and live server policy sync.'}
            </p>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => navigate('/command')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '12px 20px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg, #d97706, #f59e0b)', color: '#ffffff', fontSize: 13.5, fontWeight: 800, cursor: 'pointer' }}
          >
            <span>Open Cockpit</span>
            <ArrowRight size={15} />
          </motion.button>
        </motion.div>
      </div>
    </div>
  );
}
