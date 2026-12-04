import { API_URL } from './apiConfig';

export function isDevRuntime() {
  try {
    if (import.meta?.env?.DEV) return true;
  } catch (_) { /* ignore */ }
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function readStoredSession() {
  try {
    const raw = localStorage.getItem('scraper.session.v1') || sessionStorage.getItem('scraper.session.v1');
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function persistUpdatedUser(user) {
  if (!user || typeof window === 'undefined') return;
  try {
    const inLocal = Boolean(localStorage.getItem('scraper.session.v1'));
    const store = inLocal ? localStorage : sessionStorage;
    const raw = store.getItem('scraper.session.v1');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const updated = { ...parsed, user: { ...(parsed.user || {}), ...user } };
    store.setItem('scraper.session.v1', JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('scraper:auth-changed', { detail: updated }));
  } catch (_) { /* ignore */ }
}

/**
 * Fetches live account quota after scrape completion in production deployments only.
 * Returns null in local development so dev workflows stay interruption-free.
 */
export async function fetchPostScrapeQuotaInfo({ isMaster = false } = {}) {
  if (isDevRuntime()) return null;
  const session = readStoredSession();
  const headers = { 'Content-Type': 'application/json' };
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;

  let user = session?.user || null;
  try {
    const res = await fetch(`${API_URL}/auth/plan`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'include',
      headers
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.isLocalDev || data?.user?.isLocalDev) return null;
      if (data?.user) {
        user = data.user;
        persistUpdatedUser(user);
      }
    }
  } catch (_) { /* keep current user fallback */ }

  if (!user || user.isLocalDev || user.role === 'admin' || user.role === 'superadmin') {
    return null;
  }
  const plan = String(user.plan || 'starter').toLowerCase();
  const isStarter = plan === 'starter';
  const clientRemaining = Math.max(0, Number(user.clientSearchesRemaining ?? 0));
  const masterRemaining = Math.max(0, Number(user.masterSampleSearchesRemaining ?? 0));
  const scrapesRemaining = user.scrapesRemaining !== undefined ? Math.max(0, Number(user.scrapesRemaining)) : null;

  if (!isStarter && (scrapesRemaining === null || scrapesRemaining > 5)) {
    return null;
  }

  return {
    show: true,
    isMaster: Boolean(isMaster),
    isStarter,
    plan,
    clientRemaining,
    masterRemaining,
    scrapesRemaining,
    deviceTrialBlocked: Boolean(user.deviceTrialBlocked)
  };
}
