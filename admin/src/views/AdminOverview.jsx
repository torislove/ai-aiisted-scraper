import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Server, Laptop, Database, PhoneCall, MessageSquare, Globe, Zap,
  CheckCircle2, ExternalLink, Layers, Activity, Users, Radio,
  Download, Search, RefreshCw, ShieldCheck, ArrowUpRight, Clock, AlertTriangle
} from 'lucide-react';
import { adminFetch, API_URL, MASTER_URL, CLIENT_URL } from '../apiConfig';

export default function AdminOverview() {
  const [telemetry, setTelemetry] = useState(null);
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [consecutiveFailures, setConsecutiveFailures] = useState(0);
  const [folderSearch, setFolderSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [folderSort, setFolderSort] = useState('date');
  const [folderCountry, setFolderCountry] = useState('ALL');
  const [folderStatus, setFolderStatus] = useState('all');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(folderSearch), 300);
    return () => clearTimeout(t);
  }, [folderSearch]);

  const fetchLiveTelemetry = useCallback(async () => {
    try {
      const [telRes, fldRes] = await Promise.all([
        adminFetch('/api/admin/telemetry/live'),
        adminFetch(`/api/admin/folders/all?sort=${folderSort}&country=${folderCountry}&status=${folderStatus}&search=${encodeURIComponent(debouncedSearch)}`)
      ]);
      if (!telRes.ok || !fldRes.ok) {
        throw new Error(`HTTP ${telRes.status}/${fldRes.status}`);
      }
      const telData = await telRes.json();
      const fldData = await fldRes.json();
      if (telData.ok || telData.success) setTelemetry(telData);
      if (fldData.ok || fldData.success) setFolders(fldData.folders || []);
      setConsecutiveFailures(0);
    } catch (e) {
      setConsecutiveFailures((n) => n + 1);
      console.error('Failed to fetch admin live telemetry', e);
    } finally {
      setLoading(false);
    }
  }, [folderSort, folderCountry, folderStatus, debouncedSearch]);

  useEffect(() => {
    fetchLiveTelemetry();
    const interval = setInterval(fetchLiveTelemetry, 3500);
    return () => clearInterval(interval);
  }, [fetchLiveTelemetry]);

  const vm = telemetry?.vaultMetrics || {};
  const activeSweeps = telemetry?.activeSweeps || [];
  const recentLeads = telemetry?.recentLeads || [];
  const onlineUsers = telemetry?.onlineUsers ?? 0;

  const exportFolderCsv = async (folderId) => {
    try {
      const res = await adminFetch(`/api/folders/${encodeURIComponent(folderId)}/export`);
      if (!res.ok) return;
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${folderId}_leads.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (_) {}
  };

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {consecutiveFailures >= 2 && (
        <div style={{ padding: '12px 16px', borderRadius: 12, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 750 }}>
            <AlertTriangle size={16} />
            <span>Backend telemetry unreachable (failed {consecutiveFailures} consecutive checks). Displaying last known snapshot.</span>
          </div>
          <button onClick={fetchLiveTelemetry} style={{ padding: '5px 12px', borderRadius: 8, background: '#dc2626', color: '#fff', border: 'none', fontSize: 11.5, fontWeight: 750, cursor: 'pointer' }}>
            Retry Now
          </button>
        </div>
      )}
      {/* Header Eyebrow & Title */}
      <div style={{ textAlign: 'center', marginBottom: 2 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 12px', borderRadius: 999, background: '#fffbeb', border: '1px solid rgba(217, 119, 6, 0.38)', color: '#92400e', fontSize: 11, fontWeight: 800, marginBottom: 8 }}>
          <Radio size={12} className="animate-pulse" style={{ color: '#d97706' }} />
          <span>SOVEREIGN COMMAND CONSOLE &bull; LIVE TELEMETRY</span>
        </div>
        <h1 style={{ fontFamily: '"Space Grotesk", sans-serif', fontSize: 'clamp(24px, 2.5vw, 32px)', fontWeight: 850, margin: '0 0 6px', color: '#0f172a', letterSpacing: '-0.025em' }}>
          Real-Time Fleet Pulse &amp;{' '}
          <span style={{ background: 'linear-gradient(125deg, #92400e 0%, #d97706 42%, #f59e0b 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
            Data Vault Governance
          </span>
        </h1>
        <p style={{ fontSize: 13, color: '#475569', maxWidth: '72ch', margin: '0 auto', lineHeight: 1.45 }}>
          Observing live extractions, active operator telemetry, and immutable lead retention across all 5 sovereign nations.
        </p>
      </div>

      {/* Top 4 KPI Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        <div className="admin-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: '#fffbeb', border: '1px solid rgba(217, 119, 6, 0.28)', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Database size={22} />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Permanent Vault Records
            </div>
            <div style={{ fontSize: 24, fontWeight: 850, color: '#0f172a', fontFamily: '"Space Grotesk", sans-serif' }}>
              {loading ? '...' : (vm.totalLeads || 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: '#b45309', fontWeight: 700 }}>
              Zero Data Loss &bull; 100% Retained
            </div>
          </div>
        </div>

        <div className="admin-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: '#ecfeff', color: '#0891b2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <PhoneCall size={22} />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Direct Mobiles Verified
            </div>
            <div style={{ fontSize: 24, fontWeight: 850, color: '#0f172a', fontFamily: '"Space Grotesk", sans-serif' }}>
              {loading ? '...' : (vm.totalPhones || 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: '#0891b2', fontWeight: 700 }}>
              {vm.totalLeads ? Math.round((vm.totalPhones / vm.totalLeads) * 100) : 0}% Phone Coverage
            </div>
          </div>
        </div>

        <div className="admin-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: '#f0fdf4', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <MessageSquare size={22} />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              WhatsApp Chat Ready
            </div>
            <div style={{ fontSize: 24, fontWeight: 850, color: '#0f172a', fontFamily: '"Space Grotesk", sans-serif' }}>
              {loading ? '...' : (vm.whatsappCount || 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: '#16a34a', fontWeight: 700 }}>
              Direct wa.me Instant Links
            </div>
          </div>
        </div>

        <div className="admin-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: '#fdf2f8', color: '#db2777', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Active Operators Live
            </div>
            <div style={{ fontSize: 24, fontWeight: 850, color: '#0f172a', fontFamily: '"Space Grotesk", sans-serif' }}>
              {onlineUsers} Active
            </div>
            <div style={{ fontSize: 10.5, color: '#db2777', fontWeight: 700 }}>
              {activeSweeps.length} Sweeps in Flight
            </div>
          </div>
        </div>
      </div>

      {/* Live Sweeps Telemetry Radar */}
      <div className="admin-card" style={{ padding: 20, borderLeft: '4px solid #10b981' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div style={{ width: 34, height: 34, borderRadius: 10, background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Radio size={18} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 850, color: '#0f172a' }}>
                  Live Sweeps Telemetry Radar
                </h3>
                <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: activeSweeps.length > 0 ? '#10b981' : '#64748b', color: '#fff' }}>
                  {activeSweeps.length > 0 ? `${activeSweeps.length} LIVE` : 'STANDBY'}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
                Real-time observability into what operators are scraping right now.
              </p>
            </div>
          </div>
          <button onClick={fetchLiveTelemetry} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '5px 10px', fontSize: 11, fontWeight: 750, color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}>
            <RefreshCw size={12} />
            <span>Sync Radar</span>
          </button>
        </div>

        {activeSweeps.length === 0 ? (
          <div style={{ padding: '24px 16px', textAlign: 'center', background: '#f8fafc', borderRadius: 12, border: '1px dashed #cbd5e1' }}>
            <Clock size={28} style={{ color: '#94a3b8', margin: '0 auto 8px' }} />
            <div style={{ fontSize: 13, fontWeight: 750, color: '#334155' }}>Cluster Radar Idle — No Active Sweeps in Flight</div>
            <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>Sweeps launched from City Cockpit (:5173) or Territory Fleet (:5174) stream here live.</div>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
            {activeSweeps.map((sw) => (
              <div key={sw.sessionId} style={{ padding: 14, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <div style={{ fontSize: 14, fontWeight: 850, color: '#0f172a' }}>{sw.query}</div>
                  <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#dbeafe', color: '#1e40af' }}>{sw.country}</span>
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginBottom: 8 }}>
                  {sw.location} &bull; Zone: {sw.currentZone} ({sw.completedZones}/{sw.totalZones})
                </div>
                <div style={{ width: '100%', height: 6, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden', marginBottom: 8 }}>
                  <div style={{ width: `${sw.progressPct}%`, height: '100%', background: 'linear-gradient(90deg, #10b981, #059669)', transition: 'width 0.3s ease' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#64748b' }}>
                  <span>{sw.leadsHarvested} Leads ({sw.leadsPerSec}/s)</span>
                  <span>{sw.progressPct}% &bull; ETA ~{sw.etaSec}s</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Incoming Leads Ticker */}
      <div className="admin-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Zap size={18} style={{ color: '#d97706' }} />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 850, color: '#0f172a' }}>Live Incoming Leads Stream</h3>
            <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#fffbeb', border: '1px solid rgba(217, 119, 6, 0.3)', color: '#92400e' }}>
              LAST 30 LEADS
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 8 }}>
          {recentLeads.slice(0, 15).map((l) => (
            <div key={l.id} style={{ minWidth: 210, maxWidth: 240, padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', flexShrink: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.name}</div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{l.category}</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, fontSize: 10.5, fontWeight: 750 }}>
                <span style={{ color: '#0891b2' }}>{l.city}, {l.country}</span>
                <span style={{ color: l.phone ? '#16a34a' : '#94a3b8' }}>{l.phone ? 'Phone Available' : 'No Phone'}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Master Data Vault: Scraped Folders & Permanent Retention */}
      <div className="admin-card" style={{ padding: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 850, color: '#0f172a' }}>
                Master Folders &amp; Permanent Lead Vault
              </h3>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857' }}>
                IMMUTABLE DATA VAULT
              </span>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
              All client sweeps are permanently retained. Even if a user deletes a folder, records remain 100% accessible here.
            </p>
          </div>

          {/* Filtering & Sorting Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: 10, color: '#94a3b8' }} />
              <input
                type="text"
                value={folderSearch}
                onChange={(e) => setFolderSearch(e.target.value)}
                placeholder="Search folder/city..."
                style={{ padding: '6px 10px 6px 28px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, outline: 'none', width: 160 }}
              />
            </div>

            <select value={folderCountry} onChange={(e) => setFolderCountry(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff' }}>
              <option value="ALL">All Nations</option>
              <option value="IN">India (IN)</option>
              <option value="US">United States (US)</option>
              <option value="GB">United Kingdom (GB)</option>
              <option value="AU">Australia (AU)</option>
              <option value="AE">UAE (AE)</option>
            </select>

            <select value={folderStatus} onChange={(e) => setFolderStatus(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff' }}>
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="archived">User-Archived</option>
            </select>

            <select value={folderSort} onChange={(e) => setFolderSort(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff' }}>
              <option value="date">Sort: Newest</option>
              <option value="leads">Sort: Most Leads</option>
              <option value="mobiles">Sort: Most Mobiles</option>
              <option value="whatsapp">Sort: WhatsApp Ready</option>
            </select>
          </div>
        </div>

        {/* Folders Data Table */}
        <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 800 }}>
                <th style={{ padding: '10px 14px' }}>FOLDER TITLE</th>
                <th style={{ padding: '10px 14px' }}>LOCATION</th>
                <th style={{ padding: '10px 14px' }}>TOTAL LEADS</th>
                <th style={{ padding: '10px 14px' }}>DIRECT MOBILES</th>
                <th style={{ padding: '10px 14px' }}>WHATSAPP</th>
                <th style={{ padding: '10px 14px' }}>STATUS</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {folders.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>
                    No folders match current criteria.
                  </td>
                </tr>
              ) : (
                folders.map((f) => (
                  <tr key={f.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '11px 14px', fontWeight: 800, color: '#0f172a' }}>
                      {f.title || f.query}
                    </td>
                    <td style={{ padding: '11px 14px', color: '#334155' }}>
                      <span style={{ padding: '2px 6px', borderRadius: 4, background: '#e2e8f0', fontSize: 10.5, fontWeight: 750, marginRight: 6 }}>{f.country}</span>
                      {f.city}
                    </td>
                    <td style={{ padding: '11px 14px', fontWeight: 850, color: '#0f172a' }}>
                      {(f.totalLeads || f.leadCount || 0).toLocaleString()}
                    </td>
                    <td style={{ padding: '11px 14px', color: '#0891b2', fontWeight: 750 }}>
                      {(f.mobileCount || f.phoneCount || 0).toLocaleString()}
                    </td>
                    <td style={{ padding: '11px 14px', color: '#16a34a', fontWeight: 750 }}>
                      {(f.whatsappCount || 0).toLocaleString()}
                    </td>
                    <td style={{ padding: '11px 14px' }}>
                      <span style={{
                        padding: '3px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 800,
                        background: f.userArchived ? '#fef2f2' : (f.status === 'running' ? '#ecfdf5' : '#eff6ff'),
                        color: f.userArchived ? '#b91c1c' : (f.status === 'running' ? '#047857' : '#1d4ed8')
                      }}>
                        {f.userArchived ? 'Retained (User-Deleted)' : (f.status === 'running' ? 'Active Live' : 'Vault Complete')}
                      </span>
                    </td>
                    <td style={{ padding: '11px 14px', textAlign: 'right' }}>
                      <button
                        onClick={() => exportFolderCsv(f.id, f.title)}
                        style={{
                          padding: '5px 10px', borderRadius: 6, background: '#fffbeb',
                          border: '1px solid rgba(217, 119, 6, 0.4)', color: '#92400e',
                          fontWeight: 750, fontSize: 11, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4
                        }}
                      >
                        <Download size={11} />
                        <span>CSV Export</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
