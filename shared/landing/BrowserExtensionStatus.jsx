import React, { useEffect, useState } from 'react';
import { detectRamExtension } from '../utils/extensionBridge';
import { detectUserBrowser, BROWSERS } from '../data/browsers';

export default function BrowserExtensionStatus() {
  const browser = detectUserBrowser();
  const [status, setStatus] = useState('checking');
  const [version, setVersion] = useState('');

  useEffect(() => {
    let cancelled = false;
    detectRamExtension(700).then((result) => {
      if (cancelled) return;
      if (result?.installed) {
        setStatus('connected');
        setVersion(String(result.version || ''));
      } else {
        setStatus('not-detected');
      }
    }).catch(() => {
      if (!cancelled) setStatus('not-detected');
    });
    return () => { cancelled = true; };
  }, []);

  const storeUrl = browser?.storeUrl || '';
  const isEdge = browser?.slug === 'edge';
  const comingSoon = !storeUrl;

  return (
    <section className="lv-section" id="extension-status" aria-labelledby="extension-status-title">
      <span className="lv-eyebrow">Browser extension</span>
      <h2 id="extension-status-title" className="lv-title">Use the cockpit from your browser.</h2>
      <p className="lv-sub">
        The extension connects this site to your local cockpit. Chrome and Firefox listings are coming soon;
        Microsoft Edge is available today.
      </p>

      <div className="lv-card" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <strong>{browser?.name || 'Your browser'}</strong>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              background: status === 'connected' ? '#ecfdf5' : status === 'checking' ? '#f1f5f9' : '#fff1f2',
              color: status === 'connected' ? '#047857' : status === 'checking' ? '#475569' : '#be123c',
              fontSize: 12,
              fontWeight: 700
            }}
          >
            {status === 'checking' ? 'Checking…' : status === 'connected' ? `Connected${version ? ` v${version}` : ''}` : 'Not detected'}
          </span>
        </div>

        {status !== 'connected' && (
          <>
            {isEdge && storeUrl ? (
              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'inline-flex', minHeight: 40, alignItems: 'center', padding: '0 14px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.18)', background: '#0f172a', color: '#ffffff', fontWeight: 700, textDecoration: 'none' }}
              >
                Install for Microsoft Edge
              </a>
            ) : comingSoon ? (
              <p style={{ margin: 0, color: '#475569', fontSize: 14 }}>
                {browser?.name || 'This browser'} support is coming soon. Use Microsoft Edge to install today.
              </p>
            ) : (
              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'inline-flex', minHeight: 40, alignItems: 'center', padding: '0 14px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.18)', background: '#0f172a', color: '#ffffff', fontWeight: 700, textDecoration: 'none' }}
              >
                Install extension
              </a>
            )}
          </>
        )}
      </div>
    </section>
  );
}
