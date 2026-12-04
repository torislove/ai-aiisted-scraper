/**
 * shared/api/localEngineBridge.js
 * Clean optional bridge for Client/Master UI to execute heavy sweeps directly on
 * the user's isolated localhost System-RAM worker (6-10 GB, port 5055) while
 * streaming only final leads up to the deployed server.
 */

const LOCAL_ENGINE_URL = 'http://127.0.0.1:5055';

export async function probeLocalEngine(timeoutMs = 650) {
  try {
    const res = await fetch(`${LOCAL_ENGINE_URL}/health`, {
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return { available: false };
    const data = await res.json();
    return { available: Boolean(data?.ok), ...data };
  } catch (_) {
    return { available: false };
  }
}

export async function startLocalEngineSweep({
  query,
  location,
  country = 'IN',
  scope = 'auto',
  zoneMode = 'all',
  subcategories = [],
  maxZones = 0,
  targetServerUrl = '',
  bearerToken = ''
} = {}) {
  const res = await fetch(`${LOCAL_ENGINE_URL}/api/local-engine/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      location,
      country,
      scope,
      zoneMode,
      subcategories,
      maxZones,
      targetServerUrl,
      bearerToken
    })
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) throw new Error(data?.error || 'Local System-RAM worker failed to start.');
  return data;
}

export async function stopLocalEngineSweep(sessionId) {
  const res = await fetch(`${LOCAL_ENGINE_URL}/api/local-engine/stop`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId })
  });
  return res.json();
}

export function getLocalEngineStreamUrl() {
  return `${LOCAL_ENGINE_URL}/api/local-engine/stream`;
}
