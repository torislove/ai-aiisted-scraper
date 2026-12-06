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
const pinAttempts = new Map(); // `${ip}:${token}` -> { fails, lockedUntil }
const EXPORT_SIGN_SECRET = process.env.SHARE_HMAC_SECRET || process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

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
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(raw, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasscode(expectedHash, provided) {
  if (!expectedHash) return true;
  const provRaw = String(provided || '').trim();
  if (!provRaw) return false;
  if (String(expectedHash).startsWith('scrypt:')) {
    const [, salt, hex] = String(expectedHash).split(':');
    if (!salt || !hex) return false;
    const derived = crypto.scryptSync(provRaw, salt, 32).toString('hex');
    if (derived.length !== hex.length) return false;
    return crypto.timingSafeEqual(Buffer.from(hex), Buffer.from(derived));
  }
  const legacy = crypto.createHash('sha256').update(`share-pin:${provRaw}`).digest('hex');
  if (!legacy || legacy.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expectedHash), Buffer.from(legacy));
}

function createExportToken(shareToken = '', ttlSec = 900) {
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Number(ttlSec) || 900);
  const payload = `${String(shareToken)}:${exp}`;
  const sig = crypto.createHmac('sha256', EXPORT_SIGN_SECRET).update(payload).digest('base64url');
  return `${exp}.${sig}`;
}

function verifyExportToken(shareToken = '', token = '') {
  const clean = String(token || '').trim();
  const dot = clean.indexOf('.');
  if (dot <= 0) return false;
  const expStr = clean.slice(0, dot);
  const sig = clean.slice(dot + 1);
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) return false;
  const expected = crypto.createHmac('sha256', EXPORT_SIGN_SECRET).update(`${String(shareToken)}:${expStr}`).digest('base64url');
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function checkPasscodeRateLimit(ip = 'local', shareToken = '') {
  const key = `${ip}:${shareToken}`;
  const entry = pinAttempts.get(key);
  if (entry && entry.lockedUntil && Date.now() < entry.lockedUntil) {
    const mins = Math.max(1, Math.ceil((entry.lockedUntil - Date.now()) / 60000));
    return { allowed: false, waitMinutes: mins };
  }
  return { allowed: true };
}

function recordPasscodeAttempt(ip = 'local', shareToken = '', ok = false) {
  const key = `${ip}:${shareToken}`;
  if (ok) {
    pinAttempts.delete(key);
    return;
  }
  const prev = pinAttempts.get(key) || { fails: 0, lockedUntil: 0 };
  prev.fails += 1;
  if (prev.fails >= 5) {
    prev.lockedUntil = Date.now() + 15 * 60 * 1000;
  }
  pinAttempts.set(key, prev);
  if (pinAttempts.size > 2000) pinAttempts.clear();
}

function neutralizeCsvFormula(val = '') {
  const s = String(val ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function safeCsvExport(csvText = '') {
  return String(csvText || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|,)"?([=+\-@])/g, '$1"\'$2'))
    .join('\r\n');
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
    platform: 'Scraper',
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
  maxViews = 0,
  maxDownloads = 0,
  passcode = '',
  recipientEmails = [],
  fallbackOrigin = '',
  store,
  folderStore
}) {
  const leads = resolveLeadsForShareInput({ folderId, sessionId, leadIds, leads: rawLeads, store, folderStore });
  if (leads.length === 0) {
    throw new Error('No leads found to share. Run a sweep or select leads/folder first.');
  }
  const invites = [...new Set((Array.isArray(recipientEmails) ? recipientEmails : [])
    .map((email) => String(email || '').trim().toLowerCase()).filter(Boolean))];
  if (!invites.length || invites.length > 100 || invites.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error('Enter 1 to 100 valid invited account email addresses.');
  }
  const cleanDomain = customDomain ? normalizeOriginUrl(customDomain) : getShareDomain(ownerUserId);
  if (customDomain && !cleanDomain) {
    throw new Error('Invalid custom share domain.');
  }
  const hasPasscode = Boolean(String(passcode || '').trim());
  const isPublicListed = false;
  const token = crypto.randomBytes(12).toString('base64url');
  const assignedSlug = (isPublicListed || String(slug || '').trim())
    ? reserveUniqueSlug(slug, title, query || leads[0]?.query, city || leads[0]?.city, country || leads[0]?.country)
    : '';
  const now = Date.now();
  const expHours = Math.max(0, Number(expiresInHours) || 0);
  const record = {
    token,
    slug: assignedSlug,
    ownerUserId: String(ownerUserId || 'default'),
    recipientEmails: invites,
    title: String(title || `${query || 'Scraped Leads'} in ${city || country}`).trim(),
    query: String(query || leads[0]?.query || '').trim(),
    city: String(city || leads[0]?.city || '').trim(),
    country: String(country || leads[0]?.country || 'IN').toUpperCase(),
    folderId: String(folderId || ''),
    sessionId: String(sessionId || ''),
    customDomain: cleanDomain || '',
    publishToDirectory: isPublicListed,
    publisherName: String(publisherName || '').slice(0, 80).trim(),
    publisherNote: String(publisherNote || '').slice(0, 180).trim(),
    leadIds: leads.map((l) => l.id).filter(Boolean),
    snapshotLeads: leads.slice(0, 5000).map(sanitizeSharedLead),
    leadCount: leads.length,
    phoneCount: leads.filter((l) => l.phone || l.mobilePhone || l.landlinePhone).length,
    allowCsv: allowCsv !== false,
    allowVcf: allowVcf !== false,
    hasPasscode,
    passcodeHash: hashPasscode(passcode),
    expiresAt: expHours > 0 ? now + expHours * 3600_000 : 0,
    maxViews: Math.max(0, Number(maxViews) || 0),
    maxDownloads: Math.max(0, Number(maxDownloads) || 0),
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
    recipientEmails: Array.isArray(record.recipientEmails) ? record.recipientEmails : [],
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
  return [];
}

function resolvePublicShare(tokenOrSlug, { passcode = '', exportToken = '', clientIp = 'local', isDownload = false, viewerUserId = '', viewerEmail = '', isAdmin = false, store, folderStore } = {}) {
  const record = findRecordByTokenOrSlug(tokenOrSlug);
  if (!record || record.revoked) {
    return { ok: false, statusCode: 404, error: 'Share link not found or has been revoked.' };
  }
  if (record.expiresAt && Date.now() > record.expiresAt) {
    return { ok: false, statusCode: 410, error: 'This share link has expired.' };
  }
  const viewerId = String(viewerUserId || '');
  const ownerAccess = viewerId && (isAdmin || viewerId === String(record.ownerUserId || ''));
  const email = String(viewerEmail || '').trim().toLowerCase();
  const invitedAccess = email && Array.isArray(record.recipientEmails)
    && record.recipientEmails.some((item) => String(item).trim().toLowerCase() === email);
  if (!ownerAccess && !invitedAccess) {
    return { ok: false, statusCode: viewerId ? 403 : 401, error: viewerId
      ? 'This page is available only to the owner and invited account emails.'
      : 'Sign in with an invited Scraper account to view this page.' };
  }
  if (!isDownload && record.maxViews > 0 && Number(record.viewCount || 0) >= record.maxViews) {
    return { ok: false, statusCode: 410, error: 'This share link has reached its maximum view limit.' };
  }
  if (isDownload && record.maxDownloads > 0 && Number(record.downloadCount || 0) >= record.maxDownloads) {
    return { ok: false, statusCode: 410, error: 'This share link has reached its maximum download limit.' };
  }
  if (record.passcodeHash) {
    const validEt = isDownload && exportToken && verifyExportToken(record.token, exportToken);
    if (!validEt) {
      const rate = checkPasscodeRateLimit(clientIp, record.token);
      if (!rate.allowed) {
        return {
          ok: false,
          statusCode: 429,
          requiresPasscode: true,
          error: `Too many incorrect passcode attempts. Try again in ${rate.waitMinutes} minute(s).`
        };
      }
      const match = verifyPasscode(record.passcodeHash, passcode);
      if (passcode) recordPasscodeAttempt(clientIp, record.token, match);
      if (!match) {
        return { ok: false, statusCode: 401, requiresPasscode: true, error: passcode ? 'Incorrect passcode.' : 'Passcode required to view shared leads.' };
      }
    }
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
  createExportToken,
  verifyExportToken,
  neutralizeCsvFormula,
  safeCsvExport,
  buildVcfFromLeads,
  normalizeOriginUrl,
  sanitizeSlug
};
