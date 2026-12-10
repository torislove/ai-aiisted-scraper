import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Pause, Play, Download, Cpu } from 'lucide-react';
import LeadsTableView from '../components/views/LeadsTableView';
import CockpitDossierDrawer from '../components/dossier/CockpitDossierDrawer';
import AttachedNodesStrip from './AttachedNodesStrip';
import VaultFolderExplorer from './VaultFolderExplorer';
import SwarmOpsTabs from './SwarmOpsTabs';
import { fetchSwarmJson, normalizeClusterLead, subscribeLiveLeads } from './swarmApi';

export default function SwarmCommandPage() {
  const [status, setStatus] = useState(null);
  const [xray, setXray] = useState(null);
  const [vaultTree, setVaultTree] = useState(null);
  const [modelsVisual, setModelsVisual] = useState(null);
  const [liveLeads, setLiveLeads] = useState([]);
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [activeTab, setActiveTab] = useState('stream');
  const [pillFilter, setPillFilter] = useState('all');
  const [pcFilter, setPcFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);

  const refreshAll = useCallback(async () => {
    try {
      const [st, xr, vt, recent, mv] = await Promise.allSettled([
        fetchSwarmJson('/api/cluster/status'),
        fetchSwarmJson('/api/cluster/ops-xray'),
        fetchSwarmJson('/api/vault/tree'),
        fetchSwarmJson('/api/cluster/live-leads-recent?limit=250'),
        fetchSwarmJson('/api/ai/models-visual'),
      ]);
      if (st.status === 'fulfilled') setStatus(st.value);
      if (xr.status === 'fulfilled') setXray(xr.value);
      if (vt.status === 'fulfilled') setVaultTree(vt.value);
      if (mv.status === 'fulfilled') setModelsVisual(mv.value);
      if (recent.status === 'fulfilled' && Array.isArray(recent.value?.leads)) {
        setLiveLeads(recent.value.leads.map(normalizeClusterLead));
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    refreshAll();
    const timer = window.setInterval(refreshAll, 5000);
    const unsub = subscribeLiveLeads((lead) => {
      setLiveLeads((prev) => {
        const next = [lead, ...prev.filter((x) => x.id !== lead.id)];
        return next.slice(0, 500);
      });
    });
    return () => {
      window.clearInterval(timer);
      unsub();
    };
  }, [refreshAll]);

  const filteredLeads = useMemo(() => {
    return liveLeads.filter((l) => {
      if (selectedFolder?.state && l.state.toLowerCase() !== selectedFolder.state.toLowerCase()) return false;
      if (selectedFolder?.district && (l.district || '').toLowerCase() !== selectedFolder.district.toLowerCase()) return false;
      if (selectedFolder?.zone && (l.zone || '').toLowerCase() !== selectedFolder.zone.toLowerCase()) return false;
      if (pcFilter !== 'all' && Number(l.origin_node_id) !== Number(pcFilter)) return false;
      if (pillFilter === 'email' && !l.email) return false;
      if (pillFilter === 'oob' && !l.routed_to_true_zone) return false;
      if (pillFilter === 't1' && !/event|wedding|cater|banquet|mandapam|florist|photo|makeup|saree/i.test(l.category || '')) return false;
      if (pillFilter === 't2' && !/hospital|clinic|doctor|dental|pharma|diagnostic|eye/i.test(l.category || '')) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const hay = `${l.name} ${l.category} ${l.zone} ${l.state} ${l.phone} ${l.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [liveLeads, selectedFolder, pcFilter, pillFilter, searchText]);

  const pageCount = Math.max(1, Math.ceil(filteredLeads.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(
    () => filteredLeads.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredLeads, safePage, pageSize],
  );

  const summary = status?.summary || {};
  const nodes = status?.nodes || [];
  const onlineCount = nodes.filter((n) => n.online || n.status === 'online').length;
  const isPaused = Boolean(summary.cluster_paused);
  const mainHw = nodes.find((n) => Number(n.node_id) === 1)?.hardware || nodes[0]?.hardware || {};
  const swarm = xray?.swarm || {};

  const togglePause = async () => {
    try {
      await fetchSwarmJson(isPaused ? '/api/cluster/resume' : '/api/cluster/pause', { method: 'POST' });
      toast.success(isPaused ? 'Cluster resumed' : 'Cluster paused cleanly');
      refreshAll();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div style={{ minHeight: '100dvh', background: '#f8fafc', color: '#0f172a', padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '10px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15, letterSpacing: '-0.02em' }}>SCRAPER LOCAL SWARM</strong>
          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857' }}>
            {(summary.total_leads || 0).toLocaleString()} Verified
          </span>
          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#f1f5f9', color: '#0f172a' }}>
            {swarm.leads_per_min_cluster ?? 0} /min
          </span>
          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#fef3c7', color: '#92400e' }}>
            {(xray?.quality_counters?.oob_routed || 0).toLocaleString()} OOB Rescued
          </span>
          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
            {onlineCount}/{nodes.length || 1} PCs Online
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11.5, fontWeight: 650, color: '#475569' }}>
            Work-Safe: {Number(mainHw.ram_avail_gb || 0).toFixed(1)} GB Free · {mainHw.gpu_temp_c || '--'}°C
          </span>
          <button type="button" onClick={togglePause} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 8, border: 'none', background: isPaused ? '#059669' : '#0f172a', color: '#ffffff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
            {isPaused ? <Play size={13} /> : <Pause size={13} />} {isPaused ? 'Resume' : 'Pause'}
          </button>
          <a href="/api/vault/export?format=csv" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 700, fontSize: 12, textDecoration: 'none' }}>
            <Download size={13} /> Export CSV
          </a>
          <a href="/jarvis" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: 12, textDecoration: 'none' }}>
            <Cpu size={13} /> Lab (3D)
          </a>
        </div>
      </header>

      <AttachedNodesStrip nodes={nodes} runningJobs={status?.running_jobs} nodeStateMap={status?.node_state_map} />

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[
          { id: 'stream', label: 'Live Stream & Vault' },
          { id: 'engines', label: 'Orchestrator & Engines' },
          { id: 'ai', label: 'ScraperAI 7B / 3B' },
          { id: 'xray', label: 'Ops X-Ray Log' },
        ].map((t) => (
          <button key={t.id} type="button" onClick={() => setActiveTab(t.id)} style={{ padding: '7px 14px', borderRadius: 9, border: '1px solid #cbd5e1', background: activeTab === t.id ? '#0f172a' : '#ffffff', color: activeTab === t.id ? '#ffffff' : '#334155', fontWeight: 750, fontSize: 12.5, cursor: 'pointer' }}>
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'stream' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.85fr) minmax(290px, 1fr)', gap: 12, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 10px' }}>
              {[
                { id: 'all', label: 'All' },
                { id: 't1', label: 'Tier-1 Events' },
                { id: 't2', label: 'Tier-2 Hospitals' },
                { id: 'email', label: 'Has Email' },
                { id: 'oob', label: 'OOB Rescued' },
              ].map((p) => (
                <button key={p.id} type="button" onClick={() => { setPillFilter(p.id); setPage(1); }} style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid #cbd5e1', background: pillFilter === p.id ? '#059669' : '#f8fafc', color: pillFilter === p.id ? '#ffffff' : '#334155', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
                  {p.label}
                </button>
              ))}
              <select value={pcFilter} onChange={(e) => { setPcFilter(e.target.value); setPage(1); }} style={{ padding: '4px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 11.5, fontWeight: 700 }}>
                <option value="all">All PCs</option>
                {nodes.map((n) => <option key={n.node_id} value={n.node_id}>PC #{n.node_id}</option>)}
              </select>
              <input value={searchText} onChange={(e) => { setSearchText(e.target.value); setPage(1); }} placeholder="Filter zone, name, phone..." style={{ flex: 1, minWidth: 160, padding: '4px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }} />
            </div>

            <LeadsTableView
              filteredVendors={filteredLeads}
              pageRows={pageRows}
              setSelectedVendor={setSelectedVendor}
              currentPage={safePage}
              pageSize={pageSize}
              pageCount={pageCount}
              setPage={setPage}
              setPageSize={setPageSize}
              scanning={!isPaused}
              onResetFilters={() => { setPillFilter('all'); setPcFilter('all'); setSearchText(''); setSelectedFolder(null); }}
            />
          </div>

          <VaultFolderExplorer tree={vaultTree} selectedFolder={selectedFolder} onSelectFolder={(f) => { setSelectedFolder(f); setPage(1); }} />
        </div>
      ) : (
        <SwarmOpsTabs activeTab={activeTab} status={status} xray={xray} modelsVisual={modelsVisual} onRefresh={refreshAll} />
      )}

      <CockpitDossierDrawer vendor={selectedVendor} onClose={() => setSelectedVendor(null)} />
    </div>
  );
}
