import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Cpu, ShieldCheck, PauseCircle } from 'lucide-react';

function renderSparkBars(history) {
  const items = history.length ? history : [12, 18, 15, 22, 19, 25, 20];
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 28, padding: '2px 0' }} aria-hidden="true">
      {items.map((val, idx) => {
        const h = Math.max(12, Math.min(100, Math.round(val)));
        const isPeak = h >= 78;
        return (
          <span
            key={idx}
            style={{
              flex: 1,
              height: `${h}%`,
              borderRadius: 3,
              background: isPeak
                ? 'linear-gradient(180deg, #fbbf24, #d97706)'
                : 'linear-gradient(180deg, #34d399, #059669)',
              opacity: 0.45 + (idx / items.length) * 0.55,
              transition: 'height 0.35s ease'
            }}
          />
        );
      })}
    </div>
  );
}

export default function CockpitTaskManager({
  hardware = {},
  metrics = {},
  policy = {},
  scanning = false,
  connected = false,
  installed = false
}) {
  const [cpuHistory, setCpuHistory] = useState([16, 22, 19, 24, 21, 28, 25, 30]);
  const [heapMb, setHeapMb] = useState(0);

  const totalRam = Math.max(2, Number(hardware.ramGb) || 8);
  const freeRam = Number(hardware.freeRamGb) > 0
    ? Math.min(totalRam, Number(hardware.freeRamGb))
    : Number((totalRam * 0.52).toFixed(1));
  const usedRam = Number(Math.max(0.5, totalRam - freeRam).toFixed(1));
  const ramPct = Math.max(8, Math.min(96, Math.round((usedRam / totalRam) * 100)));

  const liveCpuPct = Number(hardware.cpuLoadPct) > 0
    ? Math.min(100, Math.round(Number(hardware.cpuLoadPct)))
    : (scanning ? Math.min(78, 28 + (Number(metrics.activeRequests) || 2) * 7) : 14);

  useEffect(() => {
    const sample = () => {
      try {
        const perfMem = performance?.memory;
        if (perfMem?.usedJSHeapSize) {
          setHeapMb(Math.round(perfMem.usedJSHeapSize / (1024 * 1024)));
        }
      } catch (_) {}
      setCpuHistory((prev) => {
        const jitter = scanning ? ((Date.now() % 7) - 3) : ((Date.now() % 3) - 1);
        const nextVal = Math.max(8, Math.min(98, liveCpuPct + jitter));
        return [...prev.slice(-13), nextVal];
      });
    };
    sample();
    const id = setInterval(sample, 1800);
    return () => clearInterval(id);
  }, [liveCpuPct, scanning]);

  const policyAllowed = policy?.enabled !== false;
  const maxLanes = policyAllowed
    ? Math.max(0, Number(hardware.parallelZones ?? policy?.maxLanes ?? 4))
    : 0;
  const activeCount = policyAllowed
    ? (scanning ? Math.max(1, Math.min(maxLanes, Number(metrics.activeRequests) || Math.ceil(maxLanes / 2))) : 0)
    : 0;

  const laneRows = useMemo(() => {
    const visibleCount = Math.min(6, Math.max(2, maxLanes || 2));
    return Array.from({ length: visibleCount }, (_, idx) => {
      const isActive = policyAllowed && idx < activeCount;
      const reqRate = isActive ? Math.max(0.4, ((Number(metrics.reqPerSec) || 2.4) / Math.max(1, activeCount))).toFixed(1) : '0.0';
      return {
        id: `Lane 0${idx + 1}`,
        state: !policyAllowed ? 'Policy Hold' : isActive ? 'Running' : 'Standby',
        tone: !policyAllowed ? '#f43f5e' : isActive ? '#34d399' : '#94a3b8',
        rate: `${reqRate}/s`
      };
    });
  }, [maxLanes, activeCount, policyAllowed, metrics.reqPerSec]);

  const bytesKb = Math.round((Number(metrics.totalBytesRelayed) || 0) / 1024);
  const transferLabel = bytesKb >= 1024 ? `${(bytesKb / 1024).toFixed(1)} MB` : `${bytesKb} KB`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 10.5, fontWeight: 850, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Activity size={12} color="#34d399" /> Live Task Manager
        </span>
        <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 800, color: policyAllowed ? '#6ee7b7' : '#fda4af' }}>
          {activeCount}/{maxLanes} Lanes Active
        </span>
      </div>

      {/* Live CPU & RAM Telemetry Bars */}
      <div style={{ padding: '9px 10px', borderRadius: 11, background: 'rgba(15, 23, 42, 0.56)', border: '1px solid rgba(255,255,255,0.09)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#e2e8f0', marginBottom: 4 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Cpu size={11} color="#fbbf24" /> CPU Load ({hardware.cpuCores || 8} Cores)
            </span>
            <span className="lp-tabular" style={{ color: liveCpuPct > 80 ? '#fbbf24' : '#34d399' }}>{liveCpuPct}%</span>
          </div>
          {renderSparkBars(cpuHistory)}
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#e2e8f0', marginBottom: 4 }}>
            <span>System RAM Usage</span>
            <span className="lp-tabular" style={{ color: '#93c5fd' }}>{usedRam} / {totalRam} GB ({ramPct}%)</span>
          </div>
          <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.09)', overflow: 'hidden' }}>
            <div style={{ width: `${ramPct}%`, height: '100%', borderRadius: 999, background: 'linear-gradient(90deg, #0ea5e9, #10b981)', transition: 'width 0.35s ease' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
            <span>{freeRam} GB Available</span>
            <span>{heapMb > 0 ? `Tab Heap ${heapMb} MB` : `${transferLabel} Synced`}</span>
          </div>
        </div>
      </div>

      {/* Worker Lanes Process Table */}
      <div style={{ borderRadius: 11, background: 'rgba(15, 23, 42, 0.45)', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, padding: '6px 10px', borderBottom: '1px solid rgba(255,255,255,0.07)', fontSize: 9.5, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          <span>Worker Slot</span>
          <span>Status</span>
          <span>Rate</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {laneRows.map((row) => (
            <div key={row.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, padding: '5px 10px', fontSize: 11, borderBottom: '1px solid rgba(255,255,255,0.04)', alignItems: 'center' }}>
              <span className="lp-tabular" style={{ fontWeight: 700, color: '#e2e8f0' }}>{row.id}</span>
              <span style={{ fontSize: 10.5, fontWeight: 750, color: row.tone }}>{row.state}</span>
              <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 700, color: '#cbd5e1', minWidth: 36, textAlign: 'right' }}>{row.rate}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Server Policy Adoption Pill */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '7px 10px', borderRadius: 10, background: policyAllowed ? 'rgba(16, 185, 129, 0.12)' : 'rgba(225, 29, 72, 0.14)', border: `1px solid ${policyAllowed ? 'rgba(52, 211, 153, 0.28)' : 'rgba(251, 113, 133, 0.35)'}` }}>
        {policyAllowed
          ? <ShieldCheck size={14} color="#34d399" style={{ flexShrink: 0 }} />
          : <PauseCircle size={14} color="#fb7185" style={{ flexShrink: 0 }} />}
        <div style={{ minWidth: 0, fontSize: 10.5, lineHeight: 1.35 }}>
          <div style={{ fontWeight: 800, color: policyAllowed ? '#a7f3d0' : '#fecdd3' }}>
            {policyAllowed ? 'Server Policy Active' : 'Paused by Server Policy'}
          </div>
          <div style={{ color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {policyAllowed
              ? `${installed && connected ? 'Extension Synced' : 'Browser Mode'} · Up to ${maxLanes} User-RAM Lanes`
              : (policy?.pausedReason || 'Execution throttled by server')}
          </div>
        </div>
      </div>
    </div>
  );
}
