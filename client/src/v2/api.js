import axios from 'axios';
import { API_URL, BACKEND_URL, DIRECT_BACKEND_URL, SSE_STREAM_BASE } from '../apiConfig';
import { getUserId } from '../utils/sessionManager';
import { getSession, getToken, withStreamToken, clearSession } from './auth';
import { getDeviceHeaders } from '@shared/utils/deviceFingerprint';
import { extractSweepErrorInfo } from '@shared/components/PlanExhaustedBanner';

const client = axios.create({
  baseURL: API_URL,
  timeout: 30000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }
});

// Client request interceptor: attach persistent client identifier and client role
client.interceptors.request.use(config => {
  try {
    const uid = getUserId();
    if (uid) config.headers['x-user-id'] = uid;
    config.headers['x-workspace-scope'] = 'client';
    // A signed session, when present, is the real identity: the engine verifies
    // the token and overwrites the headers above from its claims.
    const token = getToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    const devHdr = getDeviceHeaders();
    if (devHdr['x-device-id']) config.headers['x-device-id'] = devHdr['x-device-id'];
    if (devHdr['x-system-sig']) config.headers['x-system-sig'] = devHdr['x-system-sig'];
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.scraperExtension) {
      config.headers['x-scraper-extension'] = document.documentElement.dataset.scraperExtension;
    }
  } catch (e) {}
  return config;
});

/* Connection events are EDGE-TRIGGERED.
 *
 * The first version dispatched `leadharvest:server_online` on every successful
 * response. The command centre listened for that event, reconnected the event
 * stream and refreshed every panel. Each refresh produced another successful
 * response, which fired the event again — a self-feeding loop that exhausted
 * the API rate limit within a minute, made the stream flap, and surfaced to the
 * customer as "Reconnecting to Swarm Server … Attempt #473" while the engine
 * was perfectly healthy.
 *
 * The event now fires only on a real offline -> online transition, so it is a
 * genuine recovery signal that a listener may act on once.
 */
let serverReachable = true;

function isBackendUnreachableError(error) {
  if (!error) return false;
  if (error?.code === 'ERR_CANCELED' || error?.name === 'AbortError' || axios.isCancel?.(error)) {
    return false;
  }
  const status = error?.response?.status;
  if (!error?.response) return true;
  if (status === 502 || status === 503 || status === 504) return true;
  if (error?.response?.data?.backendOffline === true) return true;
  if (status === 500 && typeof error?.response?.data === 'string' && !error.response.data.trim().startsWith('{')) {
    return true;
  }
  return error?.code === 'ERR_NETWORK'
    || error?.code === 'ECONNREFUSED'
    || error?.code === 'ERR_INSUFFICIENT_RESOURCES';
}

function markOffline(error) {
  if (typeof window === 'undefined') return;
  // A 429 means the engine is alive and merely asking us to slow down; treating
  // it as "offline" is what turned a throttle into a reconnect storm.
  if (!isBackendUnreachableError(error)) return;
  if (!serverReachable) return;
  serverReachable = false;
  window.dispatchEvent(new CustomEvent('leadharvest:server_offline', { detail: { error } }));
}

client.interceptors.response.use(
  response => {
    if (typeof window !== 'undefined' && !serverReachable) {
      serverReachable = true;
      window.dispatchEvent(new CustomEvent('leadharvest:server_online'));
    }
    return response;
  },
  async error => {
    const cfg = error?.config;
    const currentBase = String(cfg?.baseURL || API_URL || '');
    if (
      cfg &&
      !cfg._retriedDirect &&
      DIRECT_BACKEND_URL &&
      currentBase.startsWith('/') &&
      isBackendUnreachableError(error)
    ) {
      cfg._retriedDirect = true;
      cfg.baseURL = `${DIRECT_BACKEND_URL}/api`;
      try {
        return await client.request(cfg);
      } catch (retryError) {
        markOffline(retryError);
        return Promise.reject(retryError);
      }
    }
    if (error?.response?.status === 401 && getToken()) {
      clearSession();
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('leadharvest:session_expired'));
    }
    markOffline(error);
    return Promise.reject(error);
  }
);

export const apiBase = API_URL;

export async function pingHealth() {
  try {
    // The landing is often opened while a sweep is saturating the machine, so
    // 2.5 s was too tight and reported a healthy backend as Offline.
    const { data } = await client.get('/health', { timeout: 6000 });
    return data?.ok === true;
  } catch (e) {
    return false;
  }
}

export async function getHealth() {
  const { data } = await client.get('/deep-profile/health');
  return data;
}

export async function getFields() {
  const { data } = await client.get('/deep-profile/fields');
  return data;
}

export async function getEstimate(params = {}) {
  const { data } = await client.get('/deep-profile/estimate', {
    params: {
      query: params.query,
      category: params.category,
      location: params.location,
      strategy: params.strategy,
      engines: Array.isArray(params.engines) ? params.engines.join(',') : params.engines,
      targetLeads: params.targetLeads || undefined
    }
  });
  return data;
}

export async function getDeepEstimate(params = {}) {
  const { data } = await client.get('/deep-profile/estimate/deep', { params });
  return data;
}

export async function suggestLocations(q, limit = 8, country = '') {
  const { data } = await client.get('/locations/suggest', {
    params: { q, limit, country: country || undefined }
  });
  return Array.isArray(data) ? data : [];
}

export async function suggestSearch(params = {}, options = {}) {
  const signal = options.signal || params.signal;
  const { data } = await client.get('/search/suggest', {
    signal,
    params: {
      q: params.q || undefined,
      category: params.category || undefined,
      location: params.location || undefined,
      limit: params.limit || 10,
      isMaster: params.isMaster ?? false,
      country: params.country || undefined
    }
  });
  return data;
}

export function sendSearchFeedback(payload = {}) {
  try {
    client.post('/search/feedback', payload).catch(() => {});
  } catch (e) {}
}

export async function getGeoStats() {
  const { data } = await client.get('/locations/stats');
  return data;
}

export async function getVendors(params = {}) {
  const query = typeof params === 'number' ? { limit: params } : (params || {});
  const { data } = await client.get('/vendors', { params: query });
  return Array.isArray(data) ? data : [];
}

export async function getSessions() {
  const { data } = await client.get('/sessions/list');
  return Array.isArray(data?.sessions) ? data.sessions : [];
}

export async function getScrapeJobs() {
  const { data } = await client.get('/scrape/jobs');
  return data;
}

export async function getScrapeJobStatus(sessionId) {
  if (!sessionId) return null;
  const { data } = await client.get(`/scrape/jobs/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function startOmni(payload) {
  const { data } = await client.post('/scrape/omni', payload);
  return data;
}

export async function startAuto(payload) {
  const { idempotencyKey, ...body } = payload || {};
  try {
    const { data } = await client.post('/scrape/auto', body, {
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined
    });
    return data;
  } catch (err) {
    const info = extractSweepErrorInfo(err, 'Failed to start sweep.');
    const e = new Error(info.message);
    e.status = info.status;
    e.upgradeRequired = info.upgradeRequired;
    e.upgradeReason = info.reason;
    e.isSessionExpired = info.isSessionExpired;
    throw e;
  }
}

export async function classifySearchLocation(q) {
  const { data } = await client.get('/search/classify', { params: { q } });
  return data?.classification || null;
}

export async function stopAllScrapes(sessionId) {
  const { data } = await client.post('/scrape/jobs/stop-all', sessionId ? { sessionId } : {});
  return data;
}

export async function resumeScrape(sessionId) {
  const { data } = await client.post('/scrape/resume', { sessionId });
  return data;
}

export async function getVendorProfile(vendorId) {
  const { data } = await client.get(`/deep-profile/vendor/${encodeURIComponent(vendorId)}`);
  return data?.profile || null;
}

export async function deepEnrichVendor(vendorId) {
  const { data } = await client.post(`/vendors/${encodeURIComponent(vendorId)}/deep-enrich`);
  return data;
}

export async function deepEnrichBatch(ids = [], sessionId = null) {
  const { data } = await client.post('/leads/deep-enrich-batch', { ids, sessionId });
  return data;
}

export async function aggressiveEnrichSession(sessionId) {
  const { data } = await client.post(`/sessions/${encodeURIComponent(sessionId)}/aggressive-enrich`);
  return data;
}

export async function huntMissingPhones(payload = {}) {
  const { data } = await client.post('/scrape/enrich-now', payload);
  return data;
}

export async function getPhoneHuntStatus(sessionId = '') {
  const { data } = await client.get('/scrape/hunt-status', {
    params: sessionId ? { sessionId } : {}
  });
  return data;
}

export async function stopPhoneHunt() {
  const { data } = await client.post('/scrape/hunt-stop');
  return data;
}

export async function deepExtractVendor(vendorId, options = {}) {
  const { data } = await client.post(`/deep-profile/vendor/${encodeURIComponent(vendorId)}`, options);
  return data;
}

export async function getDeepJobs() {
  const { data } = await client.get('/deep-profile/jobs');
  return Array.isArray(data?.jobs) ? data.jobs : [];
}

export async function getDeepJob(jobId) {
  const { data } = await client.get(`/deep-profile/jobs/${encodeURIComponent(jobId)}`);
  return data?.job || null;
}

export async function startDeepBatch(payload = {}) {
  const { data } = await client.post('/deep-profile/run', payload);
  return data;
}

export async function stopDeepJob(jobId) {
  const { data } = await client.post(`/deep-profile/jobs/${encodeURIComponent(jobId)}/stop`);
  return data?.job || null;
}

export async function resumeDeepJob(jobId) {
  const { data } = await client.post(`/deep-profile/jobs/${encodeURIComponent(jobId)}/resume`);
  return data?.job || null;
}

export async function updateCrmStatus(vendorId, crmStatus, notes = '') {
  const { data } = await client.put(`/vendors/${encodeURIComponent(vendorId)}/crm`, { crmStatus, notes });
  return data;
}

export async function updateVendorCrm(vendorId, payload = {}) {
  const { data } = await client.put(`/vendors/${encodeURIComponent(vendorId)}/crm`, payload);
  return data;
}

export async function addCrmNote(vendorId, text) {
  const { data } = await client.post(`/vendors/${encodeURIComponent(vendorId)}/crm/notes`, { text });
  return data;
}

export async function saveCrmTasks(vendorId, tasks = []) {
  const { data } = await client.post(`/vendors/${encodeURIComponent(vendorId)}/crm/tasks`, { tasks });
  return data;
}

export async function getSessionVault(sessionId) {
  const { data } = await client.get(`/sessions/${encodeURIComponent(sessionId)}`);
  return data?.session || null;
}

export async function deleteSession(sessionId) {
  const { data } = await client.delete(`/sessions/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function renameSession(sessionId, payload = {}) {
  const { data } = await client.patch('/sessions/rename', { sessionId, ...payload });
  return data;
}

export async function mergeSessions(sessionIds, newName, tags = [], color = 'purple') {
  const { data } = await client.post('/sessions/merge', { sessionIds, newName, tags, color });
  return data;
}

export async function batchDeleteSessions(sessionIds) {
  const { data } = await client.post('/sessions/batch-delete', { sessionIds });
  return data;
}

export async function getTrash(limit = 50) {
  const { data } = await client.get('/sessions/trash', { params: { limit } });
  return data;
}

export async function restoreTrash(ids, sessionId = '') {
  const { data } = await client.post('/sessions/trash/restore', { ids, sessionId });
  return data;
}

export function sessionExportUrl(sessionId, format = 'csv', options = {}) {
  const actualFormat = format === 'area-csv' ? 'csv' : format;
  let url = `${API_URL}/sessions/export?sessionId=${encodeURIComponent(sessionId)}&format=${actualFormat}`;
  if (format === 'area-csv' || options?.divided) url += '&divided=true';
  if (options && options.area && options.area !== 'all') url += `&area=${encodeURIComponent(options.area)}`;
  return url;
}

/* ---------------------------------------------------------------------------
 * Live stream session scoping.
 * The SSE socket must declare which sweep it belongs to, otherwise the server
 * (correctly) refuses to send that sweep's leads. `startSweep` calls
 * setActiveStreamSessionId() and immediately reconnects so the first vendor
 * events arrive on the scoped socket.
 * ------------------------------------------------------------------------- */
const ACTIVE_SESSION_KEY = 'scraper.activeStreamSession.v1';

function readStoredStreamSessionId() {
  try {
    if (typeof window === 'undefined') return '';
    return window.sessionStorage.getItem(ACTIVE_SESSION_KEY) || '';
  } catch (_) {
    return '';
  }
}

let activeStreamSessionId = readStoredStreamSessionId();

export function setActiveStreamSessionId(sessionId) {
  activeStreamSessionId = String(sessionId || '');
  try {
    if (typeof window !== 'undefined') {
      if (activeStreamSessionId) window.sessionStorage.setItem(ACTIVE_SESSION_KEY, activeStreamSessionId);
      else window.sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  } catch (_) {}
  return activeStreamSessionId;
}

export function getActiveStreamSessionId() {
  return activeStreamSessionId;
}

function resolveStreamUid() {
  try {
    const authUid = getSession()?.user?.id;
    if (authUid) return String(authUid);
  } catch (_) {}
  return getUserId() || 'anonymous';
}

function streamScopeQuery(scope) {
  const uid = resolveStreamUid();
  const parts = [`scope=${scope}`, `uid=${encodeURIComponent(uid)}`];
  if (activeStreamSessionId) parts.push(`sessionId=${encodeURIComponent(activeStreamSessionId)}`);
  return parts.join('&');
}

export function streamUrl() {
  const sep = SSE_STREAM_BASE.includes('?') ? '&' : '?';
  return withStreamToken(`${SSE_STREAM_BASE}/logs/stream${sep}${streamScopeQuery('client')}`);
}

export function fallbackStreamUrl() {
  const qs = streamScopeQuery('client');
  const primary = streamUrl();
  const direct = withStreamToken(`${DIRECT_BACKEND_URL || BACKEND_URL}/api/logs/stream?${qs}`);
  const proxied = withStreamToken(`${API_URL}/logs/stream?${qs}`);
  return primary === direct ? proxied : direct;
}

export function sessionStreamUrl(sessionId) {
  const sid = encodeURIComponent(sessionId || activeStreamSessionId || '');
  const sep = SSE_STREAM_BASE.includes('?') ? '&' : '?';
  const uid = getUserId() || 'anonymous';
  return withStreamToken(`${SSE_STREAM_BASE}/scrape/stream${sep}sessionId=${sid}&scope=client&uid=${encodeURIComponent(uid)}`);
}

export async function getGeoHierarchy(params = {}) {
  const { data } = await client.get('/locations/hierarchy', { params });
  return data;
}

/* ------------------------------------------------------------ notifications */

export async function getNotifications() {
  const { data } = await client.get('/notifications');
  return { notifications: data?.notifications || [], unread: data?.unread || 0 };
}

export async function markNotificationRead(id) {
  const { data } = await client.post(`/notifications/${encodeURIComponent(id)}/read`);
  return data;
}

export async function getWorkspaceStatus() {
  const { data } = await client.get('/notifications/status');
  return data?.client || null;
}

/* ------------------------------------------------------ WhatsApp CRM (own account) */
// Everything here talks to the customer's own WhatsApp Web session. There is no
// API key anywhere: the only credential is the QR scan the customer performs.

import { createWaApi } from './apiWa';
const waApi = createWaApi(client);
export const {
  getWaStatus, connectWa, disconnectWa, syncWaChats, getWaLeads,
  getWaConversations, createWaConversation, getWaConversation, updateWaConversation,
  sendWaMessage, sendWaBulk, getWaProducts, saveWaProduct, deleteWaProduct,
  getWaSnippets, saveWaSnippet, deleteWaSnippet, getWaAutomations, saveWaAutomation,
  getWaAnalytics, updateWaSettings
} = waApi;

export {
  resolveCityZones, getCountriesOverview, getScrapedFolders,
  getFolderLeads, getFolderExportUrl, resumeScrapedFolder, deleteScrapedFolder
} from '@shared/utils/foldersGeoApi';
