import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FolderArchive, Download, Play, Trash2, Search, ArrowRight,
  ExternalLink, Layers, MapPin, CheckCircle2, Clock, RefreshCw
} from 'lucide-react';
import { useScrapedFolders } from '../folders/useScrapedFolders';
import { FlagSphere } from '../ui/FlagChip';
import LiquidButton from '../ui/LiquidButton';

function FolderStatusBadge({ folder }) {
  if (folder.status === 'running') {
    return (
      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 7px', borderRadius: 6, background: '#fffbeb', color: '#92400e', border: '1px solid rgba(217,119,6,0.3)' }}>
        LIVE · {folder.completedZones}/{folder.totalZones}
      </span>
    );
  }
  if (folder.status === 'stopped' && (folder.completedZones || 0) < (folder.totalZones || 1)) {
    return (
      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 7px', borderRadius: 6, background: '#fff1f2', color: '#be123c', border: '1px solid rgba(225,29,72,0.25)' }}>
        PAUSED · {folder.completedZones}/{folder.totalZones}
      </span>
    );
  }
  return (
    <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 7px', borderRadius: 6, background: '#ecfdf5', color: '#047857', border: '1px solid rgba(5,150,105,0.24)' }}>
      SAVED · {folder.totalZones || 1} {folder.totalZones === 1 ? 'zone' : 'zones'}
    </span>
  );
}

export default function LandingFoldersSection({ isMaster = false }) {
  const navigate = useNavigate();
  const { folders, loading, refreshFolders, exportFolderCsv, resumeFolder, deleteFolder } = useScrapedFolders();
  const [filterQuery, setFilterQuery] = useState('');

  const filtered = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) =>
      (f.title || '').toLowerCase().includes(q) ||
      (f.query || '').toLowerCase().includes(q) ||
      (f.city || '').toLowerCase().includes(q) ||
      (f.country || '').toLowerCase().includes(q)
    );
  }, [folders, filterQuery]);

  const totalLeads = useMemo(() => {
    return folders.reduce((sum, f) => sum + (Number(f.leadCount ?? f.totalLeads ?? f.count ?? 0)), 0);
  }, [folders]);

  const handleOpenInCockpit = (folder) => {
    const path = `/command?folderId=${encodeURIComponent(folder.id)}&country=${encodeURIComponent(folder.country || 'IN')}`;
    navigate(path);
  };

  if (!folders || folders.length === 0) {
    return (
      <section
        id="mission-folders-vault"
        style={{
          width: '100%',
          maxWidth: 1280,
          margin: '0 auto',
          padding: '20px 20px 28px',
          boxSizing: 'border-box'
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '16px 20px',
            borderRadius: 16,
            background: 'rgba(255, 255, 255, 0.75)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(15, 23, 42, 0.08)',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)'
          }}
        >
          <div style={{ width: 36, height: 36, borderRadius: 10, background: '#fef3c7', border: '1px solid rgba(217,119,6,0.3)', display: 'grid', placeItems: 'center', color: '#b45309', flexShrink: 0 }}>
            <FolderArchive size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>Mission Folders Vault · Ready</span>
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 99, background: '#f1f5f9', color: '#475569' }}>0 Saved Runs</span>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b', fontWeight: 600 }}>
              Every city sweep you launch auto-archives its leads into this vault for 1-click Cockpit inspection, CSV export, or zone resume.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      id="mission-folders-vault"
      style={{
        width: '100%',
        maxWidth: 1280,
        margin: '0 auto',
        padding: '36px 20px 24px',
        boxSizing: 'border-box'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 10, background: '#fef3c7', border: '1px solid rgba(217,119,6,0.3)', display: 'grid', placeItems: 'center', color: '#b45309' }}>
            <FolderArchive size={18} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: 'var(--lp-ink)', letterSpacing: '-0.02em' }}>
                Scraped Mission Folders &amp; Data Vault
              </h2>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 99, background: '#ecfdf5', color: '#047857', border: '1px solid rgba(5,150,105,0.25)' }}>
                {folders.length} {folders.length === 1 ? 'Mission' : 'Missions'} · {totalLeads.toLocaleString()} Leads
              </span>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--lp-ink-3)', fontWeight: 600 }}>
              Auto-saved city sweeps ready for 1-click Cockpit inspection, CSV export, or zone resume.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ position: 'relative', minWidth: 200 }}>
            <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter missions by city, category..."
              style={{
                width: '100%',
                padding: '6px 10px 6px 30px',
                fontSize: 12,
                borderRadius: 8,
                border: '1px solid rgba(15,23,42,0.12)',
                background: '#ffffff',
                color: 'var(--lp-ink)',
                outline: 'none'
              }}
            />
          </div>

          <button
            type="button"
            onClick={refreshFolders}
            disabled={loading}
            title="Refresh folders"
            style={{
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px solid rgba(15,23,42,0.12)',
              background: '#ffffff',
              color: 'var(--lp-ink-2)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              fontWeight: 700
            }}
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
          gap: 14
        }}
      >
        {filtered.slice(0, 12).map((folder) => {
          const cc = String(folder.country || 'IN').toUpperCase();
          const lCount = Number(folder.leadCount ?? folder.totalLeads ?? folder.count ?? 0);
          const pCount = Number(folder.phoneCount ?? folder.mobileCount ?? 0);
          const zCount = Number(folder.totalZones || 1);

          return (
            <div
              key={folder.id}
              className="lp-glass-subtle"
              onClick={(e) => {
                if (e.target.closest('button')) return;
                handleOpenInCockpit(folder);
              }}
              title="Click to inspect scraped leads in Cockpit"
              style={{
                padding: 14,
                borderRadius: 12,
                border: '1px solid rgba(15,23,42,0.08)',
                background: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 10,
                cursor: 'pointer',
                transition: 'transform 180ms ease, box-shadow 180ms ease'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FlagSphere countryCode={cc} size={18} />
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                      {cc} · {folder.city || 'National'}
                    </span>
                  </div>
                  <FolderStatusBadge folder={folder} />
                </div>

                <div style={{ fontSize: 14, fontWeight: 900, color: 'var(--lp-ink)', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={folder.title || folder.query}>
                  {folder.title || folder.query || 'Scraped Sweep'}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, fontWeight: 700, color: '#64748b' }}>
                  <span style={{ color: '#047857', fontWeight: 800 }}>
                    {lCount.toLocaleString()} leads
                  </span>
                  {pCount > 0 && (
                    <span>
                      {pCount.toLocaleString()} phones
                    </span>
                  )}
                  <span>
                    {zCount} {zCount === 1 ? 'zone' : 'zones'}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 8, borderTop: '1px solid rgba(15,23,42,0.06)' }}>
                <LiquidButton
                  size="sm"
                  variant="gold"
                  icon={ExternalLink}
                  onClick={() => handleOpenInCockpit(folder)}
                  style={{ height: 28, fontSize: 11, padding: '0 10px', borderRadius: 8 }}
                >
                  Cockpit
                </LiquidButton>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => exportFolderCsv(folder.id)}
                    title="Export CSV"
                    style={{
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: '1px solid rgba(15,23,42,0.1)',
                      background: '#f8fafc',
                      color: '#0f172a',
                      cursor: 'pointer',
                      fontSize: 11,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4
                    }}
                  >
                    <Download size={11} /> CSV
                  </button>

                  {folder.status === 'stopped' && (
                    <button
                      type="button"
                      onClick={() => resumeFolder(folder.id)}
                      title="Resume Sweep"
                      style={{
                        padding: '4px 8px',
                        borderRadius: 6,
                        border: '1px solid rgba(217,119,6,0.25)',
                        background: '#fffbeb',
                        color: '#b45309',
                        cursor: 'pointer',
                        fontSize: 11,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4
                      }}
                    >
                      <Play size={11} /> Resume
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Delete folder "${folder.title || folder.query}"?`)) {
                        deleteFolder(folder.id);
                      }
                    }}
                    title="Delete Folder"
                    style={{
                      padding: '4px 6px',
                      borderRadius: 6,
                      border: '1px solid rgba(225,29,72,0.18)',
                      background: '#fff1f2',
                      color: '#e11d48',
                      cursor: 'pointer'
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
