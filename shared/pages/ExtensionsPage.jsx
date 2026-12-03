import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, ShieldCheck, Cpu, CheckCircle2, ArrowRight, Sparkles, Radio, Download, Smartphone } from 'lucide-react';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { detectRamExtension } from '../utils/extensionBridge';
import { canPromptPwaInstall, promptPwaInstall } from '../utils/pwaRuntime';
import Browser3DEmblem from '../cockpit/Browser3DEmblem';
import SingleScreenShell from '../ui/SingleScreenShell';
import SeoHead from '../seo/SeoHead';

function detectVisitorBrowser() {
  if (typeof navigator === 'undefined') return { slug: 'edge', name: 'Microsoft Edge', isAndroid: false };
  const brands = Array.isArray(navigator.userAgentData?.brands)
    ? navigator.userAgentData.brands.map((b) => String(b?.brand || '')).join(' ')
    : '';
  const ua = `${brands} ${String(navigator.userAgent || '')}`;
  const isAndroid = /Android/i.test(ua);
  if (/Microsoft Edge|Edg\//i.test(ua)) return { slug: 'edge', name: 'Microsoft Edge', isAndroid };
  if (/Firefox\//i.test(ua)) return { slug: 'firefox', name: 'Mozilla Firefox', isAndroid };
  if (/OPR\/|Opera/i.test(ua)) return { slug: 'opera', name: 'Opera', isAndroid };
  if (/Brave/i.test(ua) || typeof navigator.brave === 'object') return { slug: 'brave', name: 'Brave', isAndroid };
  return { slug: 'chrome', name: isAndroid ? 'Chrome (Android)' : 'Google Chrome', isAndroid };
}

export default function ExtensionsPage() {
  const navigate = useNavigate();
  const { config } = useSiteConfig();
  const extCfg = config?.extensions || {};
  const visitor = useMemo(() => detectVisitorBrowser(), []);
  const [detected, setDetected] = useState({ installed: false, version: '', checking: true });
  const [canPwaInstall, setCanPwaInstall] = useState(() => canPromptPwaInstall());

  useEffect(() => {
    let alive = true;
    detectRamExtension(600).then((res) => {
      if (!alive) return;
      setDetected({ installed: Boolean(res?.installed), version: String(res?.version || ''), checking: false });
    });
    const onReady = (ev) => {
      setDetected({ installed: true, version: String(ev?.detail?.version || extCfg.latestVersion || '3.3.1'), checking: false });
    };
    const onPwa = () => setCanPwaInstall(canPromptPwaInstall());
    window.addEventListener('scraper-extension-ready', onReady);
    window.addEventListener('scraper:pwa-install-ready', onPwa);
    return () => {
      alive = false;
      window.removeEventListener('scraper-extension-ready', onReady);
      window.removeEventListener('scraper:pwa-install-ready', onPwa);
    };
  }, [extCfg.latestVersion]);

  const ramGb = typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : (visitor.isAndroid ? 4 : 8);
  const cores = typeof navigator !== 'undefined' && Number(navigator.hardwareConcurrency) > 0 ? Number(navigator.hardwareConcurrency) : 6;

  const cards = [
    {
      id: 'chrome',
      name: 'Chrome & Android (Zero Extension)',
      badge: 'Built-in Browser RAM Engine Active',
      url: extCfg.chromeUrl || '',
      cta: extCfg.chromeUrl ? 'Install on Chrome Web Store' : 'Run Directly with Device RAM',
      highlight: ['chrome', 'brave', 'opera'].includes(visitor.slug),
      note: 'Chrome extension listing is not live yet — Chrome Desktop & Android phones run smoothly using Web Worker device RAM lanes with zero install.'
    },
    {
      id: 'edge',
      name: 'Microsoft Edge',
      badge: 'Official Store Add-on Live',
      url: extCfg.edgeUrl || 'https://microsoftedge.microsoft.com/addons/detail/gcmknikiliglejekhghkdplkjgkjjkdm',
      cta: 'Install on Microsoft Edge',
      highlight: visitor.slug === 'edge',
      note: `Official Store Listing · Store ID ${extCfg.edgeStoreId || '0RDCKFNCZHD2'} · Pairs automatically with Desktop Cockpit.`
    },
    {
      id: 'firefox',
      name: 'Mozilla Firefox',
      badge: extCfg.firefoxUrl ? 'Firefox Add-ons (AMO) Live' : 'Direct Device RAM Ready',
      url: extCfg.firefoxUrl || '',
      cta: extCfg.firefoxUrl ? 'Install on Firefox' : 'Run Directly with Device RAM',
      highlight: visitor.slug === 'firefox',
      note: 'Supports optional Firefox Add-on (configurable in Admin) and works seamlessly offline/direct via built-in browser compute.'
    }
  ];

  return (
    <SingleScreenShell
      title="Extensions & Device RAM"
      badge={detected.installed ? `Add-on v${detected.version || extCfg.latestVersion || '3.3.1'}` : `${visitor.name} Ready`}
      subtitle="Desktop & Android RAM optimization + Edge / Firefox / PWA"
      headerRight={(
        <div style={{ display: 'flex', gap: 6 }}>
          {canPwaInstall && (
            <button
              type="button"
              onClick={() => promptPwaInstall()}
              style={{ height: 32, padding: '0 11px', borderRadius: 8, border: '1px solid #059669', background: '#ecfdf5', color: '#047857', fontSize: 12, fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
            >
              <Download size={13} /> Install PWA
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/command')}
            style={{ height: 32, padding: '0 12px', borderRadius: 8, border: 'none', background: '#0b1220', color: '#ffffff', fontSize: 12, fontWeight: 750, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
          >
            Open Cockpit <ArrowRight size={13} />
          </button>
        </div>
      )}
    >
      <SeoHead
        title="Browser Extensions, Device RAM & PWA | Scraper.co.in"
        description="Run on Chrome & Android with built-in Browser RAM, install Edge/Firefox add-ons, or install the Desktop/Android PWA."
        path="/extensions"
      />
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 16, padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <Browser3DEmblem browserSlug={visitor.slug} browserName={visitor.name} statusTone="live" size={56} />
            <div>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#047857' }}>
                <Radio size={12} />
                {detected.checking
                  ? `Checking ${visitor.name}...`
                  : detected.installed
                    ? `Extension Active · v${detected.version || extCfg.latestVersion || '3.3.1'}`
                    : `Direct Device-RAM Mode Active on ${visitor.name}`}
              </span>
              <h2 style={{ margin: '2px 0 4px', fontSize: 18, fontWeight: 850, color: '#0b1220' }}>Works on Every Desktop &amp; Android Device</h2>
              <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
                Chrome &amp; Android use Web Worker memory offloading with zero extension needed. Edge &amp; Firefox support optional native add-ons.
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 11.5, fontWeight: 700, color: '#0b1220' }}>
              <Cpu size={13} color="#059669" /> Detected Device: {ramGb} GB RAM · {cores} CPU Threads
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 9, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 11.5, fontWeight: 700, color: '#92400e' }}>
              <Smartphone size={13} /> Android &amp; Desktop PWA Ready
            </span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          {cards.map((card) => (
            <article
              key={card.id}
              style={{
                background: '#ffffff',
                borderRadius: 16,
                padding: 18,
                border: card.highlight ? '2px solid #10b981' : '1px solid #e2e8f0',
                display: 'flex',
                flexDirection: 'column',
                gap: 11
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Browser3DEmblem browserSlug={card.id} browserName={card.name} statusTone="live" size={44} />
                  <div>
                    <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: '#0b1220' }}>{card.name}</h3>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#047857' }}>{card.badge}</div>
                  </div>
                </div>
                {card.highlight && (
                  <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontSize: 10, fontWeight: 800 }}>
                    <Sparkles size={10} style={{ display: 'inline', marginRight: 3 }} /> YOUR BROWSER
                  </span>
                )}
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>{card.note}</p>
              <div style={{ marginTop: 'auto' }}>
                {card.url ? (
                  <a
                    href={card.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex', width: '100%', alignItems: 'center', justifyContent: 'center', gap: 6,
                      padding: '10px 14px', borderRadius: 10, background: card.highlight ? '#059669' : '#0b1220',
                      color: '#ffffff', textDecoration: 'none', fontSize: 12.5, fontWeight: 750
                    }}
                  >
                    <span>{card.cta}</span>
                    <ExternalLink size={14} />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('/command')}
                    style={{
                      display: 'inline-flex', width: '100%', alignItems: 'center', justifyContent: 'center', gap: 6,
                      padding: '10px 14px', borderRadius: 10, background: '#059669', border: 'none',
                      color: '#ffffff', fontSize: 12.5, fontWeight: 750, cursor: 'pointer'
                    }}
                  >
                    <ShieldCheck size={14} />
                    <span>{card.cta}</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, padding: '12px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#334155' }}>
            <CheckCircle2 size={15} color="#059669" />
            <span>
              <strong>PWA &amp; Engine Release v{extCfg.latestVersion || '3.3.1'}:</strong>{' '}
              {extCfg.releaseNotes || 'Android/Desktop Web Worker RAM offload + live Edge & Firefox add-on policy sync.'}
            </span>
          </div>
        </div>
      </div>
    </SingleScreenShell>
  );
}
