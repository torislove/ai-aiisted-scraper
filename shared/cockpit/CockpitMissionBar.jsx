import React from 'react';
import { ArrowLeft, Search, Square, Download } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';

export default function CockpitMissionBar({
  query = '',
  city = '',
  country = 'IN',
  scanning = false,
  stopping = false,
  searchOpen = false,
  onToggleSearch,
  searchBarSlot = null,
  onNewSearch,
  onStopSweep,
  onExportCsv,
  isMaster = false
}) {
  return (
    <div
      className="lp-mission-aurora"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: searchOpen && searchBarSlot ? 10 : 0,
        padding: '9px 12px',
        marginBottom: 10,
        borderRadius: 14,
        flexShrink: 0
      }}
    >
      <div className="lp-mission-row">
        <div className="lp-mission-left">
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
          {typeof onToggleSearch === 'function' && (
            <LiquidButton
              variant="ghost"
              size="sm"
              icon={Search}
              onClick={onToggleSearch}
              title="Search or switch category & location inline"
              className="lp-mission-search-btn"
              style={{ height: 32, padding: '0 10px', fontSize: 11.5, borderRadius: 9 }}
            >
              {searchOpen ? 'Close Search' : 'Search'}
            </LiquidButton>
          )}
          <div className="lp-mission-pill">
            <span className="lp-mission-pill__q">{query || (isMaster ? 'Territory Fleet Ready' : 'Cockpit Ready')}</span>
            <span style={{ color: '#64748b', fontSize: 12 }}>·</span>
            <span className="lp-mission-pill__c">{city ? `${city}, ${country}` : country}</span>
          </div>
        </div>

        <div className="lp-mission-actions">
          {scanning && (
            <LiquidButton
              variant="danger"
              size="sm"
              icon={Square}
              onClick={onStopSweep}
              disabled={stopping}
              ariaLabel={stopping ? 'Stopping sweep' : 'Stop sweep'}
              style={{ height: 32, padding: '0 11px', fontSize: 11.5, borderRadius: 9, opacity: stopping ? 0.72 : 1 }}
            >
              {stopping ? 'Stopping…' : 'Stop Sweep'}
            </LiquidButton>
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

      {searchOpen && searchBarSlot && (
        <div className="lp-cockpit-search">{searchBarSlot}</div>
      )}
    </div>
  );
}
