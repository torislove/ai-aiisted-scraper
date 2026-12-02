/**
 * shared/utils/pwaRuntime.js
 * Unified Desktop (Windows/Chrome/Edge) & Mobile (Android/iOS) PWA Runtime:
 * - Registers /sw.js (zero stale HTML/version cache, automatic skipWaiting & cache purge)
 * - Captures beforeinstallprompt for instant 1-click install on Desktop & Mobile
 * - Polls /version.json?t=... with cache: 'no-store' on visibility/focus + 60s cadence
 *   and reloads automatically when a newer release deploys.
 */

const RELOADED_BUILD_KEY = 'scraper_reloaded_build_id';
const POLL_INTERVAL_MS = 60 * 1000;

let deferredPrompt = null;
let initialized = false;
let currentSwReg = null;
let versionCheckRunning = false;

export function canPromptPwaInstall() {
  return Boolean(deferredPrompt);
}

export function isStandaloneInstalled() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches ||
    window.navigator?.standalone === true
  );
}

export async function promptPwaInstall() {
  if (!deferredPrompt) return { outcome: 'unavailable' };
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

async function clearRuntimeSwCaches() {
  if (typeof caches === 'undefined') return;
  try {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  } catch (_) {}
}

async function checkForNewBuild() {
  if (versionCheckRunning || typeof window === 'undefined' || import.meta.env.DEV) return;
  if (navigator.onLine === false) return;
  const activeBuild = String(import.meta.env.VITE_APP_BUILD_ID || '');
  if (!activeBuild) return;

  versionCheckRunning = true;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' }
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    const remoteBuild = String(data?.buildId || '').trim();
    if (!remoteBuild || remoteBuild === activeBuild) return;

    const alreadyReloaded = sessionStorage.getItem(RELOADED_BUILD_KEY);
    if (alreadyReloaded === remoteBuild) return;
    sessionStorage.setItem(RELOADED_BUILD_KEY, remoteBuild);

    try {
      await clearRuntimeSwCaches();
      await currentSwReg?.update?.();
      if (currentSwReg?.waiting) {
        currentSwReg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch (_) {}

    window.location.reload();
  } catch (_) {
    // Ignore transient offline polls
  } finally {
    versionCheckRunning = false;
  }
}

export function initPwaRuntime({ isMaster = false } = {}) {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  if (!document.querySelector('link[rel="manifest"]')) {
    const manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.href = '/manifest.webmanifest';
    document.head.appendChild(manifestLink);
  }

  const ensureMeta = (name, content) => {
    const existing = document.querySelector(`meta[name="${name}"]`);
    if (existing) {
      existing.setAttribute('content', content);
      return;
    }
    const m = document.createElement('meta');
    m.name = name;
    m.content = content;
    document.head.appendChild(m);
  };

  ensureMeta('mobile-web-app-capable', 'yes');
  ensureMeta('application-name', isMaster ? 'Scraper Master' : 'Scraper');
  ensureMeta('apple-mobile-web-app-title', isMaster ? 'Scraper Master' : 'Scraper');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    window.dispatchEvent(new CustomEvent('scraper:pwa-install-ready'));
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    window.dispatchEvent(new CustomEvent('scraper:pwa-install-consumed'));
  });

  if ('serviceWorker' in navigator && !import.meta.env.DEV) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    const registerSw = async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none'
        });
        currentSwReg = reg;
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              worker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
        reg.update().catch(() => {});
      } catch (_) {}
    };

    if (document.readyState === 'complete') registerSw();
    else window.addEventListener('load', registerSw, { once: true });
  }

  // Zero-stale-cache live update watcher
  window.setTimeout(() => { checkForNewBuild(); }, 3500);
  window.setInterval(() => { checkForNewBuild(); }, POLL_INTERVAL_MS);
  window.addEventListener('focus', () => { checkForNewBuild(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForNewBuild();
  });
}
