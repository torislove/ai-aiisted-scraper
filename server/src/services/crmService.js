'use strict';

/**
 * server/src/services/crmService.js
 * Universal CRM & Webhook Integration Engine:
 *   HubSpot, Salesforce, Zoho CRM, Pipedrive, Freshsales, LeadSquared,
 *   Google Sheets Web App, Zapier/Make/n8n, and HMAC-SHA256 Custom Webhook.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SANDBOX_SLUG = String(process.env.SANDBOX_USER_ID || '').replace(/[^a-zA-Z0-9_-]/g, '');
const DB_DIR = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT, SANDBOX_SLUG || 'default', 'db')
  : path.resolve(__dirname, '../../db');
const CONNECTIONS_FILE = path.join(DB_DIR, 'crm_connections.json');
const LOGS_FILE = path.join(DB_DIR, 'crm_logs.json');

const CRM_CONNECTORS = [
  {
    id: 'hubspot',
    name: 'HubSpot CRM',
    category: 'CRM',
    authType: 'bearer',
    defaultEndpoint: 'https://api.hubapi.com/crm/v3/objects/contacts/batch/create',
    requiredFields: ['apiKey'],
    docsHint: 'Paste a HubSpot Private App Token with crm.objects.contacts.write scope.',
    defaultMap: { company: 'name', phone: 'phone', mobilephone: 'mobilePhone', email: 'email', website: 'website', city: 'city', state: 'state', address: 'address' }
  },
  {
    id: 'salesforce',
    name: 'Salesforce',
    category: 'CRM',
    authType: 'bearer',
    defaultEndpoint: 'https://your-instance.my.salesforce.com/services/data/v59.0/sobjects/Lead',
    requiredFields: ['endpointUrl', 'apiKey'],
    docsHint: 'Enter your Salesforce Instance Lead endpoint and OAuth Bearer access token.',
    defaultMap: { LastName: 'name', Company: 'name', Phone: 'phone', Email: 'email', Website: 'website', City: 'city', State: 'state', Country: 'country', LeadSource: 'source' }
  },
  {
    id: 'zoho',
    name: 'Zoho CRM',
    category: 'CRM',
    authType: 'zoho_oauth',
    defaultEndpoint: 'https://www.zohoapis.in/crm/v2/Leads',
    requiredFields: ['endpointUrl', 'apiKey'],
    docsHint: 'Supports zohoapis.in, zohoapis.com, or zohoapis.eu Leads API with OAuth token.',
    defaultMap: { Last_Name: 'name', Company: 'name', Phone: 'phone', Mobile: 'mobilePhone', Email: 'email', Website: 'website', City: 'city', State: 'state', Lead_Source: 'source' }
  },
  {
    id: 'pipedrive',
    name: 'Pipedrive',
    category: 'CRM',
    authType: 'query_token',
    defaultEndpoint: 'https://api.pipedrive.com/v1/persons',
    requiredFields: ['apiKey'],
    docsHint: 'Paste your Pipedrive personal API token to sync Persons/Leads directly.',
    defaultMap: { name: 'name', phone: 'phone', email: 'email', org_name: 'name', city: 'city', category: 'category' }
  },
  {
    id: 'freshsales',
    name: 'Freshsales',
    category: 'CRM',
    authType: 'fresh_token',
    defaultEndpoint: 'https://your-org.freshsales.io/api/contacts',
    requiredFields: ['endpointUrl', 'apiKey'],
    docsHint: 'Provide your Freshsales domain /api/contacts URL and API token.',
    defaultMap: { last_name: 'name', mobile_number: 'mobilePhone', work_number: 'phone', email: 'email', city: 'city', address: 'address' }
  },
  {
    id: 'leadsquared',
    name: 'LeadSquared',
    category: 'CRM',
    authType: 'lsq_keys',
    defaultEndpoint: 'https://api-in21.leadsquared.com/v2/LeadManagement.svc/Lead.Capture',
    requiredFields: ['endpointUrl', 'apiKey', 'apiSecret'],
    docsHint: 'Enter LeadSquared regional host, AccessKey (API Key), and SecretKey.',
    defaultMap: { FirstName: 'name', Phone: 'phone', Mobile: 'mobilePhone', EmailAddress: 'email', mx_City: 'city', mx_Street1: 'address', Source: 'source' }
  },
  {
    id: 'google_sheets',
    name: 'Google Sheets Webhook',
    category: 'Spreadsheet',
    authType: 'webhook',
    defaultEndpoint: 'https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec',
    requiredFields: ['endpointUrl'],
    docsHint: 'Deploy a Google Apps Script Web App URL accepting POST JSON batches.',
    defaultMap: { name: 'name', category: 'category', phone: 'phone', mobile: 'mobilePhone', email: 'email', website: 'website', zone: 'zone', city: 'city', country: 'country' }
  },
  {
    id: 'automation',
    name: 'Zapier / Make / n8n',
    category: 'Automation',
    authType: 'webhook',
    defaultEndpoint: 'https://hooks.zapier.com/hooks/catch/...',
    requiredFields: ['endpointUrl'],
    docsHint: 'Connect any Zapier Catch Hook, Make Custom Webhook, or n8n Webhook trigger.',
    defaultMap: { name: 'name', phone: 'phone', mobilePhone: 'mobilePhone', whatsappLink: 'whatsappLink', email: 'email', website: 'website', address: 'address', zone: 'zone', district: 'district', city: 'city', country: 'country' }
  },
  {
    id: 'custom_webhook',
    name: 'Custom CRM / REST API',
    category: 'Universal',
    authType: 'hmac',
    defaultEndpoint: '',
    requiredFields: ['endpointUrl'],
    docsHint: 'Push HMAC-SHA256 signed JSON (X-Scraper-Signature) to any custom CRM or ERP endpoint.',
    defaultMap: { id: 'id', name: 'name', category: 'category', phone: 'phone', mobilePhone: 'mobilePhone', email: 'email', website: 'website', address: 'address', zone: 'zone', district: 'district', city: 'city', country: 'country', source: 'source' }
  }
];

const CONNECTIONS = new Map();
const LOGS = [];

function ensureDir() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
}

function hydrate() {
  try {
    if (fs.existsSync(CONNECTIONS_FILE)) {
      const arr = JSON.parse(fs.readFileSync(CONNECTIONS_FILE, 'utf8'));
      if (Array.isArray(arr)) for (const c of arr) if (c?.id) CONNECTIONS.set(c.id, c);
    }
  } catch (_) {}
  try {
    if (fs.existsSync(LOGS_FILE)) {
      const arr = JSON.parse(fs.readFileSync(LOGS_FILE, 'utf8'));
      if (Array.isArray(arr)) LOGS.push(...arr.slice(0, 200));
    }
  } catch (_) {}
}

function persistConnections() {
  try {
    ensureDir();
    const tmp = `${CONNECTIONS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(CONNECTIONS.values()), null, 2), 'utf8');
    fs.renameSync(tmp, CONNECTIONS_FILE);
  } catch (_) {}
}

function persistLogs() {
  try {
    ensureDir();
    const tmp = `${LOGS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(LOGS.slice(0, 200), null, 2), 'utf8');
    fs.renameSync(tmp, LOGS_FILE);
  } catch (_) {}
}

hydrate();

function validateOutboundEndpoint(rawUrl) {
  const txt = String(rawUrl || '').trim();
  if (!txt) throw new Error('Endpoint URL is required.');
  let u;
  try {
    u = new URL(txt);
  } catch (_) {
    throw new Error('Invalid CRM endpoint URL.');
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error('Only http/https CRM endpoints are permitted.');
  }
  const host = u.hostname.toLowerCase();
  const allowLocal = process.env.NODE_ENV !== 'production' || process.env.CRM_ALLOW_LOCALHOST === '1';
  if (!allowLocal && (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.startsWith('169.254.'))) {
    throw new Error('Private/loopback endpoint URLs are blocked in production.');
  }
  return u.toString();
}

function maskConnection(c) {
  return {
    id: c.id,
    ownerUserId: c.ownerUserId,
    connectorId: c.connectorId,
    name: c.name,
    endpointUrl: c.endpointUrl,
    hasApiKey: Boolean(c.apiKey),
    hasSecret: Boolean(c.apiSecret),
    apiKeyPreview: c.apiKey ? `${String(c.apiKey).slice(0, 4)}••••` : '',
    fieldMap: c.fieldMap || {},
    autoSync: Boolean(c.autoSync),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    lastStatus: c.lastStatus || 'idle',
    lastPushAt: c.lastPushAt || 0,
    totalPushed: c.totalPushed || 0
  };
}

function saveConnection({ ownerUserId = 'default', id = '', connectorId = 'custom_webhook', name = '', endpointUrl = '', apiKey = '', apiSecret = '', fieldMap = null, autoSync = false }) {
  const spec = CRM_CONNECTORS.find((x) => x.id === connectorId) || CRM_CONNECTORS[CRM_CONNECTORS.length - 1];
  const resolvedEndpoint = validateOutboundEndpoint(endpointUrl || spec.defaultEndpoint);
  const existing = id ? CONNECTIONS.get(id) : null;
  if (existing && String(existing.ownerUserId || 'default') !== String(ownerUserId || 'default')) {
    throw new Error('Connection belongs to another workspace.');
  }
  const connId = existing?.id || `crm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const now = Date.now();
  const record = {
    id: connId,
    ownerUserId: String(ownerUserId || 'default'),
    connectorId: spec.id,
    name: String(name || spec.name).trim(),
    endpointUrl: resolvedEndpoint,
    apiKey: apiKey ? String(apiKey).trim() : (existing?.apiKey || ''),
    apiSecret: apiSecret ? String(apiSecret).trim() : (existing?.apiSecret || ''),
    fieldMap: fieldMap && typeof fieldMap === 'object' ? fieldMap : (existing?.fieldMap || spec.defaultMap),
    autoSync: Boolean(autoSync),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    lastStatus: existing?.lastStatus || 'ready',
    lastPushAt: existing?.lastPushAt || 0,
    totalPushed: existing?.totalPushed || 0
  };
  CONNECTIONS.set(connId, record);
  persistConnections();
  return maskConnection(record);
}

function listConnections(ownerUserId = 'default', isAdmin = false) {
  const uid = String(ownerUserId || 'default');
  return Array.from(CONNECTIONS.values())
    .filter((c) => isAdmin || String(c.ownerUserId || 'default') === uid)
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
    .map(maskConnection);
}

function deleteConnection(id, ownerUserId = 'default', isAdmin = false) {
  const conn = CONNECTIONS.get(id);
  if (!conn) return { ok: false, statusCode: 404, error: 'CRM connection not found.' };
  if (!isAdmin && String(conn.ownerUserId || 'default') !== String(ownerUserId || 'default')) {
    return { ok: false, statusCode: 403, error: 'Forbidden' };
  }
  CONNECTIONS.delete(id);
  persistConnections();
  return { ok: true, deleted: id };
}

function mapLeadForConnector(lead, fieldMap = {}, connectorId = '') {
  const mapped = {};
  for (const [destKey, srcKey] of Object.entries(fieldMap || {})) {
    const val = lead?.[srcKey];
    if (val !== undefined && val !== null && val !== '') mapped[destKey] = val;
  }
  const base = Object.keys(mapped).length === 0 ? { ...(lead || {}) } : mapped;
  if (connectorId !== 'hubspot') {
    base.sourcePlatform = base.sourcePlatform || 'Scraper.co.in';
    base.platformUrl = base.platformUrl || 'https://scraper.co.in';
  }
  return base;
}

function buildDeliveryPayload(conn, mappedLeads, meta = {}) {
  if (conn.connectorId === 'hubspot') {
    return { inputs: mappedLeads.map((props) => ({ properties: { ...props, hs_lead_status: props.hs_lead_status || 'NEW' } })) };
  }
  if (conn.connectorId === 'zoho') {
    return { data: mappedLeads.map((r) => ({ ...r, Lead_Source: r.Lead_Source || 'Scraper.co.in (https://scraper.co.in)' })) };
  }
  if (conn.connectorId === 'salesforce' || conn.connectorId === 'pipedrive' || conn.connectorId === 'freshsales') {
    return mappedLeads.length === 1 ? mappedLeads[0] : { contact: mappedLeads[0], records: mappedLeads, platform: 'Scraper.co.in', platformUrl: 'https://scraper.co.in' };
  }
  return {
    event: 'leads.pushed',
    source: 'Scraper.co.in',
    sourcePlatform: 'Scraper.co.in',
    platformUrl: 'https://scraper.co.in',
    query: meta.query || '',
    city: meta.city || '',
    country: meta.country || '',
    count: mappedLeads.length,
    timestamp: new Date().toISOString(),
    leads: mappedLeads
  };
}

async function deliverBatch(conn, rawLeads, meta = {}) {
  const t0 = Date.now();
  const mapped = rawLeads.map((l) => mapLeadForConnector(l, conn.fieldMap, conn.connectorId));
  const bodyObj = buildDeliveryPayload(conn, mapped, meta);
  const bodyStr = JSON.stringify(bodyObj);
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'Scraper-CRM-Sync/1.0' };
  let targetUrl = conn.endpointUrl;

  if (conn.connectorId === 'pipedrive' && conn.apiKey && !targetUrl.includes('api_token=')) {
    targetUrl += `${targetUrl.includes('?') ? '&' : '?'}api_token=${encodeURIComponent(conn.apiKey)}`;
  } else if (conn.connectorId === 'freshsales' && conn.apiKey) {
    headers.Authorization = `Token token=${conn.apiKey}`;
  } else if (conn.connectorId === 'zoho' && conn.apiKey) {
    headers.Authorization = `Zoho-oauthtoken ${conn.apiKey}`;
  } else if (conn.connectorId === 'leadsquared' && conn.apiKey) {
    headers['x-lsq-accesskey'] = conn.apiKey;
    if (conn.apiSecret) headers['x-lsq-secretkey'] = conn.apiSecret;
  } else if (conn.apiKey) {
    headers.Authorization = `Bearer ${conn.apiKey}`;
  }

  if (conn.apiSecret) {
    const sig = crypto.createHmac('sha256', conn.apiSecret).update(bodyStr).digest('hex');
    headers['X-Scraper-Signature'] = `sha256=${sig}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(targetUrl, { method: 'POST', headers, body: bodyStr, signal: controller.signal });
    const text = await res.text().catch(() => '');
    const latencyMs = Date.now() - t0;
    const ok = res.ok;
    const logEntry = {
      id: `log_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      ownerUserId: conn.ownerUserId,
      connectionId: conn.id,
      connectionName: conn.name,
      connectorId: conn.connectorId,
      status: ok ? 'delivered' : 'failed',
      httpStatus: res.status,
      leadsCount: rawLeads.length,
      latencyMs,
      responsePreview: text.slice(0, 180),
      createdAt: Date.now()
    };
    LOGS.unshift(logEntry);
    if (LOGS.length > 200) LOGS.length = 200;
    persistLogs();
    conn.lastStatus = ok ? 'delivered' : `error_${res.status}`;
    conn.lastPushAt = Date.now();
    if (ok) conn.totalPushed = (conn.totalPushed || 0) + rawLeads.length;
    persistConnections();
    return { ok, httpStatus: res.status, latencyMs, leadsPushed: ok ? rawLeads.length : 0, error: ok ? '' : `HTTP ${res.status}: ${text.slice(0, 160)}` };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const logEntry = {
      id: `log_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      ownerUserId: conn.ownerUserId,
      connectionId: conn.id,
      connectionName: conn.name,
      connectorId: conn.connectorId,
      status: 'failed',
      httpStatus: 0,
      leadsCount: rawLeads.length,
      latencyMs,
      responsePreview: String(err.message || err).slice(0, 180),
      createdAt: Date.now()
    };
    LOGS.unshift(logEntry);
    persistLogs();
    conn.lastStatus = 'network_error';
    persistConnections();
    return { ok: false, httpStatus: 0, latencyMs, leadsPushed: 0, error: err.message || 'Network delivery failed' };
  } finally {
    clearTimeout(timer);
  }
}

async function pushLeads({ connectionId, ownerUserId = 'default', isAdmin = false, leads = [], meta = {} }) {
  const conn = CONNECTIONS.get(connectionId);
  if (!conn) return { ok: false, statusCode: 404, error: 'CRM connection not found.' };
  if (!isAdmin && String(conn.ownerUserId || 'default') !== String(ownerUserId || 'default')) {
    return { ok: false, statusCode: 403, error: 'Forbidden' };
  }
  const cleanLeads = Array.isArray(leads) ? leads.filter(Boolean) : [];
  if (cleanLeads.length === 0) return { ok: false, statusCode: 400, error: 'No leads to push.' };

  const chunkSize = 25;
  let totalDelivered = 0;
  let lastResult = null;
  for (let i = 0; i < cleanLeads.length; i += chunkSize) {
    const chunk = cleanLeads.slice(i, i + chunkSize);
    lastResult = await deliverBatch(conn, chunk, meta);
    if (lastResult.ok) totalDelivered += chunk.length;
  }
  return {
    ok: totalDelivered > 0,
    totalRequested: cleanLeads.length,
    totalDelivered,
    httpStatus: lastResult?.httpStatus || 0,
    latencyMs: lastResult?.latencyMs || 0,
    error: totalDelivered > 0 ? '' : (lastResult?.error || 'CRM delivery failed')
  };
}

async function testConnection({ connectionId, ownerUserId = 'default', isAdmin = false }) {
  const sampleLead = {
    id: 'test_lead_001',
    name: 'Test Business Verification',
    category: 'Business Service',
    phone: '+91 98480 00000',
    mobilePhone: '+91 98480 00000',
    whatsappLink: 'https://wa.me/919848000000',
    email: 'hello@example.com',
    website: 'https://example.com',
    address: '100 Main Road',
    zone: 'Central Zone',
    city: 'Hyderabad',
    country: 'IN',
    source: 'scraper_crm_test'
  };
  return pushLeads({ connectionId, ownerUserId, isAdmin, leads: [sampleLead], meta: { query: 'test', city: 'Hyderabad', country: 'IN' } });
}

function listLogs(ownerUserId = 'default', isAdmin = false) {
  const uid = String(ownerUserId || 'default');
  return LOGS.filter((l) => isAdmin || String(l.ownerUserId || 'default') === uid).slice(0, 60);
}

function signWebhookPayload(payloadObj, secret = '') {
  const body = JSON.stringify(payloadObj);
  const sig = secret ? crypto.createHmac('sha256', secret).update(body).digest('hex') : '';
  return { body, signature: sig ? `sha256=${sig}` : '' };
}

module.exports = {
  CRM_CONNECTORS,
  saveConnection,
  listConnections,
  deleteConnection,
  pushLeads,
  testConnection,
  listLogs,
  mapLeadForConnector,
  buildDeliveryPayload,
  signWebhookPayload,
  validateOutboundEndpoint
};
