import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { adminFetch } from '../apiConfig';
import AdminSidebar, { AdminMobileNav } from './AdminSidebar';
import AdminTopbar from './AdminTopbar';
import OverviewPanel from './OverviewPanel';
import LeadsPanel from './LeadsPanel';
import MarketsPanel from './MarketsPanel';
import ClientsPanel from './ClientsPanel';
import VaultPanel from './VaultPanel';
import PopupsControlPanel from './PopupsControlPanel';
import PricingControlPanel from './PricingControlPanel';
import ExtensionsApiPanel from './ExtensionsApiPanel';
import ChangePasswordModal from './ChangePasswordModal';
import useAdminStream from './useAdminStream';
import ConsoleBoundary from './ConsoleBoundary';
import { NAV_ITEMS, marketRows } from './consoleData';
import './adminConsole.css';

function readAdminUser() {
  try {
    return JSON.parse(localStorage.getItem('admin_user') || 'null');
  } catch (_) {
    return null;
  }
}

export default function AdminConsole({ onLogout }) {
  const [bundle, setBundle] = useState({ telemetry: null, overview: null, countries: [], folders: [], clients: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastSync, setLastSync] = useState(0);
  const [active, setActive] = useState('overview');
  const [newIds, setNewIds] = useState(() => new Set());
  const [busyCountry, setBusyCountry] = useState('');
  const [countriesLoaded, setCountriesLoaded] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  const mainRef = useRef(null);
  const seenRef = useRef(new Set());
  const bootRef = useRef(false);
  const timersRef = useRef([]);
  const user = useMemo(() => readAdminUser(), []);
  const stream = useAdminStream(true);

  const applyTelemetry = useCallback((json) => {
    const leads = Array.isArray(json.recentLeads) ? json.recentLeads : [];
    if (!bootRef.current) {
      leads.forEach((lead) => { if (lead.id) seenRef.current.add(lead.id); });
      bootRef.current = true;
    } else {
      const fresh = new Set();
      leads.forEach((lead) => {
        if (lead.id && !seenRef.current.has(lead.id)) {
          seenRef.current.add(lead.id);
          fresh.add(lead.id);
        }
      });
      if (fresh.size) {
        setNewIds((prev) => new Set([...prev, ...fresh]));
        const timer = window.setTimeout(() => {
          setNewIds((prev) => {
            const next = new Set(prev);
            fresh.forEach((id) => next.delete(id));
            return next;
          });
        }, 12000);
        timersRef.current.push(timer);
      }
    }
    setBundle((prev) => ({
      ...prev,
      telemetry: json,
      overview: prev.overview,
      countries: prev.countries,
      folders: prev.folders,
      clients: prev.clients
    }));
    setLastSync(Date.now());
    setError('');
  }, []);

  const fetchTelemetry = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/telemetry/live');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (!(json.ok || json.success)) throw new Error(json.message || 'Telemetry rejected');
      applyTelemetry(json);
    } catch (err) {
      setError('Live telemetry is unreachable. Showing the last known snapshot — retrying automatically.');
    }
  }, [applyTelemetry]);

  const fetchStatic = useCallback(async () => {
    const tasks = [
      adminFetch('/api/admin/overview').then(async (res) => ({ key: 'overview', res, json: await res.json() })),
      adminFetch('/api/admin/metrics/countries').then(async (res) => ({ key: 'countries', res, json: await res.json() })),
      adminFetch('/api/admin/folders/all?sort=date').then(async (res) => ({ key: 'folders', res, json: await res.json() })),
      adminFetch('/api/admin/clients').then(async (res) => ({ key: 'clients', res, json: await res.json() }))
    ];
    const settled = await Promise.allSettled(tasks);
    setBundle((prev) => {
      const next = { ...prev };
      settled.forEach((result) => {
        if (result.status !== 'fulfilled') return;
        const { key, json } = result.value;
        if (!(json?.ok || json?.success)) return;
        if (key === 'overview') next.overview = json;
        if (key === 'countries') next.countries = Array.isArray(json.countries) ? json.countries : [];
        if (key === 'folders') next.folders = Array.isArray(json.folders) ? json.folders : [];
        if (key === 'clients') next.clients = Array.isArray(json.clients) ? json.clients : [];
      });
      return next;
    });
    const countriesTask = settled[1];
    if (countriesTask.status === 'fulfilled' && (countriesTask.value.json?.ok || countriesTask.value.json?.success)) {
      setCountriesLoaded(true);
    }
    if (settled.some((result) => result.status === 'fulfilled')) setLastSync(Date.now());
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([fetchTelemetry(), fetchStatic()]);
    setRefreshing(false);
    setLoading(false);
  }, [fetchTelemetry, fetchStatic]);

  useEffect(() => {
    let alive = true;
    (async () => {
      await Promise.allSettled([fetchTelemetry(), fetchStatic()]);
      if (alive) setLoading(false);
    })();
    const telemetryTimer = window.setInterval(() => { if (alive) fetchTelemetry(); }, 5000);
    const staticTimer = window.setInterval(() => { if (alive) fetchStatic(); }, 45000);
    return () => {
      alive = false;
      window.clearInterval(telemetryTimer);
      window.clearInterval(staticTimer);
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
    };
  }, [fetchTelemetry, fetchStatic]);

  const navigate = useCallback((id) => {
    setActive(id);
    const scroller = mainRef.current;
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      const tag = String(event.target?.tagName || '').toLowerCase();
      if (['input', 'select', 'textarea', 'button', 'a'].includes(tag) || event.target?.isContentEditable) return;
      const index = Number(event.key);
      if (index >= 1 && index <= NAV_ITEMS.length) {
        event.preventDefault();
        navigate(NAV_ITEMS[index - 1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const toggleCountry = useCallback(async (code, enabled) => {
    setBusyCountry(code);
    try {
      const res = await adminFetch('/api/admin/countries/' + encodeURIComponent(code) + '/toggle', {
        method: 'POST',
        body: JSON.stringify({ enabled })
      });
      const json = await res.json();
      if (!res.ok || !(json.ok || json.success)) throw new Error(json.message || 'Update rejected');
      setBundle((prev) => ({
        ...prev,
        countries: prev.countries.map((country) => country.code === code ? { ...country, enabled: Boolean(json.enabled) } : country)
      }));
      toast.success((enabled ? 'Enabled ' : 'Disabled ') + code + ' across Client and Master');
    } catch (err) {
      toast.error(err.message || 'Could not update market access');
    } finally {
      setBusyCountry('');
    }
  }, []);

  const createClient = useCallback(async (payload) => {
    try {
      const res = await adminFetch('/api/admin/clients', { method: 'POST', body: JSON.stringify(payload) });
      const json = await res.json();
      if (!res.ok || !(json.ok || json.success)) return { ok: false, message: json.message || 'Provisioning failed' };
      await fetchStatic();
      toast.success('Client provisioned');
      return { ok: true, client: json.client, tempPassword: json.tempPassword || json.password };
    } catch (_) {
      return { ok: false, message: 'Network error while provisioning the client.' };
    }
  }, [fetchStatic]);

  const approvePlanRequest = useCallback(async (client, plan) => {
    try {
      const res = await adminFetch('/api/admin/clients/' + encodeURIComponent(client.id), {
        method: 'PATCH',
        body: JSON.stringify({ plan })
      });
      const json = await res.json();
      if (!res.ok || !(json.ok || json.success)) {
        toast.error(json.message || 'Could not activate requested plan');
        return;
      }
      await fetchStatic();
      toast.success('Activated ' + plan + ' for ' + (client.name || client.email));
    } catch (_) {
      toast.error('Network error activating plan');
    }
  }, [fetchStatic]);

  const resetClientCode = useCallback(async (id) => {
    try {
      const res = await adminFetch('/api/admin/clients/' + encodeURIComponent(id) + '/reset-code', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !(json.ok || json.success)) {
        toast.error(json.message || 'Could not issue a reset code');
        return { ok: false };
      }
      toast.success('Reset code issued · valid 15 minutes');
      return { ok: true, code: json.code || json.resetCode };
    } catch (_) {
      toast.error('Network error issuing reset code');
      return { ok: false };
    }
  }, []);

  const syncVault = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/vault/sync-all', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Vault sync failed');
      toast.success(`Synced ${json.totalFolders} folders (${json.totalLeadsSynced} leads) to Admin Vault`);
      fetchStatic();
    } catch (err) {
      toast.error(err.message || 'Vault sync failed');
    }
  }, [fetchStatic]);

  const pushFolder = useCallback(async (folder, payload) => {
    try {
      const res = await adminFetch('/api/admin/folders/' + encodeURIComponent(folder.id) + '/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {})
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Push failed');
      toast.success(`Pushed ${json.delivered || json.totalRequested || 0} leads (${json.targetType})`);
      return true;
    } catch (err) {
      toast.error(err.message || 'Push failed');
      return false;
    }
  }, []);

  const exportFolder = useCallback(async (folder) => {
    try {
      const res = await adminFetch('/api/folders/' + encodeURIComponent(folder.id) + '/export');
      if (!res.ok) throw new Error('Export rejected');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = String(folder.title || folder.id || 'vault').replace(/[^a-z0-9-_]+/gi, '-') + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('Folder exported');
    } catch (err) {
      toast.error(err.message || 'Export failed');
    }
  }, []);

  const telemetry = bundle.telemetry;
  const leads = useMemo(() => {
    const polled = telemetry?.recentLeads || [];
    const live = stream?.liveLeads || [];
    if (!live.length) return polled;
    const seen = new Set();
    const merged = [];
    for (const item of [...live, ...polled]) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
      if (merged.length >= 40) break;
    }
    return merged;
  }, [telemetry?.recentLeads, stream?.liveLeads]);
  const sweeps = useMemo(() => {
    const list = telemetry?.activeSweeps || [];
    const pts = stream?.livePoints || {};
    return list.map((s) => {
      const livePt = pts[s.sessionId] || pts.active;
      return livePt ? { ...s, currentZone: livePt.zoneName || s.currentZone, completedZones: livePt.completedZones ?? s.completedZones, etaSec: livePt.cityEtaSec ?? s.etaSec } : s;
    });
  }, [telemetry?.activeSweeps, stream?.livePoints]);
  const onlineUsers = telemetry?.onlineUsers ?? 0;
  const rows = useMemo(() => marketRows(bundle.countries), [bundle.countries]);
  const enabledMarkets = rows.filter((row) => row.enabled).length;
  const counts = {
    leads: leads.length,
    markets: enabledMarkets + '/5',
    clients: bundle.clients.length,
    vault: bundle.folders.length
  };

  return (
    <div className="ac-shell">
      <AdminSidebar
        active={active}
        onNavigate={navigate}
        counts={counts}
        user={user}
        onLogout={onLogout}
        onChangePassword={() => setShowPasswordModal(true)}
        stream={stream}
        health={{ ramMb: stream?.hardware?.serverRamMb || telemetry?.ramMb || bundle.overview?.ramMb || bundle.overview?.metrics?.ramMb, uptime: bundle.overview?.uptime || bundle.overview?.metrics?.uptime }}
      />

      <div className="ac-work">
        <AdminTopbar
          active={active}
          lastSync={lastSync}
          streamConnected={stream.connected}
          onRefresh={refreshAll}
          refreshing={refreshing}
          onLogout={onLogout}
          onChangePassword={() => setShowPasswordModal(true)}
        />

        {error ? (
          <div className="ac-error" role="status">
            <AlertTriangle size={15} />
            <span>{error}</span>
            <button type="button" onClick={refreshAll}><RefreshCw size={13} /> Retry</button>
          </div>
        ) : null}

        <main className="ac-main" id="admin-scroll" ref={mainRef}>
          <div className="ac-content">
            <div className="ac-view" key={active}>
              <ConsoleBoundary key={'boundary-' + active}>
              {active === 'overview' ? (
                <OverviewPanel
                  telemetry={telemetry}
                  overview={bundle.overview}
                  countries={bundle.countries}
                  leads={leads}
                  sweeps={sweeps}
                  onlineUsers={onlineUsers}
                  newIds={newIds}
                  clients={bundle.clients}
                  folders={bundle.folders}
                  onNavigate={navigate}
                  streamConnected={stream.connected}
                  onToggle={toggleCountry}
                  busyCode={busyCountry}
                />
              ) : null}
              {active === 'leads' ? <LeadsPanel leads={leads} newIds={newIds} loading={loading} /> : null}
              {active === 'markets' ? (
                <MarketsPanel
                  rows={rows}
                  totalLeads={telemetry?.vaultMetrics?.totalLeads || bundle.overview?.metrics?.totalLeads || 0}
                  onToggle={toggleCountry}
                  busyCode={busyCountry}
                  loaded={countriesLoaded}
                />
              ) : null}
              {active === 'clients' ? <ClientsPanel clients={bundle.clients} loading={loading} onCreate={createClient} onResetCode={resetClientCode} onApprovePlan={approvePlanRequest} /> : null}
              {active === 'vault' ? <VaultPanel folders={bundle.folders} sweeps={sweeps} loading={loading} onExport={exportFolder} onSyncVault={syncVault} onPushFolder={pushFolder} /> : null}
              {active === 'popups' ? <PopupsControlPanel /> : null}
              {active === 'pricing' ? <PricingControlPanel /> : null}
              {active === 'extensions' ? <ExtensionsApiPanel /> : null}
              </ConsoleBoundary>
            </div>
            <footer className="ac-footer">
              <span>Scraper.co.in · Sovereign admin</span>
              <span>Single-screen deck · keys 1–5 · 5s telemetry · 45s registry sync</span>
            </footer>
          </div>
        </main>
      </div>

      <AdminMobileNav active={active} onNavigate={navigate} counts={counts} />
      {showPasswordModal ? (
        <ChangePasswordModal
          userEmail={user?.email}
          onClose={() => setShowPasswordModal(false)}
        />
      ) : null}
      <Toaster position="bottom-right" toastOptions={{ style: { background: '#0b1220', color: '#ffffff', borderRadius: 10, fontSize: 12.5, fontWeight: 600 } }} />
    </div>
  );
}
