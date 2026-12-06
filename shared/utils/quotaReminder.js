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
 * Fetches account quota after a completed run. Local development never invents
 * allowance values when no authenticated account is available.
 */
export async function fetchPostScrapeQuotaInfo({ isMaster = false } = {}) {
  const session = readStoredSession();
  if (isDevRuntime() && !session?.user) {
    return { show: true, isLocalDev: true, quotaUnknown: true, isMaster: Boolean(isMaster) };
  }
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
      if (data?.isLocalDev || data?.user?.isLocalDev) {
        return { show: true, isLocalDev: true, quotaUnknown: true, isMaster: Boolean(isMaster) };
      }
      if (data?.user) {
        user = data.user;
        persistUpdatedUser(user);
      }
    }
  } catch (_) { /* keep current user fallback */ }

  if (!user || user.isLocalDev) {
    return { show: true, isLocalDev: isDevRuntime(), quotaUnknown: true, isMaster: Boolean(isMaster) };
  }
  if (user.role === 'admin' || user.role === 'superadmin') {
    return { show: true, isUnlimited: true, isMaster: Boolean(isMaster) };
  }
  const plan = String(user.plan || 'starter').toLowerCase();
  const isStarter = plan === 'starter';
  const clientRemaining = Math.max(0, Number(user.clientSearchesRemaining ?? 0));
  const masterRemaining = Math.max(0, Number(user.masterSampleSearchesRemaining ?? 0));
  const scrapesRemaining = user.scrapesRemaining !== undefined ? Math.max(0, Number(user.scrapesRemaining)) : null;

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
