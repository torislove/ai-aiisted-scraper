const DEVICE_ID_STORAGE_KEY = 'lh_device_id';
const SYSTEM_SIG_STORAGE_KEY = 'lh_system_sig';

function fnv1aHex(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function computeCanvasTrait() {
  try {
    if (typeof document === 'undefined') return 'no-doc';
    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'no-ctx';
    ctx.textBaseline = 'top';
    ctx.font = '14px Arial, sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.fillText('scraper.co.in-device', 2, 2);
    return fnv1aHex(canvas.toDataURL());
  } catch (_) {
    return 'no-canvas';
  }
}

export function getOrCreateDeviceId() {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 12) return existing;
    const raw = (window.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).slice(0, 64);
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, raw);
    return raw;
  } catch (_) {
    return '';
  }
}

export function getSystemSignature() {
  if (typeof window === 'undefined') return '';
  try {
    const cached = window.sessionStorage.getItem(SYSTEM_SIG_STORAGE_KEY);
    if (cached && cached.length >= 12) return cached;
    const nav = window.navigator || {};
    const scr = window.screen || {};
    const tz = Intl.DateTimeFormat?.().resolvedOptions?.().timeZone || '';
    const rawTraits = [
      nav.platform || '',
      String(nav.hardwareConcurrency || ''),
      String(nav.deviceMemory || ''),
      `${scr.width || 0}x${scr.height || 0}x${scr.colorDepth || 0}`,
      String(window.devicePixelRatio || 1),
      tz,
      (nav.languages || [nav.language || '']).join(','),
      computeCanvasTrait()
    ].join('|');
    const sig = `sys_${fnv1aHex(rawTraits)}_${fnv1aHex(rawTraits.split('').reverse().join(''))}`;
    window.sessionStorage.setItem(SYSTEM_SIG_STORAGE_KEY, sig);
    return sig;
  } catch (_) {
    return '';
  }
}

export function getDeviceHeaders() {
  const deviceId = getOrCreateDeviceId();
  const systemSig = getSystemSignature();
  const headers = {};
  if (deviceId) headers['x-device-id'] = deviceId;
  if (systemSig) headers['x-system-sig'] = systemSig;
  return headers;
}
