import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Folder, Download, Play, Trash2, Search, RefreshCw, Eye, X,
  Phone, Globe, Mail, MapPin, Share2, Plug, FileSpreadsheet
} from 'lucide-react';
import { useScrapedFolders } from '../folders/useScrapedFolders';
import SingleScreenShell from '../ui/SingleScreenShell';
import LiquidButton from '../ui/LiquidButton';
import { workspaceRequest } from '../utils/workspaceApi';
import { BRAND_NAME, BRAND_URL, downloadPortableHtmlSheet } from '../utils/googleSheetsLauncher';
import { openPublishContactsModal } from '../ui/PublishContactsModal';

export default function FoldersVaultPage() {
  const navigate = useNavigate();
  const {
    folders,
    loading,
    refreshFolders,
    loadFolderScope,
    exportFolderCsv,
    deleteFolder
  } = useScrapedFolders();

  const [search, setSearch] = useState('');
  const [previewFolder, setPreviewFolder] = useState(null);
  const [previewLeads, setPreviewLeads] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const filteredFolders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) => {
      const title = (f.title || f.name || '').toLowerCase();
      const query = (f.query || '').toLowerCase();
      const loc = (f.location || f.city || '').toLowerCase();
      const cc = (f.country || '').toLowerCase();
      return title.includes(q) || query.includes(q) || loc.includes(q) || cc.includes(q);
    });
  }, [folders, search]);

  const totalLeads = useMemo(
    () => folders.reduce((sum, f) => sum + Number(f.leadCount ?? f.totalLeads ?? f.count ?? 0), 0),
    [folders]
  );

  const handleOpenPreview = async (folder) => {
    setPreviewFolder(folder);
    setPreviewLoading(true);
    try {
      const res = await loadFolderScope(folder.id);
      setPreviewLeads(res?.leads || []);
    } catch (_) {
      setPreviewLeads([]);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDelete = async (folderId) => {
    if (confirmDeleteId !== folderId) {
      setConfirmDeleteId(folderId);
      setTimeout(() => setConfirmDeleteId((prev) => (prev === folderId ? null : prev)), 4000);
      return;
    }
    setConfirmDeleteId(null);
    await deleteFolder(folderId);
    if (previewFolder?.id === folderId) {
      setPreviewFolder(null);
      setPreviewLeads([]);
    }
  };

  const handleShareFolder = (folder) => {
    openPublishContactsModal({
      title: folder.title || folder.name || `${folder.query || 'Leads'} · ${folder.location || ''}`,
      query: folder.query || '',
      city: folder.location || folder.city || '',
      country: folder.country || 'IN',
      folderId: folder.id
    });
  };

  const handlePushFolderCrm = async (folder) => {
    const tId = toast.loading('Pushing folder to CRM...');
    try {
      const [conns, scope] = await Promise.all([
        workspaceRequest('/crm/connections'),
        loadFolderScope(folder.id)
      ]);
      const active = (conns?.connections || []).find((c) => c.enabled !== false);
      const leads = scope?.leads || [];
      if (!active) {
        toast('Configure a CRM connector first — opening CRM Sync', { id: tId });
        navigate('/crm');
        return;
      }
      if (!leads.length) {
        toast.error('Folder has no leads to push.', { id: tId });
        return;
      }
      const res = await workspaceRequest('/crm/push', {
        method: 'POST',
        body: JSON.stringify({ connectionId: active.id, leads })
      });
      toast.success(`Synced ${res?.pushed ?? leads.length} leads to ${active.name || active.provider}.`, { id: tId });
    } catch (e) {
      toast.error(e?.message || 'CRM sync failed.', { id: tId });
    }
  };

  const headerRight = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ position: 'relative', width: 220 }}>
        <Search size={13} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
        <input
          id="foldersFilterInput"
          name="foldersFilter"
          aria-label="Filter saved folders"
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter query, city..."
          style={{
            width: '100%',
            height: 32,
            padding: '0 10px 0 30px',
            borderRadius: 9,
            border: '1px solid #cbd5e1',
            fontSize: 12,
            outline: 'none',
            background: '#ffffff',
            color: '#0b1220'
          }}
        />
      </div>
      <LiquidButton
        size="sm"
        variant="glass-gold"
        icon={RefreshCw}
        onClick={refreshFolders}
        title="Refresh folders"
        style={{ height: 32, padding: '0 10px', borderRadius: 9 }}
      />
    </div>
  );

  return (
    <SingleScreenShell
      title="Scraped Folders Vault"
      badge={`${folders.length} Folders · ${totalLeads.toLocaleString()} Leads`}
      subtitle="Export CSV, Share Link, or Sync CRM"
      headerRight={headerRight}
    >
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: previewFolder ? 'minmax(0, 1.15fr) minmax(320px, 0.85fr)' : 'minmax(0, 1fr)', gap: 14 }}>
        <div style={{ minHeight: 0, overflowY: 'auto', paddingRight: 2 }}>
          {loading && folders.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: '50%', border: '3px solid #cbd5e1', borderTopColor: '#059669', animation: 'v2-spin 0.8s linear infinite' }} />
              <span style={{ fontSize: 13, fontWeight: 600, color: '#64748b' }}>Loading folders...</span>
            </div>
          ) : filteredFolders.length === 0 ? (
            <div style={{ padding: '48px 20px', textAlign: 'center', background: '#ffffff', borderRadius: 14, border: '1px dashed #cbd5e1', maxWidth: 460, margin: '40px auto' }}>
              <Folder size={40} style={{ color: '#94a3b8', margin: '0 auto 12px' }} />
              <h3 style={{ fontSize: 15, fontWeight: 750, margin: '0 0 6px', color: '#0b1220' }}>
                {search ? 'No matching folders found' : 'No Scraped Folders Yet'}
              </h3>
              <p style={{ fontSize: 12.5, color: '#64748b', margin: '0 0 16px' }}>
                {search ? 'Try clearing your search filter.' : 'Run a search in the Lead Cockpit to auto-save enriched folders.'}
              </p>
              <LiquidButton variant="gold" onClick={() => navigate('/command')} style={{ height: 36, padding: '0 18px', fontSize: 12.5, borderRadius: 9 }}>
                Open Lead Cockpit
              </LiquidButton>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 12 }}>
              {filteredFolders.map((f) => {
                const leadCount = Number(f.leadCount ?? f.totalLeads ?? f.count ?? 0);
                const phoneCount = Number(f.phoneCount ?? f.mobileCount ?? 0);
                const title = f.title || f.name || `${f.query || 'Scrape'} · ${f.location || ''}`;
                const dateStr = f.createdAt ? new Date(f.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
                const isSelected = previewFolder?.id === f.id;
                return (
                  <article
                    key={f.id}
                    style={{
                      background: '#ffffff',
                      borderRadius: 13,
                      border: isSelected ? '1.5px solid #d97706' : '1px solid #e2e8f0',
                      boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                      padding: 14,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 10
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                        <div
                          onClick={() => navigate(`/command?folderId=${encodeURIComponent(f.id)}&country=${encodeURIComponent(f.country || 'IN')}`)}
                          title="Open mission in Cockpit"
                          style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', minWidth: 0 }}
                        >
                          <div style={{ width: 30, height: 30, borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#b45309', flexShrink: 0 }}>
                            <Folder size={15} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <h3 style={{ fontSize: 13.5, fontWeight: 750, margin: 0, color: '#0b1220', wordBreak: 'break-word' }}>{title}</h3>
                            {dateStr && <span style={{ fontSize: 11, color: '#64748b' }}>{dateStr}</span>}
                          </div>
                        </div>
                        <span style={{ padding: '2px 7px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: leadCount > 0 ? '#ecfdf5' : '#f1f5f9', color: leadCount > 0 ? '#047857' : '#475569', flexShrink: 0 }}>
                          {leadCount.toLocaleString()} leads
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
                        {f.country && (
                          <span style={{ fontSize: 10.5, padding: '2px 6px', background: '#f0f9ff', color: '#0369a1', borderRadius: 5, fontWeight: 700 }}>
                            {f.country.toUpperCase()}
                          </span>
                        )}
                        {phoneCount > 0 && (
                          <span style={{ fontSize: 10.5, padding: '2px 6px', background: '#ecfdf5', color: '#047857', borderRadius: 5, fontWeight: 700 }}>
                            {phoneCount.toLocaleString()} phones
                          </span>
                        )}
                        {f.location && (
                          <span style={{ fontSize: 10.5, padding: '2px 6px', background: '#f8fafc', color: '#475569', borderRadius: 5, border: '1px solid #e2e8f0' }}>
                            {f.location}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingTop: 9, borderTop: '1px solid #f1f5f9' }}>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <LiquidButton size="sm" variant="glass-gold" icon={Eye} onClick={() => handleOpenPreview(f)} style={{ height: 28, padding: '0 8px', fontSize: 11, borderRadius: 7 }}>
                          Preview
                        </LiquidButton>
                        <LiquidButton size="sm" variant="sapphire" icon={Download} onClick={() => exportFolderCsv(f.id)} style={{ height: 28, padding: '0 8px', fontSize: 11, borderRadius: 7 }}>
                          CSV
                        </LiquidButton>
                        <button
                          type="button"
                          onClick={() => handleShareFolder(f)}
                          title="Create custom-domain share link"
                          style={{ height: 28, padding: '0 8px', fontSize: 11, fontWeight: 700, borderRadius: 7, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                        >
                          <Share2 size={11} /> Share
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePushFolderCrm(f)}
                          title="Push folder leads to connected CRM"
                          style={{ height: 28, padding: '0 8px', fontSize: 11, fontWeight: 700, borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                        >
                          <Plug size={11} /> CRM
                        </button>
                      </div>

                      <div style={{ display: 'flex', gap: 5 }}>
                        <LiquidButton size="sm" variant="gold" icon={Play} onClick={() => navigate(`/command?resumeFolder=${f.id}`)} style={{ height: 28, padding: '0 9px', fontSize: 11, borderRadius: 7 }}>
                          Resume
                        </LiquidButton>
                        <button
                          type="button"
                          onClick={() => handleDelete(f.id)}
                          title={confirmDeleteId === f.id ? 'Click again to confirm deletion' : 'Delete folder'}
                          style={{
                            width: confirmDeleteId === f.id ? 'auto' : 28,
                            height: 28,
                            padding: confirmDeleteId === f.id ? '0 8px' : 0,
                            borderRadius: 7,
                            border: confirmDeleteId === f.id ? '1px solid #b91c1c' : '1px solid #fecaca',
                            background: confirmDeleteId === f.id ? '#dc2626' : '#fef2f2',
                            color: confirmDeleteId === f.id ? '#ffffff' : '#dc2626',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 4,
                            fontSize: 10.5,
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <Trash2 size={13} />
                          {confirmDeleteId === f.id ? 'Confirm?' : null}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {previewFolder && (
          <aside style={{ minHeight: 0, display: 'flex', flexDirection: 'column', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ padding: '12px 14px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#f8fafc', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: 13.5, fontWeight: 800, margin: 0, color: '#0b1220', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {previewFolder.title || previewFolder.name || 'Folder Preview'}
                </h2>
                <span style={{ fontSize: 11, color: '#64748b' }}>{previewLeads.length} leads loaded</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => handleShareFolder(previewFolder)}
                  style={{ height: 28, padding: '0 9px', fontSize: 11, fontWeight: 750, borderRadius: 7, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Share2 size={12} /> Share CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!previewLeads.length) return;
                    const headers = ['Business Name', 'Category', 'Mobile Phone', 'Email', 'Address', 'City', 'Website', 'Source Platform', 'Platform Link'];
                    const esc = (v) => `"${String(v ?? '').replace(/\r?\n+/g, ', ').replace(/"/g, '""')}"`;
                    const csv = [headers.join(','), ...previewLeads.map((l) => [esc(l.name), esc(l.category), esc(l.mobilePhone || l.phone), esc(l.email), esc(l.address), esc(l.city), esc(l.website), esc(BRAND_NAME), esc(BRAND_URL)].join(','))].join('\r\n');
                    downloadPortableHtmlSheet(csv, previewFolder.title || previewFolder.id, { title: previewFolder.title || 'Folder Sheet' });
                  }}
                  title="Download standalone Google Sheets HTML viewer"
                  style={{ height: 28, padding: '0 9px', fontSize: 11, fontWeight: 750, borderRadius: 7, border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <FileSpreadsheet size={12} /> Sheet HTML
                </button>
                <button
                  type="button"
                  onClick={() => exportFolderCsv(previewFolder.id)}
                  style={{ height: 28, padding: '0 9px', fontSize: 11, fontWeight: 750, borderRadius: 7, border: 'none', background: '#059669', color: '#ffffff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <Download size={12} /> CSV + Sheets
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFolder(null)}
                  aria-label="Close preview"
                  style={{ width: 28, height: 28, borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', color: '#64748b', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 12 }}>
              {previewLoading ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 8 }}>
                  <div style={{ width: 26, height: 26, borderRadius: '50%', border: '2px solid #cbd5e1', borderTopColor: '#059669', animation: 'v2-spin 0.8s linear infinite' }} />
                  <span style={{ fontSize: 12, color: '#64748b' }}>Fetching leads...</span>
                </div>
              ) : previewLeads.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 16px', color: '#94a3b8', fontSize: 12.5 }}>
                  No leads recorded in this folder.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {previewLeads.map((lead, idx) => (
                    <div key={lead.id || idx} style={{ padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                        <span style={{ fontWeight: 750, color: '#0b1220' }}>{lead.name || lead.title}</span>
                        {lead.mobileVerified === 'Yes' && (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#047857', background: '#ecfdf5', padding: '1px 6px', borderRadius: 4 }}>
                            Verified Mobile
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, color: '#475569', marginTop: 4 }}>
                        {(lead.mobilePhone || lead.phone) && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Phone size={11} color="#059669" /> {lead.mobilePhone || lead.phone}
                          </span>
                        )}
                        {lead.email && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Mail size={11} color="#0284c7" /> {lead.email}
                          </span>
                        )}
                        {lead.website && (
                          <a href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#b45309', textDecoration: 'none' }}>
                            <Globe size={11} /> {lead.website.replace(/^https?:\/\//i, '').slice(0, 24)}
                          </a>
                        )}
                        {(lead.address || lead.locality || lead.city) && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <MapPin size={11} color="#94a3b8" /> {lead.address || lead.locality || lead.city}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </SingleScreenShell>
  );
}
