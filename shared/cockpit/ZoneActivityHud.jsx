import React, { useEffect, useState } from 'react';
import { Radio, Download, RotateCcw, Cpu } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';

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
  const doneUnits = Math.min(totalUnits, Math.max(0, Number(sweepProgress?.overallCompletedMandals ?? activePoint?.completedZones ?? 0)));
  const percent = Number.isFinite(Number(sweepProgress?.percent))
    ? Math.max(0, Math.min(100, Math.round(Number(sweepProgress.percent))))
    : Math.max(0, Math.min(100, Math.round((doneUnits / totalUnits) * 100)));
  const hasRun = scanning || Boolean(sweepProgress) || Boolean(activePoint) || totalLeads > 0 || zonesCount > 0;
  if (!hasRun) return null;

  const cityEta = Math.max(0, Number(activePoint?.cityEtaSec ?? sweepProgress?.cityEtaSec ?? 0));
  const etaConfidence = String(activePoint?.etaConfidence || sweepProgress?.etaConfidence || 'low');
  const [etaAnchor, setEtaAnchor] = useState({ sec: cityEta, at: Date.now() });
  const [etaNow, setEtaNow] = useState(Date.now());

  useEffect(() => {
    setEtaAnchor({ sec: cityEta, at: Date.now() });
    setEtaNow(Date.now());
  }, [cityEta, activePoint?.zoneIndex, activePoint?.workerId]);

  useEffect(() => {
    if (!scanning || cityEta <= 0) return undefined;
    const id = setInterval(() => setEtaNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [scanning, cityEta]);

  const liveEta = Math.max(0, etaAnchor.sec - (etaNow - etaAnchor.at) / 1000);
  const stopped = String(sweepProgress?.status || activePoint?.status || '').toLowerCase() === 'stopped';
  const canResume = !scanning && typeof onResumeSweep === 'function' && (stopped || (doneUnits > 0 && doneUnits < totalUnits));
  const deviceRamGb = typeof navigator !== 'undefined' && Number(navigator.deviceMemory) > 0 ? Number(navigator.deviceMemory) : 8;
  const serverRamMb = Number(telemetry?.serverRamMb || telemetry?.ramMb || 0);
  const ramLabel = serverRamMb > 0 ? `RAM ${serverRamMb} MB · ${deviceRamGb} GB Local` : `${deviceRamGb} GB Local RAM`;

  return (
    <div
      className="lp-hud-aurora"
      style={{
        padding: '10px 14px',
        marginBottom: 10,
        borderRadius: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
        flexShrink: 0
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <span
            aria-hidden="true"
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              background: scanning ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255, 255, 255, 0.08)',
              border: `1px solid ${scanning ? 'rgba(251, 191, 36, 0.4)' : 'rgba(255, 255, 255, 0.14)'}`,
              color: scanning ? '#fbbf24' : '#94a3b8',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0
            }}
          >
            <Radio size={14} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 750, color: '#f8fafc' }}>
                {scanning ? 'Extracting verified leads' : percent >= 100 ? 'Sweep complete' : totalLeads > 0 ? 'Saved folder · Ready' : 'Standing by'}
              </span>
              <span className="lp-tabular" style={{ fontSize: 11, fontWeight: 800, color: '#fde68a', background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(251, 191, 36, 0.34)', borderRadius: 6, padding: '1px 7px' }}>
                {percent}%
              </span>
              <span className="lp-tabular" style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.05em', color: isMaster ? '#fde68a' : '#a5f3fc', background: isMaster ? 'rgba(245,158,11,0.12)' : 'rgba(6,182,212,0.12)', border: `1px solid ${isMaster ? 'rgba(251,191,36,0.32)' : 'rgba(34,211,238,0.3)'}`, borderRadius: 6, padding: '1px 7px' }}>
                {isMaster ? 'TERRITORY' : 'CITY'}
              </span>
              {scanning && (
                <span className="lp-tabular" style={{ fontSize: 11, fontWeight: 750, color: '#fef3c7', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.14)', borderRadius: 6, padding: '1px 7px' }}>
                  ETA ~{liveEta > 0 ? formatEta(liveEta) : 'CALC…'}
                  <span style={{ marginLeft: 5, fontSize: 9, fontWeight: 700, color: etaConfidence === 'high' ? '#6ee7b7' : etaConfidence === 'medium' ? '#fcd34d' : '#94a3b8' }}>
                    {etaConfidence === 'low' ? 'est' : 'live'}
                  </span>
                </span>
              )}
              <span className="lp-tabular" style={{ fontSize: 10.5, fontWeight: 700, color: '#6ee7b7', background: 'rgba(16,185,129,0.14)', padding: '1px 7px', borderRadius: 6, border: '1px solid rgba(52,211,153,0.3)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Cpu size={10} /> {ramLabel}
              </span>
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3, fontWeight: 550 }}>
              <span>{doneUnits}/{totalUnits} zones · {totalLeads.toLocaleString()} leads · {totalPhones.toLocaleString()} phone numbers</span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {canResume && (
            <LiquidButton
              variant="glass-gold"
              size="sm"
              icon={RotateCcw}
              onClick={onResumeSweep}
              style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
            >
              Resume
            </LiquidButton>
          )}
          {typeof onExportCsv === 'function' && (
            <LiquidButton
              variant="glass-gold"
              size="sm"
              icon={Download}
              onClick={onExportCsv}
              style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
            >
              Export
            </LiquidButton>
          )}
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Sweep progress"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ height: 6, borderRadius: 999, background: 'rgba(255, 255, 255, 0.1)', overflow: 'hidden' }}
      >
        <span
          style={{
            display: 'block',
            height: '100%',
            width: `${percent}%`,
            borderRadius: 999,
            background: percent >= 100
              ? 'linear-gradient(90deg, #10b981, #34d399)'
              : 'linear-gradient(90deg, #d97706, #fbbf24)',
            boxShadow: scanning ? '0 0 12px rgba(251, 191, 36, 0.6)' : 'none',
            transition: 'width 420ms cubic-bezier(0.22, 1, 0.36, 1)'
          }}
        />
      </div>
    </div>
  );
}
