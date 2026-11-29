/**
 * shared/utils/mobilePwa.js
 * STRICT MOBILE-ONLY PWA controller:
 * - On Desktop: no-op (Desktop relies exclusively on Browser Extensions).
 * - On Mobile: injects manifest.webmanifest, registers mobile-sw.js, and exposes native install trigger.
 */

import { isMobileDevice } from './deviceDetect';

let deferredPrompt = null;
let initialized = false;

export function canPromptMobileInstall() {
  return Boolean(isMobileDevice() && deferredPrompt);
}

export async function promptMobileInstall() {
  if (!isMobileDevice() || !deferredPrompt) return { outcome: 'unavailable' };
  try {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    window.dispatchEvent(new CustomEvent('scraper:pwa-install-consumed'));
    return choice || { outcome: 'dismissed' };
  } catch (_) {
    return { outcome: 'error' };
  }
}

export function initMobilePwaIfEligible({ isMaster = false } = {}) {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isMobileDevice()) return; // Hard guard: NEVER activate PWA on Desktop
  initialized = true;

  if (!document.querySelector('link[rel="manifest"]')) {
    const manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.href = '/manifest.webmanifest';
    document.head.appendChild(manifestLink);
  }

  const ensureMeta = (name, content) => {
    if (document.querySelector(`meta[name="${name}"]`)) return;
    const m = document.createElement('meta');
    m.name = name;
    m.content = content;
    document.head.appendChild(m);
  };

  ensureMeta('theme-color', '#d97706');
  ensureMeta('apple-mobile-web-app-capable', 'yes');
  ensureMeta('apple-mobile-web-app-title', isMaster ? 'Scraper Master' : 'Scraper');

  window.addEventListener('beforeinstallprompt', (e) => {
    if (!isMobileDevice()) return;
    e.preventDefault();
    deferredPrompt = e;
    window.dispatchEvent(new CustomEvent('scraper:pwa-install-ready'));
  });

  if ('serviceWorker' in navigator) {
    const registerSw = () => {
      navigator.serviceWorker.register('/mobile-sw.js', { scope: '/' }).catch(() => {});
    };
    if (document.readyState === 'complete') registerSw();
    else window.addEventListener('load', registerSw, { once: true });
  }
}
