import React from 'react';
import { Cpu, Thermometer, Activity, Wifi } from 'lucide-react';

export default function AttachedNodesStrip({ nodes = [], runningJobs = [], nodeStateMap = {} }) {
  const byNodeJob = new Map();
  for (const j of runningJobs || []) {
    if (j?.assigned_node_id && !byNodeJob.has(Number(j.assigned_node_id))) {
      byNodeJob.set(Number(j.assigned_node_id), j);
    }
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10 }}>
      {(nodes || []).map((n) => {
        const nid = Number(n.node_id || 1);
        const hw = n.hardware || {};
        const online = Boolean(n.online || n.status === 'online');
        const activeJob = byNodeJob.get(nid);
        const activeState = nodeStateMap[nid] || activeJob?.state || 'Standby';
        const lpm = Number(n.leads_per_min || 0).toFixed(1);
        const gpuTemp = Number(hw.gpu_temp_c || 0);
        const freeRam = Number(hw.ram_avail_gb || 0).toFixed(1);
        const model = n.selected_brain || hw.jarvis_model || hw.llm_model || '--';
        const ipHash = n.exit_ip_hash ? String(n.exit_ip_hash).slice(0, 8) : 'router';

        return (
          <div
            key={nid}
            style={{
              background: '#ffffff',
              border: `1px solid ${online ? '#d1fae5' : '#e2e8f0'}`,
              borderRadius: 12,
              padding: '10px 12px',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
              opacity: online ? 1 : 0.65,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontWeight: 800, fontSize: 13, color: '#0f172a' }}>
                PC #{nid} {n.is_coordinator ? '· Main' : `· ${hw.device_class || 'Worker'}`}
              </span>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: online ? '#ecfdf5' : '#f1f5f9',
                  color: online ? '#047857' : '#64748b',
                }}
              >
                {online ? (activeJob ? 'SCRAPING' : 'ONLINE') : 'OFFLINE'}
              </span>
            </div>

            <div style={{ fontSize: 11.5, fontWeight: 600, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginBottom: 6 }}>
              {activeJob ? `${activeJob.state} · ${activeJob.zone} · ${activeJob.category}` : `${activeState} · Idle Queue`}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11, color: '#475569' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 700, color: '#059669' }}>
                <Activity size={11} /> {lpm}/min
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Cpu size={11} /> {freeRam} GB free
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: gpuTemp > 70 ? '#e11d48' : '#475569' }}>
                <Thermometer size={11} /> {gpuTemp ? `${gpuTemp}°C` : '--'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Wifi size={11} /> {model} · {ipHash}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
