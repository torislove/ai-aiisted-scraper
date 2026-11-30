import React from 'react';
import { ArrowLeft, Square, Download, MapPin } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';

export default function CockpitMissionBar({
  query = '',
  city = '',
  country = 'IN',
  zoneCount = 0,
  zoneLabel = 'Zones',
  scanning = false,
  onNewSearch,
  onStopSweep,
  onInspectZones,
  onExportCsv,
  isMaster = false
}) {
  return (
    <div
      className="lp-mission-aurora"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
        padding: '9px 12px',
        marginBottom: 10,
        borderRadius: 14,
        flexShrink: 0
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
        <LiquidButton
          variant="primary"
          size="sm"
          icon={ArrowLeft}
          onClick={onNewSearch}
          title="Return to Landing Page for a new search"
          style={{ height: 32, padding: '0 12px', fontSize: 11.5, borderRadius: 9 }}
        >
          New Search
        </LiquidButton>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '4px 10px', borderRadius: 9, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)' }}>
          <span style={{ fontSize: 12.5, fontWeight: 750, color: '#f8fafc' }}>{query || (isMaster ? 'Territory Fleet Ready' : 'Cockpit Ready')}</span>
          <span style={{ color: '#64748b', fontSize: 12 }}>·</span>
          <span style={{ fontSize: 11.5, fontWeight: 650, color: '#cbd5e1' }}>{city ? `${city}, ${country}` : country}</span>
          {zoneCount > 0 && (
            <span style={{ fontSize: 10.5, fontWeight: 750, padding: '1px 7px', borderRadius: 99, background: 'rgba(251, 191, 36, 0.16)', color: '#fde68a', border: '1px solid rgba(251, 191, 36, 0.35)' }}>
              {zoneCount} {zoneLabel}
            </span>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {scanning && (
          <LiquidButton
            variant="danger"
            size="sm"
            icon={Square}
            onClick={onStopSweep}
            style={{ height: 32, padding: '0 11px', fontSize: 11.5, borderRadius: 9 }}
          >
            Stop Sweep
          </LiquidButton>
        )}
        {typeof onInspectZones === 'function' && (
          <button
            type="button"
            onClick={onInspectZones}
            style={{
              height: 32,
              padding: '0 11px',
              borderRadius: 9,
              border: '1px solid rgba(255,255,255,0.16)',
              background: 'rgba(255,255,255,0.08)',
              color: '#e2e8f0',
              fontSize: 11.5,
              fontWeight: 650,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer'
            }}
          >
            <MapPin size={12} color="#34d399" /> {zoneLabel} ({zoneCount})
          </button>
        )}
        <LiquidButton
          variant="glass-gold"
          size="sm"
          icon={Download}
          onClick={onExportCsv}
          style={{ height: 32, padding: '0 11px', fontSize: 11.5, borderRadius: 9 }}
        >
          Export CSV
        </LiquidButton>
      </div>
    </div>
  );
}
