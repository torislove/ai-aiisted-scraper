/**
 * shared/auth/unifiedSso.js
 * Seamless Client (:5173) <-> Master (:5174) authentication hydration & single-use SSO handoff.
 */

let hydratePromise = null;

export async function hydrateUnifiedSession({ apiUrl = '/api', getSession, setSession } = {}) {
  if (typeof window === 'undefined') return null;

  const url = new URL(window.location.href);
  const ssoTicket = url.searchParams.get('sso');
  if (ssoTicket) {
    url.searchParams.delete('sso');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    try {
      const res = await fetch(`${apiUrl}/auth/sso-exchange`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: ssoTicket })
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.token && data?.user) {
          return setSession({ token: data.token, expiresAt: data.expiresAt, user: data.user }, { persistent: true });
        }
      }
    } catch (_) { /* ignore SSO exchange errors */ }
  }

  const existing = typeof getSession === 'function' ? getSession() : null;
  if (existing?.token) return existing;

  if (!hydratePromise) {
    hydratePromise = (async () => {
      try {
        const res = await fetch(`${apiUrl}/auth/me?soft=1`, { credentials: 'include' });
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.authenticated !== false && data?.token && data?.user) {
          return setSession({ token: data.token, expiresAt: data.expiresAt, user: data.user }, { persistent: true });
        }
      } catch (_) { /* ignore offline */ }
      return null;
    })();
  }
  return hydratePromise;
}

export async function appendUnifiedSsoParam(targetUrl, { apiUrl = '/api', token = null } = {}) {
  if (!token || typeof window === 'undefined') return targetUrl;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 900) : null;
    const res = await fetch(`${apiUrl}/auth/sso-ticket`, {
      method: 'POST',
      credentials: 'include',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: controller?.signal
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) return targetUrl;
    const data = await res.json();
    if (!data?.ticket) return targetUrl;
    const parsed = new URL(targetUrl, window.location.origin);
    parsed.searchParams.set('sso', data.ticket);
    return parsed.toString();
  } catch (_) {
    return targetUrl;
  }
}
