import React, { useEffect, useState } from 'react';
import { Radio, Download, RotateCcw, Cpu, CheckCircle2, MapPin, ShieldCheck, Gauge, PauseCircle, ChevronDown } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import RamGuidanceStrip from './RamGuidanceStrip';

function formatEta(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function ZoneActivityHud({
  activePoint = null,
  sweepProgress = null,
  scanning = false,
  totalLeads = 0,
  totalPhones = 0,
  telemetry = null,
  onResumeSweep,
  onExportCsv,
  zonesCount = 0,
  isMaster = false
}) {
  const totalUnits = Math.max(1, Number(activePoint?.totalZones || sweepProgress?.totalMandalsAcrossAll || zonesCount || 1));
  const rawStatus = String(sweepProgress?.status || activePoint?.status || '').toLowerCase();
  const autoStopped = Boolean(sweepProgress?.autoStopped || sweepProgress?.stopReason === 'target_reached');
  const doneUnitsRaw = Math.max(0, Number(sweepProgress?.overallCompletedMandals ?? activePoint?.completedZones ?? 0));
  const isComplete = !scanning && (rawStatus === 'complete' || rawStatus === 'completed' || rawStatus === 'target_reached') && (autoStopped || totalUnits <= 1 || doneUnitsRaw >= totalUnits);
  const doneUnits = isComplete && !autoStopped ? totalUnits : Math.min(totalUnits, doneUnitsRaw);
  const percent = isComplete && !autoStopped
    ? 100
    : Number.isFinite(Number(sweepProgress?.percent))
      ? Math.max(0, Math.min(100, Math.round(Number(sweepProgress.percent))))
      : Math.max(0, Math.min(100, Math.round((doneUnits / totalUnits) * 100)));

  const hasRun = scanning || Boolean(sweepProgress?.sessionId) || Boolean(sweepProgress?.folderId) || Boolean(activePoint) || totalLeads > 0 || zonesCount > 0;

  const cityEta = Math.max(0, Number(activePoint?.cityEtaSec ?? sweepProgress?.cityEtaSec ?? 0));
  const etaConfidence = String(activePoint?.etaConfidence || sweepProgress?.etaConfidence || 'low');
  const [etaAnchor, setEtaAnchor] = useState({ sec: cityEta, at: Date.now() });
  const [etaNow, setEtaNow] = useState(Date.now());
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    setEtaAnchor({ sec: cityEta, at: Date.now() });
    setEtaNow(Date.now());
  }, [cityEta, activePoint?.zoneIndex, activePoint?.workerId]);

  useEffect(() => {
    if (!scanning) return undefined;
    const id = setInterval(() => setEtaNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [scanning]);

  if (!hasRun) return null;

  const liveEta = Math.max(0, etaAnchor.sec - (etaNow - etaAnchor.at) / 1000);
  const stopped = !scanning && (rawStatus === 'stopped' || rawStatus === 'error' || Boolean(sweepProgress?.interrupted));
  const unfinishedLoaded = !scanning && !isComplete && !autoStopped && doneUnits < totalUnits && (totalUnits > 1 || doneUnits > 0 || Boolean(sweepProgress?.folderId));
  const canResume = !scanning && typeof onResumeSweep === 'function' && (stopped || unfinishedLoaded);

  const activeWorkers = Array.isArray(activePoint?.activeWorkers) && activePoint.activeWorkers.length > 0
    ? activePoint.activeWorkers
    : (Array.isArray(sweepProgress?.activeWorkers) ? sweepProgress.activeWorkers : []);
  const currentZoneName = activeWorkers[0]?.name || activePoint?.name || sweepProgress?.currentZone || '';
  const currentZoneIdx = activeWorkers[0]?.zoneIndex || activePoint?.zoneIndex || Math.min(totalUnits, doneUnits + (scanning ? 1 : 0));
  const currentStage = activeWorkers[0]?.stage || activePoint?.stage || '';
  const recentZones = Array.isArray(sweepProgress?.recentZones) && sweepProgress.recentZones.length > 0
    ? sweepProgress.recentZones
    : (Array.isArray(activePoint?.recentZones) ? activePoint.recentZones : []);
  const remainingZones = Math.max(0, totalUnits - doneUnits - activeWorkers.length);
  const maxLeads = Number(sweepProgress?.maxLeads || 0);
  const verifiedFound = Math.max(totalLeads, Number(sweepProgress?.verifiedLeadsFound || 0));
  const elapsedSec = Math.max(1, Number(sweepProgress?.elapsedSec || 0));
  const leadsPerMin = elapsedSec > 0 ? Math.round((Math.max(totalLeads, Number(sweepProgress?.vendorsFound || 0)) / elapsedSec) * 60) : 0;

  const deviceRamGb = typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : 8;
  const rawCapGb = Number(telemetry?.ramCapGb || (Number(telemetry?.heapLimitMb || 0) >= 1024 ? Number(telemetry.heapLimitMb) / 1024 : 0));
  const ramCapGb = rawCapGb >= 1.5 ? Math.round(rawCapGb) : 0;
  const serverRamMb = Number(telemetry?.serverRamMb || telemetry?.ramMb || 0);
  const ramLabel = serverRamMb > 0
    ? (ramCapGb >= 2 ? `${serverRamMb} MB / ${ramCapGb} GB` : `${serverRamMb} MB`)
    : (ramCapGb >= 2 ? `${ramCapGb} GB` : `${deviceRamGb} GB`);

  const statusTone = autoStopped || isComplete
    ? { bg: '#ecfdf5', border: '#a7f3d0', text: '#047857', bar: 'linear-gradient(90deg, #059669, #10b981)', label: autoStopped ? 'Auto-stopped at target' : 'All zones completed' }
    : stopped
      ? { bg: '#fff1f2', border: '#fecdd3', text: '#be123c', bar: '#e11d48', label: `Paused (${doneUnits}/${totalUnits} zones)` }
      : scanning
        ? { bg: '#fffbeb', border: '#fde68a', text: '#b45309', bar: 'linear-gradient(90deg, #d97706, #f59e0b)', label: currentZoneName ? `Searching: ${currentZoneName}` : 'Scraping zone-to-zone' }
        : { bg: '#f8fafc', border: '#e2e8f0', text: '#334155', bar: '#059669', label: totalLeads > 0 ? 'Saved folder ready' : 'Standing by' };

  return (
    <div
      className="lp-hud-classic"
      data-guide-target="zone-status"
      style={{
        padding: '11px 14px',
        marginBottom: 10,
        borderRadius: 14,
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        boxShadow: '0 2px 10px -4px rgba(15, 23, 42, 0.06)',
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
        flexShrink: 0
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 320px' }}>
          <span
            aria-hidden="true"
            style={{
              width: 32,
              height: 32,
              borderRadius: 9,
              background: statusTone.bg,
              border: `1px solid ${statusTone.border}`,
              color: statusTone.text,
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0
            }}
          >
            {autoStopped || isComplete ? <CheckCircle2 size={16} /> : stopped ? <PauseCircle size={16} /> : <Radio size={15} />}
          </span>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, fontWeight: 750, color: '#0b1220' }}>{statusTone.label}</span>
              <span className="lp-tabular" style={{ fontSize: 11, fontWeight: 800, color: statusTone.text, background: statusTone.bg, border: `1px solid ${statusTone.border}`, borderRadius: 6, padding: '1px 7px' }}>
                {doneUnits} / {totalUnits} zones ({percent}%)
              </span>
              <span className="lp-tabular" style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.05em', color: isMaster ? '#92400e' : '#0369a1', background: isMaster ? '#fffbeb' : '#f0f9ff', border: `1px solid ${isMaster ? '#fde68a' : '#bae6fd'}`, borderRadius: 6, padding: '1px 7px' }}>
                {isMaster ? 'TERRITORY' : 'CITY'}
              </span>
              {maxLeads > 0 && (
                <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 750, color: '#047857', background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 6, padding: '1px 7px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <ShieldCheck size={11} /> Auto-stop: {Math.min(verifiedFound, maxLeads)}/{maxLeads}
                </span>
              )}
              {detailsOpen && scanning && (
                <span className="lp-tabular" style={{ fontSize: 11, fontWeight: 700, color: '#334155', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '1px 7px' }}>
                  ETA ~{liveEta > 0 ? formatEta(liveEta) : (doneUnits > 0 ? 'finishing' : 'calibrating')}
                  {etaConfidence !== 'low' ? ' · live' : ''}
                </span>
              )}
              {detailsOpen && leadsPerMin > 0 && (
                <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 700, color: '#0369a1', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 6, padding: '1px 7px', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Gauge size={10} /> {leadsPerMin}/min
                </span>
              )}
              {detailsOpen && <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 700, color: '#475569', background: '#f8fafc', padding: '1px 7px', borderRadius: 6, border: '1px solid #e2e8f0', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Cpu size={10} /> {ramLabel}
              </span>}
            </div>

            {detailsOpen && <div style={{ fontSize: 11.5, color: '#475569', marginTop: 3, fontWeight: 550 }}>
              {scanning && currentStage ? currentStage : `${doneUnits}/${totalUnits} zones completed · ${totalLeads.toLocaleString()} leads · ${totalPhones.toLocaleString()} phone numbers`}
            </div>}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" data-guide-target="zone-details" onClick={() => setDetailsOpen((open) => !open)} aria-expanded={detailsOpen} style={{ height: 30, padding: '0 9px', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', color: '#475569', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {detailsOpen ? 'Less detail' : 'Details'} <ChevronDown size={12} />
          </button>
          {canResume && (
            <LiquidButton variant="primary" size="sm" icon={RotateCcw} guideTarget="resume" onClick={onResumeSweep} style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}>
              Resume ({totalUnits - doneUnits} left)
            </LiquidButton>
          )}
          {typeof onExportCsv === 'function' && totalLeads > 0 && (
            <LiquidButton variant="outline" size="sm" icon={Download} onClick={onExportCsv} style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}>
              Export CSV
            </LiquidButton>
          )}
        </div>
      </div>

      {detailsOpen && (scanning || recentZones.length > 0) && (
        <div className="no-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto', paddingBottom: 1 }}>
          {activeWorkers.map((w, idx) => (
            <span
              key={`active-${w.workerId ?? w.name ?? idx}`}
              className="lp-tabular"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999,
                fontSize: 11, fontWeight: 750, background: '#fffbeb', color: '#92400e',
                border: '1px solid #f59e0b', flexShrink: 0
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#d97706' }} />
              <MapPin size={10} />
              <span>Z{w.zoneIndex || currentZoneIdx}/{totalUnits}: {w.name}</span>
              {Number(w.leadsInZone) > 0 && <b style={{ color: '#047857' }}>+{w.leadsInZone}</b>}
            </span>
          ))}

          {scanning && activeWorkers.length === 0 && currentZoneName && (
            <span
              className="lp-tabular"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999,
                fontSize: 11, fontWeight: 750, background: '#fffbeb', color: '#92400e',
                border: '1px solid #f59e0b', flexShrink: 0
              }}
            >
              <MapPin size={10} /> Z{currentZoneIdx}/{totalUnits}: {currentZoneName}
            </span>
          )}

          {recentZones.slice(0, 6).map((rz, idx) => (
            <span
              key={`done-${rz.zoneIndex || rz.name}-${idx}`}
              className="lp-tabular"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 999,
                fontSize: 10.5, fontWeight: 650, background: '#ecfdf5', color: '#047857',
                border: '1px solid #a7f3d0', flexShrink: 0
              }}
            >
              <CheckCircle2 size={10} />
              <span>{rz.name}</span>
              <span style={{ opacity: 0.85 }}>({rz.leads || 0} · {rz.durationSec || 1}s)</span>
            </span>
          ))}

          {scanning && remainingZones > 0 && (
            <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 600, color: '#64748b', flexShrink: 0, paddingLeft: 2 }}>
              +{remainingZones} queued
            </span>
          )}
        </div>
      )}

      <div
        role="progressbar"
        aria-label="Sweep zone progress"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ height: 6, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}
      >
        <span
          className="scraper-zone-progress-fill"
          style={{
            display: 'block',
            height: '100%',
            width: `${percent}%`,
            borderRadius: 999,
            background: statusTone.bar
          }}
        />
      </div>
      {detailsOpen && <RamGuidanceStrip
        scanning={scanning}
        isComplete={isComplete}
        stopped={stopped}
        totalLeads={totalLeads}
        doneUnits={doneUnits}
        totalUnits={totalUnits}
      />}
    </div>
  );
}
