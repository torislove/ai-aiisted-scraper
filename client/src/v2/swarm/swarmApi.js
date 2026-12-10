import { safeStr } from '../utils/safeTypes';

function baseHeaders(extra = {}) {
  const h = { 'Content-Type': 'application/json', ...extra };
  try {
    const tok = window.localStorage.getItem('scraper_cluster_token');
    if (tok) h['X-Cluster-Token'] = tok;
  } catch (_) {}
  return h;
}

export async function fetchSwarmJson(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: baseHeaders(options.headers || {}),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function normalizeClusterLead(raw = {}) {
  let rj = {};
  if (raw.raw_json && typeof raw.raw_json === 'string') {
    try { rj = JSON.parse(raw.raw_json); } catch (_) { rj = {}; }
  }
  const merged = { ...rj, ...raw };
  const phone = safeStr(merged.phone || merged.mobilePhone);
  const phones = Array.isArray(merged.phones) && merged.phones.length ? merged.phones : (phone ? [phone] : []);
  const zone = safeStr(merged.zone || merged.locality || merged.district);
  const state = safeStr(merged.state);
  const originNode = Number(merged.node_id || merged.origin_node_id || 1);
  const isOob = Boolean(merged.routed_to_true_zone);
  const badges = [`PC #${originNode}`];
  if (isOob) badges.push(`OOB → ${zone || state}`);
  if (merged.email) badges.push('Email');
  if (merged.escalated_7b_resolved) badges.push('7B Verified');

  return {
    ...merged,
    id: safeStr(merged.id || `${merged.name}_${phone}_${zone}`),
    name: safeStr(merged.name || merged.title || 'Unnamed Business'),
    phone,
    mobilePhone: safeStr(merged.mobilePhone || phone),
    landlinePhone: safeStr(merged.landlinePhone),
    phones,
    email: safeStr(merged.email),
    emails: Array.isArray(merged.emails) && merged.emails.length ? merged.emails : (merged.email ? [merged.email] : []),
    website: safeStr(merged.website),
    whatsappLink: safeStr(merged.whatsappLink),
    city: safeStr(merged.district || zone),
    locality: zone,
    zone,
    district: safeStr(merged.district || zone),
    state,
    country: safeStr(merged.country || 'IN'),
    category: safeStr(merged.category || 'Commercial'),
    source: badges.join(' · '),
    sources: Array.isArray(merged.sources) && merged.sources.length ? merged.sources : [safeStr(merged.source_engine || `PC #${originNode}`)],
    origin_node_id: originNode,
    routed_to_true_zone: isOob,
    origin_scan_zone: safeStr(merged.origin_scan_zone),
    quality_score: Number(merged.quality_score || 0),
  };
}

export function subscribeLiveLeads(onLead) {
  let es = null;
  let timer = null;
  let closed = false;

  const connect = () => {
    if (closed) return;
    try {
      es = new EventSource('/api/cluster/live-leads-stream');
      es.onmessage = (ev) => {
        if (!ev?.data) return;
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed && (parsed.name || parsed.title)) {
            onLead(normalizeClusterLead(parsed));
          }
        } catch (_) {}
      };
      es.onerror = () => {
        try { es?.close(); } catch (_) {}
        if (!closed) timer = window.setTimeout(connect, 2500);
      };
    } catch (_) {
      if (!closed) timer = window.setTimeout(connect, 3000);
    }
  };

  connect();
  return () => {
    closed = true;
    if (timer) window.clearTimeout(timer);
    try { es?.close(); } catch (_) {}
  };
}
