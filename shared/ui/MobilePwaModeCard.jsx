import React, { useEffect, useState } from 'react';
import { Smartphone, Cpu, Download, Database, Zap, ArrowRight, ShieldCheck } from 'lucide-react';
import { canPromptMobileInstall, promptMobileInstall } from '../utils/mobilePwa';

export default function MobilePwaModeCard({ hardware = {}, onContinueMobile }) {
  const [installReady, setInstallReady] = useState(() => canPromptMobileInstall());
  const [installedHint, setInstalledHint] = useState('');
  const mobile = hardware.mobileProfile || {
    ramGb: hardware.ramGb || 4,
    cpuCores: hardware.cpuCores || 4,
    inMemoryCap: 300,
    tierLabel: 'Mobile Balanced RAM (300 In-RAM + IDB Vault)'
  };

  useEffect(() => {
    const sync = () => setInstallReady(canPromptMobileInstall());
    window.addEventListener('scraper:pwa-install-ready', sync);
    window.addEventListener('scraper:pwa-install-consumed', sync);
    return () => {
      window.removeEventListener('scraper:pwa-install-ready', sync);
      window.removeEventListener('scraper:pwa-install-consumed', sync);
    };
  }, []);

  const handleInstallApp = async () => {
    const res = await promptMobileInstall();
    if (res?.outcome === 'accepted') setInstalledHint('App installed! You can launch Scraper directly from your app launcher.');
    else if (res?.outcome === 'unavailable') setInstalledHint('In Chrome/Edge, click the Install App icon in the address bar or menu -> Install.');
    setInstallReady(false);
  };

  const isStandalone = typeof window !== 'undefined' && (
    window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ padding: '12px 14px', borderRadius: 14, background: 'linear-gradient(135deg, #fffbeb 0%, #ffffff 100%)', border: '1px solid rgba(217, 119, 6, 0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Smartphone size={17} color="#d97706" />
          <b style={{ fontSize: 13.5, color: '#0f172a' }}>Mobile Turbo PWA Engine Active</b>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: '#475569', lineHeight: 1.45 }}>
          Desktop Chrome/Edge extensions stay exclusive to PCs. On phones, Scraper runs inside a bounded mobile RAM pool with automatic IndexedDB overflow so your browser tab stays crisp and crash-free.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        <div style={{ padding: '10px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: '#64748b' }}>MOBILE RAM</div>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', marginTop: 2 }}>{mobile.ramGb || 4} GB · {mobile.cpuCores || 4} Cores</div>
        </div>
        <div style={{ padding: '10px', borderRadius: 12, background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: '#047857' }}>IN-RAM CAP</div>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#065f46', marginTop: 2 }}>{mobile.inMemoryCap || 300} Leads</div>
        </div>
        <div style={{ padding: '10px', borderRadius: 12, background: '#f0f9ff', border: '1px solid #bae6fd' }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: '#0369a1' }}>IDB VAULT</div>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#0c4a6e', marginTop: 2 }}>Auto-Spill</div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 11.5, color: '#334155', fontWeight: 600 }}>
        <Cpu size={14} color="#059669" />
        <span>{mobile.tierLabel}</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button
          type="button"
          className="lx-btn lx-btn-primary"
          onClick={onContinueMobile}
          style={{ width: '100%', minHeight: 44, justifyContent: 'center', display: 'inline-flex', alignItems: 'center', gap: 8 }}
        >
          <Zap size={16} />
          <span>Launch Mobile Sweep Engine</span>
          <ArrowRight size={15} />
        </button>

        {!isStandalone && (
          <button
            type="button"
            onClick={handleInstallApp}
            style={{
              width: '100%',
              minHeight: 42,
              borderRadius: 12,
              border: '1px solid rgba(217, 119, 6, 0.35)',
              background: '#fffbeb',
              color: '#92400e',
              fontSize: 12.5,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 7,
              cursor: 'pointer'
            }}
          >
            <Download size={15} />
            <span>{installReady ? 'Install Scraper App (Desktop / Mobile PWA)' : 'Install Scraper App (PWA)'}</span>
          </button>
        )}

        {installedHint && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#047857', justifyContent: 'center' }}>
            <ShieldCheck size={14} />
            <span>{installedHint}</span>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 11, color: '#64748b' }}>
        <Database size={12} />
        <span>Zero Desktop extension needed on phones · Overflow leads save to on-device Vault.</span>
      </div>
    </div>
  );
}
