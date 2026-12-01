// Shared constants + pure helpers for the single-screen admin console.

export const MARKETS = [
  { code: 'IN', name: 'India', flag: '🇮🇳', currency: 'INR', dial: '+91' },
  { code: 'US', name: 'United States', flag: '🇺🇸', currency: 'USD', dial: '+1' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', currency: 'GBP', dial: '+44' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺', currency: 'AUD', dial: '+61' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪', currency: 'AED', dial: '+971' }
];

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', kicker: 'Fleet pulse', desc: 'Live health, volume and intake at a glance.' },
  { id: 'leads', label: 'Live leads', kicker: 'Incoming records', desc: 'Every lead arriving from Client and Master sweeps.' },
  { id: 'markets', label: 'Markets', kicker: '5 sovereign markets', desc: 'Country-level volume, coverage and access.' },
  { id: 'clients', label: 'Clients', kicker: 'Accounts & access', desc: 'Provision operators, plans and reset codes.' },
  { id: 'vault', label: 'Data vault', kicker: 'Permanent retention', desc: 'Folders retained even after a client deletes them.' },
  { id: 'popups', label: 'Popups & Push', kicker: 'Live campaigns', desc: 'Scheduled popups, offers and immediate SSE broadcasts.' },
  { id: 'pricing', label: 'Pricing & Offers', kicker: 'Plans & promos', desc: '5-market plan pricing, flash discounts and extension lane caps.' },
  { id: 'extensions', label: 'Extensions & API', kicker: 'Stores & keys', desc: 'Edge/Firefox store links, API inquiries and developer keys.' }
];

export const PLAN_OPTIONS = [
  { id: 'starter', label: 'Starter' },
  { id: 'professional', label: 'Professional' },
  { id: 'enterprise', label: 'Enterprise' }
];

export function marketFor(code) {
  const key = String(code || '').toUpperCase();
  return MARKETS.find((m) => m.code === key) || { code: key || '—', name: key || 'Unknown', flag: '🌐', currency: 'USD', dial: '' };
}

export function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

export function formatCompact(value) {
  const n = Number(value) || 0;
  if (n >= 1000000) return (n / 1000000).toFixed(n >= 10000000 ? 0 : 1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'K';
  return String(Math.round(n));
}

export function percent(part, whole) {
  const p = Number(part) || 0;
  const w = Number(whole) || 0;
  return w > 0 ? Math.min(100, Math.round((p / w) * 100)) : 0;
}

export function timeAgo(input, now = Date.now()) {
  const ts = typeof input === 'number' ? input : new Date(input || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const diff = Math.max(0, now - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + 'm ago';
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr + 'h ago';
  const day = Math.floor(hr / 24);
  if (day < 30) return day + 'd ago';
  return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

export function formatClock(input) {
  const ts = typeof input === 'number' ? input : new Date(input || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(input) {
  const ts = typeof input === 'number' ? input : new Date(input || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatUptime(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return d + 'd ' + h + 'h';
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

export function initials(name, email) {
  const base = String(name || email || 'A').trim();
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function leadTime(lead) {
  return lead?.scrapedAt || lead?.createdAt || lead?.timestamp || 0;
}

/** Real distribution of the recent records — no synthetic history. */
export function buildIntakeSeries(leads, buckets = 14) {
  const rows = Array.isArray(leads) ? leads : [];
  const stamps = rows.map(leadTime).map((x) => new Date(x).getTime()).filter((n) => Number.isFinite(n) && n > 0);
  const now = Date.now();
  if (!stamps.length) {
    return { points: Array.from({ length: buckets }, () => 0), start: now, end: now, max: 0, total: 0 };
  }
  const end = Math.max(now, Math.max(...stamps));
  const start = Math.min(...stamps);
  const span = Math.max(60 * 1000, end - start);
  const step = span / buckets;
  const points = Array.from({ length: buckets }, () => 0);
  for (const ts of stamps) {
    const idx = Math.min(buckets - 1, Math.max(0, Math.floor((ts - start) / step)));
    points[idx] += 1;
  }
  return { points, start, end, max: Math.max(1, ...points), total: stamps.length };
}

export function downloadCsv(filename, rows) {
  if (!rows?.length) return false;
  const keys = Object.keys(rows[0]);
  const escape = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [keys.map(escape).join(','), ...rows.map((row) => keys.map((k) => escape(row[k])).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export function marketRows(countries) {
  if (!Array.isArray(countries) || !countries.length) {
    return MARKETS.map((m) => ({ ...m, enabled: false, leadsCount: 0, mobileRate: 0, sessionCount: 0, engines: [] }));
  }
  return countries
    .filter((c) => MARKETS.some((m) => m.code === c.code) || c.isPrimary)
    .map((c) => {
      const meta = marketFor(c.code);
      return { ...meta, ...c, name: c.name || meta.name, flag: c.flag || meta.flag };
    })
    .sort((a, b) => MARKETS.findIndex((m) => m.code === a.code) - MARKETS.findIndex((m) => m.code === b.code));
}
