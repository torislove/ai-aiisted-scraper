import React, { useEffect, useState, useCallback } from 'react';
import { Monitor, Play, Pause, Cpu, Database, RefreshCw } from 'lucide-react';
import toast from '../ui/toast';

export default function ClusterPcMetricsStrip() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/master-swarm/status', { credentials: 'same-origin' });
      if (!r.ok) return;
      const json = await r.json();
      if (json?.ok && !json?.localOnly) setData(json);
    } catch { /* ignore when backend offline */ }
  }, []);

  useEffect(() => {
    loadStatus();
    const id = window.setInterval(loadStatus, 4000);
    return () => window.clearInterval(id);
  }, [loadStatus]);

  if (!data) return null;

  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  const onlinePcs = nodes.filter((n) => n.online).length;
  const totals = data.totals || {};
  const trainer = data.trainer || {};

  const callAction = async (path, body = null, msg = 'Updated') => {
    setBusy(true);
    try {
      const r = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin'
      });
      const out = await r.json();
      if (out?.ok) toast.success(msg);
      else toast.error(out?.error || 'Action failed');
      await loadStatus();
    } catch (e) {
      toast.error(e.message || 'Network error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginBottom: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid #e2e8f0', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 800, color: '#0f172a' }}>
            <Monitor size={14} color="#059669" /> {onlinePcs} PC{onlinePcs === 1 ? '' : 's'} Connected
          </span>
          <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontWeight: 700, fontSize: 11 }}>
            <Database size={10} style={{ display: 'inline', marginRight: 4 }} />
            {Number(totals.masterLeads || 0).toLocaleString()} Master Leads
          </span>
          <span style={{ padding: '2px 8px', borderRadius: 999, background: '#f1f5f9', color: '#334155', fontWeight: 700, fontSize: 11 }}>
            State: {data.activeState || 'Andhra Pradesh'} · {totals.jobsDone || 0} done / {totals.jobsPending || 0} queued
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy} onClick={() => callAction('/api/master-swarm/start', { state: 'Andhra Pradesh' }, 'Auto-State Sweep queued (Andhra Pradesh first)')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 8, border: 'none', background: '#059669', color: '#ffffff', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
            <RefreshCw size={11} /> Start Auto State Sweep
          </button>
          <button type="button" disabled={busy} onClick={() => callAction(data.paused ? '/api/master-swarm/resume' : '/api/master-swarm/pause', null, data.paused ? 'All PCs resumed' : 'All PCs paused')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
            {data.paused ? <Play size={11} /> : <Pause size={11} />} {data.paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" disabled={busy || trainer.status === 'running'} onClick={() => callAction('/api/master-swarm/train', null, 'AI QLoRA training started on extracted leads')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
            <Cpu size={11} /> {trainer.status === 'running' ? 'Training AI...' : 'Train AI'}
          </button>
        </div>
      </div>

      {nodes.length > 0 ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
          {nodes.map((n) => (
            <div key={n.pcId} style={{ padding: '7px 10px', borderRadius: 9, border: `1px solid ${n.online ? '#a7f3d0' : '#e2e8f0'}`, background: n.online ? '#f0fdf4' : '#f8fafc', fontSize: 11.5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: '#0f172a' }}>
                <span>{n.pcName || n.pcId}</span>
                <span style={{ color: n.online ? '#059669' : '#64748b' }}>{n.online ? (n.activeZone ? 'SCRAPING' : 'ONLINE') : 'OFFLINE'}</span>
              </div>
              <div style={{ color: '#334155', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {n.activeZone ? `${n.activeState} · ${n.activeZone} · ${n.activeCategory}` : 'Idle / Awaiting Queue'}
              </div>
              <div style={{ color: '#475569', marginTop: 3, display: 'flex', gap: 10 }}>
                <span><b>{n.leadsPerMin || 0}</b>/min</span>
                <span><b>{n.leadsContributed || 0}</b> synced</span>
                <span>{n.freeRamGb || 0} GB free</span>
                <span>CPU {n.cpuPct || 0}%</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 11.5, color: '#64748b' }}>
          Join PC #2 anytime via PowerShell: <code style={{ background: '#f1f5f9', padding: '1px 5px', borderRadius: 4 }}>.\join_master.ps1 -Master {data.masterLanUrl}</code>
        </div>
      )}
    </div>
  );
}
