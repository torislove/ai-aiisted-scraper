/**
 * master/src/v2/apiMaster.js
 * Isolated API client for Master Fleet (/api/master/geo/* & /api/master/scrape/*)
 * with graceful client-side fallback if running against a pre-restart backend.
 */

import axios from 'axios';
import { API_URL, DIRECT_BACKEND_URL } from '../apiConfig';
import { getToken, clearSession } from './auth';
import { getDeviceHeaders } from '@shared/utils/deviceFingerprint';
import { extractSweepErrorInfo } from '@shared/components/PlanExhaustedBanner';
import {
  getMasterLabels,
  localSuggestMasterLocations,
  localValidateMasterLocation
} from './data/masterLocations';

const masterHttp = axios.create({
  baseURL: API_URL,
  timeout: 45000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'x-workspace-scope': 'master', 'x-user-id': 'master' }
});

masterHttp.interceptors.request.use((config) => {
  try {
    const key = window.localStorage.getItem('scraper_master_key');
    if (key) config.headers['x-master-key'] = key;
    const token = getToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
    const devHdr = getDeviceHeaders();
    if (devHdr['x-device-id']) config.headers['x-device-id'] = devHdr['x-device-id'];
    if (devHdr['x-system-sig']) config.headers['x-system-sig'] = devHdr['x-system-sig'];
  } catch (_) {}
  return config;
});

async function callMaster(fn, directFn) {
  try {
    return await fn();
  } catch (err) {
    if (err?.response?.status === 404 && typeof directFn === 'function') {
      return directFn();
    }
    throw err;
  }
}

export async function getMasterGeoLabels(country = 'IN') {
  return callMaster(
    async () => {
      const { data } = await masterHttp.get('/master/geo/labels', { params: { country } });
      return data?.labels || getMasterLabels(country);
    },
    () => getMasterLabels(country)
  );
}

export async function suggestMasterLocationsApi(q = '', country = 'IN', limit = 12, signal) {
  return callMaster(
    async () => {
      const { data } = await masterHttp.get('/master/geo/suggest', { params: { q, country, limit }, signal });
      return Array.isArray(data?.suggestions) ? data.suggestions : localSuggestMasterLocations(q, country, limit);
    },
    () => localSuggestMasterLocations(q, country, limit)
  );
}

export async function validateMasterLocationApi(location, country = 'IN') {
  try {
    const { data } = await masterHttp.get('/master/geo/validate', { params: { location, country } });
    return data;
  } catch (err) {
    if (err?.response?.status === 400 && err?.response?.data) return err.response.data;
    return localValidateMasterLocation(location, country);
  }
}

export async function resolveMasterTerritoryApi(location, country = 'IN', maxDistricts = 12) {
  try {
    const { data } = await masterHttp.get('/master/geo/resolve', { params: { location, country, maxDistricts } });
    return data;
  } catch (err) {
    if (err?.response?.status === 400 && err?.response?.data) return err.response.data;
    const val = localValidateMasterLocation(location, country);
    if (!val.ok) return val;
    return {
      ok: true,
      country,
      scope: val.scope || 'district',
      locationName: val.canonicalName || location,
      labels: getMasterLabels(country),
      counts: { districts: 1, hqWards: 1, towns: 0, mandals: 0, total: 1 },
      districts: [{ districtName: val.canonicalName || location, hqCity: location, counts: { hqWards: 1, towns: 0, mandals: 0, total: 1 }, zones: [] }],
      zones: []
    };
  }
}

export async function startMasterSweepApi(payload = {}) {
  try {
    const idempotencyKey = payload.idempotencyKey || (payload.sessionId ? `master:${payload.sessionId}` : `master:${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const { data } = await masterHttp.post('/master/scrape/start', payload, {
      headers: { 'Idempotency-Key': idempotencyKey }
    });
    return data;
  } catch (err) {
    const data = err?.response?.data || {};
    const info = extractSweepErrorInfo(err, 'Failed to start Master sweep.');
    if (info.isSessionExpired && getToken()) {
      clearSession();
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('leadharvest:session_expired'));
    }
    if (info.upgradeRequired) {
      const e = new Error(info.message || 'Master execution requires an Enterprise plan.');
      e.upgradeRequired = true;
      e.upgradeReason = info.reason || 'upgrade_required';
      e.status = info.status || 403;
      throw e;
    }
    if (err?.response?.status === 403) {
      const e = new Error(info.message || 'Master execution is not permitted for this account.');
      e.status = 403;
      throw e;
    }
    if (err?.response?.status === 400) {
      const msg = data.error || 'Master Fleet accepts only District or State searches.';
      const e = new Error(msg);
      e.suggestions = data.suggestions || [];
      throw e;
    }
    const e = new Error(info.message);
    e.status = info.status;
    e.isSessionExpired = info.isSessionExpired;
    throw e;
  }
}

export async function stopMasterSweepApi(sessionId = '') {
  try {
    const { data } = await masterHttp.post('/master/scrape/stop', sessionId ? { sessionId } : {});
    return data;
  } catch (_) {
    const { data } = await masterHttp.post('/scrape/jobs/stop-all', { ...(sessionId ? { sessionId } : {}), edition: 'master' });
    return data;
  }
}

export async function getMasterJobStatus(sessionId = '') {
  if (!sessionId) return null;
  const { data } = await masterHttp.get(`/scrape/jobs/${encodeURIComponent(sessionId)}`);
  return data;
}

export async function deepEnrichBatch(vendorIds = [], sessionId = '') {
  const { data } = await masterHttp.post('/leads/deep-enrich-batch', { vendorIds, sessionId });
  return data;
}

export { DIRECT_BACKEND_URL };
