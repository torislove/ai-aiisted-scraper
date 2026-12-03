// shared/utils/apiConfig.js
// Universal Environment & API Configuration across City Cockpit (:5173), Territory Fleet (:5174), and Admin Console (:5175).

const isBrowser = typeof window !== 'undefined';
const host = isBrowser && window.location.hostname ? window.location.hostname : '127.0.0.1';
const port = isBrowser ? String(window.location.port || '') : '';
const protocol = isBrowser && window.location.protocol === 'https:' ? 'https:' : 'http:';
const isFile = isBrowser && window.location.protocol === 'file:';
const isViteDev = Boolean(import.meta.env?.DEV);
const envBackend = import.meta.env?.VITE_BACKEND_URL || '';
const envApi = import.meta.env?.VITE_API_URL || '';

export const isLocalOrPrivateHost = (
  host === 'localhost' ||
  host === '127.0.0.1' ||
  /^127\./.test(host) ||
  /^192\.168\./.test(host) ||
  /^10\./.test(host) ||
  /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
  host.endsWith('.local') ||
  /^[a-z0-9-]+$/i.test(host)
);

export const isDesktopShell = isBrowser && (Boolean(window.scraperDesktop) || import.meta.env?.VITE_DESKTOP === '1');

export const sameOriginBackend =
  isBrowser &&
  !isFile &&
  !isViteDev &&
  !envBackend &&
  (
    isDesktopShell ||
    port === '5002' ||
    !isLocalOrPrivateHost ||
    ['', '80', '443', '8081', '8082', '8083'].includes(port)
  );

export const DIRECT_BACKEND_URL = envBackend || (
  sameOriginBackend
    ? (isBrowser ? window.location.origin : 'http://127.0.0.1:5002')
    : (isBrowser && isLocalOrPrivateHost ? `${protocol}//${host}:5002` : 'http://127.0.0.1:5002')
);

export const BACKEND_URL = envBackend || (
  sameOriginBackend ? window.location.origin : DIRECT_BACKEND_URL
);

export const API_URL = envApi || (
  isFile
    ? `${BACKEND_URL}/api`
    : (isViteDev || sameOriginBackend)
      ? '/api'
      : `${BACKEND_URL}/api`
);

const isNonLoopbackDevHost =
  isBrowser &&
  isLocalOrPrivateHost &&
  host !== 'localhost' &&
  host !== '127.0.0.1' &&
  host !== '::1' &&
  host !== '[::1]';

export const SSE_STREAM_BASE = (
  isBrowser &&
  !sameOriginBackend &&
  !isViteDev &&
  !isNonLoopbackDevHost &&
  ['3000', '4173', '4174'].includes(port)
)
  ? `${BACKEND_URL}/api`
  : API_URL;

const isFirebasePreviewHost = isBrowser && (host.endsWith('.web.app') || host.endsWith('.firebaseapp.com'));
const fbDomain = host.endsWith('.firebaseapp.com') ? 'firebaseapp.com' : 'web.app';

// Cross-product Navigation URLs
export const CLIENT_URL = isFirebasePreviewHost
  ? `https://scraper-37c72.${fbDomain}`
  : (import.meta.env?.VITE_CLIENT_URL || (isLocalOrPrivateHost ? `${protocol}//${host}:5173` : 'https://scraper.co.in'));

export const MASTER_URL = isFirebasePreviewHost
  ? `https://scraper-37c72-master.${fbDomain}`
  : (import.meta.env?.VITE_MASTER_URL || (isLocalOrPrivateHost ? `${protocol}//${host}:5174` : 'https://master.scraper.co.in'));

export const ADMIN_URL = isFirebasePreviewHost
  ? `https://scraper-37c72-admin.${fbDomain}`
  : (import.meta.env?.VITE_ADMIN_URL || (isLocalOrPrivateHost ? `${protocol}//${host}:5175` : 'https://admin.scraper.co.in'));

export function getAuthToken() {
  if (!isBrowser) return null;
  try {
    return localStorage.getItem('scraper_auth_token') ||
           localStorage.getItem('token') ||
           sessionStorage.getItem('scraper_auth_token') ||
           null;
  } catch (_) {
    return null;
  }
}

/**
 * Universal authenticated fetch helper for Admin & fleet calls.
 * Automatically attaches Authorization header if token exists.
 */
export async function adminFetch(endpoint, options = {}) {
  const cleanEp = String(endpoint || '').startsWith('/api/')
    ? String(endpoint).slice(4)
    : (endpoint === '/api' ? '' : (String(endpoint || '').startsWith('/') ? endpoint : `/${endpoint}`));
  const url = String(endpoint || '').startsWith('http')
    ? endpoint
    : `${String(API_URL || '/api').replace(/\/+$/, '')}${cleanEp}`;

  const headers = new Headers(options.headers || {});
  const token = getAuthToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  const merged = {
    ...options,
    headers,
    credentials: options.credentials || 'include'
  };

  const res = await fetch(url, merged);
  if ((res.status === 401 || (res.status === 403 && endpoint.includes('/admin/'))) && isBrowser && !endpoint.includes('/auth/')) {
    try {
      localStorage.removeItem('scraper_auth_token');
      localStorage.removeItem('token');
      window.dispatchEvent(new CustomEvent('scraper:admin_unauthorized'));
    } catch (_) {}
  }
  return res;
}
