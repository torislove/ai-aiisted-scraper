import React, { useState } from 'react';
import { ArrowLeft, Search, Square, Download, ShieldCheck, FileSpreadsheet, Globe } from 'lucide-react';
import LiquidButton from '../ui/LiquidButton';
import { getAutoOpenGoogleSheets, setAutoOpenGoogleSheets } from '../utils/googleSheetsLauncher';

const TARGET_PRESETS = [
  { value: 0, label: 'Auto-stop: Complete' },
  { value: 50, label: 'Auto-stop: 50 leads' },
  { value: 100, label: 'Auto-stop: 100 leads' },
  { value: 250, label: 'Auto-stop: 250 leads' },
  { value: 500, label: 'Auto-stop: 500 leads' }
];

export default function CockpitMissionBar({
  query = '',
  city = '',
  country = 'IN',
  scanning = false,
  stopping = false,
  targetLeads = 0,
  onChangeTargetLeads,
  searchOpen = false,
  onToggleSearch,
  searchBarSlot = null,
  onNewSearch,
  onStopSweep,
  onExportCsv,
  onPublishPage,
  isMaster = false
}) {
  const [autoSheets, setAutoSheets] = useState(() => getAutoOpenGoogleSheets());
  const toggleSheets = () => {
    const next = !autoSheets;
    setAutoOpenGoogleSheets(next);
    setAutoSheets(next);
  };
  return (
    <div
      className="lp-mission-classic"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: searchOpen && searchBarSlot ? 10 : 0,
        padding: '9px 12px',
        marginBottom: 10,
        borderRadius: 14,
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        boxShadow: '0 2px 8px -4px rgba(15, 23, 42, 0.05)',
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
            title="Return to Search page"
            style={{ height: 32, padding: '0 12px', fontSize: 11.5, borderRadius: 9 }}
          >
            New Search
          </LiquidButton>
          {typeof onToggleSearch === 'function' && (
            <LiquidButton
              variant="outline"
              size="sm"
              icon={Search}
              onClick={onToggleSearch}
              title="Search or switch category and location inline"
              className="lp-mission-search-btn"
              style={{ height: 32, padding: '0 10px', fontSize: 11.5, borderRadius: 9 }}
            >
              {searchOpen ? 'Close Search' : 'Search'}
            </LiquidButton>
          )}
          <div className="lp-mission-pill" style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <span className="lp-mission-pill__q" style={{ color: '#0b1220' }}>{query || (isMaster ? 'Territory Fleet Ready' : 'Cockpit Ready')}</span>
            <span style={{ color: '#94a3b8', fontSize: 12 }}>·</span>
            <span className="lp-mission-pill__c" style={{ color: '#475569' }}>{city ? `${city}, ${country}` : country}</span>
          </div>
        </div>

        <div className="lp-mission-actions">
          {typeof onChangeTargetLeads === 'function' && (
            <div
              title="Auto-stop automatically finishes the sweep at your target contact count, or once all zones complete."
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 32, padding: '0 8px', borderRadius: 9, border: '1px solid #e2e8f0', background: '#f8fafc' }}
            >
              <ShieldCheck size={13} color="#059669" />
              <select
                id="mission-autostop-limit"
                name="targetLeads"
                aria-label="Automatic stop lead limit"
                value={Number(targetLeads) || 0}
                disabled={scanning}
                onChange={(e) => onChangeTargetLeads(Number(e.target.value) || 0)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: '#0b1220',
                  fontSize: 11.5,
                  fontWeight: 700,
                  outline: 'none',
                  cursor: scanning ? 'not-allowed' : 'pointer'
                }}
              >
                {TARGET_PRESETS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          )}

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
          <button
            type="button"
            onClick={toggleSheets}
            title="Automatically open exported CSVs inside Google Sheets on Mobile & Desktop"
            style={{
              height: 32,
              padding: '0 9px',
              borderRadius: 9,
              border: autoSheets ? '1px solid #a7f3d0' : '1px solid #cbd5e1',
              background: autoSheets ? '#ecfdf5' : '#f8fafc',
              color: autoSheets ? '#047857' : '#475569',
              fontSize: 11,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer'
            }}
          >
            <FileSpreadsheet size={12} />
            <span>Sheets: {autoSheets ? 'Auto' : 'Off'}</span>
          </button>
          {typeof onPublishPage === 'function' && (
            <button
              type="button"
              onClick={onPublishPage}
              title="Publish these contacts as a shareable webpage on contacts.scraper.co.in (and local dev)"
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 9,
                border: '1px solid #fde68a',
                background: '#fffbeb',
                color: '#b45309',
                fontSize: 11.5,
                fontWeight: 750,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer'
              }}
            >
              <Globe size={12} />
              <span>Publish Page</span>
            </button>
          )}
          <LiquidButton
            variant="outline"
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
