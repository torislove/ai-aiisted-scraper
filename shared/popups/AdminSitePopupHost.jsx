import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { X, Sparkles, ArrowRight, BellRing, MessageSquare, Server } from 'lucide-react';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { detectRamExtension } from '../utils/extensionBridge';
import Browser3DEmblem from '../cockpit/Browser3DEmblem';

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

const THEME_MAP = {
  emerald: { bg: '#022c22', text: '#ecfdf5', btn: '#10b981', badgeBg: '#064e3b', badgeText: '#6ee7b7', border: 'rgba(52,211,153,0.38)' },
  ocean: { bg: '#082f49', text: '#f0f9ff', btn: '#0284c7', badgeBg: '#0c4a6e', badgeText: '#7dd3fc', border: 'rgba(56,189,248,0.38)' },
  amber: { bg: '#451a03', text: '#fffbeb', btn: '#d97706', badgeBg: '#78350f', badgeText: '#fde68a', border: 'rgba(251,191,36,0.42)' },
  midnight: { bg: '#0f172a', text: '#f8fafc', btn: '#10b981', badgeBg: '#1e293b', badgeText: '#34d399', border: 'rgba(255,255,255,0.18)' },
  clean: { bg: '#ffffff', text: '#0f172a', btn: '#059669', badgeBg: '#ecfdf5', badgeText: '#047857', border: '#e2e8f0' }
};

function resolveAutoExtensionUrl(extensions = {}) {
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  if (ua.includes('Firefox/') && extensions.firefoxUrl) return extensions.firefoxUrl;
  if (ua.includes('Edg/') && extensions.edgeUrl) return extensions.edgeUrl;
  return extensions.chromeUrl || extensions.edgeUrl || '/extensions';
}

function isDismissed(popup) {
  if (!popup?.id || popup.frequency === 'always' || popup.immediate) return false;
  try {
    const key = `lp_pop_dismiss_${popup.id}`;
    if (popup.frequency === 'daily') return Date.now() - Number(localStorage.getItem(key) || 0) < 86_400_000;
    return sessionStorage.getItem(key) === '1';
  } catch (_) {
    return false;
  }
}

function markDismissed(popup) {
  if (!popup?.id) return;
  try {
    const key = `lp_pop_dismiss_${popup.id}`;
    if (popup.frequency === 'daily') localStorage.setItem(key, String(Date.now()));
    else sessionStorage.setItem(key, '1');
  } catch (_) {}
}

function matchesContext(popup, pathname, isMaster, extInstalled, directServerMode = false) {
  if (!popup || popup.enabled === false) return false;
  if (popup.ctaUrl === 'auto-extension' && (extInstalled || directServerMode)) return false;
  if (popup.edition === 'master' && !isMaster) return false;
  if (popup.edition === 'client' && isMaster) return false;
  const targets = Array.isArray(popup.targetPages) && popup.targetPages.length ? popup.targetPages : ['all'];
  if (targets.includes('all') || targets.includes('*')) return true;
  return targets.some((t) => pathname === t || (t !== '/' && pathname.startsWith(t)));
}

export default function AdminSitePopupHost({ isMaster = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const visitorBrowser = useMemo(() => detectVisitorBrowser(), []);
  const [extInstalled, setExtInstalled] = useState(false);
  const [immediateQueue, setImmediateQueue] = useState([]);
  const [dismissedIds, setDismissedIds] = useState(() => new Set());
  const [readyDelayIds, setReadyDelayIds] = useState(() => new Set());

  useEffect(() => {
    detectRamExtension(400).then((r) => { if (r?.installed) setExtInstalled(true); });
    const onReady = () => setExtInstalled(true);
    window.addEventListener('scraper-extension-ready', onReady);
    return () => window.removeEventListener('scraper-extension-ready', onReady);
  }, []);

  const handleImmediate = useCallback((payload) => {
    if (!matchesContext(payload, location.pathname, isMaster, extInstalled)) return;
    setImmediateQueue((prev) => [payload, ...prev.filter((p) => p.id !== payload.id)].slice(0, 3));
  }, [location.pathname, isMaster, extInstalled]);

  const { config } = useSiteConfig({ onImmediatePopup: handleImmediate });

  const directServerMode = Boolean(config?.extensions?.directServerMode);
  const eligibleScheduled = useMemo(() => {
    return (config?.popups || []).filter(
      (p) => matchesContext(p, location.pathname, isMaster, extInstalled, directServerMode) && !dismissedIds.has(p.id) && !isDismissed(p)
    );
  }, [config?.popups, location.pathname, isMaster, extInstalled, directServerMode, dismissedIds]);

  useEffect(() => {
    const timers = [];
    eligibleScheduled.forEach((p) => {
      if (readyDelayIds.has(p.id)) return;
      const t = setTimeout(() => {
        setReadyDelayIds((prev) => new Set([...prev, p.id]));
      }, Math.max(0, Number(p.delaySec || 0) * 1000));
      timers.push(t);
    });
    return () => timers.forEach(clearTimeout);
  }, [eligibleScheduled, readyDelayIds]);

  const dismiss = (popup) => {
    markDismissed(popup);
    setDismissedIds((prev) => new Set([...prev, popup.id]));
    setImmediateQueue((prev) => prev.filter((p) => p.id !== popup.id));
  };

  const handleCta = (popup) => {
    dismiss(popup);
    const raw = String(popup.ctaUrl || '').trim();
    const url = raw === 'auto-extension' ? resolveAutoExtensionUrl(config?.extensions) : raw;
    if (!url) return;
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
    else navigate(url);
  };

  const activePopups = [
    ...immediateQueue.filter((p) => !dismissedIds.has(p.id)),
    ...eligibleScheduled.filter((p) => readyDelayIds.has(p.id))
  ];

  const sticky = activePopups.find((p) => p.format === 'sticky');
  const modal = activePopups.find((p) => p.format === 'modal' || p.format === 'welcomemat');
  const corner = activePopups.find((p) => p.format === 'slidein' || p.format === 'widget');

  const renderCardBody = (popup, palette) => {
    const isAutoExt = popup.ctaUrl === 'auto-extension';
    const extCfg = config?.extensions || {};
    const hasStoreForBrowser =
      (visitorBrowser.slug === 'edge' && Boolean(extCfg.edgeUrl)) ||
      (visitorBrowser.slug === 'firefox' && Boolean(extCfg.firefoxUrl)) ||
      (['chrome', 'brave', 'opera'].includes(visitorBrowser.slug) && Boolean(extCfg.chromeUrl));
    const displayTitle = isAutoExt && !hasStoreForBrowser
      ? `We're Finalizing the ${visitorBrowser.name} Extension`
      : popup.title;
    const displayMessage = isAutoExt && !hasStoreForBrowser
      ? `Our ${visitorBrowser.name} store package is currently in review. Microsoft Edge Add-ons is live right now — or unlock Priority Server Access for instant direct Server RAM speed without any extension.`
      : popup.message;
    const primaryLabel = isAutoExt
      ? (hasStoreForBrowser ? `Install for ${visitorBrowser.name}` : 'Open Microsoft Edge Add-ons (Live)')
      : popup.ctaLabel;
    return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          {popup.immediate && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, background: '#e11d48', color: '#ffffff', fontSize: 10, fontWeight: 800, letterSpacing: '0.06em' }}>
              <BellRing size={11} /> LIVE ALERT
            </span>
          )}
          {popup.badgeText && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, background: palette.badgeBg, color: palette.badgeText, fontSize: 10, fontWeight: 800 }}>
              <Sparkles size={10} /> {isAutoExt ? `${visitorBrowser.name.toUpperCase()} DETECTED` : popup.badgeText}
            </span>
          )}
        </div>
        <button type="button" onClick={() => dismiss(popup)} aria-label="Dismiss announcement" style={{ border: 'none', background: 'transparent', color: palette.text, opacity: 0.7, cursor: 'pointer', padding: 2 }}>
          <X size={16} />
        </button>
      </div>
      {isAutoExt && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12, marginBottom: 4 }}>
          <Browser3DEmblem browserSlug={visitorBrowser.slug} browserName={visitorBrowser.name} statusTone="standby" size={64} />
        </div>
      )}
      <div style={{ fontSize: 17.5, fontWeight: 850, marginTop: 8, lineHeight: 1.3, textAlign: isAutoExt ? 'center' : 'left' }}>{displayTitle}</div>
      {displayMessage && <p style={{ fontSize: 13, opacity: 0.88, margin: '6px 0 0', lineHeight: 1.55, textAlign: isAutoExt ? 'center' : 'left' }}>{displayMessage}</p>}
      <div style={{ marginTop: 16, display: 'flex', flexDirection: isAutoExt ? 'column' : 'row', gap: 8, alignItems: isAutoExt ? 'stretch' : 'center' }}>
        {primaryLabel && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => handleCta(popup)}
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '11px 16px', borderRadius: 11, border: 'none', background: palette.btn, color: '#ffffff', fontSize: 13, fontWeight: 850, cursor: 'pointer' }}
          >
            <span>{primaryLabel}</span>
            <ArrowRight size={14} />
          </motion.button>
        )}
        {popup.secondaryCtaLabel && (
          <button
            type="button"
            onClick={() => {
              dismiss(popup);
              navigate(popup.secondaryCtaUrl || '/pricing');
            }}
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px 14px', borderRadius: 11, border: `1px solid ${palette.border}`, background: 'rgba(255,255,255,0.08)', color: palette.text, fontSize: 12, fontWeight: 750, cursor: 'pointer' }}
          >
            <Server size={13} />
            <span>{popup.secondaryCtaLabel}</span>
          </button>
        )}
      </div>
    </>
    );
  };

  return (
    <AnimatePresence>
      {sticky && (() => {
        const pal = THEME_MAP[sticky.theme] || THEME_MAP.emerald;
        return (
          <motion.div
            key={`sticky-${sticky.id}`}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            style={{ position: 'fixed', bottom: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 1450, width: 'min(760px, calc(100vw - 24px))', background: pal.bg, color: pal.text, border: `1px solid ${pal.border}`, borderRadius: 14, padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, boxShadow: '0 18px 42px -12px rgba(2,6,23,0.45)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
              {sticky.badgeText && <span style={{ padding: '2px 8px', borderRadius: 999, background: pal.badgeBg, color: pal.badgeText, fontSize: 10, fontWeight: 800 }}>{sticky.badgeText}</span>}
              <strong style={{ fontSize: 13 }}>{sticky.title}</strong>
              {sticky.message && <span style={{ fontSize: 12, opacity: 0.85 }}>{sticky.message}</span>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {sticky.ctaLabel && (
                <button type="button" onClick={() => handleCta(sticky)} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: pal.btn, color: '#fff', fontSize: 11.5, fontWeight: 800, cursor: 'pointer' }}>
                  {sticky.ctaLabel}
                </button>
              )}
              <button type="button" onClick={() => dismiss(sticky)} aria-label="Close banner" style={{ border: 'none', background: 'transparent', color: pal.text, opacity: 0.75, cursor: 'pointer' }}>
                <X size={15} />
              </button>
            </div>
          </motion.div>
        );
      })()}

      {modal && (() => {
        const pal = THEME_MAP[modal.theme] || THEME_MAP.midnight;
        return (
          <motion.div
            key={`modal-${modal.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            style={{ position: 'fixed', inset: 0, zIndex: 1500, background: 'rgba(2, 6, 23, 0.62)', backdropFilter: 'blur(7px)', display: 'grid', placeItems: 'center', padding: 18 }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 14 }}
              transition={{ type: 'spring', stiffness: 300, damping: 24 }}
              style={{ width: 'min(480px, 100%)', background: pal.bg, color: pal.text, border: `1.5px solid ${pal.border}`, borderRadius: 24, padding: 24, boxShadow: '0 32px 72px -18px rgba(2,6,23,0.62)' }}
            >
              {renderCardBody(modal, pal)}
            </motion.div>
          </motion.div>
        );
      })()}

      {corner && (() => {
        const pal = THEME_MAP[corner.theme] || THEME_MAP.clean;
        return (
          <motion.div
            key={`corner-${corner.id}`}
            initial={{ opacity: 0, x: 32, scale: 0.94 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 32, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            style={{ position: 'fixed', bottom: sticky ? 76 : 18, right: 18, zIndex: 1460, width: 'min(340px, calc(100vw - 32px))', background: pal.bg, color: pal.text, border: `1px solid ${pal.border}`, borderRadius: 18, padding: 16, boxShadow: '0 22px 50px -14px rgba(2,6,23,0.38)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 800, color: pal.badgeText, marginBottom: 4 }}>
              <MessageSquare size={12} /> {corner.format === 'widget' ? 'LIVE NOTICE' : 'UPDATE'}
            </div>
            {renderCardBody(corner, pal)}
          </motion.div>
        );
      })()}
    </AnimatePresence>
  );
}
