import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { fetchSwarmJson } from './swarmApi';

export default function SwarmOpsTabs({ activeTab, status, xray, modelsVisual, onRefresh }) {
  const [opsFilter, setOpsFilter] = useState('ALL');
  const [trainingBusy, setTrainingBusy] = useState(false);

  const swarm = xray?.swarm || {};
  const tiers = xray?.tiers || [];
  const engines = status?.engine_matrix || [];
  const loops = Object.entries(xray?.background_loops || {});
  const feed = [...(xray?.ops_feed || [])].reverse().filter((e) => opsFilter === 'ALL' || e.category === opsFilter).slice(0, 60);

  const triggerTraining = async () => {
    setTrainingBusy(true);
    try {
      await fetchSwarmJson('/api/ai/train-custom-model', {
        method: 'POST',
        body: JSON.stringify({ epochs: 2, quant_type: 'Q4_K_M' }),
      });
      toast.success('Started mutex-locked 2-Epoch QLoRA pipeline');
      onRefresh?.();
    } catch (e) {
      toast.error(`Training skipped/busy: ${e.message}`);
    } finally {
      setTrainingBusy(false);
    }
  };

  if (activeTab === 'engines') {
    return (
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12, fontWeight: 700 }}>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#ecfdf5', color: '#047857' }}>Exit IPs Active: {(swarm.active_exit_ips || []).length || 1}</span>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#f1f5f9', color: '#0f172a' }}>Quadrants Split: {swarm.quadrants_split_count || 0}</span>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#f1f5f9', color: '#0f172a' }}>Work Steals: {swarm.work_steals_count || 0}</span>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#f1f5f9', color: '#0f172a' }}>Hot Pre-Dedup Cache: {(swarm.hot_cache_size || 0).toLocaleString()}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
          {tiers.map((t) => (
            <div key={t.tier} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a' }}>T{t.tier} · {t.label}</div>
              <div style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                Pending {t.pending} · Running {t.running} · Done {t.completed}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
          {engines.slice(0, 12).map((eng, idx) => (
            <div key={`${eng.engine}_${idx}`} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 8, fontSize: 11.5 }}>
              <div style={{ fontWeight: 800, color: '#0f172a' }}>{eng.engine}</div>
              <div style={{ color: '#475569' }}>PC #{eng.node_id} · Leads: {eng.leads_total || 0} · Runs: {eng.runs || 0} · Errs: {eng.failures || 0}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeTab === 'ai') {
    const corp = modelsVisual?.corpus_mix || {};
    const holdout = modelsVisual?.holdout_eval || {};
    return (
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>ScraperAI 7B / 3B Closed-Loop Studio</div>
            <div style={{ fontSize: 12, color: '#475569' }}>
              Active Brain: {xray?.active_ollama_model || '--'} · 3B→7B Escalations: {swarm.escalations_3b_to_7b || 0} · Hard-Example Deltas: {swarm.delta_examples_count || 0} / 2,000
            </div>
          </div>
          <button type="button" disabled={trainingBusy} onClick={triggerTraining} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f172a', color: '#ffffff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
            {trainingBusy ? 'Starting QLoRA...' : 'Train QLoRA (2 Epochs)'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>40/40/20 Mix: {corp.leads_pct ?? 40}% / {corp.code_curriculum_pct ?? 40}% / {corp.replay_chat_tools_pct ?? 20}%</span>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>Holdout Status: {holdout.passed ? 'PASSED' : 'Awaiting Eval'}</span>
          <span style={{ padding: '4px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>SQLite WAL: {xray?.sqlite_wal_mb ?? 0} MB ({swarm.wal_checkpoints_count || 0} checkpoints)</span>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
        {loops.map(([nm, l]) => (
          <div key={nm} style={{ border: `1px solid ${l.stalled ? '#f43f5e' : '#e2e8f0'}`, borderRadius: 8, padding: 7, fontSize: 11 }}>
            <div style={{ fontWeight: 800, color: l.stalled ? '#e11d48' : '#0f172a' }}>{nm} · {l.stalled ? 'STALLED' : String(l.status || '').toUpperCase()}</div>
            <div style={{ color: '#475569' }}>{l.current_task || '-'}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {['ALL', 'SCRAPE', 'ENRICH', 'DEDUP_OOB', 'SYNC', 'SWARM', 'AI', 'ERRORS'].map((cat) => (
          <button key={cat} type="button" onClick={() => setOpsFilter(cat)} style={{ padding: '4px 9px', borderRadius: 999, border: '1px solid #cbd5e1', background: opsFilter === cat ? '#0f172a' : '#f8fafc', color: opsFilter === cat ? '#ffffff' : '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
            {cat}
          </button>
        ))}
      </div>

      <div style={{ maxHeight: 220, overflowY: 'auto', fontFamily: 'Consolas, monospace', fontSize: 11.5, background: '#f8fafc', borderRadius: 8, padding: 8, border: '1px solid #e2e8f0' }}>
        {feed.map((e, i) => (
          <div key={i} style={{ padding: '3px 0', borderBottom: '1px solid #e2e8f0' }}>
            <b>[{e.category}] [PC #{e.node_id}]</b> {e.summary}
          </div>
        ))}
        {feed.length === 0 && <div style={{ color: '#64748b' }}>No flight recorder events yet.</div>}
      </div>
    </div>
  );
}
