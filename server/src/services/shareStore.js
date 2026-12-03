'use strict';

/**
 * server/src/services/shareStore.js
 * Persistent Custom-Domain Branded Contact & CSV Sharing Service.
 * Allows workspaces to bind their own domain (or host fallback), generate expiring /
 * passcode-optional share links for any folder, session, or selected leads, and serve
 * UTF-8 BOM CSV, multi-contact vCard (.vcf), or JSON feeds publicly by token.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SANDBOX_SLUG = String(process.env.SANDBOX_USER_ID || '').replace(/[^a-zA-Z0-9_-]/g, '');
const DB_DIR = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, SANDBOX_SLUG || 'default', 'db')
  : path.resolve(__dirname, '../../db');
const SHARES_FILE = path.join(DB_DIR, 'shares.json');
const DOMAINS_FILE = path.join(DB_DIR, 'share_domains.json');

const PUBLIC_CONTACTS_ORIGIN = 'https://contacts.scraper.co.in';
const RESERVED_SLUGS = new Set([
  's', 'l', 'c', 'contacts', 'command', 'folders', 'share', 'crm', 'api-docs',
  'pricing', 'extensions', 'why-us', 'open-csv', 'login', 'signup', 'forgot-password',
  'logout', 'admin', 'terms', 'privacy', 'directory', 'categories', 'leads', 'api'
]);

const sharesMap = new Map();
const domainsMap = new Map();

function ensureDir() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
}

function writeAtomic(filePath, data) {
  ensureDir();
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function hydrate() {
  try {
    if (fs.existsSync(SHARES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHARES_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.token) sharesMap.set(item.token, item);
        }
      }
    }
  } catch (_) {}
  try {
    if (fs.existsSync(DOMAINS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DOMAINS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === 'string') domainsMap.set(k, v);
        }
      }
    }
  } catch (_) {}
}

function persistShares() {
  try {
    writeAtomic(SHARES_FILE, Array.from(sharesMap.values()));
  } catch (_) {}
}

function persistDomains() {
  try {
    writeAtomic(DOMAINS_FILE, Object.fromEntries(domainsMap.entries()));
  } catch (_) {}
}

hydrate();

function normalizeOriginUrl(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return '';
  const candidate = /^https?:\/\//i.test(txt) ? txt : `https://${txt}`;
  try {
    const u = new URL(candidate);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    if (!u.hostname || !u.hostname.includes('.') && u.hostname !== 'localhost') return '';
    return `${u.protocol}//${u.host}`;
  } catch (_) {
    return '';
  }
}

function setShareDomain(ownerUserId = 'default', rawDomain = '') {
  const uid = String(ownerUserId || 'default');
  const cleaned = String(rawDomain || '').trim();
  if (!cleaned) {
    domainsMap.delete(uid);
    persistDomains();
    return { ok: true, ownerUserId: uid, customDomain: '' };
  }
  const normalized = normalizeOriginUrl(cleaned);
  if (!normalized) {
    throw new Error('Enter a valid domain such as leads.yourdomain.com or https://leads.yourdomain.com');
  }
  domainsMap.set(uid, normalized);
  persistDomains();
  return { ok: true, ownerUserId: uid, customDomain: normalized };
}

function getShareDomain(ownerUserId = 'default') {
  return domainsMap.get(String(ownerUserId || 'default')) || '';
}

function hashPasscode(code) {
  const raw = String(code || '').trim();
  if (!raw) return '';
  return crypto.createHash('sha256').update(`share-pin:${raw}`).digest('hex');
}

function verifyPasscode(expectedHash, provided) {
  if (!expectedHash) return true;
  const prov = hashPasscode(provided);
  if (!prov || prov.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(prov));
}

function sanitizeSlug(raw = '') {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 72);
}

function findRecordByTokenOrSlug(tokenOrSlug = '') {
  const clean = String(tokenOrSlug || '').trim();
  if (!clean) return null;
  if (sharesMap.has(clean)) return sharesMap.get(clean);
  const lowSlug = sanitizeSlug(clean);
  if (!lowSlug) return null;
  for (const s of sharesMap.values()) {
    if (s?.slug && s.slug === lowSlug && !s.revoked) return s;
  }
  return null;
}

function reserveUniqueSlug(requestedSlug = '', title = '', query = '', city = '', country = '') {
  let base = sanitizeSlug(requestedSlug)
    || sanitizeSlug([query, city, country].filter(Boolean).join('-'))
    || sanitizeSlug(title)
    || `contacts-${crypto.randomBytes(3).toString('hex')}`;
  if (RESERVED_SLUGS.has(base)) base = `${base}-list`;
  let candidate = base;
  let seq = 2;
  const taken = new Set();
  for (const s of sharesMap.values()) {
    if (s?.slug && !s.revoked) taken.add(s.slug);
  }
  while (taken.has(candidate) || RESERVED_SLUGS.has(candidate)) {
    candidate = `${base.slice(0, 64)}-${seq}`;
    seq += 1;
  }
  return candidate;
}

function buildShareUrls(share, fallbackOrigin = '') {
  const defaultProdOrigin = normalizeOriginUrl(process.env.SHARE_DEFAULT_ORIGIN) || (process.env.NODE_ENV === 'production' ? PUBLIC_CONTACTS_ORIGIN : '');
  const base = normalizeOriginUrl(share.customDomain || getShareDomain(share.ownerUserId) || defaultProdOrigin || fallbackOrigin) || PUBLIC_CONTACTS_ORIGIN;
  const contactsHost = normalizeOriginUrl(share.customDomain || getShareDomain(share.ownerUserId) || PUBLIC_CONTACTS_ORIGIN) || PUBLIC_CONTACTS_ORIGIN;
  const enc = encodeURIComponent(share.token);
  const slugSeg = share.slug ? `/l/${encodeURIComponent(share.slug)}` : `/s/${enc}`;
  const pathUrl = `${base}${slugSeg}`;
  return {
    origin: base,
    slug: share.slug || '',
    localPath: slugSeg,
    shareUrl: `${base}/s/${enc}`,
    webpageUrl: pathUrl,
    contactsUrl: `${contactsHost}${slugSeg}`,
    googleSheetsUrl: `${base}/s/${enc}?auto=sheets`,
    csvUrl: `${base}/api/public/shares/${enc}/export?format=csv`,
    vcfUrl: `${base}/api/public/shares/${enc}/export?format=vcf`,
    jsonUrl: `${base}/api/public/shares/${enc}/export?format=json`,
    platform: 'Scraper.co.in',
    platformUrl: 'https://scraper.co.in'
  };
}

function resolveLeadsForShareInput({ folderId, sessionId, leadIds, leads, store, folderStore }) {
  if (Array.isArray(leads) && leads.length > 0) {
    return leads;
  }
  if (Array.isArray(leadIds) && leadIds.length > 0 && store) {
    const all = store.getAllVendors();
    const idSet = new Set(leadIds.map((x) => String(x)));
    return all.filter((l) => idSet.has(String(l.id || '')));
  }
  if (folderId && folderStore) {
    const detail = folderStore.getFolderDetail(folderId);
    if (detail?.leads?.length) return detail.leads;
  }
  if (sessionId && store) {
    const leads = store.getVendorsBySession(sessionId);
    if (leads?.length) return leads;
  }
  return [];
}

function sanitizeSharedLead(l) {
  return {
    id: l.id || '',
    name: l.name || l.title || 'Business',
    category: l.category || '',
    subcategory: l.matchedSubcategory || l.subcategory || '',
    zone: l.zone || l.searchZone || '',
    locality: l.locality || l.area || '',
    district: l.district || '',
    city: l.city || '',
    state: l.state || '',
    pincode: l.pincode || l.postalCode || '',
    country: l.country || 'IN',
    phone: l.phone || l.mobilePhone || l.landlinePhone || '',
    mobilePhone: l.mobilePhone || '',
    landlinePhone: l.landlinePhone || '',
    whatsappLink: l.whatsappLink || '',
    email: l.email || (Array.isArray(l.emails) && l.emails[0]) || '',
    website: l.website || '',
    address: l.address || '',
    rating: l.rating ?? null,
    reviewsCount: l.reviewsCount ?? null,
    mapsLink: l.mapsLink || l.googleMapsUrl || '',
    source: l.source || ''
  };
}

function buildVcfFromLeads(leads = []) {
  const cards = [];
  for (const l of leads) {
    const name = String(l.name || 'Business Contact').replace(/[\r\n;]/g, ' ').trim();
    const tel = String(l.mobilePhone || l.phone || l.landlinePhone || '').trim();
    if (!name && !tel) continue;
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${name}`, `ORG:${name}`];
    if (l.mobilePhone) lines.push(`TEL;TYPE=CELL:${String(l.mobilePhone).replace(/[^\d+]/g, '')}`);
    if (l.landlinePhone || (l.phone && l.phone !== l.mobilePhone)) {
      lines.push(`TEL;TYPE=WORK:${String(l.landlinePhone || l.phone).replace(/[^\d+]/g, '')}`);
    }
    if (l.email) lines.push(`EMAIL;TYPE=WORK:${String(l.email).trim()}`);
    if (l.website) lines.push(`URL:${String(l.website).trim()}`);
    if (l.address || l.city) {
      const addrClean = String(l.address || l.city).replace(/[\r\n;]/g, ', ');
      lines.push(`ADR;TYPE=WORK:;;${addrClean};${l.city || ''};${l.state || ''};${l.pincode || ''};${l.country || ''}`);
    }
    lines.push('END:VCARD');
    cards.push(lines.join('\r\n'));
  }
  return cards.join('\r\n');
}

function createShare({
  ownerUserId = 'default',
  title = '',
  query = '',
  city = '',
  country = 'IN',
  folderId = '',
  sessionId = '',
  leadIds = [],
  leads: rawLeads = [],
  customDomain = '',
  slug = '',
  publishToDirectory = false,
  publisherName = '',
  publisherNote = '',
  allowCsv = true,
  allowVcf = true,
  expiresInHours = 0,
  passcode = '',
  fallbackOrigin = '',
  store,
  folderStore
}) {
  const leads = resolveLeadsForShareInput({ folderId, sessionId, leadIds, leads: rawLeads, store, folderStore });
  if (leads.length === 0) {
    throw new Error('No leads found to share. Run a sweep or select leads/folder first.');
  }
  const cleanDomain = customDomain ? normalizeOriginUrl(customDomain) : getShareDomain(ownerUserId);
  if (customDomain && !cleanDomain) {
    throw new Error('Invalid custom share domain.');
  }
  const token = crypto.randomBytes(12).toString('base64url');
  const assignedSlug = reserveUniqueSlug(slug, title, query || leads[0]?.query, city || leads[0]?.city, country || leads[0]?.country);
  const now = Date.now();
  const expHours = Math.max(0, Number(expiresInHours) || 0);
  const record = {
    token,
    slug: assignedSlug,
    ownerUserId: String(ownerUserId || 'default'),
    title: String(title || `${query || 'Scraped Leads'} in ${city || country}`).trim(),
    query: String(query || leads[0]?.query || '').trim(),
    city: String(city || leads[0]?.city || '').trim(),
    country: String(country || leads[0]?.country || 'IN').toUpperCase(),
    folderId: String(folderId || ''),
    sessionId: String(sessionId || ''),
    customDomain: cleanDomain || '',
    publishToDirectory: Boolean(publishToDirectory) && !String(passcode || '').trim(),
    publisherName: String(publisherName || '').slice(0, 80).trim(),
    publisherNote: String(publisherNote || '').slice(0, 180).trim(),
    leadIds: leads.map((l) => l.id).filter(Boolean),
    snapshotLeads: leads.slice(0, 5000).map(sanitizeSharedLead),
    leadCount: leads.length,
    phoneCount: leads.filter((l) => l.phone || l.mobilePhone || l.landlinePhone).length,
    allowCsv: allowCsv !== false,
    allowVcf: allowVcf !== false,
    hasPasscode: Boolean(String(passcode || '').trim()),
    passcodeHash: hashPasscode(passcode),
    expiresAt: expHours > 0 ? now + expHours * 3600_000 : 0,
    createdAt: now,
    viewCount: 0,
    downloadCount: 0,
    revoked: false
  };
  sharesMap.set(token, record);
  persistShares();
  return formatShareSummary(record, fallbackOrigin);
}

function formatShareSummary(record, fallbackOrigin = '') {
  const urls = buildShareUrls(record, fallbackOrigin);
  return {
    token: record.token,
    title: record.title,
    query: record.query,
    city: record.city,
    country: record.country,
    folderId: record.folderId,
    sessionId: record.sessionId,
    customDomain: record.customDomain || getShareDomain(record.ownerUserId) || '',
    publishToDirectory: Boolean(record.publishToDirectory),
    publisherName: record.publisherName || '',
    publisherNote: record.publisherNote || '',
    leadCount: record.leadCount,
    phoneCount: record.phoneCount,
    allowCsv: record.allowCsv,
    allowVcf: record.allowVcf,
    hasPasscode: Boolean(record.hasPasscode),
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    viewCount: record.viewCount || 0,
    downloadCount: record.downloadCount || 0,
    revoked: Boolean(record.revoked),
    ...urls
  };
}

function listShares(ownerUserId = 'default', isAdmin = false, fallbackOrigin = '') {
  const uid = String(ownerUserId || 'default');
  return Array.from(sharesMap.values())
    .filter((s) => isAdmin || String(s.ownerUserId || 'default') === uid)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .map((s) => formatShareSummary(s, fallbackOrigin));
}

function listPublicDirectory({ q = '', limit = 100, fallbackOrigin = '' } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  const now = Date.now();
  const maxItems = Math.max(1, Math.min(200, Number(limit) || 100));
  return Array.from(sharesMap.values())
    .filter((s) => {
      if (!s || s.revoked || !s.publishToDirectory || s.hasPasscode) return false;
      if (s.expiresAt && now > s.expiresAt) return false;
      if (!needle) return true;
      return `${s.title || ''} ${s.query || ''} ${s.city || ''} ${s.slug || ''} ${s.publisherName || ''}`.toLowerCase().includes(needle);
    })
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, maxItems)
    .map((s) => formatShareSummary(s, fallbackOrigin));
}

function resolvePublicShare(tokenOrSlug, { passcode = '', store, folderStore } = {}) {
  const record = findRecordByTokenOrSlug(tokenOrSlug);
  if (!record || record.revoked) {
    return { ok: false, statusCode: 404, error: 'Share link not found or has been revoked.' };
  }
  if (record.expiresAt && Date.now() > record.expiresAt) {
    return { ok: false, statusCode: 410, error: 'This share link has expired.' };
  }
  if (record.passcodeHash && !verifyPasscode(record.passcodeHash, passcode)) {
    return { ok: false, statusCode: 401, requiresPasscode: true, error: 'Passcode required to view shared leads.' };
  }
  let leads = [];
  if (record.folderId && folderStore) {
    const detail = folderStore.getFolderDetail(record.folderId);
    if (detail?.leads?.length) leads = detail.leads.map(sanitizeSharedLead);
  }
  if (leads.length === 0 && record.sessionId && store) {
    const live = store.getVendorsBySession(record.sessionId);
    if (live?.length) leads = live.map(sanitizeSharedLead);
  }
  if (leads.length === 0) {
    leads = Array.isArray(record.snapshotLeads) ? record.snapshotLeads : [];
  }
  return { ok: true, record, leads };
}

function recordShareHit(tokenOrSlug, kind = 'view') {
  const record = findRecordByTokenOrSlug(tokenOrSlug);
  if (!record) return;
  if (kind === 'download') record.downloadCount = (record.downloadCount || 0) + 1;
  else record.viewCount = (record.viewCount || 0) + 1;
  persistShares();
}

function revokeShare(token, ownerUserId = 'default', isAdmin = false) {
  const cleanTok = String(token || '').trim();
  const record = sharesMap.get(cleanTok);
  if (!record) return { ok: false, statusCode: 404, error: 'Share link not found.' };
  if (!isAdmin && String(record.ownerUserId || 'default') !== String(ownerUserId || 'default')) {
    return { ok: false, statusCode: 403, error: 'This share link belongs to another workspace.' };
  }
  record.revoked = true;
  persistShares();
  return { ok: true, token: cleanTok, revoked: true };
}

module.exports = {
  PUBLIC_CONTACTS_ORIGIN,
  getShareDomain,
  setShareDomain,
  createShare,
  listShares,
  listPublicDirectory,
  resolvePublicShare,
  recordShareHit,
  revokeShare,
  buildVcfFromLeads,
  normalizeOriginUrl,
  sanitizeSlug
};
