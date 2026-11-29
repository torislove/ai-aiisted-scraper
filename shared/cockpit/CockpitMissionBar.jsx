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
      className="lp-glass-pill-3d"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 8,
        padding: '8px 12px',
        marginBottom: 8,
        borderRadius: 14,
        border: '1px solid rgba(217, 119, 6, 0.24)',
        flexShrink: 0
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
        <LiquidButton
          variant="glass-gold"
          size="sm"
          icon={ArrowLeft}
          onClick={onNewSearch}
          title="Return to Landing Page for a new search"
          style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
        >
          New Search
        </LiquidButton>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 9px', borderRadius: 8, background: '#f8fafc', border: '1px solid rgba(15,23,42,0.06)' }}>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: '#0f172a' }}>{query || 'All Categories'}</span>
          <span style={{ color: '#94a3b8', fontSize: 12 }}>·</span>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>{city ? `${city}, ${country}` : country}</span>
          {zoneCount > 0 && (
            <span style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 6px', borderRadius: 99, background: '#e0f2fe', color: '#0369a1' }}>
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
            style={{ height: 30, padding: '0 11px', fontSize: 11.5, borderRadius: 8 }}
          >
            Stop Sweep
          </LiquidButton>
        )}
        <LiquidButton
          variant="ghost"
          size="sm"
          icon={MapPin}
          onClick={onInspectZones}
          style={{ height: 30, padding: '0 10px', fontSize: 11.5, borderRadius: 8 }}
        >
          {zoneLabel} ({zoneCount})
        </LiquidButton>
        <LiquidButton
          variant="gold"
          size="sm"
          icon={Download}
          onClick={onExportCsv}
          style={{ height: 30, padding: '0 11px', fontSize: 11.5, borderRadius: 8 }}
        >
          Export CSV
        </LiquidButton>
      </div>
    </div>
  );
}
